// Tank camera: a 2D underwater camera with pan, zoom, tilt and six framings.
// The renderer applies one transform; the pointer is mapped back through the
// same transform so feeding and fish-picking stay accurate at any zoom.

import { emit } from "./events.js";
import {
  swimmer,
  enterSwim,
  leaveSwim,
  updateSwimmer,
  swimmerHead,
} from "./swimmer.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const CAMERA_MODES = [
  { id: "tank", label: "Tank view", note: "the whole aquarium" },
  { id: "free", label: "Free camera", note: "pan, zoom, tilt" },
  { id: "fp", label: "Dive view", note: "mouse-look with a swimmer's sway" },
  { id: "swim", label: "Swim with fish", note: "side-on · WASD / arrows or drag to swim" },
  { id: "swim3d", label: "3D swim", note: "true 3D · first or third person" },
  { id: "follow", label: "Follow a fish", note: "tracks your selected fish" },
  { id: "cinema", label: "Cinematic", note: "slow drifting wide shot" },
];

export const camera = {
  mode: "tank",
  w: 0,
  h: 0,
  x: 0,
  y: 0,
  zoom: 1,
  rot: 0,
  tx: 0,
  ty: 0,
  tzoom: 1,
  trot: 0,
  // user pan target for free / dive modes
  px: 0,
  py: 0,
  manualRot: 0,
  lookX: 0,
  lookY: 0,
  bobX: 0,
  bobY: 0,
  t: 0,
  bars: false,
  barsBack: false,
  swimFirst: false,
};

const SWIM_VIEW_KEY = "aquarium.swim.view.v1";
try {
  if (typeof localStorage !== "undefined") {
    camera.swimFirst = localStorage.getItem(SWIM_VIEW_KEY) === "first";
  }
} catch (err) {
  /* storage unavailable — keep the default */
}

const ZOOM_MIN = 1;
const ZOOM_MAX = 3.4;

function visualsSize(world) {
  camera.w = world.w;
  camera.h = world.h;
}

function clampPan(world) {
  const zoom = Math.max(1, camera.tzoom);
  const c = Math.abs(Math.cos(camera.trot));
  const s = Math.abs(Math.sin(camera.trot));
  const halfW = (camera.w * c + camera.h * s) / 2 / zoom;
  const halfH = (camera.h * c + camera.w * s) / 2 / zoom;
  camera.px =
    world.w <= halfW * 2 ? world.w / 2 : clamp(camera.px, halfW, world.w - halfW);
  camera.py =
    world.h <= halfH * 2 ? world.h / 2 : clamp(camera.py, halfH, world.h - halfH);
}

export function setCameraMode(mode, world) {
  const known = CAMERA_MODES.some((m) => m.id === mode);
  if (!known) return;
  const previous = camera.mode;
  if (previous === "swim" && mode !== "swim") leaveSwim();
  camera.mode = mode;
  visualsSize(world);
  if (mode === "tank") {
    camera.tzoom = 1;
    camera.trot = 0;
    camera.manualRot = 0;
    camera.px = world.w / 2;
    camera.py = world.h / 2;
  } else if (mode === "free") {
    camera.px = camera.x || world.w / 2;
    camera.py = camera.y || world.h / 2;
    camera.tzoom = Math.max(1.15, camera.tzoom);
    camera.trot = camera.manualRot;
  } else if (mode === "fp") {
    camera.px = camera.x || world.w / 2;
    camera.py = camera.y || world.h / 2;
    camera.tzoom = Math.max(1.85, camera.tzoom);
  } else if (mode === "swim") {
    enterSwim(world, camera.x || world.w / 2, camera.y || world.h / 2);
    camera.tzoom = Math.max(camera.swimFirst ? 2.3 : 1.95, camera.tzoom);
    camera.trot = 0;
    camera.manualRot = 0;
  } else if (mode === "swim3d") {
    camera.tzoom = 1;
    camera.trot = 0;
    camera.manualRot = 0;
  } else if (mode === "follow") {
    camera.tzoom = Math.max(1.8, camera.tzoom);
  } else if (mode === "cinema") {
    if (previous !== "cinema") camera.barsBack = camera.bars;
    camera.bars = true;
  }
  if (previous === "cinema" && mode !== "cinema") {
    camera.bars = !!camera.barsBack;
  }
  clampPan(world);
  emit("camera", { mode });
}

export function resetCamera(world) {
  if (camera.mode === "swim") leaveSwim();
  const wasCinema = camera.mode === "cinema";
  camera.mode = "tank";
  if (wasCinema) camera.bars = !!camera.barsBack;
  camera.zoom = 1;
  camera.rot = 0;
  camera.tzoom = 1;
  camera.trot = 0;
  camera.manualRot = 0;
  camera.x = world.w / 2;
  camera.y = world.h / 2;
  camera.tx = world.w / 2;
  camera.ty = world.h / 2;
  camera.px = world.w / 2;
  camera.py = world.h / 2;
  emit("camera", { mode: camera.mode });
}

export function setSwimPerspective(first) {
  camera.swimFirst = !!first;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SWIM_VIEW_KEY, camera.swimFirst ? "first" : "third");
    }
  } catch (err) {
    /* storage unavailable */
  }
  if (camera.mode === "swim") {
    camera.tzoom = camera.swimFirst ? 2.35 : 1.95;
  }
  emit("camera", { mode: camera.mode });
}

export function zoomTo(value) {
  camera.tzoom = clamp(value, ZOOM_MIN, ZOOM_MAX);
}

export function zoomBy(delta) {
  if (camera.mode === "tank" || camera.mode === "cinema" || camera.mode === "swim3d")
    return;
  zoomTo(camera.tzoom * (1 - delta * 0.0011));
}

export function rotateBy(radians) {
  if (
    camera.mode === "tank" ||
    camera.mode === "cinema" ||
    camera.mode === "follow" ||
    camera.mode === "swim" ||
    camera.mode === "swim3d"
  )
    return;
  camera.manualRot = clamp(camera.manualRot + radians, -0.55, 0.55);
}

/** Pan by a screen-space drag delta. */
export function panBy(dxScreen, dyScreen, world) {
  if (camera.mode !== "free" && camera.mode !== "fp") return;
  const zoom = Math.max(0.001, camera.zoom);
  const c = Math.cos(camera.rot);
  const s = Math.sin(camera.rot);
  // screen delta -> world delta (the inverse of the render transform)
  const wx = (dxScreen * c + dyScreen * s) / zoom;
  const wy = (-dxScreen * s + dyScreen * c) / zoom;
  camera.px -= wx;
  camera.py -= wy;
  clampPan(world);
}

export function focusFish(world, fish, mode = "follow") {
  if (!fish) return;
  world.selected = fish;
  setCameraMode(mode, world);
  camera.tzoom = Math.max(2, camera.tzoom);
  camera.px = fish.x;
  camera.py = fish.y;
  emit("selection", { fish });
}

export function updateCamera(dt, world) {
  visualsSize(world);
  camera.t += dt;
  if (swimmer.active) updateSwimmer(dt, world);

  switch (camera.mode) {
    case "tank": {
      camera.tx = world.w / 2;
      camera.ty = world.h / 2;
      camera.tzoom = 1;
      camera.trot = 0;
      break;
    }
    case "free": {
      camera.tx = camera.px;
      camera.ty = camera.py;
      camera.trot = camera.manualRot;
      clampPan(world);
      break;
    }
    case "fp": {
      const pointer = world.pointer;
      if (pointer && pointer.active) {
        const lx = clamp((pointer.x / Math.max(1, camera.w) - 0.5) * 2, -1, 1);
        const ly = clamp((pointer.y / Math.max(1, camera.h) - 0.5) * 2, -1, 1);
        camera.lookX += (lx * 0.34 - camera.lookX) * Math.min(1, dt * 1.8);
        camera.lookY += (ly * 64 - camera.lookY) * Math.min(1, dt * 1.6);
      } else {
        camera.lookX += (0 - camera.lookX) * Math.min(1, dt * 1.2);
        camera.lookY += (0 - camera.lookY) * Math.min(1, dt * 1.2);
      }
      camera.tx = camera.px;
      camera.ty = camera.py + camera.lookY;
      camera.trot = camera.manualRot + camera.lookX;
      camera.bobX = Math.sin(camera.t * 0.72) * 2.6;
      camera.bobY = Math.cos(camera.t * 0.54) * 2.1;
      clampPan(world);
      break;
    }
    case "swim3d": {
      camera.tx = camera.x;
      camera.ty = camera.y;
      camera.trot = 0;
      camera.bobX = 0;
      camera.bobY = 0;
      break;
    }
    case "swim": {
      const lead = camera.swimFirst ? 0.12 : 0.38;
      camera.tx = swimmer.x + swimmer.vx * lead;
      camera.ty = swimmer.y + swimmer.vy * (camera.swimFirst ? 0.08 : 0.18);
      camera.trot = 0;
      camera.bobX = camera.swimFirst ? Math.sin(swimmer.phase * 0.5) * 1.1 : 0;
      camera.bobY = camera.swimFirst ? Math.cos(swimmer.phase * 0.7) * 1.4 : 0;
      break;
    }
    case "follow": {
      const fish =
        world.selected && world.fish.includes(world.selected) ? world.selected : world.fish[0];
      if (fish) {
        camera.tx = fish.x + (fish.vx || 0) * 0.22;
        camera.ty = fish.y - camera.h * 0.04;
      }
      camera.trot = 0;
      camera.bobX = 0;
      camera.bobY = 0;
      break;
    }
    case "cinema": {
      const t = camera.t;
      camera.tx = world.w / 2 + Math.sin(t * 0.043) * world.w * 0.22;
      camera.ty = world.h * 0.47 + Math.cos(t * 0.031) * world.h * 0.12;
      camera.tzoom = 1.16 + 0.1 * Math.sin(t * 0.026);
      camera.trot = Math.sin(t * 0.019) * 0.035;
      camera.bobX = 0;
      camera.bobY = 0;
      break;
    }
    default:
      break;
  }

  if (camera.mode !== "fp" && camera.mode !== "swim") {
    camera.bobX += (0 - camera.bobX) * Math.min(1, dt * 3);
    camera.bobY += (0 - camera.bobY) * Math.min(1, dt * 3);
  }

  // Smooth follow — the camera never snaps between framings.
  const ease = Math.min(1, dt * 3.1);
  camera.x += (camera.tx - camera.x) * ease;
  camera.y += (camera.ty - camera.y) * ease;
  camera.zoom += (camera.tzoom - camera.zoom) * Math.min(1, dt * 3.4);
  camera.rot += (camera.trot - camera.rot) * Math.min(1, dt * 4);

  // Keep the view inside the glass once zoomed in.
  if (camera.zoom > 1.001) {
    const c = Math.abs(Math.cos(camera.rot));
    const s = Math.abs(Math.sin(camera.rot));
    const halfW = (camera.w * c + camera.h * s) / 2 / camera.zoom;
    const halfH = (camera.h * c + camera.w * s) / 2 / camera.zoom;
    camera.x = world.w <= halfW * 2 ? world.w / 2 : clamp(camera.x, halfW, world.w - halfW);
    camera.y = world.h <= halfH * 2 ? world.h / 2 : clamp(camera.y, halfH, world.h - halfH);
  }

  // In Swim mode the fish react to the diver instead of the mouse. Otherwise
  // the pointer keeps driving curiosity and feeding exactly as before.
  if (camera.mode === "swim" && swimmer.active) {
    world.pointerWorld = swimmerHead();
  } else if (world.pointer) {
    world.pointerWorld = world.pointer.active
      ? screenToWorld(world.pointer.x, world.pointer.y)
      : null;
  }
}

export function applyCamera(ctx) {
  ctx.translate(camera.w / 2 + camera.bobX, camera.h / 2 + camera.bobY);
  ctx.rotate(camera.rot);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);
}

export function screenToWorld(sx, sy) {
  const zoom = Math.max(0.001, camera.zoom);
  const dx = (sx - camera.w / 2 - camera.bobX) / zoom;
  const dy = (sy - camera.h / 2 - camera.bobY) / zoom;
  const c = Math.cos(camera.rot);
  const s = Math.sin(camera.rot);
  return {
    x: camera.x + dx * c + dy * s,
    y: camera.y - dx * s + dy * c,
  };
}

export function project(wx, wy) {
  const zoom = Math.max(0.001, camera.zoom);
  const dx = (wx - camera.x) * zoom;
  const dy = (wy - camera.y) * zoom;
  const c = Math.cos(camera.rot);
  const s = Math.sin(camera.rot);
  return {
    x: camera.w / 2 + camera.bobX + dx * c - dy * s,
    y: camera.h / 2 + camera.bobY + dx * s + dy * c,
  };
}

/** Nearest fish under a screen point, or null. */
export function pickFish(world, sx, sy) {
  const p = screenToWorld(sx, sy);
  let best = null;
  let bestD = Infinity;
  for (const fish of world.fish) {
    const dx = p.x - fish.x;
    const dy = p.y - fish.y;
    const ca = Math.cos(-fish.angle);
    const sa = Math.sin(-fish.angle);
    const lx = dx * ca - dy * sa;
    const ly = dx * sa + dy * ca;
    const rx = fish.size * 1.5 + 6;
    const ry = fish.size * 1.05 + 6;
    if ((lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1) {
      const d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        best = fish;
      }
    }
  }
  return best;
}
