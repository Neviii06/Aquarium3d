// Decor: substrate palette, swaying plants, rocks, sand grain and marine snow.

export const SAND_THEMES = [
  {
    id: "dune",
    name: "Pale sand",
    top: "#e6d7ba",
    mid: "#c3ae8a",
    deep: "#7d6a4d",
    speck: "#a58f6d",
    rock: "#5a6470",
  },
  {
    id: "gravel",
    name: "Black gravel",
    top: "#4b525c",
    mid: "#2c323a",
    deep: "#141920",
    speck: "#5f6874",
    rock: "#3b424c",
  },
  {
    id: "coral",
    name: "Coral rubble",
    top: "#f0cbb1",
    mid: "#d9a085",
    deep: "#96614f",
    speck: "#b8816a",
    rock: "#7a6259",
  },
  {
    id: "emerald",
    name: "Emerald grit",
    top: "#84bea0",
    mid: "#4e8b73",
    deep: "#28564a",
    speck: "#a2d6bb",
    rock: "#456c63",
  },
];

export const PLANT_THEMES = [
  { id: "kelp", name: "Kelp", colors: ["#1c7a4c", "#2b9c5f", "#14513a", "#46b072"] },
  { id: "lagoon", name: "Lagoon", colors: ["#1a7c88", "#28a8a1", "#115862", "#55c6b3"] },
  { id: "ember", name: "Ember", colors: ["#a43f2d", "#c96c3a", "#79292a", "#da8a48"] },
];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function makePlant(x, y, height, theme, scale) {
  const blades = [];
  const n = 5 + Math.floor(Math.random() * 5);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1) - 0.5;
    blades.push({
      dx: t * 18 * scale + (Math.random() - 0.5) * 6 * scale,
      h: height * (0.6 + Math.random() * 0.55) * (1 - Math.abs(t) * 0.3),
      w: (2.4 + Math.random() * 3.4) * scale,
      phase: Math.random() * Math.PI * 2,
      speed: 0.45 + Math.random() * 0.8,
      bend: (Math.random() - 0.5) * 1.1,
      color: theme.colors[Math.floor(Math.random() * theme.colors.length)],
      alpha: 0.6 + Math.random() * 0.34,
    });
  }
  return { x, y, blades };
}

export function makePlants(world) {
  const density = world.plantDensity;
  if (density <= 0) return [];
  const theme = PLANT_THEMES[world.plantTheme] || PLANT_THEMES[0];
  const count = Math.round([6, 14, 23][density] * clamp(world.w / 1280, 0.7, 1.6));
  const plants = [];
  const span = world.w / count;
  for (let i = 0; i < count; i++) {
    const x = (i + 0.15 + Math.random() * 0.7) * span;
    const y = world.sand(x) + 3 * world.scale;
    const height = (52 + Math.random() * 130) * world.scale * (density > 1 ? 1.1 : 1);
    plants.push(makePlant(x, y, height, theme, world.scale));
  }
  return plants;
}

export function makeFrontPlants(world) {
  if (world.plantDensity <= 0) return [];
  const theme = PLANT_THEMES[world.plantTheme] || PLANT_THEMES[0];
  const n = 2 + Math.round(world.plantDensity);
  const list = [];
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * (world.w / n) + (Math.random() - 0.5) * world.w * 0.16;
    const height = (150 + Math.random() * 160) * world.scale;
    list.push(makePlant(x, world.h + 8 * world.scale, height, theme, world.scale * 1.5));
  }
  return list;
}

export function makeRocks(world) {
  const theme = SAND_THEMES[world.sandTheme] || SAND_THEMES[0];
  const rocks = [];
  const count = 3 + Math.floor(Math.random() * 3);
  for (let i = 0; i < count; i++) {
    const x = ((i + 0.4 + Math.random() * 0.5) / count) * world.w;
    const rx = (18 + Math.random() * 44) * world.scale;
    const ry = rx * (0.45 + Math.random() * 0.3);
    rocks.push({
      x,
      y: world.sand(x) + ry * 0.35,
      rx,
      ry,
      tilt: (Math.random() - 0.5) * 0.5,
      tone: theme.rock,
      light: Math.random(),
    });
  }
  return rocks;
}

export function makeSpeckles(world) {
  const theme = SAND_THEMES[world.sandTheme] || SAND_THEMES[0];
  const speckles = [];
  const count = Math.round(190 * clamp(world.w / 1280, 0.6, 2));
  for (let i = 0; i < count; i++) {
    const x = Math.random() * world.w;
    const surface = world.sand(x);
    const depth = Math.random();
    speckles.push({
      x,
      y: surface + depth * (world.h - surface) * 0.92 + 2,
      r: (0.6 + Math.random() * 1.7) * world.scale,
      a: 0.08 + Math.random() * 0.26,
      color: Math.random() > 0.7 ? theme.speck : "#ffffff",
    });
  }
  return speckles;
}

export function makeMotes(world) {
  const motes = [];
  const count = Math.round(80 * clamp(world.w / 1280, 0.6, 1.8));
  for (let i = 0; i < count; i++) {
    motes.push({
      x: Math.random() * world.w,
      y: world.surface + Math.random() * (world.h - world.surface),
      r: (0.5 + Math.random() * 1.6) * world.scale,
      a: 0.06 + Math.random() * 0.24,
      speed: (3 + Math.random() * 12) * world.scale,
      drift: (2 + Math.random() * 8) * world.scale,
      phase: Math.random() * Math.PI * 2,
    });
  }
  return motes;
}

export function buildScenery(world) {
  world.plants = makePlants(world);
  world.frontPlants = makeFrontPlants(world);
  world.rocks = makeRocks(world);
  world.speckles = makeSpeckles(world);
  world.motes = makeMotes(world);
}
