// Design shop state: pearls, owned decor placements and the tank finish.
// Kept separate from collection stats so the shop has its own save.

import { DECOR_CATALOG } from "./decor.js";
import { emit } from "./events.js";

const KEY = "aquarium.design.v1";
const FRAMES = ["glass", "wood", "black", "brass"];
const TINTS = ["clear", "blue", "emerald", "amber"];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const design = {
  pearls: 20,
  owned: {},
  placing: null,
  frame: "glass",
  tint: "clear",
};

export const STARTING_PEARLS = 20;

let saveTimer = 0;

function saveNow() {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      KEY,
      JSON.stringify({
        pearls: design.pearls,
        owned: design.owned,
        frame: design.frame,
        tint: design.tint,
      })
    );
  } catch (err) {
    /* storage full — the session still works */
  }
}

function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    saveNow();
  }, 600);
}

export function loadDesign() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return;

    if (Number.isFinite(data.pearls)) {
      design.pearls = Math.max(0, Math.floor(data.pearls));
    }
    if (data.owned && typeof data.owned === "object") {
      for (const item of DECOR_CATALOG) {
        const value = data.owned[item.id];
        if (!value) continue;
        const x = Number(value.x);
        design.owned[item.id] = {
          x: Number.isFinite(x) ? clamp(x, 0.05, 0.95) : item.slot,
          visible: value.visible !== false,
        };
      }
    }
    if (FRAMES.includes(data.frame)) design.frame = data.frame;
    if (TINTS.includes(data.tint)) design.tint = data.tint;
  } catch (err) {
    /* ignore a corrupt shop save */
  }
}

/** One pearl per meal eaten — a gentle trickle of shop currency. */
export function earnPearl() {
  design.pearls += 1;
  saveSoon();
}

export function ownsDecor(id) {
  return !!design.owned[id];
}

export function buyDecor(id, x) {
  const item = DECOR_CATALOG.find((entry) => entry.id === id);
  if (!item || design.owned[id] || design.pearls < item.cost) return false;
  design.pearls -= item.cost;
  design.owned[id] = {
    x: clamp(Number.isFinite(Number(x)) ? Number(x) : item.slot, 0.05, 0.95),
    visible: true,
  };
  saveNow();
  emit("design", { type: "buy", id });
  return true;
}

export function setDecorVisible(id, visible) {
  const owned = design.owned[id];
  if (!owned) return;
  owned.visible = !!visible;
  saveNow();
  emit("design", { type: "visible", id });
}

export function setPlacing(id) {
  if (!design.owned[id]) return;
  design.placing = id;
  emit("design", { type: "placing", id });
}

export function cancelPlacing() {
  if (!design.placing) return;
  design.placing = null;
  emit("design", { type: "placing", id: null });
}

/** Commit the currently-placing item at a horizontal fraction of the tank. */
export function placeAt(fraction) {
  const id = design.placing;
  if (!id || !design.owned[id]) return null;
  design.owned[id].x = clamp(Number(fraction) || 0.5, 0.05, 0.95);
  design.owned[id].visible = true;
  design.placing = null;
  saveNow();
  emit("design", { type: "place", id });
  return id;
}

export function setFrame(frame) {
  if (!FRAMES.includes(frame)) return;
  design.frame = frame;
  saveNow();
  emit("design", { type: "frame", id: frame });
}

export function setTint(tint) {
  if (!TINTS.includes(tint)) return;
  design.tint = tint;
  saveNow();
  emit("design", { type: "tint", id: tint });
}

export function ownedDecorCount() {
  return DECOR_CATALOG.filter((item) => design.owned[item.id]).length;
}
