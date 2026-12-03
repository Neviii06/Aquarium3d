// Everything you see is drawn here: water, light, substrate, plants, fish,
// bubbles, ripples and the twilight wash.

import { world } from "./world.js";
import { SAND_THEMES } from "./scenery.js";
import { camera, applyCamera, project } from "./camera.js";
import { design } from "./design.js";
import { DECOR_CATALOG, paintDecor } from "./decor.js";
import { swimmer, swimmerHead } from "./swimmer.js";

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const colorCache = new Map();
function rgbOf(hex) {
  if (typeof hex !== "string" || hex[0] !== "#") return [150, 210, 245];
  const hit = colorCache.get(hex);
  if (hit) return hit;
  const v = parseInt(hex.slice(1), 16);
  const out = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  colorCache.set(hex, out);
  return out;
}

function hexA(hex, a) {
  const c = rgbOf(hex);
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

function shade(hex, f) {
  const c = rgbOf(hex);
  return `rgb(${Math.round(c[0] * f)},${Math.round(c[1] * f)},${Math.round(c[2] * f)})`;
}

// ------------------------------------------------------------------ backdrop

function drawBackdrop(ctx, pal) {
  const { w, h } = world;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, pal.top);
  g.addColorStop(0.58, pal.mid);
  g.addColorStop(1, pal.bot);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.5, -h * 0.15, 0, w * 0.5, -h * 0.15, h * 1.05);
  glow.addColorStop(0, `rgba(205,248,255,${0.2 * pal.light})`);
  glow.addColorStop(0.45, `rgba(150,220,250,${0.06 * pal.light})`);
  glow.addColorStop(1, "rgba(120,200,240,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // depth haze toward the substrate
  const haze = ctx.createLinearGradient(0, h * 0.5, 0, h);
  haze.addColorStop(0, "rgba(2,10,20,0)");
  haze.addColorStop(1, `rgba(2,10,22,${0.3 + 0.25 * pal.night})`);
  ctx.fillStyle = haze;
  ctx.fillRect(0, h * 0.5, w, h * 0.5);
}

// ------------------------------------------------------------------ light

const RAYS = 7;

function drawRays(ctx, pal) {
  if (pal.light < 0.06) return;
  const { w, h } = world;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (let i = 0; i < RAYS; i++) {
    const seed = i * 1.73;
    const t = world.t * 0.06 + seed;
    const x = w * (0.06 + 0.88 * ((i + 0.5) / RAYS)) + Math.sin(t) * 46 * world.scale;
    const width = (58 + 80 * Math.sin(seed * 2.1)) * world.scale;
    const skew = 0.3 + Math.sin(t * 0.7 + i) * 0.07;
    const len = h * (0.78 + 0.18 * Math.sin(seed));
    const g = ctx.createLinearGradient(x, 0, x + skew * len, len);
    g.addColorStop(0, `rgba(225,252,255,${0.2 * pal.light})`);
    g.addColorStop(0.5, `rgba(180,240,255,${0.075 * pal.light})`);
    g.addColorStop(1, "rgba(150,230,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - width * 0.35, 0);
    ctx.lineTo(x + width * 0.35, 0);
    ctx.lineTo(x + skew * len + width * 0.85, len);
    ctx.lineTo(x + skew * len - width * 0.45, len);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

let causticCanvas = null;
let causticPattern = null;

function buildCaustics() {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = "lighter";
  const blobs = 46;
  for (let i = 0; i < blobs; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 18 + Math.random() * 74;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const cx = x + ox * size;
        const cy = y + oy * size;
        const grd = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        grd.addColorStop(0, "rgba(255,255,255,0.55)");
        grd.addColorStop(0.45, "rgba(255,255,255,0.18)");
        grd.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = grd;
        g.beginPath();
        g.arc(cx, cy, r, 0, TAU);
        g.fill();
      }
    }
  }
  return c;
}

function drawCaustics(ctx, pal) {
  if (pal.light < 0.05) return;
  if (!causticCanvas) causticCanvas = buildCaustics();
  if (!causticPattern) causticPattern = ctx.createPattern(causticCanvas, "repeat");
  if (!causticPattern) return;
  const { w, h } = world;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = 0.07 + 0.16 * pal.light;
  ctx.translate(w * 0.5, h * 0.4);
  ctx.rotate(Math.sin(world.t * 0.05) * 0.03);
  const s = 1.5 * world.scale;
  ctx.scale(s, s);
  const off = (world.t * 8) % 512;
  ctx.translate(-off, -off * 0.55);
  ctx.fillStyle = causticPattern;
  ctx.fillRect(-w * 2, -h * 2, w * 5, h * 5);
  ctx.restore();
}

// ------------------------------------------------------------------ substrate

function sandPath(ctx) {
  const { w, h } = world;
  ctx.beginPath();
  ctx.moveTo(-4, h + 4);
  ctx.lineTo(-4, world.sand(0));
  for (let x = 0; x <= w + 8; x += 9) ctx.lineTo(x, world.sand(x));
  ctx.lineTo(w + 4, h + 4);
  ctx.closePath();
}

function drawSand(ctx, pal, f) {
  const theme = SAND_THEMES[world.sandTheme] || SAND_THEMES[0];
  let crest = world.h;
  for (let x = 0; x <= world.w; x += 40) crest = Math.min(crest, world.sand(x));
  const g = ctx.createLinearGradient(0, crest, 0, world.h);
  g.addColorStop(0, shade(theme.top, f));
  g.addColorStop(0.5, shade(theme.mid, f));
  g.addColorStop(1, shade(theme.deep, f));
  sandPath(ctx);
  ctx.fillStyle = g;
  ctx.fill();

  // rim light on the crest
  ctx.beginPath();
  ctx.moveTo(-4, world.sand(0));
  for (let x = 0; x <= world.w + 8; x += 9) ctx.lineTo(x, world.sand(x));
  ctx.strokeStyle = `rgba(255,255,255,${0.06 + 0.1 * pal.light})`;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  for (const s of world.speckles) {
    ctx.globalAlpha = s.a * (0.45 + pal.light * 0.9);
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawRocks(ctx, pal, f) {
  for (const r of world.rocks) {
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.tilt);
    ctx.beginPath();
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const rad = 1 + Math.sin(i * 2.1 + r.light * 7) * 0.12;
      const px = Math.cos(a) * r.rx * rad;
      const py = Math.sin(a) * r.ry * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -r.ry, 0, r.ry * 1.2);
    g.addColorStop(0, shade("#93a7b7", f));
    g.addColorStop(0.4, shade(r.tone, f));
    g.addColorStop(1, shade("#141c26", f));
    ctx.fillStyle = g;
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(-r.rx * 0.18, -r.ry * 0.48, r.rx * 0.5, r.ry * 0.26, -0.25, 0, TAU);
    ctx.fillStyle = `rgba(255,255,255,${0.07 + pal.light * 0.11})`;
    ctx.fill();
    ctx.restore();
  }
}

// ------------------------------------------------------------------ plants

function drawPlants(ctx, plants, pal, front, f) {
  for (const plant of plants) {
    for (const b of plant.blades) {
      const sway =
        Math.sin(world.t * b.speed + b.phase) * b.h * 0.14 +
        Math.sin(world.t * b.speed * 0.43 + b.phase * 2.1) * b.h * 0.06;
      const bx = plant.x + b.dx;
      const tipX = bx + sway + b.bend * b.h * 0.22;
      const tipY = plant.y - b.h;
      const hw = b.w * 0.5;

      ctx.beginPath();
      ctx.moveTo(bx - hw, plant.y);
      ctx.bezierCurveTo(
        bx - hw * 0.8 + sway * 0.2,
        plant.y - b.h * 0.4,
        tipX - hw * 1.1,
        plant.y - b.h * 0.72,
        tipX,
        tipY
      );
      ctx.bezierCurveTo(
        tipX + hw * 1.1,
        plant.y - b.h * 0.7,
        bx + hw * 1.2 + sway * 0.2,
        plant.y - b.h * 0.34,
        bx + hw,
        plant.y
      );
      ctx.closePath();

      const g = ctx.createLinearGradient(0, plant.y, 0, tipY);
      g.addColorStop(0, shade(b.color, f * 0.55));
      g.addColorStop(0.55, shade(b.color, f));
      g.addColorStop(1, shade(b.color, f * (front ? 0.8 : 1.18)));
      ctx.globalAlpha = (front ? Math.min(0.96, b.alpha + 0.12) : b.alpha) * (0.62 + pal.light * 0.4);
      ctx.fillStyle = g;
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ particles

function drawMotes(ctx, pal) {
  ctx.save();
  for (const m of world.motes) {
    ctx.globalAlpha = m.a * (0.4 + pal.light * 1.1);
    ctx.fillStyle = "#e2f6ff";
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawAerator(ctx, pal) {
  const x = world.w * world.aeratorX;
  const y = world.aeratorY;
  const s = world.scale;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, 12 * s, 6.5 * s, 0, 0, TAU);
  const g = ctx.createLinearGradient(x, y - 8 * s, x, y + 6 * s);
  g.addColorStop(0, "#6b7885");
  g.addColorStop(1, "#232c36");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x - 3 * s, y - 2.5 * s, 5 * s, 2 * s, -0.2, 0, TAU);
  ctx.fillStyle = "rgba(220,248,255,0.28)";
  ctx.fill();
  ctx.restore();
}

function drawFood(ctx) {
  for (const p of world.food) {
    const fade = p.settled ? clamp(1 - p.settleAge / 22, 0, 1) : 1;
    ctx.globalAlpha = 0.35 + fade * 0.65;
    const g = ctx.createRadialGradient(
      p.x - p.r * 0.35,
      p.y - p.r * 0.4,
      0,
      p.x,
      p.y,
      p.r * 1.25
    );
    g.addColorStop(0, "#ffeecb");
    g.addColorStop(0.6, p.tone > 0.5 ? "#dda35c" : "#c07a3c");
    g.addColorStop(1, "#5f3716");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawCrumbs(ctx) {
  for (const c of world.crumbs) {
    ctx.globalAlpha = Math.max(0, c.life) * 0.8;
    ctx.fillStyle = "#f7dcb0";
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawBubbles(ctx, pal) {
  for (const b of world.bubbles) {
    const a = 0.28 + pal.light * 0.35;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, TAU);
    ctx.fillStyle = `rgba(190,235,255,${0.06 + a * 0.1})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(215,248,255,${a})`;
    ctx.lineWidth = Math.max(0.6, b.r * 0.22);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.32, Math.max(0.5, b.r * 0.3), 0, TAU);
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.fill();
  }
}

function drawRipples(ctx, pal) {
  for (const r of world.ripples) {
    const a = clamp(r.life, 0, 1);
    ctx.beginPath();
    if (r.kind === "surface") {
      ctx.ellipse(r.x, world.surface + 5, r.r, r.r * 0.18, 0, 0, TAU);
    } else {
      ctx.arc(r.x, r.y, r.r, 0, TAU);
    }
    ctx.strokeStyle = `rgba(205,245,255,${a * (0.35 + pal.light * 0.3)})`;
    ctx.lineWidth = r.kind === "surface" ? 1.6 : 1.1;
    ctx.stroke();
  }
}

// ------------------------------------------------------------------ surface

function drawSurface(ctx, pal) {
  const { w } = world;
  const y = world.surface;
  const s = world.scale;
  const wave = () => {
    ctx.beginPath();
    ctx.moveTo(-12, y);
    for (let x = 0; x <= w + 12; x += 8) {
      const yy =
        y +
        Math.sin(x * 0.011 + world.t * 1.15) * 3.4 * s +
        Math.sin(x * 0.027 - world.t * 0.8) * 1.6 * s;
      ctx.lineTo(x, yy);
    }
  };

  wave();
  ctx.lineTo(w + 12, -12);
  ctx.lineTo(-12, -12);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -10, 0, y + 12);
  g.addColorStop(0, `rgba(200,244,255,${0.14 + 0.22 * pal.light})`);
  g.addColorStop(1, "rgba(200,244,255,0)");
  ctx.fillStyle = g;
  ctx.fill();

  wave();
  ctx.strokeStyle = `rgba(228,250,255,${0.22 + 0.42 * pal.light})`;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // glints
  ctx.save();
  for (let i = 0; i < 9; i++) {
    const gx = ((i * 137 + world.t * 26) % (w + 120)) - 60;
    const gy = y + Math.sin(gx * 0.011 + world.t * 1.15) * 3.4 * s;
    const len = (10 + 24 * Math.abs(Math.sin(i * 2.3 + world.t * 0.8))) * s;
    ctx.globalAlpha = (0.1 + 0.3 * pal.light) * (0.55 + 0.45 * Math.sin(i * 1.7 + world.t));
    ctx.strokeStyle = "rgba(240,254,255,0.9)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + len, gy + Math.sin(gx * 0.02) * 2);
    ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ atmosphere

let vignette = null;

function drawAtmosphere(ctx, pal) {
  const { w, h } = world;

  if (!vignette || vignette.w !== w || vignette.h !== h) {
    const g = ctx.createRadialGradient(
      w * 0.5,
      h * 0.42,
      Math.min(w, h) * 0.28,
      w * 0.5,
      h * 0.48,
      Math.max(w, h) * 0.8
    );
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.68, "rgba(1,8,16,0.24)");
    g.addColorStop(1, "rgba(0,4,10,0.62)");
    vignette = { g, w, h };
  }
  ctx.fillStyle = vignette.g;
  ctx.fillRect(0, 0, w, h);

  if (pal.night > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = `rgba(28,46,92,${0.34 * pal.night})`;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = `rgba(46,86,140,${0.1 * pal.night})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  const warm =
    Math.max(0, 1 - Math.abs(pal.hour - 7.4) / 2.4) * 0.7 +
    Math.max(0, 1 - Math.abs(pal.hour - 19.3) / 2.4) * 0.85;
  if (warm > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = "overlay";
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, `rgba(255,172,112,${0.2 * warm})`);
    g.addColorStop(0.6, `rgba(255,124,84,${0.07 * warm})`);
    g.addColorStop(1, "rgba(255,90,60,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (pal.night > 0.12) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const g = ctx.createRadialGradient(w * 0.8, h * 0.12, 0, w * 0.8, h * 0.12, h * 0.6);
    g.addColorStop(0, `rgba(155,195,255,${0.16 * pal.night})`);
    g.addColorStop(1, "rgba(120,170,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  const tint = TINTS[design.tint];
  if (tint) {
    ctx.save();
    ctx.globalCompositeOperation = "overlay";
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  ctx.strokeStyle = "rgba(160,225,255,0.08)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
}

const TINTS = {
  blue: "rgba(58,136,216,0.11)",
  emerald: "rgba(42,190,146,0.10)",
  amber: "rgba(255,168,80,0.09)",
};

// ------------------------------------------------------------------ decor

function drawDecorLayer(ctx) {
  const s = world.scale;
  for (const item of DECOR_CATALOG) {
    const owned = design.owned[item.id];
    if (!owned || !owned.visible) continue;
    const x = clamp(owned.x * world.w, 36, world.w - 36);
    paintDecor(ctx, item.id, x, world.sand(x) + 2 * s, s, 1, world.t);
  }
}

function drawDecorGhost(ctx) {
  if (!design.placing || !world.pointerWorld) return;
  const s = world.scale;
  const x = clamp(world.pointerWorld.x, 36, world.w - 36);
  const y = world.sand(x) + 2 * s;
  paintDecor(ctx, design.placing, x, y, s, 0.55, world.t);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, 36 * s, 9 * s, 0, 0, TAU);
  ctx.setLineDash([5, 5]);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = "rgba(120,255,238,0.55)";
  ctx.stroke();
  ctx.restore();
}

function drawTankFrame(ctx) {
  const { w, h } = world;
  const style = design.frame;
  if (style === "glass") {
    ctx.save();
    ctx.strokeStyle = "rgba(225,252,255,0.10)";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.strokeStyle = "rgba(0,0,0,0.16)";
    ctx.lineWidth = 1.4;
    ctx.strokeRect(9, 9, w - 18, h - 18);
    ctx.restore();
    return;
  }

  const thickness = clamp(Math.round(Math.min(w, h) * 0.02), 12, 24);
  const palettes = {
    wood: ["#936039", "#3a2314", "rgba(255,226,180,0.24)"],
    black: ["#333b45", "#080c11", "rgba(150,205,230,0.16)"],
    brass: ["#e8c66f", "#6d4f16", "rgba(255,252,215,0.4)"],
  };
  const [light, dark, edge] = palettes[style] || palettes.wood;
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, light);
  g.addColorStop(0.5, dark);
  g.addColorStop(1, light);

  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, thickness);
  ctx.fillRect(0, h - thickness, w, thickness);
  ctx.fillRect(0, 0, thickness, h);
  ctx.fillRect(w - thickness, 0, thickness, h);

  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(
    thickness - 1.5,
    thickness - 1.5,
    w - (thickness - 1.5) * 2,
    h - (thickness - 1.5) * 2
  );
  ctx.strokeStyle = "rgba(0,0,0,0.38)";
  ctx.strokeRect(thickness + 1, thickness + 1, w - (thickness + 1) * 2, h - (thickness + 1) * 2);

  if (style === "wood") {
    ctx.strokeStyle = "rgba(0,0,0,0.22)";
    ctx.lineWidth = 1;
    for (let x = 30; x < w; x += 46) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, thickness);
      ctx.moveTo(x, h - thickness);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
  } else if (style === "black") {
    ctx.fillStyle = "rgba(190,220,235,0.35)";
    for (let x = 22; x < w; x += 54) {
      ctx.beginPath();
      ctx.arc(x, thickness / 2, 1.6, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, h - thickness / 2, 1.6, 0, TAU);
      ctx.fill();
    }
    for (let y = 22; y < h; y += 54) {
      ctx.beginPath();
      ctx.arc(thickness / 2, y, 1.6, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(w - thickness / 2, y, 1.6, 0, TAU);
      ctx.fill();
    }
  } else if (style === "brass") {
    ctx.fillStyle = "rgba(255,245,190,0.3)";
    ctx.fillRect(thickness * 0.28, thickness * 0.28, thickness * 0.25, h - thickness * 0.56);
    ctx.fillRect(w - thickness * 0.53, thickness * 0.28, thickness * 0.25, h - thickness * 0.56);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ fish

function drawFishShadow(ctx, f, pal) {
  const sandY = world.sand(f.x);
  const above = Math.max(0, sandY - f.y);
  const fade = clamp(1 - above / (world.h * 0.9), 0, 1);
  if (fade <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = 0.2 * fade * (0.45 + pal.light * 0.8);
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(f.x + 7 * world.scale, sandY - 2, f.size * 1.15, f.size * 0.24, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawFishGlow(ctx, f, pal) {
  const base = f.palette ? f.palette.body : f.custom && f.custom.avgColor ? f.custom.avgColor : "#bfe8ff";
  const r = f.size * 2.8;
  const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
  g.addColorStop(0, hexA(base, 0.17 * pal.night));
  g.addColorStop(0.5, hexA(base, 0.055 * pal.night));
  g.addColorStop(1, hexA(base, 0));
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(f.x, f.y, r, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawFish(ctx, f, pal) {
  if (f.isCustom) drawSpriteFish(ctx, f, pal);
  else drawVectorFish(ctx, f, pal);
}

function facing(f) {
  const a0 = f.angle;
  // Keep the art upright when swimming left without reversing its heading.
  return { a: a0, flip: Math.cos(a0) < 0 ? -1 : 1 };
}

function drawVectorFish(ctx, f, pal) {
  const size = f.size;
  if (size < 1) return;
  drawFishShadow(ctx, f, pal);
  if (pal.night > 0.03) drawFishGlow(ctx, f, pal);

  const { a, flip } = facing(f);
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(a);
  ctx.scale(size, size * flip);
  drawFishBody(ctx, f);
  ctx.restore();
}

function bodyPath(ctx, H) {
  ctx.beginPath();
  ctx.moveTo(1, 0);
  ctx.bezierCurveTo(0.82, -H * 0.72, 0.28, -H * 0.98, -0.5, -H * 0.66);
  ctx.bezierCurveTo(-0.72, -H * 0.54, -0.78, -H * 0.32, -0.82, -H * 0.18);
  ctx.lineTo(-0.82, H * 0.18);
  ctx.bezierCurveTo(-0.78, H * 0.32, -0.72, H * 0.54, -0.5, H * 0.66);
  ctx.bezierCurveTo(0.28, H * 0.98, 0.82, H * 0.72, 1, 0);
  ctx.closePath();
}

function drawTail(ctx, f, pal, H) {
  const sh = f.def.shape;
  const tl = sh.tail;
  const sp = sh.tailSpread;
  const wag = Math.sin(f.phase) * 0.24;

  ctx.save();
  ctx.translate(-0.8, 0);
  ctx.rotate(wag);
  ctx.beginPath();
  if (sh.tailType === "fork") {
    ctx.moveTo(0, -0.04);
    ctx.quadraticCurveTo(-tl * 0.45, -sp * 0.95, -tl, -sp);
    ctx.quadraticCurveTo(-tl * 0.42, -sp * 0.16, -tl * 0.62, 0);
    ctx.quadraticCurveTo(-tl * 0.42, sp * 0.16, -tl, sp);
    ctx.quadraticCurveTo(-tl * 0.45, sp * 0.95, 0, 0.04);
  } else if (sh.tailType === "round") {
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-tl * 0.5, -sp, -tl * 1.05, -sp * 0.9, -tl * 1.05, 0);
    ctx.bezierCurveTo(-tl * 1.05, sp * 0.9, -tl * 0.5, sp, 0, 0);
  } else {
    const flutter = Math.sin(f.phase * 0.85 + 0.6) * 0.06;
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-tl * 0.4, -sp * 0.6, -tl * 0.78, -sp * 1.06, -tl, -sp * 0.72 + flutter);
    ctx.bezierCurveTo(-tl * 1.16, -sp * 0.22, -tl * 1.16, sp * 0.22, -tl, sp * 0.72 + flutter);
    ctx.bezierCurveTo(-tl * 0.78, sp * 1.06, -tl * 0.4, sp * 0.6, 0, 0);
  }
  ctx.closePath();

  const g = ctx.createLinearGradient(0, -sp, 0, sp);
  g.addColorStop(0, pal.fin);
  g.addColorStop(0.5, pal.accent);
  g.addColorStop(1, pal.fin);
  ctx.globalAlpha = sh.tailType === "flow" ? 0.86 : 0.94;
  ctx.fillStyle = g;
  ctx.fill();
  ctx.globalAlpha = 1;

  if (sh.tailType === "flow") {
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 0.02;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(0, i * sp * 0.16);
      ctx.quadraticCurveTo(-tl * 0.7, i * sp * 0.34, -tl * 0.98, i * sp * 0.5);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawPattern(ctx, f, H) {
  const sh = f.def.shape;
  const pal = f.palette || f.def.palette;

  switch (sh.pattern) {
    case "neon": {
      ctx.fillStyle = "rgba(255,74,150,0.72)";
      ctx.beginPath();
      ctx.ellipse(-0.04, H * 0.52, 0.78, H * 0.26, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(190,252,255,0.5)";
      ctx.beginPath();
      ctx.ellipse(0.02, -H * 0.1, 0.84, H * 0.2, 0, 0, TAU);
      ctx.fill();
      break;
    }
    case "bands": {
      for (const bx of [0.42, -0.04, -0.56]) {
        const bw = 0.13;
        ctx.beginPath();
        ctx.moveTo(bx + bw, -H * 1.3);
        ctx.quadraticCurveTo(bx + bw * 0.55, 0, bx + bw, H * 1.3);
        ctx.lineTo(bx - bw, H * 1.3);
        ctx.quadraticCurveTo(bx - bw * 0.55, 0, bx - bw, -H * 1.3);
        ctx.closePath();
        ctx.fillStyle = pal.accent;
        ctx.globalAlpha = 0.92;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      break;
    }
    case "stripes": {
      ctx.strokeStyle = "rgba(30,42,58,0.5)";
      ctx.lineWidth = 0.09;
      for (const bx of [0.4, -0.06, -0.52]) {
        ctx.beginPath();
        ctx.moveTo(bx, -H * 1.2);
        ctx.quadraticCurveTo(bx - 0.12, 0, bx, H * 1.2);
        ctx.stroke();
      }
      break;
    }
    case "spots": {
      ctx.fillStyle = "rgba(78,70,28,0.45)";
      for (let i = 0; i < 16; i++) {
        const sx = Math.sin(i * 12.9898 + f.seed) * 0.82;
        const sy = Math.cos(i * 7.233 + f.seed * 1.7) * H * 0.82;
        const rr = 0.03 + (i % 3) * 0.015;
        ctx.beginPath();
        ctx.arc(sx, sy, rr, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case "guppy": {
      const g = ctx.createLinearGradient(-1, 0, 1, 0);
      g.addColorStop(0, "rgba(255,150,225,0)");
      g.addColorStop(0.5, "rgba(255,116,206,0.3)");
      g.addColorStop(1, "rgba(255,225,250,0.16)");
      ctx.fillStyle = g;
      ctx.fillRect(-1, -H, 2, H * 2);
      ctx.fillStyle = "rgba(255,209,102,0.6)";
      ctx.beginPath();
      ctx.arc(0.42, -H * 0.3, 0.09, 0, TAU);
      ctx.fill();
      break;
    }
    case "finish": {
      const g = ctx.createLinearGradient(-0.6, -H, 0.4, H);
      g.addColorStop(0, "rgba(102,224,255,0.4)");
      g.addColorStop(0.5, "rgba(255,95,162,0.22)");
      g.addColorStop(1, "rgba(140,60,220,0)");
      ctx.fillStyle = g;
      ctx.fillRect(-1, -H, 2, H * 2);
      break;
    }
    case "gold":
    default: {
      const g = ctx.createRadialGradient(0.32, -H * 0.42, 0.05, 0.15, 0, 1.15);
      g.addColorStop(0, "rgba(255,242,198,0.55)");
      g.addColorStop(1, "rgba(255,150,50,0)");
      ctx.fillStyle = g;
      ctx.fillRect(-1.1, -H * 1.1, 2.2, H * 2.2);
      break;
    }
  }
}

function drawFishBody(ctx, f) {
  const sh = f.def.shape;
  const pal = f.palette || f.def.palette;
  const H = sh.height;

  // fins behind the body
  ctx.beginPath();
  ctx.moveTo(0.16, -H * 0.9);
  ctx.quadraticCurveTo(-0.05, -H * (0.92 + sh.dorsal * 0.95), -0.44, -H * (0.82 + sh.dorsal * 0.4));
  ctx.quadraticCurveTo(-0.5, -H * 0.7, -0.52, -H * 0.6);
  ctx.quadraticCurveTo(-0.22, -H * 0.92, 0.16, -H * 0.9);
  ctx.closePath();
  ctx.fillStyle = pal.fin;
  ctx.globalAlpha = 0.85;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, H * 0.82);
  ctx.quadraticCurveTo(-0.16, H * (0.9 + sh.dorsal * 0.5), -0.46, H * (0.76 + sh.dorsal * 0.3));
  ctx.quadraticCurveTo(-0.52, H * 0.62, -0.54, H * 0.54);
  ctx.quadraticCurveTo(-0.26, H * 0.86, 0, H * 0.82);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  drawTail(ctx, f, pal, H);

  bodyPath(ctx, H);
  const bg = ctx.createLinearGradient(0, -H, 0, H);
  bg.addColorStop(0, pal.back);
  bg.addColorStop(0.45, pal.body);
  bg.addColorStop(1, pal.belly);
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.save();
  bodyPath(ctx, H);
  ctx.clip();
  drawPattern(ctx, f, H);
  const sheen = ctx.createLinearGradient(0, -H, 0, H * 0.2);
  sheen.addColorStop(0, "rgba(255,255,255,0.26)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(-1, -H * 1.2, 2, H * 1.4);
  ctx.restore();

  bodyPath(ctx, H);
  ctx.strokeStyle = "rgba(0,0,0,0.14)";
  ctx.lineWidth = 0.022;
  ctx.stroke();

  // pectoral fin
  ctx.save();
  ctx.translate(0.28, H * 0.14);
  ctx.rotate(Math.sin(f.phase * 1.6) * 0.55 + 0.18);
  ctx.beginPath();
  ctx.ellipse(-0.18, 0.02, 0.22, Math.max(0.03, H * 0.16), 0.2, 0, TAU);
  ctx.fillStyle = pal.fin;
  ctx.globalAlpha = 0.55;
  ctx.fill();
  ctx.restore();

  // eye
  const ex = 0.6;
  const ey = -H * 0.26;
  ctx.beginPath();
  ctx.arc(ex, ey, 0.085, 0, TAU);
  ctx.fillStyle = "#f6fdff";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ex + 0.012, ey, 0.05, 0, TAU);
  ctx.fillStyle = pal.eye;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ex - 0.008, ey - 0.016, 0.017, 0, TAU);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.fill();

  // mouth
  ctx.beginPath();
  ctx.moveTo(0.94, H * 0.05);
  ctx.quadraticCurveTo(0.86, H * 0.14, 0.8, H * 0.04);
  ctx.strokeStyle = "rgba(0,0,0,0.25)";
  ctx.lineWidth = 0.03;
  ctx.stroke();
}

function drawSpriteFish(ctx, f, pal) {
  const img = f.custom && f.custom.canvas;
  if (!img || !img.width) return;
  drawFishShadow(ctx, f, pal);
  if (pal.night > 0.03) drawFishGlow(ctx, f, pal);

  const { a, flip } = facing(f);
  const dw = f.custom.width * world.scale;
  const dh = (img.height / img.width) * dw;
  const strips = 22;
  const sw = img.width / strips;
  const step = dw / strips;
  const amp = dh * 0.09 * (f.custom.wiggle || 1);
  const t = f.phase * 1.1;

  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(a);
  ctx.scale(1, flip);
  ctx.rotate(clamp(f.vy / 420, -0.16, 0.16) * (flip < 0 ? -1 : 1));
  ctx.translate(-dw / 2, -dh / 2);
  for (let i = 0; i < strips; i++) {
    const u = strips === 1 ? 1 : i / (strips - 1);
    const ampHere = amp * Math.pow(1 - u, 1.5);
    const dy = Math.sin(t * 1.5 + u * 3.6) * ampHere;
    ctx.drawImage(img, i * sw, 0, sw, img.height, i * step, dy, step + 0.7, dh);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ entry

function drawSelectionRing(ctx) {
  const fish = world.selected;
  if (!fish || world.relax || !world.fish.includes(fish)) return;
  const r = fish.size * 1.8 + 7;
  ctx.save();
  ctx.translate(fish.x, fish.y);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.strokeStyle = `rgba(120,255,238,${0.45 + 0.22 * Math.sin(world.t * 2.6)})`;
  ctx.lineWidth = 1.4 / Math.max(0.6, camera.zoom * 0.8);
  ctx.setLineDash([5, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(0, -r, 2.4, 0, TAU);
  ctx.fillStyle = "rgba(160,255,242,0.9)";
  ctx.fill();
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawSelectionTag(ctx) {
  const fish = world.selected;
  if (!fish || world.relax || !world.fish.includes(fish)) return;
  const p = project(fish.x, fish.y - fish.size * 1.9);
  if (p.x < -120 || p.x > world.w + 120 || p.y < -120 || p.y > world.h + 120) return;
  const label = fish.name;
  ctx.save();
  ctx.font = '600 11px "Inter", system-ui, sans-serif';
  const textW = ctx.measureText(label).width;
  const bw = textW + 18;
  const bh = 20;
  roundRect(ctx, p.x - bw / 2, p.y - bh - 7, bw, bh, 7);
  ctx.fillStyle = "rgba(4,18,26,0.86)";
  ctx.fill();
  ctx.strokeStyle = "rgba(120,255,238,0.35)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#dffcff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, p.x, p.y - bh / 2 - 6);
  ctx.restore();
}

function drawLetterbox(ctx) {
  if (!camera.bars) return;
  const band = Math.round(world.h * 0.085);
  ctx.save();
  ctx.fillStyle = "#01050a";
  ctx.fillRect(0, 0, world.w, band);
  ctx.fillRect(0, world.h - band, world.w, band);
  ctx.strokeStyle = "rgba(120,220,255,0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, band + 0.5);
  ctx.lineTo(world.w, band + 0.5);
  ctx.moveTo(0, world.h - band - 0.5);
  ctx.lineTo(world.w, world.h - band - 0.5);
  ctx.stroke();
  ctx.restore();
}

export function drawDiver(ctx, pal) {
  if (!swimmer.active) return;
  if (camera.mode === "swim" && camera.swimFirst) return;
  const s = swimmer.size;
  if (s < 1) return;

  const speedT = Math.min(1, swimmer.speed / (126 * Math.max(0.5, world.scale)));
  const a0 = swimmer.angle;
  const flip = Math.cos(a0) < 0 ? -1 : 1;
  const a = flip < 0 ? a0 + Math.PI : a0;
  const bob = Math.sin(swimmer.t * 1.4) * 1.6 * world.scale;
  const kick = Math.sin(swimmer.phase);

  ctx.save();
  ctx.translate(swimmer.x, swimmer.y + bob);
  ctx.rotate(a);
  ctx.scale(s, s * flip);

  // A soft wake curls behind the fins while moving.
  ctx.strokeStyle = `rgba(190,244,255,${0.045 + speedT * 0.1})`;
  ctx.lineWidth = 0.07;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(-0.82 - i * 0.36, 0, 0.2 + i * 0.14, -1.1, 1.1);
    ctx.stroke();
  }

  // Two-segment legs with broad fins, kicking in alternation.
  for (const side of [-1, 1]) {
    const hipX = -0.28;
    const hipY = side * 0.13;
    const upper = side * 0.12 + kick * 0.3 * side;
    const lower = upper + side * 0.1 + kick * 0.42 * side;
    const kneeX = hipX - Math.cos(upper) * 0.46;
    const kneeY = hipY + Math.sin(upper) * 0.46;
    const ankleX = kneeX - Math.cos(lower) * 0.48;
    const ankleY = kneeY + Math.sin(lower) * 0.48;

    ctx.strokeStyle = side < 0 ? "#071e2b" : "#0d2c3d";
    ctx.lineWidth = 0.15;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(ankleX, ankleY);
    ctx.stroke();

    ctx.save();
    ctx.translate(ankleX, ankleY);
    ctx.rotate(lower + side * 0.05);
    const fin = ctx.createLinearGradient(0, 0, -0.5, 0);
    fin.addColorStop(0, "#ff9c4d");
    fin.addColorStop(1, "#dd5a27");
    ctx.fillStyle = fin;
    ctx.beginPath();
    ctx.moveTo(0.02, -0.075);
    ctx.quadraticCurveTo(-0.24, -0.24, -0.52, -0.13);
    ctx.quadraticCurveTo(-0.58, 0, -0.52, 0.13);
    ctx.quadraticCurveTo(-0.24, 0.24, 0.02, 0.075);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(255,226,180,0.28)";
    ctx.lineWidth = 0.02;
    for (let r = -1; r <= 1; r++) {
      ctx.beginPath();
      ctx.moveTo(-0.02, r * 0.035);
      ctx.quadraticCurveTo(-0.28, r * 0.08, -0.48, r * 0.09);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Wetsuit torso: broader shoulders, tapered hips.
  const suit = ctx.createLinearGradient(0, -0.3, 0, 0.3);
  suit.addColorStop(0, "#3d8ea6");
  suit.addColorStop(0.5, "#175065");
  suit.addColorStop(1, "#071e2c");
  ctx.fillStyle = suit;
  ctx.beginPath();
  ctx.moveTo(0.54, -0.16);
  ctx.quadraticCurveTo(0.36, -0.31, 0.02, -0.27);
  ctx.quadraticCurveTo(-0.32, -0.23, -0.4, -0.06);
  ctx.quadraticCurveTo(-0.42, 0.18, -0.12, 0.27);
  ctx.quadraticCurveTo(0.28, 0.3, 0.54, 0.16);
  ctx.closePath();
  ctx.fill();

  // Chest seam and belt.
  ctx.strokeStyle = "rgba(174,236,248,0.22)";
  ctx.lineWidth = 0.035;
  ctx.beginPath();
  ctx.moveTo(0.42, -0.17);
  ctx.quadraticCurveTo(0.12, -0.22, -0.12, -0.14);
  ctx.stroke();
  ctx.strokeStyle = "#061924";
  ctx.lineWidth = 0.085;
  ctx.beginPath();
  ctx.moveTo(-0.2, -0.23);
  ctx.lineTo(-0.25, 0.23);
  ctx.stroke();

  // Compact air cylinder, valve and shoulder straps.
  ctx.fillStyle = "#c99235";
  ctx.beginPath();
  ctx.ellipse(-0.08, -0.35, 0.29, 0.1, -0.05, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,231,173,0.5)";
  ctx.lineWidth = 0.03;
  ctx.stroke();
  ctx.fillStyle = "#e7e2c8";
  ctx.beginPath();
  ctx.arc(0.19, -0.38, 0.045, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "#071c28";
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(-0.31, -0.24);
  ctx.lineTo(-0.24, 0.12);
  ctx.moveTo(-0.02, -0.26);
  ctx.lineTo(0.05, 0.1);
  ctx.stroke();

  // Near arm reaching forward, bare hand.
  ctx.strokeStyle = "#1a5c73";
  ctx.lineWidth = 0.14;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0.38, 0.09);
  ctx.quadraticCurveTo(0.72, 0.2, 1.0, 0.14);
  ctx.stroke();
  ctx.fillStyle = "#d8a77d";
  ctx.beginPath();
  ctx.arc(1.04, 0.14, 0.06, 0, TAU);
  ctx.fill();

  // Neck and head.
  ctx.strokeStyle = "#123f52";
  ctx.lineWidth = 0.17;
  ctx.beginPath();
  ctx.moveTo(0.48, 0);
  ctx.lineTo(0.61, 0);
  ctx.stroke();

  ctx.fillStyle = "#e0b08a";
  ctx.beginPath();
  ctx.ellipse(0.66, -0.01, 0.23, 0.23, 0, 0, TAU);
  ctx.fill();

  // Wetsuit hood covers the crown and back of the head.
  const hood = ctx.createRadialGradient(0.58, -0.16, 0.02, 0.6, 0, 0.27);
  hood.addColorStop(0, "#4b9bb2");
  hood.addColorStop(0.65, "#1c5b72");
  hood.addColorStop(1, "#0a2634");
  ctx.fillStyle = hood;
  ctx.beginPath();
  ctx.moveTo(0.86, -0.08);
  ctx.quadraticCurveTo(0.86, -0.28, 0.62, -0.27);
  ctx.quadraticCurveTo(0.4, -0.26, 0.43, 0.02);
  ctx.quadraticCurveTo(0.44, 0.2, 0.6, 0.19);
  ctx.quadraticCurveTo(0.66, 0.2, 0.68, 0.14);
  ctx.quadraticCurveTo(0.56, 0.08, 0.58, -0.02);
  ctx.quadraticCurveTo(0.6, -0.15, 0.72, -0.14);
  ctx.quadraticCurveTo(0.82, -0.12, 0.86, -0.08);
  ctx.closePath();
  ctx.fill();

  // Mask strap and lens.
  ctx.strokeStyle = "#061620";
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(0.5, -0.13);
  ctx.quadraticCurveTo(0.39, -0.17, 0.34, -0.11);
  ctx.stroke();

  ctx.fillStyle = "#06222e";
  ctx.beginPath();
  ctx.ellipse(0.78, -0.045, 0.19, 0.14, -0.08, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgba(118,238,255,0.8)";
  ctx.beginPath();
  ctx.ellipse(0.79, -0.045, 0.155, 0.105, -0.08, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "rgba(226,252,255,0.55)";
  ctx.lineWidth = 0.02;
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.8)";
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.arc(0.76, -0.065, 0.055, -2.5, -1.4);
  ctx.stroke();

  // Regulator and snorkel tube.
  ctx.fillStyle = "#061a25";
  ctx.beginPath();
  ctx.arc(0.76, 0.13, 0.062, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "#e6b34d";
  ctx.lineWidth = 0.025;
  ctx.stroke();

  ctx.strokeStyle = "#e8b64b";
  ctx.lineWidth = 0.085;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0.78, 0.15);
  ctx.quadraticCurveTo(0.93, -0.08, 0.82, -0.36);
  ctx.quadraticCurveTo(0.74, -0.56, 0.55, -0.56);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,240,190,0.5)";
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.moveTo(0.79, 0.11);
  ctx.quadraticCurveTo(0.9, -0.1, 0.8, -0.35);
  ctx.stroke();
  ctx.fillStyle = "#e8b64b";
  ctx.beginPath();
  ctx.ellipse(0.53, -0.57, 0.07, 0.04, -0.2, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Exhaled bubbles rise in world space so they always float upward.
  const head = swimmerHead();
  const base = 0.2 + pal.light * 0.35;
  for (let i = 0; i < 4; i++) {
    const age = (swimmer.t * 0.42 + i * 0.25) % 1;
    const drift = Math.sin(swimmer.t * 2.2 + i * 1.7) * 2.6 * world.scale;
    const bx =
      head.x - Math.cos(swimmer.angle) * age * 24 * world.scale + drift;
    const by =
      head.y - Math.sin(swimmer.angle) * age * 9 * world.scale - age * 31 * world.scale;
    const r = (1 + age * 1.8) * world.scale;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, TAU);
    ctx.fillStyle = `rgba(195,240,255,${(1 - age) * base * 0.12})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(220,250,255,${(1 - age) * base})`;
    ctx.lineWidth = Math.max(0.5, r * 0.24);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx - r * 0.3, by - r * 0.3, Math.max(0.4, r * 0.29), 0, TAU);
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    ctx.fill();
  }
}

function drawFirstPersonMask(ctx, pal) {
  if (!swimmer.active || camera.mode !== "swim" || !camera.swimFirst) return;
  const { w, h } = world;
  const cx = w * 0.5;
  const cy = h * 0.46;
  const inner = Math.min(w, h) * 0.3;
  const outer = Math.hypot(w, h) * 0.62;
  const g = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
  g.addColorStop(0, "rgba(1,10,18,0)");
  g.addColorStop(0.66, "rgba(1,10,18,0.07)");
  g.addColorStop(1, "rgba(1,7,12,0.58)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Slow exhaled bubbles drifting up from the diver's regulator.
  const s = world.scale;
  const base = 0.16 + pal.light * 0.26;
  for (let i = 0; i < 5; i++) {
    const age = (world.t * 0.075 + i * 0.2) % 1;
    const bx = w * 0.79 + Math.sin(world.t * 0.52 + i * 2.1) * w * 0.045;
    const by = h * 0.97 - age * h * 0.46;
    const r = (1.4 + age * 3.2) * s;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, TAU);
    ctx.strokeStyle = `rgba(220,250,255,${(1 - age) * base * 0.65})`;
    ctx.lineWidth = Math.max(0.5, r * 0.25);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx - r * 0.3, by - r * 0.3, Math.max(0.4, r * 0.28), 0, TAU);
    ctx.fillStyle = `rgba(255,255,255,${(1 - age) * base * 0.55})`;
    ctx.fill();
  }
}

export function drawScene(ctx) {
  if (!world.w || !world.h) return;
  const pal = world.palette;
  const f = 0.46 + 0.54 * pal.light;

  ctx.clearRect(0, 0, world.w, world.h);
  drawBackdrop(ctx, pal);

  ctx.save();
  applyCamera(ctx);
  if (world.raysOn) {
    drawRays(ctx, pal);
    drawCaustics(ctx, pal);
  }
  drawSand(ctx, pal, f);
  drawPlants(ctx, world.plants, pal, false, f);
  drawDecorLayer(ctx);
  drawMotes(ctx, pal);
  drawAerator(ctx, pal);
  drawFood(ctx);
  drawCrumbs(ctx);

  const fish = world.fish.slice().sort((a, b) => a.y - b.y);
  for (const one of fish) drawFish(ctx, one, pal);

  // Rocks sit in front of the water column, so a fish tucked behind one
  // really does disappear from view.
  drawRocks(ctx, pal, f);
  drawDecorGhost(ctx);
  drawPlants(ctx, world.frontPlants, pal, true, f);
  drawDiver(ctx, pal);
  drawBubbles(ctx, pal);
  drawRipples(ctx, pal);
  drawSurface(ctx, pal);
  drawSelectionRing(ctx);
  ctx.restore();

  drawAtmosphere(ctx, pal);
  drawFirstPersonMask(ctx, pal);
  drawTankFrame(ctx);
  drawSelectionTag(ctx);
  drawLetterbox(ctx);
}
