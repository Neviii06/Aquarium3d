// The aquarium world: fish roster, food, bubbles, lighting clock, decor state,
// collection stats and the current pointer / selection.

import { SPECIES, SPECIES_ORDER, DEFAULT_COUNTS, MAX_PER_SPECIES, pickFishName } from "./species.js";
import { Fish } from "./fish.js";
import { buildScenery } from "./scenery.js";
import { paletteAt, approachHour } from "./lighting.js";
import {
  collection,
  loadCollection,
  saveCollection,
  saveCollectionSoon,
  recordMeal as recordMealStat,
  recordFeed,
  addWatchTime,
  activeVariant,
  speciesUnlocked,
} from "./collection.js";
import { emit } from "./events.js";
import { playBubble, playFeed } from "./audio.js";
import { loadDesign, earnPearl } from "./design.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (a, b) => a + Math.random() * (b - a);

export const world = {
  w: 0,
  h: 0,
  scale: 1,
  t: 0,
  surface: 30,
  bottom: 800,
  aeratorX: 0.85,
  aeratorY: 800,
  fish: [],
  food: [],
  bubbles: [],
  ripples: [],
  crumbs: [],
  specks: [],
  motes: [],
  plants: [],
  frontPlants: [],
  rocks: [],
  speckles: [],
  counts: { ...DEFAULT_COUNTS },
  creatures: [],
  sandTheme: 0,
  plantTheme: 0,
  plantDensity: 1,
  bubblesOn: true,
  raysOn: true,
  hour: 9,
  targetHour: null,
  auto: true,
  daySeconds: 210,
  palette: paletteAt(9),
  bubbleTimer: 0,
  sand: () => 0,
  pointer: { x: 0, y: 0, active: false },
  pointerWorld: null,
  selected: null,
  relax: false,
};

world.crumbs = [];

// ---------------------------------------------------------------- geometry

function recomputeGeometry() {
  const { w, h } = world;
  world.scale = clamp(Math.min(w / 1280, h / 820), 0.66, 1.6);
  world.surface = Math.max(24, h * 0.07);
  world.bottom = h;
  world.sand = (x) => {
    const base = h - 46 * world.scale;
    return (
      base -
      Math.sin(x * 0.0052 + 0.5) * 13 * world.scale -
      Math.sin(x * 0.0163 + 1.9) * 5.5 * world.scale
    );
  };
  world.aeratorY = world.sand(w * world.aeratorX) + 2;
}

export function initWorld(width, height) {
  loadCollection();
  loadDesign();
  world.w = Math.max(320, width);
  world.h = Math.max(320, height);
  recomputeGeometry();
  buildScenery(world);
  syncSpecies();
  for (const entry of world.creatures) syncCreature(entry);
}

export function resizeWorld(width, height) {
  if (!world.w) return;
  world.w = Math.max(320, width);
  world.h = Math.max(320, height);
  recomputeGeometry();
  buildScenery(world);
  world.bubbles.length = 0;
  for (const f of world.fish) {
    f.x = clamp(f.x, 20, world.w - 20);
    f.y = clamp(f.y, world.surface + 30, world.sand(f.x) - 12);
  }
}

// ---------------------------------------------------------------- pointer

export function setPointer(x, y, active = true) {
  world.pointer.x = x;
  world.pointer.y = y;
  world.pointer.active = active;
  if (!active) world.pointerWorld = null;
}

export function selectFish(fish) {
  world.selected = fish || null;
  emit("selection", { fish: world.selected });
}

// ---------------------------------------------------------------- fish roster

function syncSpecies() {
  for (const id of SPECIES_ORDER) {
    const unlocked = speciesUnlocked(id);
    if (!unlocked) {
      world.counts[id] = 0;
      const lockedFish = world.fish.filter((f) => f.defId === id);
      for (const f of lockedFish) removeFish(f);
      continue;
    }
    const target = clamp(world.counts[id] || 0, 0, MAX_PER_SPECIES);
    world.counts[id] = target;
    const list = world.fish.filter((f) => f.defId === id);
    let extra = list.length - target;
    if (extra > 0) {
      for (let i = list.length - 1; i >= 0 && extra > 0; i--, extra--) {
        removeFish(list[i]);
      }
    }
    while (list.length < target) {
      const used = new Set(list.map((f) => f.name));
      const fish = new Fish(
        {
          def: SPECIES[id],
          variant: activeVariant(id),
          name: pickFishName(SPECIES[id], used),
        },
        world
      );
      world.fish.push(fish);
      list.push(fish);
    }
  }
  emit("roster");
}

function removeFish(fish) {
  const i = world.fish.indexOf(fish);
  if (i >= 0) world.fish.splice(i, 1);
  if (world.selected === fish) selectFish(null);
}

export function setSpeciesCount(id, n) {
  world.counts[id] = clamp(Math.round(n), 0, MAX_PER_SPECIES);
  syncSpecies();
}

export function addSpecies(id, delta) {
  if (!speciesUnlocked(id)) return;
  setSpeciesCount(id, (world.counts[id] || 0) + delta);
}

/** Swap the colour variant for every fish of a species. */
export function setVariant(id, variantId) {
  for (const f of world.fish) {
    if (f.defId !== id) continue;
    f.palette = (SPECIES[id].variants || []).find((v) => v.id === variantId)
      ? { ...SPECIES[id].palette, ...((SPECIES[id].variants.find((v) => v.id === variantId) || {}).palette || {}) }
      : { ...SPECIES[id].palette };
    f.variantId = variantId;
  }
  emit("roster");
}

// ---------------------------------------------------------------- user creatures

function syncCreature(entry) {
  const list = world.fish.filter((f) => f.customId === entry.id);
  let extra = list.length - entry.count;
  while (extra > 0) {
    removeFish(list.pop());
    extra--;
  }
  while (list.length < entry.count) {
    const fish = new Fish({ custom: entry, customId: entry.id }, world);
    world.fish.push(fish);
    list.push(fish);
  }
}

export function addCreature(spec) {
  const entry = { ...spec, count: spec.count || 1 };
  world.creatures.push(entry);
  syncCreature(entry);
  emit("roster");
  return entry;
}

export function setCreatureCount(id, n) {
  const entry = world.creatures.find((c) => c.id === id);
  if (!entry) return;
  entry.count = clamp(Math.round(n), 0, 8);
  syncCreature(entry);
  emit("roster");
}

export function removeCreature(id) {
  world.creatures = world.creatures.filter((c) => c.id !== id);
  const doomed = world.fish.filter((f) => f.customId === id);
  for (const f of doomed) removeFish(f);
  emit("roster");
}

// ---------------------------------------------------------------- food & effects

function makePellet(x, y) {
  return {
    x,
    y,
    r: rand(1.8, 3.1) * world.scale,
    age: 0,
    swayPhase: rand(0, Math.PI * 2),
    settled: false,
    settleAge: 0,
    dead: false,
    tone: Math.random(),
  };
}

export function startle(x, y, radius = 170) {
  for (const f of world.fish) f.startle(x, y, radius);
}

export function feedAt(x, y, count = 1, quiet = false) {
  const s = world.scale;
  for (let i = 0; i < count; i++) {
    const px = clamp(x + rand(-18, 18) * s, 14, world.w - 14);
    const py = clamp(y + rand(-10, 10) * s, world.surface + 8, world.sand(px) - 24);
    world.food.push(makePellet(px, py));
  }
  world.ripples.push({ x, y, r: 4, life: 1, kind: "water", max: 120 * s });
  recordFeed();
  playFeed();
  if (!quiet) startle(x, y, 120 * s);
}

export function feedRain(count = 9) {
  for (let i = 0; i < count; i++) {
    const x = rand(world.w * 0.12, world.w * 0.88);
    const y = world.surface + rand(16, 46) * world.scale;
    world.food.push(makePellet(x, y));
    world.ripples.push({
      x,
      y: world.surface + 2,
      r: 3,
      life: 0.8,
      kind: "surface",
      max: 70 * world.scale,
    });
  }
  recordFeed();
  playFeed();
}

export function addCrumbs(x, y, n = 4) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2);
    const sp = rand(14, 46) * world.scale;
    world.crumbs.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      r: rand(0.7, 1.7) * world.scale,
      life: 1,
    });
  }
}

function spawnBubble() {
  const s = world.scale;
  const fromPlant = Math.random() < 0.35 && world.plants.length;
  let x;
  if (fromPlant) {
    const p = world.plants[Math.floor(Math.random() * world.plants.length)];
    x = p.x + rand(-10, 10) * s;
  } else {
    x = world.w * world.aeratorX + rand(-11, 11) * s;
  }
  const y = world.sand(x) - 2 * s;
  world.bubbles.push({
    x,
    y,
    r: rand(1.2, 3.4) * s,
    vy: rand(24, 62) * s,
    phase: rand(0, Math.PI * 2),
    wobble: rand(1.2, 2.8),
    age: 0,
  });
  if (Math.random() < 0.22) playBubble(0.4);
}

// ---------------------------------------------------------------- collection

function recordMeal(fish) {
  recordMealStat(fish && fish.defId ? fish.defId : null);
  earnPearl();
}

world.recordMeal = recordMeal;

export function restingCount() {
  return world.fish.filter((f) => f.state === "rest").length;
}

// ---------------------------------------------------------------- update

let saveClock = 0;

export function updateWorld(dt) {
  world.t += dt;

  if (world.auto) {
    world.hour = (world.hour + (dt / world.daySeconds) * 24) % 24;
  } else if (world.targetHour !== null) {
    world.hour = approachHour(world.hour, world.targetHour, dt, 2.6);
    const diff = ((world.targetHour - world.hour + 36) % 24) - 12;
    if (Math.abs(diff) < 0.02) world.hour = world.targetHour;
  }
  world.palette = paletteAt(world.hour);

  addWatchTime(dt);
  saveClock += dt;
  if (saveClock > 12) {
    saveClock = 0;
    saveCollection();
  }

  for (const f of world.fish) f.update(dt, world);

  // food
  for (const p of world.food) {
    p.age += dt;
    if (p.dead) continue;
    if (!p.settled) {
      p.y += 19 * world.scale * dt;
      p.x += Math.sin(p.age * 1.7 + p.swayPhase) * 10 * world.scale * dt;
      const floor = world.sand(p.x) - p.r;
      if (p.y >= floor) {
        p.y = floor;
        p.settled = true;
      }
    } else {
      p.settleAge += dt;
      if (p.settleAge > 22) p.dead = true;
    }
    if (p.age > 80) p.dead = true;
  }
  if (world.food.some((p) => p.dead)) {
    world.food = world.food.filter((p) => !p.dead);
  }

  // bubbles
  if (world.bubblesOn) {
    world.bubbleTimer -= dt;
    if (world.bubbleTimer <= 0) {
      world.bubbleTimer = rand(0.12, 0.3);
      spawnBubble();
    }
  }
  for (const b of world.bubbles) {
    b.age += dt;
    b.y -= b.vy * dt;
    b.x += Math.sin(b.age * b.wobble + b.phase) * 16 * dt;
    b.r += dt * 0.45 * world.scale;
    if (b.y < world.surface + 6) {
      b.dead = true;
      world.ripples.push({
        x: b.x,
        y: world.surface + 2,
        r: 2,
        life: 0.7,
        kind: "surface",
        max: 34 * world.scale,
      });
    }
  }
  if (world.bubbles.some((b) => b.dead)) {
    world.bubbles = world.bubbles.filter((b) => !b.dead);
  }

  // ripples
  for (const r of world.ripples) {
    r.life -= dt * (r.kind === "surface" ? 1.4 : 1.1);
    r.r += (r.kind === "surface" ? 46 : 150) * world.scale * dt;
  }
  if (world.ripples.some((r) => r.life <= 0)) {
    world.ripples = world.ripples.filter((r) => r.life > 0);
  }

  // crumbs from feeding bites
  for (const c of world.crumbs) {
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.vy += 18 * world.scale * dt;
    c.vx *= 1 - dt * 1.6;
    c.life -= dt * 1.5;
  }
  if (world.crumbs.some((c) => c.life <= 0)) {
    world.crumbs = world.crumbs.filter((c) => c.life > 0);
  }

  // marine snow
  for (const m of world.motes) {
    m.y -= m.speed * dt;
    m.x += Math.sin(world.t * 0.35 + m.phase) * m.drift * dt;
    if (m.y < world.surface + 10) {
      m.y = world.h * 0.92;
      m.x = Math.random() * world.w;
    }
  }
}

// ---------------------------------------------------------------- reset

export function resetTank() {
  world.counts = {};
  for (const id of SPECIES_ORDER) {
    world.counts[id] = speciesUnlocked(id) ? DEFAULT_COUNTS[id] : 0;
  }
  world.fish = world.fish.filter((f) => f.isCustom);
  syncSpecies();
  world.sandTheme = 0;
  world.plantTheme = 0;
  world.plantDensity = 1;
  world.bubblesOn = true;
  world.raysOn = true;
  world.food.length = 0;
  world.bubbles.length = 0;
  world.ripples.length = 0;
  world.crumbs.length = 0;
  world.auto = true;
  world.targetHour = null;
  world.hour = 9;
  selectFish(null);
  for (const c of world.creatures) syncCreature(c);
  buildScenery(world);
  saveCollectionSoon();
}

world.addCrumbs = addCrumbs;

export function fishCount() {
  return world.fish.length;
}

export { MAX_PER_SPECIES, collection };
