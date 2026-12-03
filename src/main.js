import { world, initWorld, resizeWorld, updateWorld } from "./world.js";
import { drawScene } from "./render.js";
import { initUI } from "./ui.js";
import { initCreatureStudio, restoreCreatures } from "./custom.js";
import { updateCamera } from "./camera.js";
import { initSwimInput, initSwimJoystick } from "./swimmer.js";
import {
  initSwim3D,
  enterSwim3D,
  leaveSwim3D,
  updateSwim3D,
  isSwim3DActive,
  resizeSwim3D,
} from "./swim3d.js";
import { on } from "./events.js";

const canvas = document.getElementById("tank");
const ctx = canvas.getContext("2d");

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(320, window.innerWidth);
  const height = Math.max(320, window.innerHeight);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!world.w) initWorld(width, height);
  else resizeWorld(width, height);
  resizeSwim3D();
}

resize();
window.addEventListener("resize", resize);

initCreatureStudio();
initSwimInput();
initSwim3D();
on("camera", (event) => {
  if (event.detail.mode === "swim3d") enterSwim3D();
  else leaveSwim3D();
});
initUI();
initSwimJoystick();
restoreCreatures().catch(() => {});

let last = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (!document.hidden) {
    updateCamera(dt, world);
    updateWorld(dt);
    if (isSwim3DActive()) updateSwim3D(dt);
    else drawScene(ctx);
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

document.addEventListener("visibilitychange", () => {
  last = performance.now();
});
