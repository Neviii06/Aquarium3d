// Species definitions: look, temperament, rarity, field notes and colour
// variants. Rendering is parametric, so every fish shares one drawing routine
// and differs through palette + shape + pattern.

export const RARITY = {
  common: { label: "Common", tone: "#9fe8c8" },
  uncommon: { label: "Uncommon", tone: "#8fd6ff" },
  rare: { label: "Rare", tone: "#c9a8ff" },
  legendary: { label: "Legendary", tone: "#ffd479" },
};

const classic = (name) => ({ id: "base", name, meals: 0 });

export const SPECIES = {
  neon: {
    id: "neon",
    name: "Neon Tetra",
    note: "schooling · darting",
    size: 11,
    speed: 50,
    school: true,
    rarity: "common",
    blurb:
      "A thumb-sized spark of blue and red that never quite settles. Happiest in a crowd, where the school turns as one.",
    behaviour: "Schools tightly, darts for cover, picks at food in the mid-water column.",
    care: "Soft, slightly acidic water · 24–26 °C · dim, planted light",
    traits: { curiosity: 0.55, bold: 0.31, social: 0.95, energy: 0.82 },
    rest: [22, 6],
    names: ["Nova", "Pixel", "Glint", "Tinsel", "Zip", "Bolt"],
    unlock: null,
    palette: {
      back: "#0a6fa8",
      body: "#54e6ff",
      belly: "#eafcff",
      fin: "#b6f4ff",
      accent: "#ff4f9a",
      eye: "#06121c",
    },
    shape: {
      height: 0.5,
      tail: 0.85,
      tailSpread: 0.3,
      tailType: "fork",
      dorsal: 0.3,
      finScale: 0.8,
      pattern: "neon",
    },
    variants: [
      classic("Classic neon"),
      {
        id: "emerald",
        name: "Green neon",
        meals: 3,
        palette: {
          back: "#0b6b3f",
          body: "#63f5a0",
          belly: "#e9fff2",
          fin: "#b7ffd2",
          accent: "#ff5a7a",
          eye: "#05140c",
        },
      },
      {
        id: "golden",
        name: "Golden",
        meals: 8,
        palette: {
          back: "#a4641a",
          body: "#ffd166",
          belly: "#fff6d8",
          fin: "#ffe3a0",
          accent: "#ff7b3d",
          eye: "#1a1206",
        },
      },
    ],
  },

  guppy: {
    id: "guppy",
    name: "Guppy",
    note: "lively · fan tail",
    size: 12,
    speed: 44,
    school: true,
    rarity: "common",
    blurb:
      "A restless little show-off with a tail like a silk fan. Curious about everything, especially whatever you are doing.",
    behaviour: "Loose shoals, follows movement, hovers near the glass to watch you.",
    care: "Hardy and forgiving · 22–28 °C · gentle flow",
    traits: { curiosity: 0.74, bold: 0.52, social: 0.8, energy: 0.86 },
    rest: [21.5, 6.5],
    names: ["Bubble", "Fizz", "Opal", "Mango", "Pip", "Sorbet"],
    unlock: null,
    palette: {
      back: "#4b2a83",
      body: "#c56cf0",
      belly: "#ffe4fb",
      fin: "#ffb8e6",
      accent: "#ffd166",
      eye: "#08131f",
    },
    shape: {
      height: 0.58,
      tail: 1.05,
      tailSpread: 0.5,
      tailType: "fan",
      dorsal: 0.45,
      finScale: 0.9,
      pattern: "guppy",
    },
    variants: [
      classic("Violet fan"),
      {
        id: "sunset",
        name: "Sunset",
        meals: 3,
        palette: {
          back: "#7a2a3a",
          body: "#ff8f7a",
          belly: "#ffe6d8",
          fin: "#ffbf9c",
          accent: "#ffd166",
          eye: "#1a0d0a",
        },
      },
      {
        id: "bluegrass",
        name: "Bluegrass",
        meals: 8,
        palette: {
          back: "#173a6b",
          body: "#5aa9ff",
          belly: "#e4f4ff",
          fin: "#9ecbff",
          accent: "#ffe27a",
          eye: "#071018",
        },
      },
    ],
  },

  clown: {
    id: "clown",
    name: "Clownfish",
    note: "curious · banded",
    size: 16,
    speed: 42,
    school: false,
    rarity: "uncommon",
    blurb:
      "Bold, nosy and convinced the whole tank belongs to it. Inspects every new thing, then darts away as if startled by its own courage.",
    behaviour: "Patrols a home patch, investigates the cursor, short playful chases.",
    care: "Reef-style tank · 24–27 °C · steady current",
    traits: { curiosity: 0.9, bold: 0.84, social: 0.5, energy: 0.76 },
    rest: [20, 6],
    names: ["Coral", "Pebble", "Sunny", "Tango", "Biscuit", "Nemo"],
    unlock: null,
    palette: {
      back: "#b8470b",
      body: "#ff8a3d",
      belly: "#ffd9b0",
      fin: "#ffb27a",
      accent: "#fff8f0",
      eye: "#0b1015",
    },
    shape: {
      height: 0.72,
      tail: 0.78,
      tailSpread: 0.4,
      tailType: "fan",
      dorsal: 0.42,
      finScale: 1,
      pattern: "bands",
    },
    variants: [
      classic("Classic"),
      {
        id: "midnight",
        name: "Midnight",
        meals: 4,
        palette: {
          back: "#0d1116",
          body: "#333a43",
          belly: "#7f8996",
          fin: "#454e58",
          accent: "#f2f8ff",
          eye: "#ffffff",
        },
      },
      {
        id: "snowflake",
        name: "Snowflake",
        meals: 9,
        palette: {
          back: "#b9cdda",
          body: "#f4fbff",
          belly: "#ffffff",
          fin: "#dceaf5",
          accent: "#ff8a3d",
          eye: "#101820",
        },
      },
    ],
  },

  angel: {
    id: "angel",
    name: "Angelfish",
    note: "slow · tall fins",
    size: 18,
    speed: 32,
    school: false,
    rarity: "rare",
    blurb:
      "Tall, silver and unhurried. Drifts through the tank like it is posing for a portrait, then slips behind the plants when it wants quiet.",
    behaviour: "Glides in slow arcs, rests among tall plants, avoids commotion.",
    care: "Calm, tall tank · 24–28 °C · shade and cover",
    traits: { curiosity: 0.46, bold: 0.36, social: 0.34, energy: 0.4 },
    rest: [21, 7],
    names: ["Aria", "Halo", "Marble", "Sable", "Vesper", "Iris"],
    unlock: null,
    palette: {
      back: "#253244",
      body: "#cfd8e6",
      belly: "#f6faff",
      fin: "#c1d3e4",
      accent: "#1e2a3a",
      eye: "#0a1119",
    },
    shape: {
      height: 1.05,
      tail: 0.9,
      tailSpread: 0.5,
      tailType: "fork",
      dorsal: 1.05,
      finScale: 1.5,
      pattern: "stripes",
    },
    variants: [
      classic("Silver"),
      {
        id: "koi",
        name: "Koi angel",
        meals: 5,
        palette: {
          back: "#ff9a63",
          body: "#fff1e3",
          belly: "#ffffff",
          fin: "#ffd5be",
          accent: "#33231b",
          eye: "#20130c",
        },
      },
      {
        id: "platinum",
        name: "Platinum",
        meals: 10,
        palette: {
          back: "#cfdbe8",
          body: "#f6fbff",
          belly: "#ffffff",
          fin: "#e2eef8",
          accent: "#7c90a6",
          eye: "#0c1118",
        },
      },
    ],
  },

  goldfish: {
    id: "goldfish",
    name: "Goldfish",
    note: "calm · round body",
    size: 21,
    speed: 30,
    school: false,
    rarity: "common",
    blurb:
      "A slow, round optimist. Grazes the substrate, investigates plants at its own pace, and never seems to be in a hurry.",
    behaviour: "Gentle grazing, slow exploring, long rests near the sand.",
    care: "Cool water · 18–24 °C · roomy tank, low flow",
    traits: { curiosity: 0.6, bold: 0.58, social: 0.5, energy: 0.44 },
    rest: [22.5, 5.5],
    names: ["Mochi", "Bao", "Pumpkin", "Goldie", "Dumpling", "Sunny"],
    unlock: null,
    palette: {
      back: "#c94d05",
      body: "#ff9d2e",
      belly: "#ffe0a8",
      fin: "#ffbb6f",
      accent: "#ffcf7a",
      eye: "#160f08",
    },
    shape: {
      height: 0.78,
      tail: 1,
      tailSpread: 0.55,
      tailType: "fan",
      dorsal: 0.5,
      finScale: 1.1,
      pattern: "gold",
    },
    variants: [
      classic("Orange"),
      {
        id: "calico",
        name: "Calico",
        meals: 4,
        palette: {
          back: "#ff8a3d",
          body: "#fff2e4",
          belly: "#fffaf4",
          fin: "#ffe0c4",
          accent: "#2a1b12",
          eye: "#160f08",
        },
      },
      {
        id: "pearl",
        name: "Pearlscale",
        meals: 9,
        palette: {
          back: "#d4b08a",
          body: "#f7e7d2",
          belly: "#fffdf8",
          fin: "#ffe9cf",
          accent: "#a8865f",
          eye: "#24180d",
        },
      },
    ],
  },

  puffer: {
    id: "puffer",
    name: "Pufferfish",
    note: "hovering · spotted",
    size: 19,
    speed: 27,
    school: false,
    rarity: "rare",
    blurb:
      "A hovering little balloon with helicopter fins. Takes a long siesta at midday, then spends the afternoon prodding rocks and plants.",
    behaviour: "Hovers in place, naps around noon, inspects decor at close range.",
    care: "Planted tank · 24–27 °C · gentle current and hiding spots",
    traits: { curiosity: 0.76, bold: 0.5, social: 0.3, energy: 0.36 },
    rest: [12, 14],
    names: ["Puff", "Bean", "Spike", "Blimp", "Tofu", "Pebble"],
    unlock: { meals: 8, label: "Eat 8 meals in the tank" },
    palette: {
      back: "#6b5c1f",
      body: "#d8cf72",
      belly: "#f6f1c4",
      fin: "#c9c06a",
      accent: "#57501c",
      eye: "#101308",
    },
    shape: {
      height: 0.92,
      tail: 0.58,
      tailSpread: 0.32,
      tailType: "round",
      dorsal: 0.2,
      finScale: 0.6,
      pattern: "spots",
    },
    variants: [
      classic("Olive"),
      {
        id: "golden",
        name: "Golden",
        meals: 8,
        palette: {
          back: "#9a7a10",
          body: "#ffe27a",
          belly: "#fffbd9",
          fin: "#ffe9a8",
          accent: "#6b5c1f",
          eye: "#1a1408",
        },
      },
      {
        id: "midnight",
        name: "Midnight",
        meals: 14,
        palette: {
          back: "#1c2a38",
          body: "#5d7f96",
          belly: "#c8dae6",
          fin: "#7fa2b8",
          accent: "#0e1620",
          eye: "#e8f6ff",
        },
      },
    ],
  },

  betta: {
    id: "betta",
    name: "Betta",
    note: "flowing · territorial",
    size: 18,
    speed: 34,
    school: false,
    rarity: "legendary",
    blurb:
      "A living ribbon of colour. Territorial with its own reflection, patient as a heron, and spectacular when it flares.",
    behaviour: "Holds a territory, flares at the glass, rests under floating cover.",
    care: "Warm, still water · 25–28 °C · gentle filtration",
    traits: { curiosity: 0.5, bold: 0.94, social: 0.16, energy: 0.6 },
    rest: [20, 5],
    names: ["Kai", "Ryu", "Ember", "Jade", "Silk", "Vega"],
    unlock: { meals: 20, label: "Eat 20 meals in the tank" },
    palette: {
      back: "#3b0d52",
      body: "#8b3ddb",
      belly: "#dcaeff",
      fin: "#ff5fa2",
      accent: "#66e0ff",
      eye: "#0d0818",
    },
    shape: {
      height: 0.64,
      tail: 1.45,
      tailSpread: 0.8,
      tailType: "flow",
      dorsal: 0.85,
      finScale: 1.25,
      pattern: "finish",
    },
    variants: [
      classic("Violet"),
      {
        id: "royal",
        name: "Royal blue",
        meals: 10,
        palette: {
          back: "#102a6b",
          body: "#3a7bff",
          belly: "#bcd8ff",
          fin: "#5fa2ff",
          accent: "#8ff0ff",
          eye: "#08122a",
        },
      },
      {
        id: "ember",
        name: "Ember",
        meals: 16,
        palette: {
          back: "#5b1206",
          body: "#ff6b4a",
          belly: "#ffd0a8",
          fin: "#ff9f7a",
          accent: "#ffe27a",
          eye: "#1a0b06",
        },
      },
    ],
  },
};

export const SPECIES_ORDER = ["neon", "guppy", "clown", "angel", "goldfish", "puffer", "betta"];

export const DEFAULT_COUNTS = {
  neon: 5,
  guppy: 3,
  clown: 2,
  angel: 1,
  goldfish: 1,
  puffer: 0,
  betta: 0,
};

export const MAX_PER_SPECIES = 14;

export function getSpecies(id) {
  return SPECIES[id] || null;
}

/** Merge a species palette with an unlocked colour variant. */
export function resolvePalette(def, variantId) {
  if (!def) return null;
  const variant = (def.variants || []).find((v) => v.id === variantId);
  if (variant && variant.palette) return { ...def.palette, ...variant.palette };
  return { ...def.palette };
}

/** A unique-enough name from the species pool. */
export function pickFishName(def, used = new Set()) {
  const pool = def && def.names && def.names.length ? def.names : ["Fish"];
  const free = pool.filter((name) => !used.has(name));
  const pick = (free.length ? free : pool)[Math.floor(Math.random() * (free.length || pool.length))];
  if (!used.has(pick)) return pick;
  let n = 2;
  while (used.has(`${pick} ${n}`)) n++;
  return `${pick} ${n}`;
}

/** Short, readable personality label from a fish's traits. */
export function personalityOf(fish) {
  const t = fish.traits || {};
  const bold = t.bold ?? 0.5;
  const curious = t.curiosity ?? 0.5;
  const social = t.social ?? 0.5;
  const energy = t.energy ?? 0.5;
  if (bold > 0.7 && curious > 0.7) return "Bold explorer";
  if (social > 0.78) return "Social butterfly";
  if (bold > 0.72) return "Confident";
  if (curious > 0.7) return "Curious drifter";
  if (energy > 0.72) return "Restless";
  if (bold < 0.34) return "Timid";
  if (energy < 0.42) return "Unhurried";
  return "Easygoing";
}

export function formatRest(rest) {
  if (!rest) return "Any time";
  const fmt = (h) => {
    const hh = Math.floor(h) % 24;
    const mm = Math.round((h - Math.floor(h)) * 60);
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  };
  return `${fmt(rest[0])} – ${fmt(rest[1])}`;
}
