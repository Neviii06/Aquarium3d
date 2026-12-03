// Panel, clock, feeding, collection, fish profiles, camera controls, ambience
// and the relaxed / screensaver modes.

import {
  SPECIES,
  SPECIES_ORDER,
  MAX_PER_SPECIES,
  RARITY,
  resolvePalette,
  personalityOf,
  formatRest,
} from "./species.js";
import { SAND_THEMES, PLANT_THEMES, buildScenery } from "./scenery.js";
import {
  world,
  feedAt,
  feedRain,
  addSpecies,
  resetTank,
  setCreatureCount,
  removeCreature,
  fishCount,
  restingCount,
  setVariant,
  selectFish,
  setPointer,
} from "./world.js";
import {
  collection,
  activeVariant,
  setActiveVariant,
  speciesUnlocked,
  speciesProgress,
  variantUnlocked,
  variantProgress,
  unlockSummary,
} from "./collection.js";
import { formatHour } from "./lighting.js";
import { on, emit } from "./events.js";
import { saveCreatures } from "./custom.js";
import {
  design,
  buyDecor,
  setDecorVisible,
  setPlacing,
  placeAt,
  cancelPlacing,
  setFrame,
  setTint,
} from "./design.js";
import { DECOR_CATALOG, paintDecorIcon } from "./decor.js";
import {
  CAMERA_MODES,
  camera,
  setCameraMode,
  setSwimPerspective,
  resetCamera,
  zoomTo,
  zoomBy,
  panBy,
  rotateBy,
  pickFish,
  screenToWorld,
} from "./camera.js";
import { setSwimTarget, clearSwimTarget } from "./swimmer.js";
import { swim3d, setSwim3DSetting, getSwim3DSettings } from "./swim3d.js";
import {
  connectLobby,
  disconnectLobby,
  generateLobbyCode,
  buildInviteLink,
  getRoomFromUrl,
  normalizeLobbyCode,
  setLobbyStatusListener,
  getLobbyInfo,
  DEFAULT_MULTIPLAYER_SERVER_URL,
  sendMultiplayerUpdate,
  sendAquariumChat,
  sendSharedDecor,
  sendRoomControl,
} from "./swim3d.js";
import {
  audioState,
  toggleAudio,
  resumeIfEnabled,
  setMusic,
  setEffects,
  setVolume,
  playChime,
} from "./audio.js";

const $ = (id) => document.getElementById(id);

const LIGHT_MODES = [
  { id: "auto", label: "Auto cycle" },
  { id: "dawn", label: "Dawn", hour: 6.4 },
  { id: "noon", label: "Midday", hour: 13 },
  { id: "golden", label: "Golden hour", hour: 18.2 },
  { id: "dusk", label: "Dusk", hour: 19.4 },
  { id: "night", label: "Moonlight", hour: 23.4 },
];

const speciesRefreshers = [];
const lightButtons = [];
const cameraButtons = [];
const cardRefs = new Map();
const popEls = {};
const residentRows = new Map();
const shopRefs = new Map();

let lightMode = "auto";
let hintTimer = 0;
let toastTimer = 0;
let cardFish = null;

const relaxState = {
  active: false,
  enteredAt: 0,
  entryX: 0,
  entryY: 0,
};

const AUTOSAVE_KEY = "aquarium.relax.v1";
let autoSaver = false;
let lastInteraction = performance.now();

// ------------------------------------------------------------------ helpers

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function cap(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

function formatAge(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
}

function fishSwatch(fish) {
  if (fish.def) {
    const pal = fish.palette || fish.def.palette;
    return `radial-gradient(circle at 32% 26%, ${pal.belly}, ${pal.body} 46%, ${pal.back})`;
  }
  return fish.custom && fish.custom.dataURL
    ? `#04141c url("${fish.custom.dataURL}") center / contain no-repeat`
    : "#8fd6ff";
}

export function showToast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
}

// ------------------------------------------------------------------ species

function buildSpeciesList() {
  const wrap = $("speciesList");
  wrap.innerHTML = "";
  for (const id of SPECIES_ORDER) {
    const sp = SPECIES[id];
    const row = document.createElement("div");
    row.className = "sp-row";
    row.dataset.species = id;
    row.innerHTML = `
      <span class="sp-swatch" style="background: radial-gradient(circle at 32% 26%, ${sp.palette.belly}, ${sp.palette.body} 46%, ${sp.palette.back});"></span>
      <div class="sp-name"><b>${sp.name}</b><span></span></div>
      <div class="stepper">
        <button type="button" data-act="minus" aria-label="Remove one ${sp.name}">&minus;</button>
        <output>0</output>
        <button type="button" data-act="plus" aria-label="Add one ${sp.name}">+</button>
      </div>`;
    const output = row.querySelector("output");
    const sub = row.querySelector(".sp-name span");
    const swatch = row.querySelector(".sp-swatch");
    const minus = row.querySelector('[data-act="minus"]');
    const plus = row.querySelector('[data-act="plus"]');
    const refresh = () => {
      const unlocked = speciesUnlocked(id);
      const n = world.counts[id] || 0;
      const progress = speciesProgress(id);
      row.classList.toggle("is-locked", !unlocked);
      output.textContent = unlocked ? String(n) : "—";
      minus.disabled = !unlocked || n <= 0;
      plus.disabled = !unlocked || n >= MAX_PER_SPECIES;
      sub.textContent = unlocked
        ? sp.note
        : progress
          ? `${progress.label} · ${progress.have}/${progress.need}`
          : "locked";
      plus.title = unlocked ? `Add one ${sp.name}` : progress ? progress.label : "Locked";
      const pal = resolvePalette(sp, activeVariant(id));
      swatch.style.background = `radial-gradient(circle at 32% 26%, ${pal.belly}, ${pal.body} 46%, ${pal.back})`;
    };
    minus.addEventListener("click", () => {
      addSpecies(id, -1);
      refresh();
    });
    plus.addEventListener("click", () => {
      addSpecies(id, 1);
      refresh();
    });
    refresh();
    speciesRefreshers.push(refresh);
    wrap.appendChild(row);
  }
}

function refreshSpecies() {
  for (const fn of speciesRefreshers) fn();
}

// ------------------------------------------------------------------ decor

function buildSandSwatches() {
  const wrap = $("sandSwatches");
  wrap.innerHTML = "";
  SAND_THEMES.forEach((theme, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "swatch" + (index === world.sandTheme ? " is-active" : "");
    button.style.background = `linear-gradient(160deg, ${theme.top}, ${theme.mid} 55%, ${theme.deep})`;
    button.title = theme.name;
    button.setAttribute("aria-label", theme.name);
    button.addEventListener("click", () => {
      world.sandTheme = index;
      buildScenery(world);
      [...wrap.children].forEach((node, i) => node.classList.toggle("is-active", i === index));
    });
    wrap.appendChild(button);
  });
}

function buildPlantThemes() {
  const wrap = $("plantThemes");
  wrap.innerHTML = "";
  PLANT_THEMES.forEach((theme, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = theme.name;
    button.className = index === world.plantTheme ? "is-active" : "";
    button.addEventListener("click", () => {
      world.plantTheme = index;
      buildScenery(world);
      [...wrap.children].forEach((node, i) => node.classList.toggle("is-active", i === index));
    });
    wrap.appendChild(button);
  });
}

function syncDecorControls() {
  const sand = $("sandSwatches");
  [...sand.children].forEach((node, i) => node.classList.toggle("is-active", i === world.sandTheme));
  const plants = $("plantThemes");
  [...plants.children].forEach((node, i) => node.classList.toggle("is-active", i === world.plantTheme));
  $("plantDensity").value = String(world.plantDensity);
  $("bubblesOn").checked = world.bubblesOn;
  $("raysOn").checked = world.raysOn;
}

// ------------------------------------------------------------------ light

function buildLightModes() {
  const wrap = $("lightModes");
  wrap.innerHTML = "";
  for (const mode of LIGHT_MODES) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = mode.label;
    button.dataset.mode = mode.id;
    button.className = mode.id === lightMode ? "is-active" : "";
    button.addEventListener("click", () => {
      lightMode = mode.id;
      if (mode.id === "auto") {
        world.auto = true;
        world.targetHour = null;
      } else {
        world.auto = false;
        world.targetHour = mode.hour;
      }
      syncLightButtons();
    });
    lightButtons.push(button);
    wrap.appendChild(button);
  }
  $("daySpeed").value = String(world.daySeconds);
  syncLightButtons();
}

function syncLightButtons() {
  for (const button of lightButtons) {
    button.classList.toggle("is-active", button.dataset.mode === lightMode);
  }
}

// ------------------------------------------------------------------ creatures

function buildCreatureList() {
  const wrap = $("creatureList");
  if (!world.creatures.length) {
    wrap.innerHTML =
      '<div class="empty">No custom creatures yet.<br>Draw one, or import a photo and watch it swim.</div>';
    return;
  }
  wrap.innerHTML = "";
  for (const creature of world.creatures) {
    const row = document.createElement("div");
    row.className = "creature";
    row.innerHTML = `
      <img src="${creature.dataURL || ""}" alt="" />
      <div>
        <div class="c-name">${escapeHtml(creature.name)}</div>
        <div class="c-sub">${creature.count} swimming</div>
      </div>
      <div class="stepper">
        <button type="button" data-act="minus" aria-label="Remove one">−</button>
        <button type="button" data-act="plus" aria-label="Add one">+</button>
        <button type="button" data-act="remove" aria-label="Remove creature">✕</button>
      </div>`;
    const minus = row.querySelector('[data-act="minus"]');
    const plus = row.querySelector('[data-act="plus"]');
    minus.disabled = creature.count <= 0;
    plus.disabled = creature.count >= 8;
    minus.addEventListener("click", () => {
      setCreatureCount(creature.id, creature.count - 1);
      saveCreatures();
      emit("creatures");
    });
    plus.addEventListener("click", () => {
      setCreatureCount(creature.id, creature.count + 1);
      saveCreatures();
      emit("creatures");
    });
    row.querySelector('[data-act="remove"]').addEventListener("click", () => {
      removeCreature(creature.id);
      saveCreatures();
      emit("creatures");
      showToast(`“${creature.name}” released.`);
    });
    wrap.appendChild(row);
  }
}

// ------------------------------------------------------------------ collection

function buildPopGrid() {
  const wrap = $("popGrid");
  wrap.innerHTML = `
    <div class="pop-stat"><b>0</b><span>fish</span></div>
    <div class="pop-stat"><b>0</b><span>species</span></div>
    <div class="pop-stat"><b>0</b><span>colours</span></div>
    <div class="pop-stat"><b>0</b><span>meals</span></div>`;
  popEls.fish = wrap.children[0].querySelector("b");
  popEls.species = wrap.children[1].querySelector("b");
  popEls.colours = wrap.children[2].querySelector("b");
  popEls.meals = wrap.children[3].querySelector("b");
}

function buildCollectionCards() {
  const wrap = $("speciesCards");
  wrap.innerHTML = "";
  cardRefs.clear();

  for (const id of SPECIES_ORDER) {
    const def = SPECIES[id];
    const rarity = RARITY[def.rarity] || RARITY.common;
    const card = document.createElement("article");
    card.className = `sp-card rarity-${def.rarity}`;
    card.dataset.species = id;
    card.innerHTML = `
      <div class="spc-head">
        <span class="spc-swatch"></span>
        <div class="spc-title">
          <b>${def.name}</b>
          <em class="rarity" style="color:${rarity.tone}">${rarity.label}</em>
        </div>
        <span class="spc-count">0</span>
      </div>
      <p class="spc-blurb">${def.blurb}</p>
      <div class="spc-variants"></div>
      <div class="spc-lock" hidden></div>
      <div class="spc-bar"><i></i></div>
      <details class="spc-notes">
        <summary>Field notes</summary>
        <p>${def.behaviour}</p>
        <p>${def.care}</p>
        <p>Rests ${formatRest(def.rest)} · ${def.school ? "schools" : "roams alone"} · ${
          def.unlock ? `unlocks after ${def.unlock.meals} meals` : "starts in the tank"
        }</p>
      </details>`;

    const variantRow = card.querySelector(".spc-variants");
    for (const variant of def.variants || []) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.dataset.variant = variant.id;
      const pal = resolvePalette(def, variant.id);
      chip.innerHTML = `<span style="background:${pal.body}"></span>${variant.name}`;
      chip.addEventListener("click", () => {
        if (!variantUnlocked(id, variant)) {
          const progress = variantProgress(id, variant);
          showToast(
            progress
              ? `${progress.need} meals eaten by ${def.name} unlocks “${variant.name}” (${progress.have}/${progress.need}).`
              : "Still locked."
          );
          return;
        }
        if (setActiveVariant(id, variant.id)) {
          setVariant(id, variant.id);
          syncCollection();
          refreshSpecies();
          showToast(`${def.name} recoloured to “${variant.name}”.`);
          playChime();
        }
      });
      variantRow.appendChild(chip);
    }

    wrap.appendChild(card);
    cardRefs.set(id, {
      card,
      count: card.querySelector(".spc-count"),
      swatch: card.querySelector(".spc-swatch"),
      blurbs: card.querySelector(".spc-blurb"),
      variants: variantRow,
      lock: card.querySelector(".spc-lock"),
      bar: card.querySelector(".spc-bar i"),
    });
  }
}

function syncCollection() {
  if (popEls.fish) {
    popEls.fish.textContent = String(world.fish.length);
    popEls.species.textContent = `${unlockSummary().species}/${SPECIES_ORDER.length}`;
    popEls.colours.textContent = `${unlockSummary().variants}/${SPECIES_ORDER.reduce(
      (sum, id) => sum + (SPECIES[id].variants || []).length,
      0
    )}`;
    popEls.meals.textContent = String(collection.stats.meals);
  }

  for (const id of SPECIES_ORDER) {
    const refs = cardRefs.get(id);
    if (!refs) continue;
    const def = SPECIES[id];
    const unlocked = speciesUnlocked(id);
    const count = world.counts[id] || 0;
    const activeId = activeVariant(id);
    const pal = resolvePalette(def, activeId);

    refs.card.classList.toggle("is-locked", !unlocked);
    refs.count.textContent = unlocked ? `${count}` : "locked";
    refs.swatch.style.background = `radial-gradient(circle at 32% 26%, ${pal.belly}, ${pal.body} 46%, ${pal.back})`;

    for (const chip of refs.variants.children) {
      const variant = def.variants.find((v) => v.id === chip.dataset.variant);
      if (!variant) continue;
      const open = unlocked && variantUnlocked(id, variant);
      chip.classList.toggle("is-locked", !open);
      chip.classList.toggle("is-active", open && variant.id === activeId);
      chip.disabled = !open;
      if (!variant.meals) chip.title = "Classic colour";
      else {
        const progress = variantProgress(id, variant);
        chip.title = open
          ? `${variant.name} — unlocked`
          : `${variant.name} — ${progress.have}/${progress.need} meals by ${def.name}`;
      }
    }

    if (!unlocked) {
      const progress = speciesProgress(id);
      refs.lock.hidden = false;
      refs.lock.innerHTML = progress
        ? `<span>🔒 ${progress.label}</span><b>${progress.have} / ${progress.need}</b>`
        : "<span>🔒 Not yet discovered</span>";
      refs.bar.style.width = progress ? `${Math.round((progress.have / progress.need) * 100)}%` : "0%";
      refs.bar.classList.add("is-species");
    } else {
      const next = (def.variants || []).find((v) => !variantUnlocked(id, v));
      if (next) {
        const progress = variantProgress(id, next);
        refs.lock.hidden = false;
        refs.lock.innerHTML = `<span>Next colour · ${next.name}</span><b>${progress.have} / ${progress.need} meals</b>`;
        refs.bar.style.width = `${Math.round((progress.have / progress.need) * 100)}%`;
      } else {
        refs.lock.hidden = true;
        refs.bar.style.width = "100%";
      }
      refs.bar.classList.remove("is-species");
    }
  }
}

// ------------------------------------------------------------------ residents

function buildResidents() {
  const wrap = $("residentList");
  residentRows.clear();
  if (!world.fish.length) {
    wrap.innerHTML = '<div class="empty">No fish yet — add a species in the Tank tab.</div>';
    return;
  }
  wrap.innerHTML = "";
  const sorted = world.fish.slice().sort((a, b) => {
    const an = a.def ? a.def.name : "Custom";
    const bn = b.def ? b.def.name : "Custom";
    if (an !== bn) return an.localeCompare(bn);
    return a.name.localeCompare(b.name);
  });
  for (const fish of sorted) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "resident" + (fish === world.selected ? " is-selected" : "");
    const kind = fish.def ? fish.def.name : "Custom creature";
    row.innerHTML = `
      <span class="dot" style="background:${fishSwatch(fish)}"></span>
      <span class="res-name">${escapeHtml(fish.name)}</span>
      <span class="res-meta">${kind} · ${personalityOf(fish)}</span>
      <span class="res-state">${fish.mood}</span>`;
    row.addEventListener("click", () => {
      selectFish(fish);
      openFishCard(fish);
      const rowState = residentRows.get(fish);
      if (rowState) rowState.row.classList.add("is-selected");
    });
    wrap.appendChild(row);
    residentRows.set(fish, { row, state: row.querySelector(".res-state") });
  }
}

function syncResidents() {
  for (const [fish, refs] of residentRows) {
    if (!world.fish.includes(fish)) continue;
    if (refs.state.textContent !== fish.mood) refs.state.textContent = fish.mood;
    refs.row.classList.toggle("is-selected", fish === world.selected);
  }
}

// ------------------------------------------------------------------ fish card

function openFishCard(fish) {
  cardFish = fish;
  // On a phone the panel is a bottom sheet; get it out of the way so the
  // profile is actually visible.
  const panel = $("panel");
  if (panel && !panel.hidden && window.innerWidth <= 760) panel.hidden = true;
  $("fishCard").hidden = false;
  renderFishCard();
}

function closeFishCard() {
  $("fishCard").hidden = true;
}

function renderFishCard() {
  const fish = cardFish;
  const card = $("fishCard");
  if (!fish || card.hidden) return;
  if (!world.fish.includes(fish)) {
    closeFishCard();
    return;
  }
  $("fcSwatch").style.background = fishSwatch(fish);
  $("fcName").textContent = fish.name;
  const def = fish.def;
  const rarity = def ? RARITY[def.rarity] : null;
  const variant = def
    ? (def.variants || []).find((v) => v.id === (fish.variantId || "base"))
    : null;
  $("fcSub").textContent = def
    ? `${def.name} · ${rarity.label}${variant && variant.id !== "base" ? ` · ${variant.name}` : ""}`
    : "Custom creature · drawn by you";

  const traits = [
    ["Curiosity", fish.traits.curiosity],
    ["Boldness", fish.traits.bold],
    ["Social", fish.traits.social],
    ["Energy", fish.traits.energy],
  ];
  $("fcTraits").innerHTML = traits
    .map(
      ([label, value]) =>
        `<div class="trait"><span>${label}</span><i><b style="width:${Math.round(value * 100)}%"></b></i></div>`
    )
    .join("");

  const mood = cap(fish.mood);
  $("fcMood").innerHTML = `${mood} · ${fish.meals} meal${fish.meals === 1 ? "" : "s"} · ${formatAge(
    fish.age
  )} in tank<br><span>${personalityOf(fish)}${
    def ? ` · rests ${formatRest(def.rest)}` : ""
  }</span>`;

  const note = $("cameraNote");
  if (note) {
    note.textContent = `Selected: ${fish.name} · ${def ? def.name : "custom creature"}.`;
  }
}

function initFishCard() {
  $("fcClose").addEventListener("click", closeFishCard);
  $("fcFocus").addEventListener("click", () => {
    if (!cardFish || !world.fish.includes(cardFish)) return;
    selectFish(cardFish);
    setCameraMode("free", world);
    camera.px = cardFish.x;
    camera.py = cardFish.y;
    camera.tzoom = 2.35;
    showToast(`Focused on ${cardFish.name}.`);
  });
  $("fcFollow").addEventListener("click", () => {
    if (!cardFish || !world.fish.includes(cardFish)) return;
    selectFish(cardFish);
    setCameraMode("follow", world);
    camera.tzoom = Math.max(2.05, camera.tzoom);
    showToast(`Following ${cardFish.name}.`);
  });
}

// ------------------------------------------------------------------ design shop

const FRAME_OPTIONS = [
  { id: "glass", label: "Glass" },
  { id: "wood", label: "Wood" },
  { id: "black", label: "Black metal" },
  { id: "brass", label: "Brass" },
];

const TINT_OPTIONS = [
  { id: "clear", label: "Clear" },
  { id: "blue", label: "Lagoon" },
  { id: "emerald", label: "Emerald" },
  { id: "amber", label: "Amber" },
];

function buildShop() {
  const wrap = $("shopGrid");
  wrap.innerHTML = "";
  shopRefs.clear();
  for (const item of DECOR_CATALOG) {
    const card = document.createElement("article");
    card.className = "shop-card";
    card.dataset.decor = item.id;
    card.innerHTML = `
      <canvas width="192" height="120" aria-hidden="true"></canvas>
      <b>${item.name}</b>
      <p>${item.blurb}</p>
      <button class="btn buy" type="button"></button>`;
    paintDecorIcon(card.querySelector("canvas"), item.id);
    const buy = card.querySelector(".buy");
    buy.addEventListener("click", () => buyItem(item));
    wrap.appendChild(card);
    shopRefs.set(item.id, { card, buy, item });
  }
}

function buyItem(item) {
  if (design.owned[item.id]) return;
  if (design.pearls < item.cost) {
    showToast(`Need ${item.cost - design.pearls} more pearls — every meal earns one.`);
    return;
  }
  if (!buyDecor(item.id, item.slot)) return;
  playChime();
  buildOwnedDecor();
  syncDesignUI();
  showToast(`${item.name} added to the tank — use Place to move it.`);
}

function buildOwnedDecor() {
  const wrap = $("ownedDecor");
  const owned = DECOR_CATALOG.filter((item) => design.owned[item.id]);
  if (!owned.length) {
    wrap.innerHTML =
      '<div class="empty">Nothing bought yet. Pick a piece above, then feed the fish to earn more pearls.</div>';
    return;
  }
  wrap.innerHTML = "";
  for (const item of owned) {
    const data = design.owned[item.id];
    const row = document.createElement("div");
    row.className = "owned-item" + (design.placing === item.id ? " is-placing" : "");
    row.innerHTML = `
      <canvas width="96" height="60" aria-hidden="true"></canvas>
      <div class="owned-meta"><b>${item.name}</b><span>${data.visible ? "In the tank" : "Hidden"}</span></div>
      <button class="btn" data-act="place" type="button">${design.placing === item.id ? "Placing…" : "Place"}</button>
      <button class="btn" data-act="toggle" type="button">${data.visible ? "Hide" : "Show"}</button>`;
    paintDecorIcon(row.querySelector("canvas"), item.id);
    row.querySelector('[data-act="place"]').addEventListener("click", () => {
      setPlacing(item.id);
      $("panel").hidden = true;
      buildOwnedDecor();
      syncDesignUI();
      showToast(`Click the water where the ${item.name.toLowerCase()} should sit. Esc cancels.`);
    });
    row.querySelector('[data-act="toggle"]').addEventListener("click", () => {
      setDecorVisible(item.id, !design.owned[item.id].visible);
      buildOwnedDecor();
      syncDesignUI();
    });
    wrap.appendChild(row);
  }
}

function buildFinishControls() {
  const frames = $("frameOptions");
  frames.innerHTML = "";
  for (const option of FRAME_OPTIONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = option.label;
    button.dataset.frame = option.id;
    button.addEventListener("click", () => {
      setFrame(option.id);
      syncDesignUI();
    });
    frames.appendChild(button);
  }

  const tints = $("tintOptions");
  tints.innerHTML = "";
  for (const option of TINT_OPTIONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = option.label;
    button.dataset.tint = option.id;
    button.addEventListener("click", () => {
      setTint(option.id);
      syncDesignUI();
    });
    tints.appendChild(button);
  }
}

function syncDesignUI() {
  const pearls = $("pearlCount");
  if (pearls) pearls.textContent = String(design.pearls);

  for (const { card, buy, item } of shopRefs.values()) {
    const owned = !!design.owned[item.id];
    card.classList.toggle("is-owned", owned);
    card.classList.toggle("is-short", !owned && design.pearls < item.cost);
    buy.disabled = owned;
    buy.textContent = owned ? "Owned" : `◈ ${item.cost} pearls`;
  }

  const frames = $("frameOptions");
  if (frames) {
    [...frames.children].forEach((button) => {
      button.classList.toggle("is-active", button.dataset.frame === design.frame);
    });
  }
  const tints = $("tintOptions");
  if (tints) {
    [...tints.children].forEach((button) => {
      button.classList.toggle("is-active", button.dataset.tint === design.tint);
    });
  }
}

// ------------------------------------------------------------------ camera

// Get the LAN IP using WebRTC (used only for local/phone testing help)
function getLanIP() {
  return new Promise((resolve) => {
    try {
      const pc = new RTCPeerConnection({iceServers: []});
      pc.createDataChannel('');
      pc.createOffer().then(offer => pc.setLocalDescription(offer)).catch(() => {});
      const timeout = setTimeout(() => {
        pc.close();
        resolve(null);
      }, 3000);
      pc.onicecandidate = event => {
        if (event.candidate) {
          // ice.candidate format: 'candidate:1 udp 2122257395 192.168.1.1 9 typ host'
          const parts = event.candidate.candidate.split(' ');
          if (parts.length >= 5) {
            const candidateIp = parts[4];
                            // Check for private IPs (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
            if (candidateIp && candidateIp !== '0.0.0.0' && candidateIp.includes('.')) {
              // Validate it's a private/internal IP (not a public/cloud IP)
              const ipParts = candidateIp.split('.');
              const ipNum = parseInt(ipParts[0]);
              const secondOctet = parseInt(ipParts[1]);
              const isPrivate = candidateIp.startsWith('192.168.') ||
                                candidateIp.startsWith('10.') ||
                                (ipNum === 172 && secondOctet >= 16 && secondOctet <= 31) ||
                                candidateIp === '127.0.0.1';
              if (isPrivate) {
                clearTimeout(timeout);
                pc.close();
                resolve(candidateIp);
              }
            }
          }
        }
      };
    } catch (e) {
      console.log('LAN IP detection failed:', e.message);
      resolve(null);
    }
  });
}

function buildCameraControls() {
  const wrap = $("cameraModes");
  wrap.innerHTML = "";
  for (const mode of CAMERA_MODES) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = mode.label;
    button.title = mode.note;
    button.dataset.mode = mode.id;
    button.addEventListener("click", () => {
      const inWater = mode.id === "swim" || mode.id === "swim3d";
      if (inWater && design.placing) cancelPlacing();
      setCameraMode(mode.id, world);
      if (inWater) {
        $("panel").hidden = true;
        hideHint();
      }
      refreshCameraUI();
    });
    cameraButtons.push(button);
    wrap.appendChild(button);
  }
  $("swimFirst").checked = camera.swimFirst;
  $("swimFirst").addEventListener("change", (event) => {
    setSwimPerspective(event.target.checked);
    refreshCameraUI();
  });

  // 3D swim settings
  const swim3dSettings = getSwim3DSettings();
  const fishDensitySlider = $("swim3dFishDensity");
  const fishDensityValue = $("swim3dFishDensityValue");
  if (fishDensitySlider) {
    fishDensitySlider.value = String(swim3dSettings.fishDensity);
    if (fishDensityValue) fishDensityValue.textContent = String(swim3dSettings.fishDensity);
    fishDensitySlider.addEventListener("input", (event) => {
      const val = Number(event.target.value);
      setSwim3DSetting("fishDensity", val);
      if (fishDensityValue) fishDensityValue.textContent = String(val);
      // Sync multiplayer tab
      const mpSlider = $("mpSwim3dFishDensity");
      const mpValue = $("mpSwim3dFishDensityValue");
      if (mpSlider) mpSlider.value = String(val);
      if (mpValue) mpValue.textContent = String(val);
    });
  }

  const showFishToggle = $("swim3dShowFish");
  if (showFishToggle) {
    showFishToggle.checked = swim3dSettings.showFish;
    showFishToggle.addEventListener("change", (event) => {
      setSwim3DSetting("showFish", event.target.checked);
      const mpToggle = $("mpSwim3dShowFish");
      if (mpToggle) mpToggle.checked = event.target.checked;
    });
  }

  const showBubblesToggle = $("swim3dShowBubbles");
  if (showBubblesToggle) {
    showBubblesToggle.checked = swim3dSettings.showBubbles;
    showBubblesToggle.addEventListener("change", (event) => {
      setSwim3DSetting("showBubbles", event.target.checked);
      const mpToggle = $("mpSwim3dShowBubbles");
      if (mpToggle) mpToggle.checked = event.target.checked;
    });
  }

  const showJoystickToggle = $("swim3dShowJoystick");
  if (showJoystickToggle) {
    showJoystickToggle.checked = swim3dSettings.showJoystick;
    showJoystickToggle.addEventListener("change", (event) => {
      setSwim3DSetting("showJoystick", event.target.checked);
      const stick = $("swimStick");
      if (stick) stick.style.display = event.target.checked ? "" : "none";
      const mpToggle = $("mpSwim3dShowJoystick");
      if (mpToggle) mpToggle.checked = event.target.checked;
    });
  }

  const joystickSensitivitySlider = $("swim3dJoystickSensitivity");
  const joystickSensitivityValue = $("swim3dJoystickSensitivityValue");
  if (joystickSensitivitySlider) {
    joystickSensitivitySlider.value = String(swim3dSettings.joystickSensitivity);
    if (joystickSensitivityValue) joystickSensitivityValue.textContent = swim3dSettings.joystickSensitivity.toFixed(1);
    joystickSensitivitySlider.addEventListener("input", (event) => {
      const val = Number(event.target.value);
      setSwim3DSetting("joystickSensitivity", val);
      if (joystickSensitivityValue) joystickSensitivityValue.textContent = val.toFixed(1);
      // Sync multiplayer tab
      const mpSlider = $("mpSwim3dJoystickSensitivity");
      const mpValue = $("mpSwim3dJoystickSensitivityValue");
      if (mpSlider) mpSlider.value = String(val);
      if (mpValue) mpValue.textContent = val.toFixed(1);
    });
  }

  // Multiplayer tab 3D swim settings (sync with camera tab)
  const mpFishDensitySlider = $("mpSwim3dFishDensity");
  const mpFishDensityValue = $("mpSwim3dFishDensityValue");
  if (mpFishDensitySlider) {
    mpFishDensitySlider.value = String(swim3dSettings.fishDensity);
    if (mpFishDensityValue) mpFishDensityValue.textContent = String(swim3dSettings.fishDensity);
    mpFishDensitySlider.addEventListener("input", (event) => {
      const val = Number(event.target.value);
      setSwim3DSetting("fishDensity", val);
      if (mpFishDensityValue) mpFishDensityValue.textContent = String(val);
      // Sync camera tab
      const camSlider = $("swim3dFishDensity");
      const camValue = $("swim3dFishDensityValue");
      if (camSlider) camSlider.value = String(val);
      if (camValue) camValue.textContent = String(val);
    });
  }

  const mpShowFishToggle = $("mpSwim3dShowFish");
  if (mpShowFishToggle) {
    mpShowFishToggle.checked = swim3dSettings.showFish;
    mpShowFishToggle.addEventListener("change", (event) => {
      setSwim3DSetting("showFish", event.target.checked);
      const camToggle = $("swim3dShowFish");
      if (camToggle) camToggle.checked = event.target.checked;
    });
  }

  const mpShowBubblesToggle = $("mpSwim3dShowBubbles");
  if (mpShowBubblesToggle) {
    mpShowBubblesToggle.checked = swim3dSettings.showBubbles;
    mpShowBubblesToggle.addEventListener("change", (event) => {
      setSwim3DSetting("showBubbles", event.target.checked);
      const camToggle = $("swim3dShowBubbles");
      if (camToggle) camToggle.checked = event.target.checked;
    });
  }

  const mpShowJoystickToggle = $("mpSwim3dShowJoystick");
  if (mpShowJoystickToggle) {
    mpShowJoystickToggle.checked = swim3dSettings.showJoystick;
    mpShowJoystickToggle.addEventListener("change", (event) => {
      setSwim3DSetting("showJoystick", event.target.checked);
      const camToggle = $("swim3dShowJoystick");
      if (camToggle) camToggle.checked = event.target.checked;
      const stick = $("swimStick");
      if (stick) stick.style.display = event.target.checked ? "" : "none";
    });
  }

  const mpJoystickSensitivitySlider = $("mpSwim3dJoystickSensitivity");
  const mpJoystickSensitivityValue = $("mpSwim3dJoystickSensitivityValue");
  if (mpJoystickSensitivitySlider) {
    mpJoystickSensitivitySlider.value = String(swim3dSettings.joystickSensitivity);
    if (mpJoystickSensitivityValue) mpJoystickSensitivityValue.textContent = swim3dSettings.joystickSensitivity.toFixed(1);
    mpJoystickSensitivitySlider.addEventListener("input", (event) => {
      const val = Number(event.target.value);
      setSwim3DSetting("joystickSensitivity", val);
      if (mpJoystickSensitivityValue) mpJoystickSensitivityValue.textContent = val.toFixed(1);
      // Sync camera tab
      const camSlider = $("swim3dJoystickSensitivity");
      const camValue = $("swim3dJoystickSensitivityValue");
      if (camSlider) camSlider.value = String(val);
      if (camValue) camValue.textContent = val.toFixed(1);
    });
  }

  // Multiplayer swim settings
  const mpEnabledToggle = $("mpEnabled");
  if (mpEnabledToggle) {
    mpEnabledToggle.checked = swim3dSettings.multiplayerEnabled;
    mpEnabledToggle.addEventListener("change", (event) => {
      setSwim3DSetting("multiplayerEnabled", event.target.checked);
    });
  }

  const mpShowOtherDiversToggle = $("mpShowOtherDivers");
  if (mpShowOtherDiversToggle) {
    mpShowOtherDiversToggle.checked = swim3dSettings.showOtherDivers;
    mpShowOtherDiversToggle.addEventListener("change", (event) => {
      setSwim3DSetting("showOtherDivers", event.target.checked);
    });
  }

  const mpDemoDiverCountSlider = $("mpDemoDiverCount");
  const mpDemoDiverCountValue = $("mpDemoDiverCountValue");
  if (mpDemoDiverCountSlider) {
    mpDemoDiverCountSlider.value = String(swim3dSettings.demoDiverCount);
    if (mpDemoDiverCountValue) mpDemoDiverCountValue.textContent = String(swim3dSettings.demoDiverCount);
    mpDemoDiverCountSlider.addEventListener("input", (event) => {
      const val = Number(event.target.value);
      setSwim3DSetting("demoDiverCount", val);
      if (mpDemoDiverCountValue) mpDemoDiverCountValue.textContent = String(val);
    });
  }

  const mpServerUrlInput = $("mpServerUrl");
  if (mpServerUrlInput) {
    // Show the relay in use instead of an empty box when nothing was saved.
    mpServerUrlInput.value = swim3dSettings.multiplayerServerUrl || DEFAULT_MULTIPLAYER_SERVER_URL;
    mpServerUrlInput.addEventListener("change", (event) => {
      setSwim3DSetting("multiplayerServerUrl", event.target.value);
    });
  }

  // Multiplayer Lobby System — every connection goes through connectLobby()
  // in swim3d.js (host, join, invite links and automatic reconnects).
  const mpLobbyStatus = $("mpLobbyStatus");
  const mpHostBtn = $("mpHostBtn");
  const mpJoinBtn = $("mpJoinBtn");
  const mpLeaveBtn = $("mpLeaveBtn");
  const mpLobbyCodeSection = $("mpLobbyCodeSection");
  const mpJoinSection = $("mpJoinSection");
  const mpCopyCodeBtn = $("mpCopyCodeBtn");
  const mpCopyLinkBtn = $("mpCopyLinkBtn");
  const mpInviteLink = $("mpInviteLink");
  const mpJoinCodeInput = $("mpJoinCodeInput");
  const mpJoinConfirmBtn = $("mpJoinConfirmBtn");
  const mpLobbyCodeInput = $("mpLobbyCode");
  let lastLobbyStatus = "Not connected";
  const setStatusText = (text) => {
    lastLobbyStatus = text;
    if (mpLobbyStatus) mpLobbyStatus.textContent = text;
  };
  setStatusText("Not connected");
  setLobbyStatusListener((text) => setStatusText(text));
  const socialPanel = $("mpSocialPanel");
  const playerListEl = $("mpPlayerList");
  const chatLog = $("mpChatLog");
  const chatInput = $("mpChatInput");
  const hostTools = $("mpHostTools");
  const decorLockBtn = $("mpDecorLockBtn");
  const addChatLine = (entry) => {
    if (!chatLog || !entry) return;
    const line = document.createElement("div");
    const who = document.createElement("b"); who.textContent = `${String(entry.name || "Diver").slice(0,20)}: `;
    who.style.color = /^#[0-9a-f]{3,8}$/i.test(entry.color || "") ? entry.color : "#9ecae9";
    const body = document.createElement("span"); body.textContent = String(entry.text || "").slice(0,240);
    line.append(who, body); chatLog.append(line);
    while (chatLog.children.length > 60) chatLog.firstChild.remove();
    chatLog.scrollTop = chatLog.scrollHeight;
  };
  document.addEventListener("aquarium:players", (event) => {
    if (!playerListEl) return;
    const players = event.detail || [];
    if (socialPanel) socialPanel.style.display = players.length ? "block" : "none";
    playerListEl.replaceChildren();
    for (const player of players) {
      const row = document.createElement("div"); row.style.display = "flex"; row.style.alignItems = "center"; row.style.gap = "6px";
      const dot = document.createElement("span"); dot.textContent = "●"; dot.style.color = player.color || "#9ecae9";
      const label = document.createElement("span"); label.textContent = `${player.name || "Diver"}${player.isHost ? " · Host" : ""}`; label.style.flex = "1";
      row.append(dot,label);
      if (swim3d.multiplayerIsHost && !player.isHost) {
        const kick = document.createElement("button"); kick.type = "button"; kick.className = "btn"; kick.textContent = "Remove";
        kick.addEventListener("click", () => sendRoomControl("kick", { target: player.id })); row.append(kick);
      }
      playerListEl.append(row);
    }
    if (hostTools) hostTools.style.display = swim3d.multiplayerIsHost ? "flex" : "none";
  });
  document.addEventListener("aquarium:chat", (event) => addChatLine(event.detail));
  document.addEventListener("aquarium:room-settings", (event) => {
    if (decorLockBtn) decorLockBtn.textContent = event.detail?.decorLocked ? "Unlock shared decorations" : "Lock shared decorations";
  });
  const submitChat = () => { if (sendAquariumChat(chatInput?.value || "")) chatInput.value = ""; };
  $("mpChatSend")?.addEventListener("click", submitChat);
  chatInput?.addEventListener("keydown", (event) => { if (event.key === "Enter") submitChat(); });
  decorLockBtn?.addEventListener("click", () => sendRoomControl("lockDecor", { locked: !swim3d.multiplayerDecorLocked }));

  const ensureMultiplayerEnabled = () => {
    if (!swim3d.settings.multiplayerEnabled) setSwim3DSetting("multiplayerEnabled", true);
    const toggle = $("mpEnabled");
    if (toggle) toggle.checked = true;
  };

  const showLanHelp = (code) => {
    const box = $("mpHostIpDisplay");
    if (!box) return;
    const host = window.location.hostname;
    const isLocal = host === "localhost" || host === "127.0.0.1" ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
    if (!isLocal) { box.style.display = "none"; return; } // public site: the invite link is enough
    getLanIP().then((ip) => {
      const lan = ip && ip !== "127.0.0.1" ? ip : host;
      box.style.display = "block";
      box.textContent = `📱 Same Wi-Fi: open http://${lan}:${window.location.port || 3001}/?room=${code}`;
    }).catch(() => { box.style.display = "none"; });
  };

  const showHostSection = (code) => {
    if (mpLobbyCodeInput) mpLobbyCodeInput.value = code;
    if (mpInviteLink) mpInviteLink.value = buildInviteLink(code);
    if (mpLobbyCodeSection) mpLobbyCodeSection.style.display = "block";
    if (mpJoinSection) mpJoinSection.style.display = "none";
    if (mpLeaveBtn) mpLeaveBtn.style.display = "";
    showLanHelp(code);
  };

  const copyText = async (text, inputEl, doneMessage) => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (_) {
      try {
        inputEl.focus();
        inputEl.select();
        ok = document.execCommand("copy");
      } catch (_) { /* ignore */ }
    }
    const before = lastLobbyStatus;
    setStatusText(ok ? doneMessage : "Couldn't copy — select it and press Ctrl+C");
    setTimeout(() => setStatusText(before), 2000);
  };

  if (mpHostBtn) {
    mpHostBtn.addEventListener("click", () => {
      ensureMultiplayerEnabled();
      const info = getLobbyInfo();
      if (info.wanted && info.role === "host") {
        showHostSection(info.code);
        setStatusText("Already hosting — code: " + info.code);
        return;
      }
      const code = generateLobbyCode();
      showHostSection(code);
      connectLobby(code, { role: "host" });
    });
  }
  if (mpJoinBtn) {
    mpJoinBtn.addEventListener("click", () => {
      if (mpLobbyCodeSection) mpLobbyCodeSection.style.display = "none";
      if (mpJoinSection) mpJoinSection.style.display = "block";
      mpJoinCodeInput?.focus();
    });
  }
  if (mpLeaveBtn) {
    mpLeaveBtn.addEventListener("click", () => {
      disconnectLobby();
      if (mpLobbyCodeSection) mpLobbyCodeSection.style.display = "none";
      if (mpJoinSection) mpJoinSection.style.display = "none";
      mpLeaveBtn.style.display = "none";
    });
  }
  if (mpCopyCodeBtn) {
    mpCopyCodeBtn.addEventListener("click", () => copyText(mpLobbyCodeInput.value, mpLobbyCodeInput, "Code copied!"));
  }
  if (mpCopyLinkBtn) {
    mpCopyLinkBtn.addEventListener("click", () => copyText(mpInviteLink.value, mpInviteLink, "Invite link copied!"));
  }
  const joinFromInput = () => {
    const code = normalizeLobbyCode(mpJoinCodeInput.value);
    if (!code) {
      setStatusText("Enter a lobby code (letters and numbers).");
      return;
    }
    ensureMultiplayerEnabled();
    if (mpLeaveBtn) mpLeaveBtn.style.display = "";
    connectLobby(code, { role: "join" });
  };
  if (mpJoinConfirmBtn) mpJoinConfirmBtn.addEventListener("click", joinFromInput);
  if (mpJoinCodeInput) {
    mpJoinCodeInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); joinFromInput(); }
    });
  }

  // Invite links: https://site/?room=ABC123 joins that lobby and drops the
  // player straight into 3D swim once they've picked a diver name.
  const inviteCode = getRoomFromUrl();
  const joinFromInvite = () => {
    if (!inviteCode) return;
    ensureMultiplayerEnabled();
    if (mpJoinCodeInput) mpJoinCodeInput.value = inviteCode;
    if (mpLeaveBtn) mpLeaveBtn.style.display = "";
    connectLobby(inviteCode, { role: "join" });
    setCameraMode("swim", world);
    refreshCameraUI();
  };
  if (inviteCode) {
    if ($("diverNameOverlay") && !$("diverNameOverlay").hidden) {
      document.addEventListener("aquarium:name-confirmed", joinFromInvite, { once: true });
    } else {
      setTimeout(joinFromInvite, 0);
    }
  }
  const camZoomSlider = $("camZoom");
  if (camZoomSlider) {
    camZoomSlider.addEventListener("input", (event) => {
      zoomTo(Number(event.target.value) / 100);
    });
  }
  $("camReset").addEventListener("click", () => {
    resetCamera(world);
    refreshCameraUI();
  });
  $("cinemaBars").addEventListener("change", (event) => {
    camera.bars = event.target.checked;
  });
  $("focusSelected").addEventListener("click", () => {
    if (!world.selected || !world.fish.includes(world.selected)) {
      showToast("Click a fish first — then focus the camera.");
      return;
    }
    const fish = world.selected;
    selectFish(fish);
    setCameraMode("follow", world);
    camera.tzoom = Math.max(2.2, camera.tzoom);
    showToast(`Following ${fish.name}.`);
  });
  $("swimExit").addEventListener("click", () => {
    setCameraMode("tank", world);
    refreshCameraUI();
    showToast("Back in the tank.");
  });
  on("camera", () => refreshCameraUI());
  refreshCameraUI();
}

function syncSwimUI() {
  const in3D = camera.mode === "swim3d";
  const swimming = camera.mode === "swim" || in3D;
  document.body.classList.toggle("swim", swimming);
  document.body.classList.toggle("swim-first", swimming && camera.swimFirst);
  document.body.classList.toggle("swim3d", in3D);
  const hud = $("swimHud");
  if (hud) hud.hidden = !swimming;
  // Apply joystick visibility setting
  const stick = $("swimStick");
  if (stick) {
    const showJoystick = getSwim3DSettings().showJoystick;
    stick.style.display = showJoystick ? "" : "none";
  }
  const title = $("swimHudTitle");
  if (title) {
    title.textContent = in3D
      ? camera.swimFirst
        ? "3D first-person dive"
        : "3D swim with the fish"
      : camera.swimFirst
        ? "First-person dive"
        : "Swimming with the fish";
  }
  const hint = $("swimHudHint");
  if (hint) {
    hint.innerHTML = in3D
      ? "<kbd>WASD</kbd> / stick · drag to look · Space/Shift rise · F to feed"
      : "<kbd>WASD</kbd> / arrows or hold + drag · scroll to zoom";
  }
  const oxygenEl = $("swimOxygen");
  if (oxygenEl) {
    if (in3D) {
      oxygenEl.style.display = "inline";
      const pct = Math.round((window.swim3d?.oxygen ?? 1) * 100);
      oxygenEl.textContent = `O2: ${pct}%`;
      oxygenEl.style.color = pct < 20 ? "#ff6b6b" : pct < 50 ? "#ffd93d" : "#7ee8fa";
    } else {
      oxygenEl.style.display = "none";
    }
  }
}

function refreshCameraUI() {
  for (const button of cameraButtons) {
    button.classList.toggle("is-active", button.dataset.mode === camera.mode);
  }
  const slider = $("camZoom");
  if (slider) {
    slider.value = String(Math.round(camera.tzoom * 100));
    slider.disabled =
      camera.mode === "tank" || camera.mode === "cinema" || camera.mode === "swim3d";
  }
  const bars = $("cinemaBars");
  if (bars) bars.checked = camera.bars;
  const first = $("swimFirst");
  if (first) first.checked = camera.swimFirst;
  syncSwimUI();
}

// ------------------------------------------------------------------ sound

function syncSoundUI() {
  const state = audioState();
  $("soundToggle").textContent = state.enabled ? "Sound on — click to mute" : "Enable sound";
  $("soundToggle").classList.toggle("is-active", state.enabled);
  $("soundQuick").textContent = state.enabled ? "Sound on" : "Sound off";
  $("soundQuick").setAttribute("aria-pressed", state.enabled ? "true" : "false");
  $("musicOn").checked = state.music;
  $("fxOn").checked = state.effects;
  $("volume").value = String(Math.round(state.volume * 100));
}

function initSound() {
  syncSoundUI();
  $("soundToggle").addEventListener("click", () => {
    toggleAudio();
    syncSoundUI();
    if (audioState().enabled) playChime();
  });
  $("soundQuick").addEventListener("click", () => {
    toggleAudio();
    syncSoundUI();
  });
  $("musicOn").addEventListener("change", (event) => {
    setMusic(event.target.checked);
    if (audioState().enabled) playChime();
  });
  $("fxOn").addEventListener("change", (event) => setEffects(event.target.checked));
  $("volume").addEventListener("input", (event) => setVolume(Number(event.target.value) / 100));
  document.addEventListener("pointerdown", resumeIfEnabled);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) resumeIfEnabled();
  });
}

// ------------------------------------------------------------------ relax

function enterRelax(auto = false) {
  if (relaxState.active) return;
  relaxState.active = true;
  relaxState.enteredAt = performance.now();
  relaxState.entryX = world.pointer.x;
  relaxState.entryY = world.pointer.y;
  world.relax = true;
  document.body.classList.add("relax");
  setCameraMode("cinema", world);
  camera.bars = true;
  const hint = $("relaxHint");
  hint.hidden = false;
  hint.classList.remove("fade");
  setTimeout(() => {
    if (relaxState.active) hint.classList.add("fade");
  }, 5200);
  if (!auto) {
    const root = document.documentElement;
    if (root.requestFullscreen) {
      root.requestFullscreen().catch(() => {});
    }
  }
}

function exitRelax() {
  if (!relaxState.active) return;
  relaxState.active = false;
  world.relax = false;
  document.body.classList.remove("relax");
  $("relaxHint").hidden = true;
  lastInteraction = performance.now();
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
  resetCamera(world);
  refreshCameraUI();
}

function initRelax() {
  try {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(AUTOSAVE_KEY) : null;
    if (saved === "1") autoSaver = true;
  } catch (err) {
    /* ignore */
  }
  $("autoSaver").checked = autoSaver;

  $("relaxBtn").addEventListener("click", () => enterRelax(false));
  $("screensaverBtn").addEventListener("click", () => enterRelax(true));
  $("autoSaver").addEventListener("change", (event) => {
    autoSaver = event.target.checked;
    lastInteraction = performance.now();
    try {
      localStorage.setItem(AUTOSAVE_KEY, autoSaver ? "1" : "0");
    } catch (err) {
      /* ignore */
    }
  });

  $("relaxHint").addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    exitRelax();
  });

  // Click anywhere (or any key) leaves a relaxed view before it reaches the tank.
  document.addEventListener(
    "pointerdown",
    (event) => {
      lastInteraction = performance.now();
      if (!relaxState.active) return;
      event.stopPropagation();
      event.preventDefault();
      exitRelax();
    },
    true
  );

  document.addEventListener("keydown", (event) => {
    lastInteraction = performance.now();
    if (relaxState.active) {
      exitRelax();
      return;
    }
    if (event.key === "Escape" && !$("modal").hidden) {
      /* the creature studio handles its own escape */
    }
  });

  document.addEventListener("pointermove", (event) => {
    lastInteraction = performance.now();
    if (!relaxState.active) return;
    if (performance.now() - relaxState.enteredAt < 900) return;
    if (Math.hypot(event.clientX - relaxState.entryX, event.clientY - relaxState.entryY) > 34) {
      exitRelax();
    }
  });

  setInterval(() => {
    if (
      autoSaver &&
      !relaxState.active &&
      !document.hidden &&
      $("modal").hidden &&
      performance.now() - lastInteraction > 75000
    ) {
      enterRelax(true);
    }
  }, 1500);
}

// ------------------------------------------------------------------ gestures

function initGestures() {
  const canvas = $("tank");
  let gesture = null;

  const localPoint = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  canvas.addEventListener("pointerdown", (event) => {
    const p = localPoint(event);
    setPointer(p.x, p.y, true);
    if (camera.mode === "swim" && !design.placing) {
      const point = screenToWorld(p.x, p.y);
      setSwimTarget(point.x, point.y);
    }
    gesture = {
      startX: p.x,
      startY: p.y,
      lastX: p.x,
      lastY: p.y,
      moved: 0,
      button: event.button,
      startedAt: performance.now(),
    };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (err) {
      /* ignore */
    }
    hideHint();
  });

  canvas.addEventListener("pointermove", (event) => {
    const p = localPoint(event);
    setPointer(p.x, p.y, true);
    if (!gesture) return;
    const dx = p.x - gesture.lastX;
    const dy = p.y - gesture.lastY;
    gesture.lastX = p.x;
    gesture.lastY = p.y;
    gesture.moved += Math.abs(dx) + Math.abs(dy);
    if (gesture.moved < 4) return;
    if (camera.mode === "swim" && !design.placing) {
      const point = screenToWorld(p.x, p.y);
      setSwimTarget(point.x, point.y);
      return;
    }
    if (event.shiftKey || gesture.button === 2) {
      rotateBy(dx * 0.004);
    } else {
      panBy(-dx, -dy, world);
    }
  });

  const end = (event) => {
    if (!gesture) return;
    const p = localPoint(event);
    const moved = gesture.moved;
    const heldFor = performance.now() - gesture.startedAt;
    const wasRightClick = gesture.button === 2;
    gesture = null;
    if (camera.mode === "swim") clearSwimTarget();
    if (moved > 6 || wasRightClick) return;
    // A held steering click should not drop food when it is released.
    if (camera.mode === "swim" && heldFor > 320) return;
    if (design.placing) {
      const point = screenToWorld(p.x, p.y);
      const placedId = placeAt(point.x / world.w);
      if (placedId) {
        const item = DECOR_CATALOG.find((entry) => entry.id === placedId);
        buildOwnedDecor();
        syncDesignUI();
        showToast(`${item ? item.name : "Decor"} placed.`);
      }
      return;
    }
    const fish = pickFish(world, p.x, p.y);
    if (fish) {
      selectFish(fish);
      openFishCard(fish);
      hideHint();
      return;
    }
    const point = screenToWorld(p.x, p.y);
    feedAt(point.x, point.y, 1);
  };

  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", () => {
    gesture = null;
    clearSwimTarget();
  });
  canvas.addEventListener("pointerleave", () => {
    setPointer(0, 0, false);
    gesture = null;
    clearSwimTarget();
  });

  canvas.addEventListener(
    "wheel",
    (event) => {
      if (
        camera.mode === "free" ||
        camera.mode === "fp" ||
        camera.mode === "swim" ||
        camera.mode === "follow"
      ) {
        event.preventDefault();
        zoomBy(-event.deltaY);
        refreshCameraUI();
      }
    },
    { passive: false }
  );

  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
}

// ------------------------------------------------------------------ status

function tickStatus() {
  const pal = world.palette;
  $("clockText").textContent = formatHour(world.hour);
  $("clock").classList.toggle("night", pal.light < 0.35);
  $("status").textContent = `${fishCount()} swimmers · ${restingCount()} resting · ${
    world.creatures.length
  } custom`;
  if (world.auto) lightMode = "auto";
  syncLightButtons();
  syncCollection();
  syncResidents();
  syncDesignUI();
  renderFishCard();
  if (!cardFish || !world.fish.includes(cardFish)) {
    if (cardFish && $("fishCard").hidden === false) closeFishCard();
  }
}

// ------------------------------------------------------------------ hint

function hideHint() {
  $("hint").classList.add("gone");
  clearTimeout(hintTimer);
}

// ------------------------------------------------------------------ init

export function initUI() {
  // Show the diver-name prompt on each page load, prefilled with the saved name.
  // This makes the identity step visible again while keeping repeat entry quick.
  const nameOverlay = $('diverNameOverlay');
  const nameForm = $('diverNameForm');
  const nameInput = $('diverNameInput');
  const savedDiverName = (localStorage.getItem('aquariumDiverName') || '').trim();
  if (nameOverlay && nameForm && nameInput) {
    nameOverlay.hidden = false;
    nameInput.value = savedDiverName;
    requestAnimationFrame(() => nameInput.focus());
    nameForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const chosen = nameInput.value.trim().replace(/[<>]/g, '').slice(0, 20);
      if (!chosen) { nameInput.focus(); return; }
      localStorage.setItem('aquariumDiverName', chosen);
      nameOverlay.hidden = true;
      if (swim3d.multiplayerSocket?.readyState === WebSocket.OPEN) sendMultiplayerUpdate();
      document.dispatchEvent(new CustomEvent("aquarium:name-confirmed"));
    });
  }
  buildSpeciesList();
  buildSandSwatches();
  buildPlantThemes();
  buildLightModes();
  buildCreatureList();
  buildPopGrid();
  buildCollectionCards();
  buildResidents();
  buildShop();
  buildOwnedDecor();
  buildFinishControls();
  buildCameraControls();
  initFishCard();
  initSound();
  initRelax();
  initGestures();
  tickStatus();

  const panel = $("panel");
  $("openPanel").addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) syncCollection();
  });
  $("closePanel").addEventListener("click", () => {
    panel.hidden = true;
  });

  for (const tab of document.querySelectorAll(".tab[data-tab]")) {
    tab.addEventListener("click", () => {
      for (const other of document.querySelectorAll(".tab[data-tab]")) {
        other.classList.toggle("is-active", other === tab);
      }
      for (const pane of document.querySelectorAll(".pane")) {
        pane.classList.toggle("is-active", pane.dataset.pane === tab.dataset.tab);
      }
      if (tab.dataset.tab === "collection") {
        syncCollection();
        buildResidents();
      }
      if (tab.dataset.tab === "design") {
        buildOwnedDecor();
        syncDesignUI();
      }
      if (tab.dataset.tab === "camera") refreshCameraUI();
    });
  }

  $("feed").addEventListener("click", () => {
    feedRain(9);
    hideHint();
  });

  $("plantDensity").addEventListener("input", (event) => {
    world.plantDensity = Number(event.target.value);
    buildScenery(world);
  });

  $("bubblesOn").addEventListener("change", (event) => {
    world.bubblesOn = event.target.checked;
  });

  $("raysOn").addEventListener("change", (event) => {
    world.raysOn = event.target.checked;
  });

  $("daySpeed").addEventListener("input", (event) => {
    world.daySeconds = Number(event.target.value);
    const mins = (world.daySeconds / 60).toFixed(1);
    $("lightNote").textContent = `The tank runs a slow sunrise-to-sunset cycle — ${mins} minutes per full day. Lights dim, plants darken and bioluminescence creeps in after dusk.`;
  });

  $("resetTank").addEventListener("click", () => {
    resetTank();
    refreshSpecies();
    syncDecorControls();
    syncCollection();
    buildResidents();
    lightMode = "auto";
    syncLightButtons();
    closeFishCard();
    resetCamera(world);
    refreshCameraUI();
    showToast("Fresh water, fresh start.");
  });

  hintTimer = setTimeout(hideHint, 16000);

  setInterval(tickStatus, 350);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && design.placing) {
      cancelPlacing();
      buildOwnedDecor();
      syncDesignUI();
      showToast("Placement cancelled.");
      return;
    }
    if (
      event.key === "Escape" &&
      (camera.mode === "swim" || camera.mode === "swim3d") &&
      $("modal").hidden
    ) {
      setCameraMode("tank", world);
      refreshCameraUI();
      showToast("Back in the tank.");
    }
  });

  on("toast", (event) => showToast(event.detail));
  on("creatures", () => buildCreatureList());
  on("design", (event) => { syncDesignUI(); if (event?.detail?.type !== "sync" && getLobbyInfo().connected) sendSharedDecor(); });
  on("roster", () => {
    buildResidents();
    refreshSpecies();
  });
  on("collection", () => syncCollection());


  on("selection", () => {

    syncResidents();
    if (!world.selected) closeFishCard();
  });

  on("speciesUnlocked", (event) => {
    const { id, name } = event.detail;
    addSpecies(id, 1);
    refreshSpecies();
    syncCollection();
    buildResidents();
    showToast(`${name} unlocked — a new fish joins the tank.`);
    playChime();
  });

  on("variantUnlocked", (event) => {
    const { speciesName, name } = event.detail;
    syncCollection();
    showToast(`“${name}” colour discovered for ${speciesName}.`);
    playChime();
  });
}
