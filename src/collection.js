// The collection layer: discovery stats, species unlocks, colour variants and
// per-species progress. Persisted separately from custom creatures.
//
// Unlock rules are deliberately simple and readable:
//   * rare species unlock on total meals eaten in the tank
//   * colour variants unlock on meals eaten *by that species*
// The tank itself reads active variants when it spawns fish.

import { SPECIES, SPECIES_ORDER } from "./species.js";
import { emit } from "./events.js";

const KEY = "aquarium.collection.v1";

export const collection = {
  stats: { meals: 0, mealsBySpecies: {}, fed: 0, seconds: 0 },
  unlocked: {},
  variants: {},
  active: {},
};

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function loadCollection() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return;
    if (data.stats && typeof data.stats === "object") {
      collection.stats.meals = toNumber(data.stats.meals);
      collection.stats.fed = toNumber(data.stats.fed);
      collection.stats.seconds = toNumber(data.stats.seconds);
      const by = data.stats.mealsBySpecies;
      if (by && typeof by === "object") {
        for (const id of SPECIES_ORDER) {
          collection.stats.mealsBySpecies[id] = toNumber(by[id]);
        }
      }
    }
    if (data.unlocked && typeof data.unlocked === "object") {
      for (const id of SPECIES_ORDER) {
        if (data.unlocked[id]) collection.unlocked[id] = true;
      }
    }
    if (data.variants && typeof data.variants === "object") {
      for (const id of SPECIES_ORDER) {
        const list = data.variants[id];
        if (Array.isArray(list)) {
          const valid = list.filter(
            (vid) => vid && (SPECIES[id].variants || []).some((v) => v.id === vid)
          );
          if (valid.length) collection.variants[id] = [...new Set(valid)];
        }
      }
    }
    if (data.active && typeof data.active === "object") {
      for (const id of SPECIES_ORDER) {
        if (typeof data.active[id] === "string") collection.active[id] = data.active[id];
      }
    }
  } catch (err) {
    /* a corrupt save should never stop the tank */
  }
}

let saveTimer = 0;

export function saveCollection() {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      KEY,
      JSON.stringify({
        stats: collection.stats,
        unlocked: collection.unlocked,
        variants: collection.variants,
        active: collection.active,
      })
    );
  } catch (err) {
    /* storage full or private mode — the session still works */
  }
}

export function saveCollectionSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    saveCollection();
  }, 600);
}

// ---------------------------------------------------------------- unlock state

export function speciesUnlocked(id) {
  const def = SPECIES[id];
  if (!def) return false;
  return !def.unlock || !!collection.unlocked[id];
}

export function speciesProgress(id) {
  const def = SPECIES[id];
  if (!def || !def.unlock) return null;
  const have = def.unlock.meals === 0 ? 1 : collection.stats.meals;
  return { have: Math.min(have, def.unlock.meals), need: def.unlock.meals, label: def.unlock.label };
}

export function variantUnlocked(id, variant) {
  if (!variant) return false;
  if (!variant.meals) return true;
  return (collection.variants[id] || []).includes(variant.id);
}

export function variantProgress(id, variant) {
  if (!variant || !variant.meals) return null;
  const have = collection.stats.mealsBySpecies[id] || 0;
  return { have: Math.min(have, variant.meals), need: variant.meals };
}

export function activeVariant(id) {
  const def = SPECIES[id];
  if (!def) return "base";
  const stored = collection.active[id];
  const variant = (def.variants || []).find((v) => v.id === stored);
  if (variant && variantUnlocked(id, variant)) return variant.id;
  return "base";
}

export function setActiveVariant(id, variantId) {
  const def = SPECIES[id];
  if (!def) return;
  const variant = (def.variants || []).find((v) => v.id === variantId);
  if (!variant || !variantUnlocked(id, variant)) return false;
  collection.active[id] = variantId;
  saveCollectionSoon();
  emit("collection", { species: id, variant: variantId });
  return true;
}

// ---------------------------------------------------------------- discovery

function checkUnlocks() {
  for (const id of SPECIES_ORDER) {
    const def = SPECIES[id];
    if (def.unlock && !collection.unlocked[id] && collection.stats.meals >= def.unlock.meals) {
      collection.unlocked[id] = true;
      emit("speciesUnlocked", { id, name: def.name });
    }
    const eaten = collection.stats.mealsBySpecies[id] || 0;
    for (const variant of def.variants || []) {
      if (!variant.meals || eaten < variant.meals) continue;
      const list = collection.variants[id] || (collection.variants[id] = []);
      if (!list.includes(variant.id)) {
        list.push(variant.id);
        emit("variantUnlocked", {
          species: id,
          speciesName: def.name,
          variant: variant.id,
          name: variant.name,
        });
      }
    }
  }
}

/** Called when a fish swallows a pellet. `speciesId` is null for custom fish. */
export function recordMeal(speciesId) {
  collection.stats.meals += 1;
  if (speciesId) {
    collection.stats.mealsBySpecies[speciesId] = (collection.stats.mealsBySpecies[speciesId] || 0) + 1;
  }
  checkUnlocks();
  saveCollectionSoon();
}

export function recordFeed() {
  collection.stats.fed += 1;
  saveCollectionSoon();
}

export function addWatchTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  collection.stats.seconds += seconds;
}

export function unlockSummary() {
  let species = 0;
  let variants = 0;
  for (const id of SPECIES_ORDER) {
    if (speciesUnlocked(id)) species++;
    variants += 1 + (collection.variants[id] || []).length;
  }
  return { species, variants };
}
