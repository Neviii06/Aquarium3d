// Time-of-day palette. Each key is an anchor hour, interpolated smoothly.

const KEYS = [
  { h: 0, top: "#040b1d", mid: "#06122c", bot: "#02060f", light: 0.05 },
  { h: 4.5, top: "#06112a", mid: "#081b33", bot: "#020810", light: 0.1 },
  { h: 6.5, top: "#2a4d6b", mid: "#163452", bot: "#061523", light: 0.45 },
  { h: 9, top: "#2f8fbe", mid: "#1c6d9c", bot: "#0a3449", light: 0.95 },
  { h: 13, top: "#4aa8d1", mid: "#2486ae", bot: "#0c4359", light: 1 },
  { h: 16.5, top: "#3b83aa", mid: "#1e6088", bot: "#082f44", light: 0.82 },
  { h: 19, top: "#43406f", mid: "#272b52", bot: "#08111f", light: 0.4 },
  { h: 21, top: "#0e1839", mid: "#0a1734", bot: "#030812", light: 0.15 },
  { h: 24, top: "#040b1d", mid: "#06122c", bot: "#02060f", light: 0.05 },
];

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

const cache = new Map();
for (const k of KEYS) {
  cache.set(k.h, {
    top: hexToRgb(k.top),
    mid: hexToRgb(k.mid),
    bot: hexToRgb(k.bot),
  });
}

const rgb = (c, a) =>
  a === undefined ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** Palette for an hour in [0,24). */
export function paletteAt(hour) {
  const h = ((hour % 24) + 24) % 24;
  let a = KEYS[0];
  let b = KEYS[KEYS.length - 1];
  for (let i = 0; i < KEYS.length - 1; i++) {
    if (h >= KEYS[i].h && h <= KEYS[i + 1].h) {
      a = KEYS[i];
      b = KEYS[i + 1];
      break;
    }
  }
  const span = b.h - a.h || 1;
  const t = Math.min(1, Math.max(0, (h - a.h) / span));
  const ease = t * t * (3 - 2 * t);
  const ca = cache.get(a.h);
  const cb = cache.get(b.h);
  const light = a.light + (b.light - a.light) * ease;
  return {
    hour: h,
    top: rgb(mix(ca.top, cb.top, ease)),
    mid: rgb(mix(ca.mid, cb.mid, ease)),
    bot: rgb(mix(ca.bot, cb.bot, ease)),
    light,
    night: Math.max(0, 1 - light / 0.5),
    // colour used for the warm/cool cast on fish and plants
    tint: light < 0.35 ? "rgba(64,110,190,0.18)" : "rgba(255,244,214,0.06)",
    rgbTop: mix(ca.top, cb.top, ease),
  };
}

export function formatHour(hour) {
  const h = ((hour % 24) + 24) % 24;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** Shortest-path interpolation between two hours. */
export function approachHour(current, target, dt, rate = 2.2) {
  let diff = ((target - current + 36) % 24) - 12; // -12..12
  return current + diff * Math.min(1, dt * rate);
}
