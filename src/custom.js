// The creature studio: a drawing pad + image import pipeline that turns any
// picture into a living swimmer, and persistence for saved creatures.

import { world, addCreature } from "./world.js";
import { emit } from "./events.js";

const STORAGE_KEY = "aquarium.creatures.v1";
const MAX_CREATURES = 8;
const PALETTE = [
  "#ff8a3d",
  "#ffd166",
  "#ff5d8f",
  "#a06bff",
  "#4fd1ff",
  "#59e07a",
  "#f4fbff",
  "#1a2028",
];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const studio = {
  mode: "draw",
  els: null,
  padCtx: null,
  drawing: false,
  last: null,
  erasing: false,
  brushColor: PALETTE[0],
  brushSize: 10,
  history: [],
  importSource: null,
  importCut: null,
  importName: "",
};

// ------------------------------------------------------------------ helpers

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function trimCanvas(canvas, pad = 3) {
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return null;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad);
  maxY = Math.min(h - 1, maxY + pad);
  const out = document.createElement("canvas");
  out.width = maxX - minX + 1;
  out.height = maxY - minY + 1;
  out.getContext("2d").drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

function averageColor(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 40) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n++;
    }
  }
  if (!n) return "#bfe8ff";
  const to = (v) => Math.round(v / n).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

// Flood fill from the edges to remove a flat background (photos, screenshots).
function cutBackground(src, tolerance) {
  const w = src.width;
  const h = src.height;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const octx = out.getContext("2d", { willReadFrequently: true });
  octx.drawImage(src, 0, 0);
  if (!tolerance) return out;

  const img = octx.getImageData(0, 0, w, h);
  const d = img.data;

  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const sample = (x, y) => {
    const i = (y * w + x) * 4;
    if (d[i + 3] < 8) return;
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
    n++;
  };
  for (let x = 0; x < Math.min(8, w); x++) {
    sample(x, 0);
    sample(x, h - 1);
  }
  for (let y = 0; y < Math.min(8, h); y++) {
    sample(0, y);
    sample(w - 1, y);
  }
  if (!n) return out;
  r /= n;
  g /= n;
  b /= n;

  const limit = tolerance * tolerance * 3;
  const seen = new Uint8Array(w * h);
  const stack = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (seen[p]) return;
    seen[p] = 1;
    stack.push(p);
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }

  while (stack.length) {
    const p = stack.pop();
    const i = p * 4;
    if (d[i + 3] > 8) {
      const dr = d[i] - r;
      const dg = d[i + 1] - g;
      const db = d[i + 2] - b;
      if (dr * dr + dg * dg + db * db > limit) continue;
    }
    d[i + 3] = 0;
    const x = p % w;
    const y = (p - x) / w;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }

  // Soften the cut edge by one pixel so it does not read as a hard sticker.
  const alpha = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) alpha[i] = d[i * 4 + 3];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (alpha[p] === 0) continue;
      if (alpha[p - 1] === 0 || alpha[p + 1] === 0 || alpha[p - w] === 0 || alpha[p + w] === 0) {
        d[p * 4 + 3] = Math.round(alpha[p] * 0.5);
      }
    }
  }

  octx.putImageData(img, 0, 0);
  return out;
}

// ------------------------------------------------------------------ persistence

export function saveCreatures() {
  try {
    const data = world.creatures.map((c) => ({
      id: c.id,
      name: c.name,
      width: c.width,
      speed: c.speed,
      wiggle: c.wiggle,
      avgColor: c.avgColor,
      dataURL: c.dataURL,
      count: c.count,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    emit("toast", "Saved for this visit only — browser storage is full.");
  }
}

export async function restoreCreatures() {
  let saved = [];
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch (err) {
    saved = [];
  }
  if (!Array.isArray(saved)) return;
  for (const def of saved.slice(0, MAX_CREATURES)) {
    if (!def || !def.dataURL || !def.id) continue;
    try {
      const img = await loadImage(def.dataURL);
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      canvas.getContext("2d").drawImage(img, 0, 0);
      addCreature({
        id: def.id,
        name: def.name || "Creature",
        canvas,
        w: canvas.width,
        h: canvas.height,
        width: clamp(Number(def.width) || 66, 24, 160),
        speed: clamp(Number(def.speed) || 34, 14, 62),
        wiggle: clamp(Number(def.wiggle) || 1, 0.4, 1.6),
        avgColor: def.avgColor || "#bfe8ff",
        dataURL: def.dataURL,
        count: clamp(Number(def.count) || 1, 1, 8),
      });
    } catch (err) {
      /* skip a broken entry */
    }
  }
  emit("creatures");
}

// ------------------------------------------------------------------ pad drawing

function padStyle() {
  const ctx = studio.padCtx;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = studio.erasing ? studio.brushSize * 1.9 : studio.brushSize;
  ctx.strokeStyle = studio.brushColor;
  ctx.fillStyle = studio.brushColor;
  ctx.globalCompositeOperation = studio.erasing ? "destination-out" : "source-over";
}

function padPoint(event) {
  const pad = studio.els.pad;
  const rect = pad.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * pad.width,
    y: ((event.clientY - rect.top) / rect.height) * pad.height,
  };
}

function pushHistory() {
  try {
    studio.history.push(studio.els.pad.toDataURL());
    if (studio.history.length > 12) studio.history.shift();
  } catch (err) {
    /* ignore */
  }
}

function strokeTo(point) {
  const ctx = studio.padCtx;
  padStyle();
  ctx.beginPath();
  if (studio.last) {
    ctx.moveTo(studio.last.x, studio.last.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
  } else {
    ctx.arc(point.x, point.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  studio.last = point;
}

// ------------------------------------------------------------------ modal

function setSheet(mode) {
  const els = studio.els;
  studio.mode = mode;
  for (const tab of els.sheetTabs) {
    tab.classList.toggle("is-active", tab.dataset.sheet === mode);
  }
  for (const pane of els.sheetPanes) {
    pane.classList.toggle("is-active", pane.dataset.sheetpane === mode);
  }
  if (mode === "import") refreshImportPreview();
}

export function openCreatureModal(mode = "draw") {
  const els = studio.els;
  if (!els) return;
  els.modal.hidden = false;
  setSheet(mode);
  if (!els.name.value) {
    els.name.value =
      mode === "import"
        ? studio.importName || `Photo ${world.creatures.length + 1}`
        : `Doodle ${world.creatures.length + 1}`;
  }
}

function closeModal() {
  if (studio.els) studio.els.modal.hidden = true;
  studio.drawing = false;
}

// ------------------------------------------------------------------ import preview

let previewTimer = 0;

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(refreshImportPreview, 110);
}

function refreshImportPreview() {
  const els = studio.els;
  if (!els) return;
  const canvas = els.preview;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  els.previewEmpty.hidden = !!studio.importSource;

  if (!studio.importSource) {
    studio.importCut = null;
    return;
  }

  const tol = els.cutBg.checked ? Number(els.cutTol.value) : 0;
  studio.importCut = tol ? cutBackground(studio.importSource, tol) : studio.importSource;

  const cut = studio.importCut;
  const k = Math.min((canvas.width * 0.9) / cut.width, (canvas.height * 0.9) / cut.height);
  const dw = cut.width * k;
  const dh = cut.height * k;
  ctx.drawImage(cut, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);

  // faint halo so the cut-out is readable on the checkerboard
  ctx.globalAlpha = 1;
}

function loadFile(file) {
  if (!file || !file.type.startsWith("image/")) {
    emit("toast", "That file is not an image.");
    return;
  }
  studio.importName = file.name.replace(/\.[^.]+$/, "").slice(0, 24);
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    const maxW = 460;
    const maxH = 340;
    const k = Math.min(maxW / img.width, maxH / img.height, 1);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    studio.importSource = c;
    refreshImportPreview();
    const name = studio.els.name;
    if (!name.value || /^(Doodle|Photo)/.test(name.value)) {
      name.value = studio.importName || `Photo ${world.creatures.length + 1}`;
    }
    emit("toast", "Image loaded — tune the cut-out, then bring it to life.");
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    emit("toast", "Could not read that image.");
  };
  img.src = url;
}

// ------------------------------------------------------------------ create

function handleCreate() {
  const els = studio.els;
  let source = null;
  if (studio.mode === "draw") {
    source = els.pad;
  } else if (studio.importSource) {
    source = els.cutBg.checked
      ? cutBackground(studio.importSource, Number(els.cutTol.value))
      : studio.importSource;
  }
  if (!source) {
    emit("toast", "Choose an image first.");
    return;
  }
  if (world.creatures.length >= MAX_CREATURES) {
    emit("toast", "Eight custom creatures is the limit — remove one first.");
    return;
  }

  const trimmed = trimCanvas(source, 3);
  if (!trimmed) {
    emit(
      "toast",
      studio.mode === "draw"
        ? "Draw something first — even a blob works."
        : "Nothing left after the cut-out. Lower the tolerance and try again."
    );
    return;
  }

  const maxSide = 520;
  const k = Math.min(1, maxSide / Math.max(trimmed.width, trimmed.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(8, Math.round(trimmed.width * k));
  canvas.height = Math.max(8, Math.round(trimmed.height * k));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  if (els.flip.checked) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(trimmed, 0, 0, canvas.width, canvas.height);

  const width = clamp(Number(els.size.value) || 66, 24, 160);
  const fallback = studio.mode === "draw" ? "Doodle" : "Creature";
  const name = (els.name.value || "").trim() || `${fallback} ${world.creatures.length + 1}`;

  let dataURL = "";
  try {
    dataURL = canvas.toDataURL("image/png");
  } catch (err) {
    dataURL = "";
  }

  const entry = addCreature({
    id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name,
    canvas,
    w: canvas.width,
    h: canvas.height,
    width,
    speed: clamp(52 - width * 0.28, 18, 60),
    wiggle: 0.8 + Math.random() * 0.55,
    avgColor: averageColor(canvas),
    dataURL,
    count: 1,
  });

  saveCreatures();
  emit("creatures");
  emit("toast", `“${entry.name}” is alive and swimming in your tank.`);
  closeModal();
  els.name.value = "";
  if (studio.mode === "import") {
    studio.importSource = null;
    studio.importCut = null;
  }
}

// ------------------------------------------------------------------ init

export function initCreatureStudio() {
  const $ = (id) => document.getElementById(id);
  const els = {
    modal: $("modal"),
    close: $("modalClose"),
    sheetTabs: [...document.querySelectorAll(".tab[data-sheet]")],
    sheetPanes: [...document.querySelectorAll(".sheet-pane")],
    pad: $("pad"),
    palette: $("palette"),
    color: $("padColor"),
    brush: $("brushSize"),
    eraser: $("padEraser"),
    undo: $("padUndo"),
    clear: $("padClear"),
    drop: $("dropZone"),
    file: $("fileInput"),
    cutBg: $("cutBg"),
    cutTol: $("cutTol"),
    preview: $("importPreview"),
    previewEmpty: $("previewEmpty"),
    name: $("creatureName"),
    size: $("creatureSize"),
    flip: $("creatureFlip"),
    create: $("createCreature"),
    openDraw: $("openDraw"),
    openImport: $("openImport"),
    createLife: $("createLife"),
  };
  studio.els = els;
  studio.padCtx = els.pad.getContext("2d");
  studio.padCtx.lineCap = "round";
  studio.padCtx.lineJoin = "round";
  els.color.value = studio.brushColor;

  // palette
  for (const color of PALETTE) {
    const button = document.createElement("button");
    button.type = "button";
    button.style.background = color;
    button.title = color;
    if (color === studio.brushColor) button.classList.add("is-active");
    button.addEventListener("click", () => {
      studio.brushColor = color;
      studio.erasing = false;
      els.color.value = color;
      els.eraser.classList.remove("is-active");
      for (const other of els.palette.children) {
        other.classList.toggle("is-active", other === button);
      }
    });
    els.palette.appendChild(button);
  }

  els.color.addEventListener("input", () => {
    studio.brushColor = els.color.value;
    studio.erasing = false;
    els.eraser.classList.remove("is-active");
    for (const other of els.palette.children) other.classList.remove("is-active");
  });

  els.brush.addEventListener("input", () => {
    studio.brushSize = Number(els.brush.value);
  });

  els.eraser.addEventListener("click", () => {
    studio.erasing = !studio.erasing;
    els.eraser.classList.toggle("is-active", studio.erasing);
  });

  els.clear.addEventListener("click", () => {
    pushHistory();
    studio.padCtx.clearRect(0, 0, els.pad.width, els.pad.height);
  });

  els.undo.addEventListener("click", () => {
    const data = studio.history.pop();
    if (!data) return;
    const img = new Image();
    img.onload = () => {
      studio.padCtx.globalCompositeOperation = "source-over";
      studio.padCtx.clearRect(0, 0, els.pad.width, els.pad.height);
      studio.padCtx.drawImage(img, 0, 0);
    };
    img.src = data;
  });

  // pad pointer drawing
  els.pad.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    pushHistory();
    studio.drawing = true;
    studio.last = null;
    try {
      els.pad.setPointerCapture(event.pointerId);
    } catch (err) {
      /* ignore */
    }
    strokeTo(padPoint(event));
  });
  els.pad.addEventListener("pointermove", (event) => {
    if (!studio.drawing) return;
    strokeTo(padPoint(event));
  });
  const stop = () => {
    studio.drawing = false;
    studio.last = null;
  };
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    els.pad.addEventListener(type, stop);
  }

  // open buttons
  els.openDraw.addEventListener("click", () => openCreatureModal("draw"));
  els.openImport.addEventListener("click", () => openCreatureModal("import"));
  if (els.createLife) els.createLife.addEventListener("click", () => openCreatureModal("draw"));

  // modal chrome
  els.close.addEventListener("click", closeModal);
  els.modal.addEventListener("pointerdown", (event) => {
    if (event.target === els.modal) closeModal();
  });
  for (const tab of els.sheetTabs) {
    tab.addEventListener("click", () => setSheet(tab.dataset.sheet));
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !els.modal.hidden) closeModal();
  });

  // import
  els.file.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (file) loadFile(file);
  });
  for (const type of ["dragenter", "dragover"]) {
    els.drop.addEventListener(type, (event) => {
      event.preventDefault();
      els.drop.classList.add("dragover");
    });
  }
  for (const type of ["dragleave", "dragend"]) {
    els.drop.addEventListener(type, (event) => {
      event.preventDefault();
      els.drop.classList.remove("dragover");
    });
  }
  els.drop.addEventListener("drop", (event) => {
    event.preventDefault();
    els.drop.classList.remove("dragover");
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) loadFile(file);
  });
  els.cutBg.addEventListener("change", refreshImportPreview);
  els.cutTol.addEventListener("input", schedulePreview);

  els.create.addEventListener("click", handleCreate);
}
