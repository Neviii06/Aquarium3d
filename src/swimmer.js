// The snorkeler you control in Swim mode. It is a small, stateful "player"
// inside the same 2D world as the fish, so the camera, feeding and fish
// reactions all share one coordinate space.

import { on } from "./events.js";

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const swimmer = {
  active: false,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  angle: 0,
  size: 42,
  speed: 0,
  phase: 0,
  t: 0,
  bob: 0,
  target: null,
  keys: new Set(),
  stick: { x: 0, y: 0 },
};

const MOVE_KEYS = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

function bounds(world, x) {
  const s = world.scale || 1;
  return {
    minX: 30 * s,
    maxX: world.w - 30 * s,
    minY: world.surface + 56 * s,
    maxY: world.sand(x) - 34 * s,
  };
}

export function enterSwim(world, x, y) {
  const s = world.scale || 1;
  const first = !(swimmer.x > 0 && swimmer.y > 0);
  swimmer.active = true;
  swimmer.x = first ? x : swimmer.x;
  swimmer.y = first ? y : swimmer.y;
  const b = bounds(world, swimmer.x);
  swimmer.x = clamp(swimmer.x, b.minX, b.maxX);
  swimmer.y = clamp(swimmer.y, b.minY, Math.max(b.minY + 20, b.maxY));
  swimmer.vx = 0;
  swimmer.vy = 0;
  swimmer.speed = 0;
  swimmer.target = null;
  swimmer.keys.clear();
  swimmer.stick.x = 0;
  swimmer.stick.y = 0;
  swimmer.size = 42 * s;
  if (first) {
    swimmer.angle = 0;
    swimmer.phase = 0;
  }
}

export function leaveSwim() {
  swimmer.active = false;
  swimmer.target = null;
  swimmer.keys.clear();
  swimmer.stick.x = 0;
  swimmer.stick.y = 0;
  swimmer.vx = 0;
  swimmer.vy = 0;
}

/** Hold/drag target in world coordinates. */
export function setSwimTarget(x, y) {
  if (!swimmer.active) return;
  swimmer.target = { x, y };
}

export function clearSwimTarget() {
  swimmer.target = null;
}

/** Virtual joystick vector, each axis in -1..1. */
export function setSwimAxis(x, y) {
  swimmer.stick.x = clamp(Number(x) || 0, -1, 1);
  swimmer.stick.y = clamp(Number(y) || 0, -1, 1);
  if (Math.hypot(swimmer.stick.x, swimmer.stick.y) > 0.05) {
    swimmer.target = null;
  }
}

/** The point fish react to: just in front of the diver's mask. */
export function swimmerHead() {
  const reach = swimmer.size * 0.95;
  return {
    x: swimmer.x + Math.cos(swimmer.angle) * reach,
    y: swimmer.y + Math.sin(swimmer.angle) * reach,
  };
}

function keyAxes() {
  const k = swimmer.keys;
  let x = swimmer.stick.x;
  let y = swimmer.stick.y;
  if (k.has("KeyA") || k.has("ArrowLeft")) x -= 1;
  if (k.has("KeyD") || k.has("ArrowRight")) x += 1;
  if (k.has("KeyW") || k.has("ArrowUp")) y -= 1;
  if (k.has("KeyS") || k.has("ArrowDown")) y += 1;
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  return { x, y, any: len > 0.06 };
}

export function updateSwimmer(dt, world) {
  if (!swimmer.active) return;
  const s = world.scale || 1;
  const maxSpeed = 126 * s;
  swimmer.size = 42 * s;
  swimmer.t += dt;

  const axis = keyAxes();
  let desiredX = 0;
  let desiredY = 0;

  if (axis.any) {
    swimmer.target = null;
    desiredX = axis.x * maxSpeed;
    desiredY = axis.y * maxSpeed;
  } else if (swimmer.target) {
    const dx = swimmer.target.x - swimmer.x;
    const dy = swimmer.target.y - swimmer.y;
    const d = Math.hypot(dx, dy);
    if (d < 9 * s) {
      swimmer.target = null;
    } else {
      // Ease into the target instead of orbiting it at full speed.
      const sp = Math.min(maxSpeed, d * 2.4);
      desiredX = (dx / d) * sp;
      desiredY = (dy / d) * sp;
    }
  }

  const steering = axis.any || swimmer.target ? 4.2 : 2.1;
  const k = 1 - Math.exp(-dt * steering);
  swimmer.vx += (desiredX - swimmer.vx) * k;
  swimmer.vy += (desiredY - swimmer.vy) * k;

  swimmer.x += swimmer.vx * dt;
  swimmer.y += swimmer.vy * dt;

  const b = bounds(world, swimmer.x);
  if (swimmer.x < b.minX) {
    swimmer.x = b.minX;
    if (swimmer.vx < 0) swimmer.vx = 0;
  } else if (swimmer.x > b.maxX) {
    swimmer.x = b.maxX;
    if (swimmer.vx > 0) swimmer.vx = 0;
  }
  const maxY = Math.max(b.minY + 20, b.maxY);
  if (swimmer.y < b.minY) {
    swimmer.y = b.minY;
    if (swimmer.vy < 0) swimmer.vy = 0;
  } else if (swimmer.y > maxY) {
    swimmer.y = maxY;
    if (swimmer.vy > 0) swimmer.vy = 0;
  }

  swimmer.speed = Math.hypot(swimmer.vx, swimmer.vy);

  // Turn smoothly toward the direction of travel; hold the last heading when
  // treading water so the diver never spins in place.
  if (swimmer.speed > 6 * s) {
    const target = Math.atan2(swimmer.vy, swimmer.vx);
    let diff = ((target - swimmer.angle + Math.PI * 3) % TAU) - Math.PI;
    swimmer.angle += diff * Math.min(1, dt * 8);
  }

  swimmer.phase += dt * (3.6 + Math.min(1.5, swimmer.speed / maxSpeed) * 8);
}

function isTyping(event) {
  const el = event.target;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable === true
  );
}

export function initSwimJoystick() {
  const base = document.getElementById("stickBase");
  const knob = document.getElementById("stickKnob");
  if (!base || !knob) return;

  let activeId = null;

  const apply = (event) => {
    const rect = base.getBoundingClientRect();
    const limit = Math.max(18, rect.width * 0.3);
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > limit) {
      dx = (dx / len) * limit;
      dy = (dy / len) * limit;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    setSwimAxis(dx / limit, dy / limit);
  };

  const release = (event) => {
    if (activeId !== null && event.pointerId !== activeId) return;
    activeId = null;
    knob.style.transform = "translate(0px, 0px)";
    setSwimAxis(0, 0);
  };

  base.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    activeId = event.pointerId;
    try {
      base.setPointerCapture(event.pointerId);
    } catch (err) {
      /* ignore */
    }
    apply(event);
  });
  base.addEventListener("pointermove", (event) => {
    if (activeId !== event.pointerId) return;
    event.preventDefault();
    apply(event);
  });
  base.addEventListener("pointerup", release);
  base.addEventListener("pointercancel", release);
  base.addEventListener("lostpointercapture", release);

  on("camera", () => {
    if (swimmer.active) return;
    activeId = null;
    knob.style.transform = "translate(0px, 0px)";
    setSwimAxis(0, 0);
  });
}

export function initSwimInput() {
  window.addEventListener("keydown", (event) => {
    if (!swimmer.active || !MOVE_KEYS.has(event.code)) return;
    if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event)) return;
    const modal = document.getElementById("modal");
    if (modal && !modal.hidden) return;
    swimmer.keys.add(event.code);
    swimmer.target = null;
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    if (!MOVE_KEYS.has(event.code)) return;
    swimmer.keys.delete(event.code);
  });

  window.addEventListener("blur", () => swimmer.keys.clear());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) swimmer.keys.clear();
  });
}
