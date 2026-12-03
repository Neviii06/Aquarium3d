// A real 3D aquarium you can swim through. This is deliberately separate from
// the painted 2D tank: the 3D canvas only comes alive in "3D swim" mode, while
// the existing tank and side-on swim stay untouched.
//
// Coordinates: x = left/right, y = up, z = front/back. The diver's model faces
// local -z, so yaw 0 looks toward the back wall of the tank.

import * as THREE from "three";
import { world } from "./world.js";
import { camera as viewCamera } from "./camera.js";
import { swimmer } from "./swimmer.js";
import { on, emit } from "./events.js";
import { SAND_THEMES, PLANT_THEMES } from "./scenery.js";
import { design } from "./design.js";
import { DECOR_CATALOG } from "./decor.js";
import { SPECIES, resolvePalette } from "./species.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

const TANK = {
  halfW: 6.4,
  halfD: 4.8,
  ceiling: 5.9,
  playX: 5.7,
  playZ: 4.25,
  playMinY: 0.72,
  playMaxY: 5.15,
  camX: 6.15,
  camZ: 4.62,
  camMinY: 0.62,
  camMaxY: 5.66,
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
  "Space",
  "ShiftLeft",
  "ShiftRight",
]);

export const swim3d = {
  active: false,
  ready: false,
  error: false,
  first: false,
  started: false,
  t: 0,
  // 3D swim settings
  settings: {
    fishDensity: 8,
    showFish: true,
    showBubbles: true,
    showJoystick: true,
    joystickSensitivity: 1.0,
    // Multiplayer settings
    multiplayerEnabled: true,
    demoDiverCount: 2,
    showOtherDivers: true,
    ghostDiverOpacity: 0.4,
    multiplayerServerUrl: "",
    multiplayerLobbyCode: "",
  },
  pos: new THREE.Vector3(0, 2.2, 1.15),
  vel: new THREE.Vector3(),
  yaw: 0,
  pitch: -0.06,
  keys: new Set(),
  zoom: 1,
  drag: null,
  canvas: null,
  renderer: null,
  scene: null,
  camera: null,
  diver: null,
  fishRoot: null,
  fish: new Map(),
  bubbles: [],
  exhale: [],
  pellets: [],
  pelletMat: null,
  pelletTargets: new Map(),
  tube: null,
  shafts: [],
  blades: [],
  surface: null,
  surfaceGeo: null,
  caustic: null,
  causticTex: null,
  hemi: null,
  sun: null,
  headLight: null,
  diverLegs: [],
  diverArms: [],
  tmp: new THREE.Vector3(),
  tmp2: new THREE.Vector3(),
  oxygen: 1.0,
  oxygenMax: 1.0,
  oxygenDepletionRate: 0.005,
  oxygenRecoveryRate: 0.02,
  audioContext: null,
  underwaterGain: null,
  ambientPlaying: false,
  bubblePlaying: false,
  multiplayerEnabled: false,
  multiplayerSocket: null,
  multiplayerClientId: null,
  multiplayerIsHost: false,
  multiplayerLastSent: 0,
  multiplayerLastFishSnapshot: 0,
  networkFishActive: false,
  networkFishObjects: new Map(),
  networkFishTargets: new Map(),
  networkFishSignature: "",
  multiplayerPublishedFishSignature: "",
  multiplayerPlayers: [],
  multiplayerHostId: null,
  multiplayerDecorLocked: false,
  otherDivers: new Map(),
  diverModels: [],
};

// ------------------------------------------------------------------ settings

export function setSwim3DSetting(key, value) {
  if (key in swim3d.settings) {
    swim3d.settings[key] = value;
    // Persist to localStorage
    try {
      const settingsJson = JSON.stringify({
        fishDensity: swim3d.settings.fishDensity,
        showFish: swim3d.settings.showFish,
        showBubbles: swim3d.settings.showBubbles,
        showJoystick: swim3d.settings.showJoystick,
        joystickSensitivity: swim3d.settings.joystickSensitivity,
        multiplayerEnabled: swim3d.settings.multiplayerEnabled,
        demoDiverCount: swim3d.settings.demoDiverCount,
        showOtherDivers: swim3d.settings.showOtherDivers,
        ghostDiverOpacity: swim3d.settings.ghostDiverOpacity,
        multiplayerServerUrl: swim3d.settings.multiplayerServerUrl,
        first: swim3d.first,
      });
      localStorage.setItem("aquarium.swim3d.v1", settingsJson);
    } catch (e) {
      /* ignore quota errors */
    }
    // Apply immediately if active
    if (swim3d.active) {
      if (key === "showFish") {
        if (swim3d.fishRoot) swim3d.fishRoot.visible = value;
      } else if (key === "showBubbles") {
        for (const bubble of swim3d.bubbles) bubble.visible = value;
        for (const bubble of swim3d.exhale) bubble.visible = value;
      } else if (key === "fishDensity") {
        syncFish3D();
      }
    }
  }
}

export function getSwim3DSettings() {
  return { ...swim3d.settings };
}

// ------------------------------------------------------------------ helpers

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

function floorHeight(x, z) {
  return (
    Math.sin(x * 0.95 + 0.8) * 0.12 +
    Math.cos(z * 0.82 - 0.4) * 0.1 +
    Math.sin((x + z) * 0.47) * 0.055
  );
}

function frameColor() {
  if (design.frame === "black") return 0x1a232b;
  if (design.frame === "brass") return 0xb79242;
  if (design.frame === "glass") return 0x2b5260;
  return 0x4a2e1c;
}

function makeCanvasTexture(draw, size = 512) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext("2d"), size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// ------------------------------------------------------------------ scene

function buildRoom(root) {
  const sand = SAND_THEMES[world.sandTheme] || SAND_THEMES[0];
  const plants = PLANT_THEMES[world.plantTheme] || PLANT_THEMES[0];

  // Back glass with a shallow depth gradient.
  const wallTex = makeCanvasTexture((g, size) => {
    const grad = g.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, "#0d4052");
    grad.addColorStop(0.55, "#082c3c");
    grad.addColorStop(1, "#04141d");
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }, 256);
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(TANK.halfW * 2, TANK.ceiling),
    new THREE.MeshBasicMaterial({ map: wallTex, fog: true })
  );
  back.position.set(0, TANK.ceiling / 2, -TANK.halfD + 0.03);
  root.add(back);

  // Undulating sand floor.
  const floorGeo = new THREE.PlaneGeometry(
    TANK.halfW * 2 + 0.8,
    TANK.halfD * 2 + 0.8,
    72,
    54
  );
  floorGeo.rotateX(-Math.PI / 2);
  const fp = floorGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    fp.setY(i, floorHeight(fp.getX(i), fp.getZ(i)));
  }
  floorGeo.computeVertexNormals();
  const sandTex = makeCanvasTexture((g, size) => {
    g.fillStyle = sand.mid;
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 2600; i++) {
      const tone = Math.random();
      g.globalAlpha = 0.12 + Math.random() * 0.3;
      g.fillStyle = tone > 0.62 ? sand.top : tone > 0.25 ? sand.deep : sand.speck;
      const r = 0.6 + Math.random() * 2.4;
      g.beginPath();
      g.arc(Math.random() * size, Math.random() * size, r, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
  }, 512);
  sandTex.wrapS = sandTex.wrapT = THREE.RepeatWrapping;
  sandTex.repeat.set(4.2, 3.2);
  const floor = new THREE.Mesh(
    floorGeo,
    new THREE.MeshStandardMaterial({
      map: sandTex,
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0.02,
    })
  );
  floor.position.y = 0.02;
  root.add(floor);

  // A soft dappled caustic sheet floating just above the sand.
  swim3d.causticTex = makeCanvasTexture((g, size) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, size, size);
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 95; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 8 + Math.random() * 48;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, "rgba(255,255,255,0.24)");
      grad.addColorStop(0.46, "rgba(255,255,255,0.07)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
  }, 512);
  swim3d.causticTex.wrapS = swim3d.causticTex.wrapT = THREE.RepeatWrapping;
  swim3d.causticTex.repeat.set(2.1, 1.7);
  const causticMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(TANK.halfW * 2 + 1, TANK.halfD * 2 + 1),
    new THREE.MeshBasicMaterial({
      map: swim3d.causticTex,
      color: 0x9be8ff,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  causticMesh.rotation.x = -Math.PI / 2;
  causticMesh.position.y = 0.13;
  root.add(causticMesh);
  swim3d.caustic = causticMesh;

  // Side glass.
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x8fd6ff,
    transparent: true,
    opacity: 0.035,
    roughness: 0.08,
    metalness: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(TANK.halfD * 2, TANK.ceiling),
      glassMat
    );
    wall.rotation.y = Math.PI / 2;
    wall.position.set(side * TANK.halfW, TANK.ceiling / 2, 0);
    root.add(wall);
  }

  // Water surface seen from underneath.
  const surfaceGeo = new THREE.PlaneGeometry(
    TANK.halfW * 2 + 0.5,
    TANK.halfD * 2 + 0.5,
    24,
    20
  );
  surfaceGeo.rotateX(-Math.PI / 2);
  const surfaceMat = new THREE.MeshPhysicalMaterial({
    color: 0xa9ecff,
    transparent: true,
    opacity: 0.14,
    roughness: 0.16,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const surface = new THREE.Mesh(surfaceGeo, surfaceMat);
  surface.position.y = TANK.ceiling - 0.02;
  root.add(surface);
  swim3d.surface = surface;
  swim3d.surfaceGeo = surfaceGeo;

  // The tank's outer frame, just enough to read as an enclosure.
  const frameMat = new THREE.MeshStandardMaterial({
    color: frameColor(),
    roughness: 0.55,
    metalness: 0.2,
  });
  const bar = (w, h, d, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat);
    mesh.position.set(x, y, z);
    root.add(mesh);
  };
  const edge = 0.15;
  for (const z of [-TANK.halfD, TANK.halfD]) {
    bar(TANK.halfW * 2, edge, edge, 0, 0.04, z);
    bar(TANK.halfW * 2, edge, edge, 0, TANK.ceiling, z);
    bar(edge, TANK.ceiling, edge, -TANK.halfW, TANK.ceiling / 2, z);
    bar(edge, TANK.ceiling, edge, TANK.halfW, TANK.ceiling / 2, z);
  }
  for (const x of [-TANK.halfW, TANK.halfW]) {
    bar(edge, edge, TANK.halfD * 2, x, TANK.ceiling, 0);
    bar(edge, edge, TANK.halfD * 2, x, 0.04, 0);
  }

  // Rocks.
  const rockMat = new THREE.MeshStandardMaterial({
    color: sand.rock,
    roughness: 0.94,
    metalness: 0.03,
    flatShading: true,
  });
  const rockSpots = [
    [-5.1, -3.4, 1.05],
    [-4.35, 2.7, 0.7],
    [4.9, -3.6, 1.15],
    [4.35, 2.9, 0.75],
    [-2.7, -4.05, 0.62],
    [1.8, -4.15, 0.55],
    [5.55, 0.2, 0.7],
  ];
  for (const [x, z, size] of rockSpots) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), rockMat);
    rock.scale.set(size * rand(0.9, 1.3), size * rand(0.45, 0.8), size * rand(0.7, 1.1));
    rock.position.set(x, floorHeight(x, z) + size * 0.35, z);
    rock.rotation.set(rand(-0.2, 0.2), rand(0, TAU), rand(-0.15, 0.15));
    root.add(rock);
  }

  // Pebbles.
  const pebbleMat = new THREE.MeshStandardMaterial({
    color: sand.speck,
    roughness: 0.98,
    flatShading: true,
  });
  for (let i = 0; i < 34; i++) {
    const x = rand(-5.9, 5.9);
    const z = rand(-4.4, 4.4);
    const s = rand(0.03, 0.12);
    const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), pebbleMat);
    pebble.scale.set(s * rand(1, 1.8), s * 0.55, s);
    pebble.position.set(x, floorHeight(x, z) + s * 0.3, z);
    pebble.rotation.y = rand(0, TAU);
    root.add(pebble);
  }

  // Plants. Broad, swaying blades rooted around the back and sides.
  const plantSpots = [
    [-5.75, -3.8, 1.2],
    [-4.8, 2.9, 1.0],
    [-5.9, -0.5, 1.3],
    [5.55, -3.6, 1.15],
    [4.7, 3.3, 0.95],
    [5.85, 0.7, 1.25],
    [-3.5, -4.25, 1.0],
    [3.3, -4.3, 1.1],
    [-1.7, -4.3, 0.8],
    [1.55, -4.25, 0.85],
    [-2.9, -4.35, 1.05],
    [0.1, -4.35, 0.9],
    [2.8, -4.35, 1.0],
  ];
  const bladeMaterials = plants.colors.map(
    (color) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.82,
        metalness: 0.02,
        side: THREE.DoubleSide,
      })
  );
  for (const [x, z, scale] of plantSpots) {
    const plant = new THREE.Group();
    plant.position.set(x, floorHeight(x, z), z);
    const blades = 5 + Math.floor(Math.random() * 4);
    for (let i = 0; i < blades; i++) {
      const height = rand(1.15, 2.8) * scale;
      const geo = new THREE.PlaneGeometry(rand(0.2, 0.4), height, 1, 10);
      geo.translate(0, height / 2, 0);
      const pos = geo.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const u = (pos.getY(v) + height / 2) / height;
        pos.setX(v, pos.getX(v) * (1 - u * 0.55));
        pos.setZ(v, Math.sin(u * 1.7) * 0.1);
      }
      geo.computeVertexNormals();
      const blade = new THREE.Mesh(
        geo,
        bladeMaterials[i % bladeMaterials.length]
      );
      blade.position.set(rand(-0.28, 0.28), 0, rand(-0.24, 0.24));
      blade.rotation.y = rand(-1.1, 1.1);
      blade.userData.baseZ = rand(-0.13, 0.13);
      blade.userData.baseX = rand(-0.08, 0.08);
      blade.userData.phase = rand(0, TAU);
      blade.userData.speed = rand(0.55, 1.05);
      plant.add(blade);
      swim3d.blades.push(blade);
    }
    root.add(plant);
  }

  // A few coral fingers for warmth.
  const coralMat = new THREE.MeshStandardMaterial({
    color: 0xff8d70,
    roughness: 0.75,
    metalness: 0.03,
    emissive: 0x5d1d16,
    emissiveIntensity: 0.22,
  });
  const coralSpots = [
    [-3.9, 3.6, 0.7],
    [2.6, 3.75, 0.55],
    [-0.4, -4.35, 0.45],
  ];
  for (const [x, z, scale] of coralSpots) {
    const coral = new THREE.Group();
    coral.position.set(x, floorHeight(x, z), z);
    for (let i = 0; i < 7; i++) {
      const h = rand(0.35, 1.05) * scale;
      const finger = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.09, h, 6),
        coralMat
      );
      finger.position.set(rand(-0.3, 0.3), h / 2, rand(-0.25, 0.25));
      finger.rotation.z = rand(-0.42, 0.42);
      finger.rotation.x = rand(-0.3, 0.3);
      coral.add(finger);
    }
    root.add(coral);
  }

  // Broad shafts of light from the surface.
  const rayMat = new THREE.MeshBasicMaterial({
    color: 0xc4f2ff,
    transparent: true,
    opacity: 0.035,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 7; i++) {
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 0.35, TANK.ceiling + 1, 14, 1, true),
      rayMat.clone()
    );
    shaft.position.set(rand(-4.6, 4.6), TANK.ceiling / 2, rand(-3.7, 3.4));
    shaft.rotation.z = rand(-0.12, 0.12);
    shaft.rotation.x = rand(-0.05, 0.05);
    shaft.scale.x = rand(0.5, 1.2);
    shaft.userData.phase = rand(0, TAU);
    shaft.userData.baseOpacity = rand(0.018, 0.045);
    root.add(shaft);
    swim3d.shafts.push(shaft);
  }
}

// ------------------------------------------------------------------ diver

function buildDiver({ registerAsLocal = true } = {}) {
  const group = new THREE.Group();
  const modelArms = [];
  const modelLegs = [];
  const suit = new THREE.MeshStandardMaterial({
    color: 0x14546b,
    roughness: 0.5,
    metalness: 0.25,
  });
  const suitDark = new THREE.MeshStandardMaterial({
    color: 0x082a3a,
    roughness: 0.55,
    metalness: 0.2,
  });
  const skin = new THREE.MeshStandardMaterial({
    color: 0xd9a77f,
    roughness: 0.72,
  });
  const orange = new THREE.MeshStandardMaterial({
    color: 0xff8a3d,
    roughness: 0.55,
    metalness: 0.12,
  });
  const brass = new THREE.MeshStandardMaterial({
    color: 0xc7973d,
    roughness: 0.35,
    metalness: 0.7,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x69dff2,
    roughness: 0.1,
    metalness: 0.35,
    emissive: 0x0b7386,
    emissiveIntensity: 0.5,
  });

  // Torso lies along z, head toward -z.
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.62, 6, 12), suit);
  torso.rotation.x = Math.PI / 2;
  torso.scale.set(1.1, 0.92, 1.02);
  torso.position.z = 0.05;
  group.add(torso);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.1, 12), suitDark);
  belt.rotation.x = Math.PI / 2;
  belt.position.z = -0.18;
  group.add(belt);

  // Head and hood.
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.215, 16, 12), suitDark);
  hood.scale.set(1.08, 1.02, 1.0);
  hood.position.set(0, 0.13, -0.66);
  group.add(hood);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), skin);
  head.position.set(0, 0.12, -0.73);
  group.add(head);
  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), glass);
  mask.scale.set(1.15, 0.62, 0.4);
  mask.position.set(0, 0.04, -0.845);
  group.add(mask);
  const maskRim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.025, 6, 16), suitDark);
  maskRim.scale.set(1.12, 0.64, 1);
  maskRim.position.set(0, 0.04, -0.83);
  group.add(maskRim);

  // Snorkel and regulator.
  const snorkel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.56, 8),
    brass
  );
  snorkel.position.set(0.2, 0.22, -0.66);
  snorkel.rotation.z = -0.18;
  group.add(snorkel);
  const regulator = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), suitDark);
  regulator.position.set(0.045, -0.04, -0.86);
  group.add(regulator);

  // Twin air cylinders on the back with a small harness plate.
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.62), suitDark);
  plate.position.set(0, 0.16, 0.1);
  group.add(plate);
  for (const side of [-1, 1]) {
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.55, 12),
      brass
    );
    tank.rotation.x = Math.PI / 2;
    tank.position.set(side * 0.11, 0.25, 0.14);
    group.add(tank);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.035, 12), suitDark);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(side * 0.11, 0.25, -0.15);
    group.add(cap);
  }
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), suitDark);
  valve.position.set(0, 0.36, -0.1);
  group.add(valve);

  // Arms, pivoting at the shoulders. The right hand has a real grip pose
  // around the food canister; the canister is parented to that hand so it
  // follows every swim animation instead of hovering beside the fingers.
  let rightHand = null;
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.27, -0.005, -0.32);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.34, 4, 8), suit);
    arm.rotation.x = -Math.PI / 2;
    arm.position.z = -0.2;
    shoulder.add(arm);

    const handGroup = new THREE.Group();
    handGroup.position.set(0, 0, -0.45);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), skin);
    palm.scale.set(1.0, 0.78, 1.25);
    palm.position.set(0, 0, 0.015);
    handGroup.add(palm);

    if (side === 1) {
      rightHand = handGroup;
      // Four curled fingers cross the front of the bottle; a thumb braces it
      // from the opposite side. These simple shapes read clearly at aquarium scale.
      const fingerGeo = new THREE.CapsuleGeometry(0.018, 0.075, 3, 6);
      for (let i = 0; i < 4; i++) {
        const finger = new THREE.Mesh(fingerGeo, skin);
        finger.rotation.z = Math.PI / 2;
        finger.position.set(0.025, -0.045 + i * 0.03, -0.075);
        finger.scale.set(1, 1, 0.9);
        handGroup.add(finger);
      }
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.075, 3, 6), skin);
      thumb.rotation.set(0.2, 0, -0.72);
      thumb.position.set(-0.075, 0.005, -0.025);
      handGroup.add(thumb);

      // Generic fish-food canister: clear PET body, visible brown pellets,
      // ribbed screw cap, tamper ring, and a restrained unbranded label.
      const tubeGroup = new THREE.Group();
      tubeGroup.position.set(0.015, 0.015, 0.005);
      tubeGroup.rotation.set(0.04, 0, -0.08);
      const plastic = new THREE.MeshPhysicalMaterial({
        color: 0xd9edf0, roughness: 0.16, metalness: 0,
        transparent: true, opacity: 0.42, transmission: 0.48,
        thickness: 0.18, clearcoat: 1, clearcoatRoughness: 0.12,
        side: THREE.DoubleSide,
      });
      const darkCap = new THREE.MeshStandardMaterial({ color: 0x172c35, roughness: 0.36, metalness: 0.18 });
      const capRidge = new THREE.MeshStandardMaterial({ color: 0x38525a, roughness: 0.42, metalness: 0.24 });
      const foodMat = new THREE.MeshStandardMaterial({ color: 0x704326, roughness: 0.92 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.36, 24, 1, true), plastic);
      tubeGroup.add(body);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.025, 24), plastic);
      base.position.y = -0.18;
      tubeGroup.add(base);
      const shoulderRing = new THREE.Mesh(new THREE.CylinderGeometry(0.067, 0.078, 0.035, 24), plastic);
      shoulderRing.position.y = 0.185;
      tubeGroup.add(shoulderRing);
      const tamperBand = new THREE.Mesh(new THREE.CylinderGeometry(0.067, 0.067, 0.025, 24), capRidge);
      tamperBand.position.y = 0.212;
      tubeGroup.add(tamperBand);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.085, 24), darkCap);
      cap.position.y = 0.265;
      tubeGroup.add(cap);
      for (let i = 0; i < 12; i++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.064, 0.006), capRidge);
        const a = (i / 12) * Math.PI * 2;
        rib.position.set(Math.cos(a) * 0.066, 0.265, Math.sin(a) * 0.066);
        tubeGroup.add(rib);
      }
      const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.059, 0.059, 0.012, 24), darkCap);
      capTop.position.y = 0.314;
      tubeGroup.add(capTop);

      // A small printed front label, generic and unbranded.
      const labelCanvas = document.createElement('canvas');
      labelCanvas.width = 256; labelCanvas.height = 128;
      const ctx = labelCanvas.getContext('2d');
      ctx.fillStyle = '#e8dfc8'; ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = '#1e6673'; ctx.fillRect(0, 0, 256, 25);
      ctx.fillStyle = '#f6f3e9'; ctx.font = 'bold 17px Arial'; ctx.textAlign = 'center';
      ctx.fillText('AQUATIC NUTRITION', 128, 18);
      ctx.fillStyle = '#253b40'; ctx.font = 'bold 29px Arial';
      ctx.fillText('FISH FOOD', 128, 66);
      ctx.fillStyle = '#765035'; ctx.font = '16px Arial';
      ctx.fillText('SINKING PELLETS', 128, 91);
      ctx.fillStyle = '#b18a55'; ctx.fillRect(22, 104, 212, 5);
      const labelTexture = new THREE.CanvasTexture(labelCanvas);
      labelTexture.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Mesh(
        new THREE.CylinderGeometry(0.079, 0.079, 0.105, 24, 1, true, -Math.PI * 0.36, Math.PI * 0.72),
        new THREE.MeshStandardMaterial({ map: labelTexture, roughness: 0.8, side: THREE.DoubleSide })
      );
      label.position.y = -0.005;
      tubeGroup.add(label);

      // Individual short brown pellets visible through the clear plastic.
      const innerPelletGeo = new THREE.CapsuleGeometry(0.012, 0.028, 3, 6);
      for (let i = 0; i < 24; i++) {
        const food = new THREE.Mesh(innerPelletGeo, foodMat);
        food.position.set(rand(-0.038, 0.038), rand(-0.15, 0.105), rand(-0.038, 0.038));
        food.rotation.set(rand(-0.7, 0.7), rand(0, Math.PI), rand(-0.7, 0.7));
        tubeGroup.add(food);
      }
      handGroup.add(tubeGroup);
      if (registerAsLocal) swim3d.tube = tubeGroup;
    } else {
      const fingers = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), skin);
      fingers.position.set(0, 0, -0.045);
      handGroup.add(fingers);
    }

    shoulder.add(handGroup);
    shoulder.userData.side = side;
    group.add(shoulder);
    modelArms.push(shoulder);
    if (registerAsLocal) swim3d.diverArms.push(shoulder);
  }

  // Keep a reference to the actual grip for debugging and future hand poses.
  group.userData.foodGrip = rightHand;

  // Legs and fins trailing behind.
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.12, -0.01, 0.35);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.55, 4, 8), suit);
    leg.rotation.x = Math.PI / 2;
    leg.position.z = 0.31;
    hip.add(leg);
    const fin = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), orange);
    fin.scale.set(0.13, 0.026, 0.24);
    fin.position.z = 0.72;
    fin.rotation.x = -0.13;
    hip.add(fin);
    hip.userData.side = side;
    group.add(hip);
    modelLegs.push(hip);
    if (registerAsLocal) swim3d.diverLegs.push(hip);
  }

  group.userData.animationArms = modelArms;
  group.userData.animationLegs = modelLegs;
  group.scale.setScalar(0.98);
  return group;
}

// ------------------------------------------------------------------ fish

const forwardAxis = new THREE.Vector3(1, 0, 0);

function tailShape(shape) {
  const s = new THREE.Shape();
  const tl = shape.tail || 1;
  const sp = shape.tailSpread || 0.4;
  if (shape.tailType === "fork") {
    s.moveTo(0, 0);
    s.lineTo(-tl, -sp);
    s.lineTo(-tl * 0.57, 0);
    s.lineTo(-tl, sp);
    s.closePath();
  } else {
    s.moveTo(0, 0);
    s.bezierCurveTo(-tl * 0.4, -sp, -tl * 1.05, -sp * 0.92, -tl * 1.02, 0);
    s.bezierCurveTo(-tl * 1.05, sp * 0.92, -tl * 0.4, sp, 0, 0);
    s.closePath();
  }
  return s;
}

function buildFishModel(fish) {
  const group = new THREE.Group();
  group.rotation.order = "YXZ";
  const entry = {
    fish,
    group,
    phase: rand(0, TAU),
    speed: rand(0.36, 0.72),
    target: new THREE.Vector3(),
    timer: rand(1.5, 4.5),
    tail: null,
    pectorals: [],
    dir: new THREE.Vector3(1, 0, 0),
    userData: { interaction: 0 },
    // fed/approached or chased/away
  };

  if (fish.isCustom) {
    const custom = fish.custom || {};
    const image = custom.canvas;
    if (image && image.width) {
      const texture = new THREE.CanvasTexture(image);
      texture.colorSpace = THREE.SRGBColorSpace;
      const aspect = image.height / image.width;
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(2, Math.max(0.8, 2 * aspect)),
        new THREE.MeshStandardMaterial({
          map: texture,
          transparent: true,
          alphaTest: 0.06,
          side: THREE.DoubleSide,
          roughness: 0.6,
          metalness: 0.05,
        })
      );
      entry.custom = true;
      group.add(plane);
    } else {
      const fallback = new THREE.Mesh(
        new THREE.SphereGeometry(1, 12, 10),
        new THREE.MeshStandardMaterial({ color: custom.avgColor || 0x8fd6ff })
      );
      fallback.scale.set(1, 0.5, 0.3);
      group.add(fallback);
    }
  } else {
    const def = fish.def;
    const pal = fish.palette || def.palette;
    const shape = def.shape;
    const h = shape.height || 0.6;

    // Body with a back/body/belly gradient baked into vertex colours.
    const bodyGeo = new THREE.SphereGeometry(1, 20, 14);
    const pos = bodyGeo.attributes.position;
    const colors = [];
    const back = new THREE.Color(pal.back);
    const body = new THREE.Color(pal.body);
    const belly = new THREE.Color(pal.belly);
    for (let i = 0; i < pos.count; i++) {
      const y = clamp(pos.getY(i), -1, 1);
      const c = body.clone();
      if (y >= 0) c.lerp(back, Math.pow(y, 0.72));
      else c.lerp(belly, Math.pow(-y, 0.8));
      colors.push(c.r, c.g, c.b);
    }
    bodyGeo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const bodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.4,
      metalness: 0.14,
      emissive: new THREE.Color(pal.body),
      emissiveIntensity: 0.045,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.scale.set(1, h * 0.62, 0.35);
    group.add(bodyMesh);

    // Tail.
    const tailMat = new THREE.MeshStandardMaterial({
      color: pal.fin,
      roughness: 0.45,
      metalness: 0.08,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
      emissive: new THREE.Color(pal.accent),
      emissiveIntensity: 0.08,
    });
    const tailPivot = new THREE.Group();
    tailPivot.position.x = -0.81;
    const tail = new THREE.Mesh(new THREE.ShapeGeometry(tailShape(shape), 8), tailMat);
    tailPivot.add(tail);
    group.add(tailPivot);
    entry.tail = tailPivot;

    // Dorsal fin.
    const dorsalShape = new THREE.Shape();
    dorsalShape.moveTo(0.26, 0);
    dorsalShape.quadraticCurveTo(-0.02, 0.36 + (shape.dorsal || 0.3) * 0.5, -0.56, 0.16);
    dorsalShape.quadraticCurveTo(-0.24, 0.04, 0.26, 0);
    const dorsal = new THREE.Mesh(new THREE.ShapeGeometry(dorsalShape, 6), tailMat);
    dorsal.position.set(0, h * 0.4, 0);
    group.add(dorsal);

    // Pectoral fins.
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), tailMat);
      fin.scale.set(0.25, 0.035, 0.13);
      fin.position.set(0.2, -0.04, side * 0.34);
      fin.userData.side = side;
      group.add(fin);
      entry.pectorals.push(fin);
    }

    // Bands / stripes.
    if (shape.pattern === "bands" || shape.pattern === "stripes") {
      const bandMat = new THREE.MeshStandardMaterial({
        color: shape.pattern === "bands" ? pal.accent : pal.accent,
        roughness: 0.5,
        metalness: 0.08,
        transparent: shape.pattern === "stripes",
        opacity: shape.pattern === "stripes" ? 0.55 : 0.94,
      });
      for (const bx of [0.38, -0.08, -0.55]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(1, 0.055, 5, 14), bandMat);
        band.rotation.y = Math.PI / 2;
        band.scale.set(0.36, h * 0.6, 1);
        band.position.x = bx;
        group.add(band);
      }
    } else if (shape.pattern === "neon") {
      const stripMat = new THREE.MeshStandardMaterial({
        color: pal.accent,
        emissive: new THREE.Color(pal.accent),
        emissiveIntensity: 0.4,
        roughness: 0.35,
      });
      for (const side of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.045, 0.018), stripMat);
        strip.position.set(-0.02, 0.0, side * 0.355);
        group.add(strip);
      }
    } else if (shape.pattern === "spots") {
      const spotMat = new THREE.MeshStandardMaterial({
        color: pal.accent,
        roughness: 0.65,
        transparent: true,
        opacity: 0.65,
      });
      for (let i = 0; i < 9; i++) {
        const spot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), spotMat);
        spot.position.set(rand(-0.7, 0.7), rand(-0.25, 0.3), (i % 2 ? 1 : -1) * 0.35);
        group.add(spot);
      }
    }

    // Eyes and mouth.
    const white = new THREE.MeshStandardMaterial({
      color: 0xf4fdff,
      roughness: 0.2,
    });
    const pupil = new THREE.MeshStandardMaterial({
      color: pal.eye,
      roughness: 0.3,
    });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 8), white);
      eye.position.set(0.7, h * 0.25, side * 0.305);
      group.add(eye);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), pupil);
      dot.position.set(0.73, h * 0.25, side * 0.345);
      group.add(dot);
    }
    const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), pupil);
    mouth.position.set(0.985, -0.02, 0);
    group.add(mouth);
  }

  const length = clamp(fish.size * 0.047, 0.42, 1.75);
  group.scale.setScalar(length / 2);
  return entry;
}

function disposeEntry(entry) {
  entry.group.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry?.dispose();
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.map?.dispose();
      mat.dispose();
    }
  });
  swim3d.fishRoot.remove(entry.group);
}

function syncFish3D() {
  if (!swim3d.fishRoot) return;
  const sourceFish = swim3d.networkFishObjects.size
    ? [...swim3d.networkFishObjects.keys()]
    : world.fish;
  const alive = new Set(sourceFish);
  for (const [fish, entry] of swim3d.fish) {
    if (!alive.has(fish)) {
      disposeEntry(entry);
      swim3d.fish.delete(fish);
    }
  }
  for (const fish of sourceFish) {
    if (swim3d.fish.has(fish)) continue;
    const entry = buildFishModel(fish);
    // Start each fish at a comfortable spot, biased into the water ahead of
    // the diver so the tank feels populated immediately.
    const ahead = Math.random() < 0.82;
    entry.group.position.set(
      clamp(swim3d.pos.x + rand(-3.1, 3.1), -TANK.playX + 0.4, TANK.playX - 0.4),
      rand(TANK.playMinY + 0.3, TANK.playMaxY - 0.3),
      ahead
        ? clamp(swim3d.pos.z - rand(1.5, 3.9), -TANK.playZ + 0.4, TANK.playZ - 0.4)
        : clamp(swim3d.pos.z + rand(1.8, 3.2), -TANK.playZ + 0.4, TANK.playZ - 0.4)
    );
    pickFishTarget(entry, true);
    entry.dir.copy(entry.target).sub(entry.group.position).normalize();
    swim3d.fishRoot.add(entry.group);
    swim3d.fish.set(fish, entry);
  }
}

function pickFishTarget(entry, initial = false) {
  const p = swim3d.tmp.set(0, 0, 0);
  const curious =
    Math.random() < 0.3 + (entry.fish.traits?.curiosity ?? 0.5) * 0.4;
  const bold = entry.fish.traits?.bold ?? 0.5;
  const social = entry.fish.traits?.social ?? 0.5;
  const energy = entry.fish.traits?.energy ?? 0.7;

  // Personality-based targeting: curious fish approach, shy fish flee.
  let baseRadius;
  if (!initial && swim3d.active) {
    // Adjust how close/far fish target based on personality.
    // Curious (high curiosity) → closer; shy/afraid (low bold) → farther.
    const curiosityWeight = (entry.fish.traits?.curiosity ?? 0.5);
    const boldWeight = 1 - (entry.fish.traits?.bold ?? 0.5);
    const radiusRange = rand(1.8, 3.3);
    baseRadius = radiusRange * (0.7 + 0.3 * curiosityWeight - 0.3 * boldWeight);

    // Social fish may group near the diver.
    if (social > 0.7 && Math.random() < 0.4) {
      // Add a social offset toward the diver's forward direction.
      const angle = swim3d.yaw + rand(-0.5, 0.5);
      const socialDist = rand(1.0, 2.5);
      p.set(
        swim3d.pos.x - Math.sin(angle) * socialDist,
        swim3d.pos.y + rand(-0.3, 0.6),
        swim3d.pos.z - Math.cos(angle) * socialDist
      );
    }

    // Drift close enough to be seen, mostly inside the diver's forward view.
    const angle = swim3d.yaw + rand(-1.05, 1.05);
    const radius = baseRadius || rand(1.8, 3.3);
    p.set(
      swim3d.pos.x - Math.sin(angle) * radius,
      swim3d.pos.y + rand(-0.8, 0.95),
      swim3d.pos.z - Math.cos(angle) * radius
    );
  } else {
    p.set(
      rand(-TANK.playX + 0.3, TANK.playX - 0.3),
      rand(TANK.playMinY + 0.2, TANK.playMaxY - 0.2),
      rand(-TANK.playZ + 0.3, TANK.playZ - 0.3)
    );
  }
  p.x = clamp(p.x, -TANK.playX, TANK.playX);
  p.y = clamp(p.y, TANK.playMinY, TANK.playMaxY);
  p.z = clamp(p.z, -TANK.playZ, TANK.playZ);
  entry.target.copy(p);
  entry.timer = rand(2.5, 6);
}

function updateFish(dt, withPellets = false) {
  // Spatial buckets avoid comparing every fish with every other fish (O(n²)).
  // A 4-unit cell is enough because schooling only considers neighbors < 4 units away.
  const schoolGrid = new Map();
  const cellKey = (x, y, z) => `${Math.floor(x / 4)},${Math.floor(y / 4)},${Math.floor(z / 4)}`;
  for (const entry of swim3d.fish.values()) {
    const p = entry.group.position; const key = cellKey(p.x, p.y, p.z);
    if (!schoolGrid.has(key)) schoolGrid.set(key, []);
    schoolGrid.get(key).push(entry);
  }
  for (const entry of swim3d.fish.values()) {
    const pos = entry.group.position;
    // Networked fish use this same local steering simulation as offline fish:
    // personality, diver reactions, schooling and food-seeking stay alive.
    entry.timer -= dt;
    const distance = pos.distanceTo(entry.target);
    if (entry.timer <= 0 || distance < 0.45) pickFishTarget(entry);

    const desired = swim3d.tmp.copy(entry.target).sub(pos);
    const len = desired.length();
    if (len > 0.001) desired.multiplyScalar(entry.speed / len);

    // Pellet chasing: fish are attracted to nearby pellets.
    if (withPellets && swim3d.pellets.length) {
      let nearest = null;
      let nearestDist = Infinity;
      for (const pellet of swim3d.pellets) {
        if (pellet.userData.eaten) continue;
        const d = pos.distanceTo(pellet.position);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = pellet;
        }
      }
      if (nearest && nearestDist < 8) {
        const pelletDir = swim3d.tmp2.copy(nearest.position).sub(pos);
        const pd = pelletDir.length();
        if (pd > 0.001) {
          pelletDir.multiplyScalar((entry.speed * 2.5) / pd);
          desired.add(pelletDir);
          // Eat pellet if close enough.
          if (pd < 0.4) {
            nearest.userData.eaten = true;
            if (nearest.userData.networked) sendPelletEaten(nearest.userData.networkId);
            entry.fish.hunger = Math.max(0, entry.fish.hunger - 0.5);
            entry.fish.excite = Math.min(1, (entry.fish.excite || 0) + 0.6);
            entry.fish.meals = (entry.fish.meals || 0) + 1;
            // Remember that this fish was fed.
            entry.userData.interaction = Math.max(entry.userData.interaction, 1);
            // Trigger feeding response visual: scale up + particle burst.
            entry.userData.feedFlash = 1.0;
            playFeedSound();
            entry.userData.feedParticles = [];
            for (let i = 0; i < 8; i++) {
              entry.userData.feedParticles.push({
                x: pos.x,
                y: pos.y,
                z: pos.z,
                vx: rand(-1.2, 1.2),
                vy: rand(0.5, 2.0),
                vz: rand(-1.2, 1.2),
                life: 1.0,
                size: rand(0.03, 0.08),
              });
            }
            if (typeof world.recordMeal === "function") {
              world.recordMeal(entry.fish);
            }
          }
        }
      }
    }

    // Personality-based approach/avoidance: curious fish come close,
    // shy/afraid fish keep their distance.
    const curiosity = entry.fish.traits?.curiosity ?? 0.5;
    const bold = entry.fish.traits?.bold ?? 0.5;
    const baseProtect = swim3d.first ? 1.15 : 1.65;
    // High curiosity → smaller protect radius; low bold → larger protect radius.
    const protect = baseProtect * (1.0 - curiosity * 0.45 + (1 - bold) * 0.6);
    const away = swim3d.tmp2.copy(pos).sub(swim3d.pos);
    const near = away.length();
    if (near < protect) {
      const push = (protect - near) * (1.8 + (1 - bold) * 1.2);
      away.normalize().multiplyScalar(push);
      desired.add(away);
    }
    // Curious fish actively approach the diver.
    if (curiosity > 0.75 && near > protect * 0.6) {
      const approach = swim3d.tmp2.copy(swim3d.pos).sub(pos).normalize().multiplyScalar(0.3 * curiosity);
      desired.add(approach);
    }
    // Fish memory: fed fish approach more; chased fish keep farther.
    const memFactor = entry.userData.interaction || 0;
    if (memFactor > 0) {
      // Fed fish (positive interaction) reduce their protect radius, making them approach.
      const memRadiusReduction = memFactor * 0.2;
      const adjProtect = protect * (1 - memRadiusReduction);
      if (near < adjProtect) {
        const push = (adjProtect - near) * (1.8 + (1 - bold) * 1.2);
        away.normalize().multiplyScalar(push);
        desired.add(away);
      }
      if (curiosity > 0.75 && near > adjProtect * 0.6) {
        const approach = swim3d.tmp2.copy(swim3d.pos).sub(pos).normalize().multiplyScalar(0.3 * curiosity * (1 + memFactor * 0.5));
        desired.add(approach);
      }
    }

  // Fish schooling behavior: fish tend to school together.
    // Compute schooling forces only for fish that are close to others.
    const nearbyFish = [];
    const cx = Math.floor(pos.x / 4), cy = Math.floor(pos.y / 4), cz = Math.floor(pos.z / 4);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
      const bucket = schoolGrid.get(`${gx},${gy},${gz}`) || [];
      for (const other of bucket) {
        if (other === entry) continue;
        const d = pos.distanceTo(other.group.position);
        if (d < 4.0) nearbyFish.push({ fish: other, dist: d });
      }
    }
    if (nearbyFish.length >= 2) {
      // Separation: steer away from close neighbors
      let sepX = 0, sepY = 0, sepZ = 0;
      let aliX = 0, aliY = 0, aliZ = 0;
      let cohX = 0, cohY = 0, cohZ = 0;
      let count = 0;
      for (const n of nearbyFish) {
        const on = n.fish.group.position;
        const diff = new THREE.Vector3().subVectors(pos, on);
        const nd = n.dist || 1;
        // Separation: steer away
        diff.divideScalar(nd);
        sepX += diff.x; sepY += diff.y; sepZ += diff.z;
        // Alignment: steer toward average direction
        aliX += n.fish.dir.x; aliY += n.fish.dir.y; aliZ += n.fish.dir.z;
        // Cohesion: steer toward average position
        cohX += on.x; cohY += on.y; cohZ += on.z;
        count++;
      }
      if (count > 0) {
        sepX /= count; sepY /= count; sepZ /= count;
        aliX /= count; aliY /= count; aliZ /= count;
        cohX /= count; cohY /= count; cohZ /= count;
        // Apply forces (scaled by speed)
        const sepForce = new THREE.Vector3(sepX, sepY, sepZ).multiplyScalar(entry.speed * 0.5);
        const aliForce = new THREE.Vector3(aliX, aliY, aliZ).multiplyScalar(entry.speed * 0.3);
        const cohForce = new THREE.Vector3(cohX - pos.x, cohY - pos.y, cohZ - pos.z).multiplyScalar(entry.speed * 0.4);
        desired.add(sepForce).add(aliForce).add(cohForce);
      }
    }

    // In third person, don't let a fish park between the camera and the diver.
    if (!swim3d.first) {
      const fromCamera = swim3d.tmp2.copy(pos).sub(swim3d.camera.position);
      const cameraNear = fromCamera.length();
      if (cameraNear < 1.9) {
        fromCamera.normalize().multiplyScalar((1.9 - cameraNear) * 2.2);
        desired.add(fromCamera);
      }
    }

    // Softly steer around visible floor decor. Positions follow the same
    // left-to-right slots used by the 2D tank shop; arches remain pass-through.
    for (const decor of DECOR_CATALOG) {
      const placed = design.owned[decor.id];
      if (!placed || placed.visible === false || decor.id === "arch") continue;
      const decorX = (Number(placed.x ?? decor.slot) - 0.5) * (TANK.playX * 1.65);
      const dx = pos.x - decorX;
      const dy = pos.y - 1.05;
      const dz = pos.z - (TANK.playZ - 0.65);
      const d2 = dx * dx + dy * dy + dz * dz;
      const radius = decor.id === "driftwood" || decor.id === "coral" ? 1.15 : 0.9;
      if (d2 > 0.01 && d2 < radius * radius) {
        const distance = Math.sqrt(d2);
        const strength = (radius - distance) / radius;
        desired.add(new THREE.Vector3(dx, dy * 0.35, dz).multiplyScalar(strength * 2.2 / distance));
      }
    }

    // Soft wall avoidance.
    if (pos.x > TANK.playX - 0.6) desired.x -= (pos.x - (TANK.playX - 0.6)) * 1.8;
    if (pos.x < -TANK.playX + 0.6) desired.x += (-TANK.playX + 0.6 - pos.x) * 1.8;
    if (pos.z > TANK.playZ - 0.6) desired.z -= (pos.z - (TANK.playZ - 0.6)) * 1.8;
    if (pos.z < -TANK.playZ + 0.6) desired.z += (-TANK.playZ + 0.6 - pos.z) * 1.8;
    if (pos.y > TANK.playMaxY - 0.5) desired.y -= (pos.y - (TANK.playMaxY - 0.5)) * 1.8;
    if (pos.y < TANK.playMinY + 0.4) desired.y += (TANK.playMinY + 0.4 - pos.y) * 1.8;

    const k = 1 - Math.exp(-dt * 1.8);
    entry.dir.lerp(desired, k);
    if (entry.dir.lengthSq() < 0.0001) entry.dir.set(1, 0, 0);
    entry.dir.normalize();

    pos.addScaledVector(entry.dir, entry.speed * dt);
    pos.x = clamp(pos.x, -TANK.playX, TANK.playX);
    pos.y = clamp(pos.y, TANK.playMinY, TANK.playMaxY);
    pos.z = clamp(pos.z, -TANK.playZ, TANK.playZ);

    const q = new THREE.Quaternion().setFromUnitVectors(forwardAxis, entry.dir);
    entry.group.quaternion.slerp(q, 1 - Math.exp(-dt * 4.5));

    entry.phase += dt * (4.2 + entry.speed * 4.5);
    if (entry.tail) entry.tail.rotation.y = Math.sin(entry.phase) * 0.42;
    // Feeding response visual: scale up flash + particle burst.
    if (entry.userData.feedFlash > 0) {
      entry.userData.feedFlash = Math.max(0, entry.userData.feedFlash - dt * 2.0);
      const scaleBoost = 1.0 + entry.userData.feedFlash * 0.35;
      entry.group.scale.setScalar((entry.fish.size * 0.047 / 2) * scaleBoost);
      // Update particles
      if (entry.userData.feedParticles) {
        for (const p of entry.userData.feedParticles) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.vy -= 2.0 * dt;
          p.life -= dt * 1.5;
        }
        entry.userData.feedParticles = entry.userData.feedParticles.filter((p) => p.life > 0);
      }
    } else {
      const length = clamp(entry.fish.size * 0.047, 0.42, 1.75);
      entry.group.scale.setScalar(length / 2);
    }
    for (const fin of entry.pectorals) {
      fin.rotation.z = Math.sin(entry.phase * 1.4 + fin.userData.side) * 0.35;
    }
  }
}

// ------------------------------------------------------------------ bubbles

function makeBubbleTexture() {
  return makeCanvasTexture((g, size) => {
    const c = size / 2;
    const grad = g.createRadialGradient(c, c, size * 0.02, c, c, size * 0.47);
    grad.addColorStop(0, "rgba(235,253,255,0.06)");
    grad.addColorStop(0.64, "rgba(205,245,255,0.04)");
    grad.addColorStop(0.88, "rgba(225,252,255,0.5)");
    grad.addColorStop(1, "rgba(225,252,255,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(c, c, size * 0.47, 0, TAU);
    g.fill();
    g.strokeStyle = "rgba(240,254,255,0.7)";
    g.lineWidth = size * 0.035;
    g.beginPath();
    g.arc(c, c, size * 0.4, 0, TAU);
    g.stroke();
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.beginPath();
    g.arc(c - size * 0.14, c - size * 0.16, size * 0.045, 0, TAU);
    g.fill();
  }, 64);
}

function buildBubbles() {
  const texture = makeBubbleTexture();
  const mat = new THREE.SpriteMaterial({
    map: texture,
    color: 0xd8f8ff,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
  for (let i = 0; i < 30; i++) {
    const bubble = new THREE.Sprite(mat);
    const size = rand(0.04, 0.12);
    bubble.scale.setScalar(size);
    bubble.position.set(
      rand(-5.4, 5.4),
      rand(0.4, TANK.ceiling - 0.2),
      rand(-4.1, 4.1)
    );
    bubble.userData = {
      vy: rand(0.16, 0.42),
      phase: rand(0, TAU),
      amp: rand(0.02, 0.09),
      size,
    };
    swim3d.scene.add(bubble);
    swim3d.bubbles.push(bubble);
  }

  // Bubbles from the diver's regulator, especially visible in first person.
  for (let i = 0; i < 10; i++) {
    const bubble = new THREE.Sprite(mat);
    const size = rand(0.03, 0.075);
    bubble.scale.setScalar(size);
    bubble.visible = false;
    bubble.userData = {
      age: rand(0, 1),
      vy: rand(0.25, 0.5),
      phase: rand(0, TAU),
      size,
    };
    swim3d.scene.add(bubble);
    swim3d.exhale.push(bubble);
  }
}

function updateBubbles(dt) {
  for (const bubble of swim3d.bubbles) {
    bubble.visible = swim3d.settings.showBubbles;
  }
  for (const bubble of swim3d.exhale) {
    bubble.visible = swim3d.settings.showBubbles;
  }
  if (!swim3d.settings.showBubbles) return;
  for (const bubble of swim3d.bubbles) {
    const u = bubble.userData;
    bubble.position.y += u.vy * dt;
    bubble.position.x += Math.sin(swim3d.t * 0.7 + u.phase) * u.amp * dt;
    bubble.position.z += Math.cos(swim3d.t * 0.55 + u.phase) * u.amp * 0.6 * dt;
    if (
      bubble.position.y > TANK.ceiling - 0.1 ||
      bubble.position.distanceTo(swim3d.camera.position) < 1.05
    ) {
      bubble.position.y = 0.35;
      bubble.position.x = rand(-5.4, 5.4);
      bubble.position.z = rand(-4.1, 4.1);
    }
  }

  const head = swim3d.tmp
    .copy(swim3d.pos)
    .addScaledVector(swim3d.camera.getWorldDirection(swim3d.tmp2), 0.82);
  for (const bubble of swim3d.exhale) {
    const u = bubble.userData;
    u.age += dt * 0.18;
    if (u.age > 1) {
      u.age = 0;
      bubble.position.copy(head);
      bubble.position.x += rand(-0.12, 0.12);
      bubble.position.y += rand(-0.08, 0.08);
      bubble.position.z += rand(-0.12, 0.12);
      bubble.visible = true;
      playBubbleSound();
    }
    bubble.position.y += u.vy * dt;
    bubble.position.x += Math.sin(swim3d.t * 1.8 + u.phase) * 0.035 * dt;
    bubble.position.z += Math.cos(swim3d.t * 1.4 + u.phase) * 0.02 * dt;
  }
}

function buildMotes() {
  const count = 300;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = rand(-TANK.halfW, TANK.halfW);
    positions[i * 3 + 1] = rand(0.2, TANK.ceiling);
    positions[i * 3 + 2] = rand(-TANK.halfD, TANK.halfD);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xd6f8ff,
    size: 0.022,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  swim3d.scene.add(points);
}

// ------------------------------------------------------------------ setup

export function initSwim3D() {
  if (swim3d.ready) return;
  // Load persisted settings from localStorage
  try {
    const saved = localStorage.getItem("aquarium.swim3d.v1");
    if (saved) {
      const s = JSON.parse(saved);
      swim3d.settings.fishDensity = s.fishDensity ?? swim3d.settings.fishDensity;
      swim3d.settings.showFish = s.showFish !== undefined ? s.showFish : swim3d.settings.showFish;
      swim3d.settings.showBubbles = s.showBubbles !== undefined ? s.showBubbles : swim3d.settings.showBubbles;
      swim3d.settings.showJoystick = s.showJoystick !== undefined ? s.showJoystick : swim3d.settings.showJoystick;
      swim3d.settings.joystickSensitivity = s.joystickSensitivity !== undefined ? s.joystickSensitivity : swim3d.settings.joystickSensitivity;
      swim3d.settings.multiplayerEnabled = s.multiplayerEnabled !== undefined ? s.multiplayerEnabled : swim3d.settings.multiplayerEnabled;
      swim3d.settings.demoDiverCount = s.demoDiverCount !== undefined ? s.demoDiverCount : swim3d.settings.demoDiverCount;
      swim3d.settings.showOtherDivers = s.showOtherDivers !== undefined ? s.showOtherDivers : swim3d.settings.showOtherDivers;
      swim3d.settings.ghostDiverOpacity = s.ghostDiverOpacity !== undefined ? s.ghostDiverOpacity : swim3d.settings.ghostDiverOpacity;
      swim3d.settings.multiplayerServerUrl = s.multiplayerServerUrl !== undefined ? s.multiplayerServerUrl : swim3d.settings.multiplayerServerUrl;
      swim3d.first = s.first !== undefined ? s.first : swim3d.first;
    }
  } catch (e) {
    /* ignore parse errors */
  }
  const canvas = document.getElementById("tank3d");
  if (!canvas) return;
  swim3d.canvas = canvas;

  try {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    swim3d.renderer = renderer;
  } catch (err) {
    swim3d.error = true;
    console.warn("3D aquarium unavailable", err);
    return;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x072331);
  scene.fog = new THREE.FogExp2(0x072331, 0.045);
  const camera = new THREE.PerspectiveCamera(
    62,
    1,
    0.05,
    55
  );
  camera.position.set(0, 2.2, 4.6);
  swim3d.scene = scene;
  swim3d.camera = camera;

  const hemi = new THREE.HemisphereLight(0xc3f0ff, 0x03121b, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xdaf8ff, 1.45);
  sun.position.set(2.5, 9, 4);
  scene.add(sun);
  const fill = new THREE.PointLight(0x3cc7df, 8, 14, 2);
  fill.position.set(-2, 5.2, -1);
  scene.add(fill);
  const headLight = new THREE.PointLight(0xa9ecff, 3.5, 7, 2);
  scene.add(headLight);
  swim3d.hemi = hemi;
  swim3d.sun = sun;
  swim3d.headLight = headLight;

  const root = new THREE.Group();
  scene.add(root);
  buildRoom(root);
  const diver = buildDiver();
  scene.add(diver);
  swim3d.diver = diver;
  const fishRoot = new THREE.Group();
  scene.add(fishRoot);
  swim3d.fishRoot = fishRoot;
  buildBubbles();
  buildMotes();

  // Pellet material for feeding.
  swim3d.pelletMat = new THREE.MeshStandardMaterial({
    color: 0x704326,
    roughness: 0.94,
    metalness: 0,
  });

  initAudio();
  swim3d.ready = true;
  resizeSwim3D();
  bindInput();
}

function bindInput() {
  const canvas = swim3d.canvas;
  if (!canvas) return;

  window.addEventListener("keydown", (event) => {
    if (!swim3d.active) return;
    if (event.code === "KeyF") {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event)) return;
      const modal = document.getElementById("modal");
      if (modal && !modal.hidden) return;
      feedPellet3D();
      event.preventDefault();
      return;
    }
    if (event.code === "Escape" || !MOVE_KEYS.has(event.code)) return;
    if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event)) return;
    const modal = document.getElementById("modal");
    if (modal && !modal.hidden) return;
    swim3d.keys.add(event.code);
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    if (!MOVE_KEYS.has(event.code)) return;
    swim3d.keys.delete(event.code);
  });

  window.addEventListener("blur", () => swim3d.keys.clear());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) swim3d.keys.clear();
  });

  canvas.addEventListener("pointerdown", (event) => {
    if (!swim3d.active) return;
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    swim3d.drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (err) {
      /* ignore */
    }
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!swim3d.active || !swim3d.drag || swim3d.drag.id !== event.pointerId) return;
    event.preventDefault();
    const dx = event.clientX - swim3d.drag.x;
    const dy = event.clientY - swim3d.drag.y;
    swim3d.drag.x = event.clientX;
    swim3d.drag.y = event.clientY;
    swim3d.yaw -= dx * 0.0032;
    swim3d.pitch = clamp(swim3d.pitch - dy * 0.0028, -1.08, 1.02);
  });

  const endDrag = (event) => {
    if (!swim3d.drag) return;
    if (event && event.pointerId !== undefined && event.pointerId !== swim3d.drag.id) return;
    swim3d.drag = null;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("lostpointercapture", endDrag);

  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!swim3d.active) return;
      event.preventDefault();
      swim3d.zoom = clamp(swim3d.zoom * (1 + event.deltaY * 0.0011), 0.62, 1.65);
    },
    { passive: false }
  );

  canvas.addEventListener("contextmenu", (event) => event.preventDefault());

  window.addEventListener("resize", resizeSwim3D);

  on("roster", () => {
    if (swim3d.active) syncFish3D();
    // Every player may contribute newly-created fish to the shared room.
    publishFishSnapshot(true);
  });
}

// ---- Underwater audio system ----
export function initAudio() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    swim3d.audioContext = ctx;
    // Create gain node for underwater effect (low-pass filter simulation)
    swim3d.underwaterGain = ctx.createGain();
    swim3d.underwaterGain.gain.value = 0.3;
    // Simple low-pass filter approximation using biquad
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 800; // Cut off above 800Hz for muffled effect
    lowpass.Q.value = 1.0;
    // Connect: oscillators -> lowpass -> gain -> destination (no cycles)
    lowpass.connect(swim3d.underwaterGain);
    swim3d.underwaterGain.connect(ctx.destination);
    // Ambient underwater loop
    const ambUrl = 'data:audio/ogg;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwYZGFlYy5vcmcAAAAAAAAAAAAAAAAAAAAAAAA'; // placeholder
    const ambRequest = new Request(ambUrl);
    // Use simple oscillator-based ambient sound
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 150;
    const oscGain = ctx.createGain();
    oscGain.gain.value = 0.08;
    osc.connect(oscGain);
    oscGain.connect(swim3d.underwaterGain);
    osc.start();
    swim3d.ambientOsc = osc;
    swim3d.ambientGain = oscGain;
    // Bubbles sound generator
    const bubbleOsc = ctx.createOscillator();
    bubbleOsc.type = 'sine';
    bubbleOsc.frequency.value = 440;
    const bubbleOscGain = ctx.createGain();
    bubbleOscGain.gain.value = 0.02;
    bubbleOsc.connect(bubbleOscGain);
    bubbleOscGain.connect(swim3d.underwaterGain);
    bubbleOsc.start();
    swim3d.bubbleOsc = bubbleOsc;
    swim3d.bubbleGain = bubbleOscGain;
  } catch (e) {
    /* audio not supported */
  }
}

export function playBubbleSound() {
  if (!swim3d.audioContext || swim3d.bubblePlaying) return;
  swim3d.bubblePlaying = true;
  const ctx = swim3d.audioContext;
  const g = ctx.createGain();
  g.gain.value = 0.1;
  g.connect(swim3d.underwaterGain);
  // Short burst
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = 880 + Math.random() * 200;
  osc.connect(g);
  osc.start();
  setTimeout(() => { osc.stop(); swim3d.bubblePlaying = false; }, 120);
}

export function playFeedSound() {
  if (!swim3d.audioContext) return;
  const ctx = swim3d.audioContext;
  const g = ctx.createGain();
  g.gain.value = 0.15;
  g.connect(swim3d.underwaterGain);
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = 220;
  osc.connect(g);
  osc.start();
  setTimeout(() => { osc.stop(); }, 80);
}

// Fish roster replication. The host sends the actual species/custom artwork
// descriptors; every client then runs the same local 3D swim simulation. This
// avoids depending on a background tab's throttled animation loop.
// The relay rejects messages over 1.5 MB (WebSocket close 1009). A roster of
// custom fish can exceed that, which closed the sender's socket, reconnected,
// resent the same oversized snapshot and repeated forever. Budget the artwork the
// same way the server does so a large roster can never trigger that loop.
const MAX_SNAPSHOT_ARTWORK_CHARS = 1.2 * 1024 * 1024;
const MAX_SNAPSHOT_ARTWORK_PER_FISH = 400 * 1024;

function serializeFishSnapshot() {
  let artworkBudget = MAX_SNAPSHOT_ARTWORK_CHARS;
  const fish = world.fish.slice(0, 120).map((f, index) => {
    const custom = f.custom || null;
    let artwork = custom?.dataURL || null;
    if (!artwork && custom?.canvas?.toDataURL) {
      try { artwork = custom.canvas.toDataURL('image/png'); } catch (_) { /* tainted canvas */ }
    }
    if (artwork && (artwork.length > MAX_SNAPSHOT_ARTWORK_PER_FISH || artwork.length > artworkBudget)) artwork = null;
    if (artwork) artworkBudget -= artwork.length;
    return {
      id: f.customId ? `custom:${f.customId}:${index}` : `${f.defId || 'fish'}:${index}:${f.name || ''}`,
      defId: f.defId || null,
      variantId: f.variantId || 'base',
      name: f.name || 'Fish',
      size: Number(f.size) || 1,
      traits: f.traits || { curiosity: 0.5, bold: 0.5, social: 0.5, energy: 0.7 },
      custom: custom ? {
        id: f.customId || custom.id || `custom-${index}`,
        name: custom.name || f.name || 'Custom swimmer',
        width: Number(custom.width) || 66,
        speed: Number(custom.speed) || 34,
        wiggle: Number(custom.wiggle) || 1,
        avgColor: custom.avgColor || '#8fd6ff',
        dataURL: artwork,
      } : null,
    };
  });
  return { fish, sentAt: Date.now() };
}

function createNetworkFishObject(descriptor) {
  const def = descriptor.defId && Object.hasOwn(SPECIES, descriptor.defId) ? SPECIES[descriptor.defId] : null;
  if (!def && !descriptor.custom) return null;
  const f = {
    def,
    defId: descriptor.defId || null,
    variantId: descriptor.variantId || 'base',
    palette: def ? resolvePalette(def, descriptor.variantId || 'base') : null,
    name: descriptor.name || 'Fish',
    size: Number(descriptor.size) || (def?.size || 20),
    traits: descriptor.traits || { curiosity: 0.5, bold: 0.5, social: 0.5, energy: 0.7 },
    hunger: 0.5,
    excite: 0,
    meals: 0,
    isCustom: !!descriptor.custom,
    customId: descriptor.custom?.id || null,
    custom: descriptor.custom ? {
      ...descriptor.custom,
      canvas: null,
    } : null,
  };
  return f;
}

function applyFishSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.fish)) return;
  const descriptors = snapshot.fish.slice(0, 120).filter(Boolean);
  const incomingIds = new Set(descriptors.map((item) => String(item.id)));
  // On the first transition into a shared room, replace this client's local
  // single-player roster once. Later updates are incremental and never reset it.
  if (!swim3d.networkFishActive) {
    for (const [fish, entry] of [...swim3d.fish]) {
      if (entry.networkId) continue;
      disposeEntry(entry);
      swim3d.fish.delete(fish);
    }
    swim3d.networkFishObjects.clear();
  }
  const currentById = new Map();
  for (const [fish, entry] of swim3d.fish) {
    if (entry.networkId) currentById.set(String(entry.networkId), { fish, entry });
  }

  // Reconcile by stable network ID. Do not clear/rebuild the tank when a
  // roster update arrives: that used to teleport every existing fish.
  for (const [id, current] of currentById) {
    if (incomingIds.has(id)) continue;
    disposeEntry(current.entry);
    swim3d.fish.delete(current.fish);
    swim3d.networkFishObjects.delete(current.fish);
    swim3d.networkFishTargets.delete(id);
  }

  swim3d.networkFishActive = true;
  const signature = JSON.stringify(descriptors.map(f => [f.id, f.defId, f.variantId, f.name, f.size, f.custom?.dataURL || null]));
  swim3d.networkFishSignature = signature;

  for (const descriptor of descriptors) {
    const id = String(descriptor.id);
    if (currentById.has(id)) continue; // Existing fish keep their exact position and momentum.
    const fish = createNetworkFishObject(descriptor);
    if (!fish) continue;

    const addModel = () => {
      if (!swim3d.fishRoot || swim3d.networkFishObjects.get(fish) !== fish) return;
      // Enter from a random tank edge and swim toward an interior target,
      // rather than appearing at a random point and relocating the colony.
      const entry = buildFishModel(fish);
      const side = Math.floor(Math.random() * 4);
      const inset = 0.35;
      const x = side === 0 ? -TANK.playX + inset
        : side === 1 ? TANK.playX - inset
        : rand(-TANK.playX + 0.6, TANK.playX - 0.6);
      const z = side === 2 ? -TANK.playZ + inset
        : side === 3 ? TANK.playZ - inset
        : rand(-TANK.playZ + 0.6, TANK.playZ - 0.6);
      entry.group.position.set(
        x,
        rand(TANK.playMinY + 0.45, TANK.playMaxY - 0.45),
        z
      );
      pickFishTarget(entry, true);
      entry.dir.copy(entry.target).sub(entry.group.position).normalize();
      entry.networkId = id;
      swim3d.fishRoot.add(entry.group);
      swim3d.fish.set(fish, entry);
    };

    swim3d.networkFishObjects.set(fish, fish);
    const rawArt = descriptor.custom?.dataURL;
    const dataURL = typeof rawArt === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(rawArt) ? rawArt : null;
    if (dataURL) {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth || image.width;
        canvas.height = image.naturalHeight || image.height;
        canvas.getContext('2d').drawImage(image, 0, 0);
        fish.custom.canvas = canvas;
        addModel();
      };
      image.onerror = addModel;
      image.src = dataURL;
    } else {
      addModel();
    }
  }
}

function applyFishState(states) {
  if (!Array.isArray(states)) return;
  for (const state of states) {
    if (!state || !state.id || !Number.isFinite(state.x) || !Number.isFinite(state.y) || !Number.isFinite(state.z)) continue;
    const direction = new THREE.Vector3(state.dx || 0, state.dy || 0, state.dz || 0);
    if (direction.lengthSq() < 0.0001) direction.set(1, 0, 0);
    direction.normalize();
    const quaternion = new THREE.Quaternion().setFromUnitVectors(forwardAxis, direction);
    swim3d.networkFishTargets.set(state.id, {
      position: new THREE.Vector3(state.x, state.y, state.z),
      quaternion,
      receivedAt: performance.now(),
    });
  }
}

function publishFishSnapshot(force = false) {
  const socket = swim3d.multiplayerSocket;
  if (!socket || socket.readyState !== WebSocket.OPEN || !swim3d.multiplayerClientId) return;
  const now = performance.now();
  if (!force && now - swim3d.multiplayerLastFishSnapshot < 3000) return;
  swim3d.multiplayerLastFishSnapshot = now;
  const snapshot = serializeFishSnapshot();
  // Give joiner-created fish globally unique IDs so the host's roster cannot
  // overwrite them when it republishes its own fish list.
  if (!swim3d.multiplayerIsHost) {
    for (const fish of snapshot.fish) fish.id = `joiner:${swim3d.multiplayerClientId}:${fish.id}`;
  }
  // Always attach network IDs, even when the roster itself has not changed.
  // Fish models can be created after the first snapshot (for example when a
  // player enters 3D mode a moment after hosting), so this mapping must not be
  // skipped by the unchanged-signature fast path.
  const localFish = world.fish.slice(0, 120);
  for (let i = 0; i < localFish.length; i++) {
    const entry = swim3d.fish.get(localFish[i]);
    if (entry && snapshot.fish[i]) entry.networkId = snapshot.fish[i].id;
  }
  const signature = JSON.stringify(snapshot.fish.map(f => [f.id, f.defId, f.variantId, f.name, f.size, f.custom?.dataURL || null]));
  if (!force && signature === swim3d.multiplayerPublishedFishSignature) return;
  swim3d.multiplayerPublishedFishSignature = signature;
  socket.send(JSON.stringify({ type: swim3d.multiplayerIsHost ? 'fishSnapshot' : 'fishContribution', snapshot }));
}

function sendPelletEaten(id) {
  const socket = swim3d.multiplayerSocket;
  if (!id || !socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: "pelletEaten", id }));
}

function createNetworkPellet(state) {
  if (!state?.id || !swim3d.scene || swim3d.pellets.some(p => p.userData.networkId === state.id)) return;
  const pellet = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.026, 3, 7), swim3d.pelletMat);
  pellet.rotation.set(rand(-0.8, 0.8), rand(0, Math.PI), rand(-0.8, 0.8));
  pellet.position.set(state.x, state.y, state.z);
  pellet.userData = {
    networked: true, networkId: state.id, age: Number(state.age) || 0,
    vel: new THREE.Vector3(state.vx || 0, state.vy || 0, state.vz || 0),
    target: new THREE.Vector3(state.x, state.y, state.z), eaten: false,
  };
  swim3d.scene.add(pellet);
  swim3d.pellets.push(pellet);
  return pellet;
}

function applyPelletSnapshot(states) {
  if (!Array.isArray(states)) return;
  const incoming = new Set();
  for (const state of states) {
    if (!state?.id || ![state.x, state.y, state.z].every(Number.isFinite)) continue;
    incoming.add(state.id);
    let pellet = swim3d.pellets.find(p => p.userData.networkId === state.id);
    if (!pellet) pellet = createNetworkPellet(state);
    if (!pellet) continue;
    pellet.userData.target.set(state.x, state.y, state.z);
    pellet.userData.age = Number(state.age) || pellet.userData.age;
    pellet.userData.vel.set(state.vx || 0, state.vy || 0, state.vz || 0);
  }
  // Snapshot is authoritative: remove network pellets no longer in the room.
  for (const pellet of [...swim3d.pellets]) {
    if (pellet.userData.networked && !incoming.has(pellet.userData.networkId)) removeNetworkPellet(pellet.userData.networkId);
  }
}

function removeNetworkPellet(id) {
  const index = swim3d.pellets.findIndex(p => p.userData.networkId === id);
  if (index < 0) return;
  const pellet = swim3d.pellets[index];
  swim3d.scene?.remove(pellet);
  pellet.geometry?.dispose();
  swim3d.pellets.splice(index, 1);
}

// ---- Multiplayer swim ----
export function handleMultiplayerMessage(data) {
  if (!data || typeof data !== "object") return;
  if (data.type === "welcome") {
    swim3d.multiplayerClientId = data.id || null;
    swim3d.multiplayerIsHost = !!data.isHost;
    swim3d.multiplayerHostId = data.hostId || null;
    applyPlayerList(data.players || []);
    swim3d.multiplayerDecorLocked = !!data.decorLocked;
    document.dispatchEvent(new CustomEvent("aquarium:room-settings", { detail: { decorLocked: !!data.decorLocked } }));
    if (data.decorState && (Object.keys(data.decorState).length || !swim3d.multiplayerIsHost)) applySharedDecor(data.decorState);
    if (swim3d.multiplayerIsHost && (!data.decorState || !Object.keys(data.decorState).length)) setTimeout(() => sendSharedDecor(), 100);
    if (data.fishSnapshot) applyFishSnapshot(data.fishSnapshot);
    // Restore this player's saved/custom fish into the room as a contribution.
    if (!swim3d.multiplayerIsHost) publishFishSnapshot(true);
    else if (!data.fishSnapshot) publishFishSnapshot(true);
    // Fish movement is simulated locally with full behavior on every client.
    if (Array.isArray(data.pellets)) applyPelletSnapshot(data.pellets);
    // The server assigns a unique spawn point to each connection. This prevents
    // two divers from occupying exactly the same coordinates and looking like one.
    if (!lobby.welcomed && data.spawn && Number.isFinite(data.spawn.x) && Number.isFinite(data.spawn.y) && Number.isFinite(data.spawn.z)) {
      swim3d.pos.set(data.spawn.x, data.spawn.y, data.spawn.z);
      swim3d.vel.set(0, 0, 0);
      if (swim3d.diver) {
        swim3d.diver.position.copy(swim3d.pos);
        swim3d.diver.rotation.set(swim3d.pitch, swim3d.yaw, 0);
      }
    }
    lobby.welcomed = true;
    for (const peer of data.peers || []) {
      if (peer?.id && peer.pos) updateOtherDiver(peer.id, peer.pos, peer.yaw, peer.pitch, peer.name);
    }
  } else if (data.type === "playerList") {
    swim3d.multiplayerHostId = data.hostId || null; applyPlayerList(data.players || []);
  } else if (data.type === "chat") {
    document.dispatchEvent(new CustomEvent("aquarium:chat", { detail: data }));
  } else if (data.type === "decorState" || data.type === "decorRejected") {
    applySharedDecor(data.decorState || {});
    if (data.type === "decorRejected") setLobbyStatus(data.reason || "The host has locked shared decorations.", { failed: true });
  } else if (data.type === "roomSettings") {
    swim3d.multiplayerDecorLocked = !!data.decorLocked;
    document.dispatchEvent(new CustomEvent("aquarium:room-settings", { detail: data }));
  } else if (data.type === "fishSnapshot") {
    applyFishSnapshot(data.snapshot);
  } else if (data.type === "fishState") {
    // Legacy server movement packets are intentionally ignored.
  } else if (data.type === "pelletSpawn") {
    if (data.pellet) createNetworkPellet(data.pellet);
  } else if (data.type === "pelletState") {
    applyPelletSnapshot(data.pellets || []);
  } else if (data.type === "pelletRemoved") {
    removeNetworkPellet(data.id);
  } else if (data.type === "hostChanged") {
    swim3d.multiplayerIsHost = data.hostId === swim3d.multiplayerClientId;
    swim3d.multiplayerHostId = data.hostId || null;
    if (swim3d.multiplayerIsHost) {
      swim3d.networkFishActive = false;
      swim3d.networkFishSignature = "";
      syncFish3D();
      publishFishSnapshot();
    }
  } else if (data.type === "diverUpdate") {
    if (data.id && data.id !== swim3d.multiplayerClientId) {
      updateOtherDiver(data.id, data.pos, data.yaw, data.pitch, data.name);
    }
  } else if (data.type === "diverLeave") {
    removeOtherDiver(data.id);
  }
}

// ---- Lobby connection manager ----
// One place owns the WebSocket: host, join, invite links and reconnects all go
// through connectLobby(), so state can never drift between copies of this code.
const LOBBY_CODE_RE = /^[A-Z0-9_-]{1,20}$/;
const LOBBY_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 10000, 10000, 10000, 10000];
let localDecorBackup = null;
const lobby = { welcomed: false, socket: null, code: "", role: "join", wanted: false, attempts: 0, timer: null, onStatus: null };

export function normalizeLobbyCode(code) {
  const c = String(code || "").trim().toUpperCase();
  return LOBBY_CODE_RE.test(c) ? c : "";
}

export function generateLobbyCode() {
  // Crypto-random so codes can't be predicted. 256 % 32 === 0, so no modulo bias.
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => LOBBY_CODE_CHARS[b % LOBBY_CODE_CHARS.length]).join("");
}

export function buildInviteLink(code) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("room", code);
  return url.toString();
}

export function getRoomFromUrl() {
  try {
    return normalizeLobbyCode(new URLSearchParams(window.location.search).get("room"));
  } catch (_) {
    return "";
  }
}

export function setLobbyStatusListener(fn) {
  lobby.onStatus = typeof fn === "function" ? fn : null;
}

export function getLobbyInfo() {
  return {
    code: lobby.code,
    role: lobby.role,
    connected: !!lobby.socket && lobby.socket.readyState === WebSocket.OPEN,
    wanted: lobby.wanted,
  };
}

function setLobbyStatus(message, { failed = false } = {}) {
  lobby.onStatus?.(message, lobby.code);
  const notice = document.getElementById("multiplayerNotice");
  if (notice) {
    notice.style.display = failed ? "block" : "none";
    if (failed) notice.textContent = message;
  }
}

// The aquarium always joins this relay, so nobody has to type a server URL.
// The "Server URL" setting and VITE_MULTIPLAYER_SERVER_URL still override it.
export const DEFAULT_MULTIPLAYER_SERVER_URL = "wss://aquarium3d.onrender.com";

function resolveLobbyUrl(code) {
  // Optional override from the "Server URL" box: a base such as
  // wss://example.com/swim-multiplayer. Older builds saved a full URL that
  // already ended in a room code, so strip any such suffix before appending.
  const custom = String(swim3d.settings.multiplayerServerUrl || "").trim() ||
    String(import.meta.env?.VITE_MULTIPLAYER_SERVER_URL || "").trim() ||
    DEFAULT_MULTIPLAYER_SERVER_URL;
  if (/^wss?:\/\//i.test(custom)) {
    let base = custom.replace(/\/+$/, "").replace(/(swim-multiplayer)-[A-Za-z0-9_-]+$/, "$1");
    if (!/swim-multiplayer$/.test(base)) base += "/swim-multiplayer";
    return `${base}-${code}?client=${getStableClientId()}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/swim-multiplayer-${code}?client=${getStableClientId()}`;
}

// Return everything network-driven to a clean single-player state.
function resetNetworkState() {
  if (localDecorBackup) {
    for (const id of Object.keys(design.owned)) delete design.owned[id];
    Object.assign(design.owned, localDecorBackup);
    localDecorBackup = null;
    emit("design", { type: "sync" });
  }
  swim3d.multiplayerEnabled = false;
  swim3d.multiplayerSocket = null;
  swim3d.multiplayerIsHost = false;
  swim3d.multiplayerClientId = null;
  swim3d.multiplayerPublishedFishSignature = "";
  applyPlayerList([]);
  for (const id of [...swim3d.otherDivers.keys()]) {
    if (!id.startsWith("demo_")) removeOtherDiver(id);
  }
  for (const pellet of [...swim3d.pellets]) {
    if (pellet.userData.networked && pellet.userData.networkId) removeNetworkPellet(pellet.userData.networkId);
  }
  if (swim3d.networkFishActive || swim3d.networkFishObjects.size) {
    swim3d.networkFishActive = false;
    swim3d.networkFishSignature = "";
    swim3d.networkFishObjects.clear();
    swim3d.networkFishTargets.clear();
    syncFish3D();
  }
}

function scheduleLobbyReconnect() {
  if (!lobby.wanted) return;
  if (lobby.attempts >= RECONNECT_DELAYS_MS.length) {
    lobby.wanted = false;
    setLobbyStatus("Disconnected — could not reconnect. Host or join again.", { failed: true });
    return;
  }
  const delay = RECONNECT_DELAYS_MS[lobby.attempts++];
  setLobbyStatus(`Connection lost — reconnecting in ${Math.round(delay / 1000)}s…`, { failed: true });
  clearTimeout(lobby.timer);
  lobby.timer = setTimeout(openLobbySocket, delay);
}

function openLobbySocket() {
  clearTimeout(lobby.timer);
  if (!lobby.wanted || !lobby.code) return;
  let socket;
  try {
    socket = new WebSocket(resolveLobbyUrl(lobby.code));
  } catch (e) {
    setLobbyStatus("Connection failed: " + e.message, { failed: true });
    scheduleLobbyReconnect();
    return;
  }
  lobby.socket = socket;
  setLobbyStatus(lobby.attempts ? `Reconnecting to ${lobby.code}…` : `Connecting to ${lobby.code}…`);
  socket.onopen = () => {
    if (lobby.socket !== socket) return;
    lobby.attempts = 0;
    swim3d.multiplayerEnabled = true;
    swim3d.multiplayerSocket = socket;
    setLobbyStatus(lobby.role === "host"
      ? `Hosting aquarium — ${lobby.code} (share the invite link)`
      : `Connected to ${lobby.code} aquarium!`);
    sendMultiplayerUpdate();
  };
  socket.onmessage = (event) => {
    if (lobby.socket !== socket) return;
    try {
      handleMultiplayerMessage(JSON.parse(event.data));
    } catch (e) {
      console.warn("Ignored bad multiplayer message:", e);
    }
  };
  // A dead socket can surface as "close", or (for refused connections in some
  // environments) as "error" alone, so both routes funnel into one idempotent handler.
  const onDown = (code) => {
    if (lobby.socket !== socket) return; // already handled, replaced, or left on purpose
    lobby.socket = null;
    try { socket.close(); } catch (_) { /* already closed */ }
    resetNetworkState();
    if (!lobby.wanted) return;
    // 1013 room full, 4001 kicked, 4002 this session connected elsewhere and
    // 1009 sent message too big. Retrying any of these just reconnects into the
    // same disconnect, which is the join/disconnect/rejoin flapping.
    if (code === 1013 || code === 4001 || code === 4002 || code === 1009) {
      lobby.wanted = false;
      const reason = code === 1013 ? "That aquarium is full (max 8 divers)."
        : code === 4001 ? "The host removed you from this aquarium."
        : code === 4002 ? "This diver is already connected in another tab or window. Close it there, then join again."
        : "The aquarium data is too large to send (custom fish artwork). Remove a custom fish and try again.";
      setLobbyStatus(reason, { failed: true });
      return;
    }
    scheduleLobbyReconnect();
  };
  socket.onclose = (event) => onDown(event.code);
  socket.onerror = () => onDown(1006);
}

export function connectLobby(rawCode, { role = "join" } = {}) {
  const code = normalizeLobbyCode(rawCode);
  if (!code) {
    setLobbyStatus("Lobby codes use letters, numbers, - or _ (up to 20).", { failed: true });
    return false;
  }
  if (lobby.wanted && lobby.code === code && lobby.socket && lobby.socket.readyState <= WebSocket.OPEN) return true;
  disconnectLobby({ silent: true });
  lobby.code = code;
  lobby.welcomed = false;
  lobby.role = role;
  lobby.wanted = true;
  lobby.attempts = 0;
  openLobbySocket();
  return true;
}

export function disconnectLobby({ silent = false } = {}) {
  lobby.wanted = false;
  clearTimeout(lobby.timer);
  const socket = lobby.socket;
  lobby.socket = null;
  if (socket) {
    try { socket.close(1000, "left"); } catch (_) { /* already closed */ }
  }
  resetNetworkState();
  if (!silent) setLobbyStatus("Not connected");
}

// Kept for the 3D-enter hook: resume a lobby the player already chose.
export function initMultiplayer() {
  if (!swim3d.settings.multiplayerEnabled || !lobby.wanted || lobby.socket) return;
  lobby.attempts = 0;
  openLobbySocket();
}

export function sendMultiplayerUpdate() {
  if (swim3d.multiplayerSocket && swim3d.multiplayerSocket.readyState === WebSocket.OPEN) {
    swim3d.multiplayerSocket.send(JSON.stringify({
      type: 'diverUpdate',
      id: swim3d.multiplayerClientId || 'pending',
      name: (localStorage.getItem('aquariumDiverName') || 'Diver').slice(0, 20),
      pos: { x: swim3d.pos.x, y: swim3d.pos.y, z: swim3d.pos.z },
      yaw: swim3d.yaw,
      pitch: swim3d.pitch,
    }));
  }
}

function getStableClientId() {
  // Per tab, not per browser. localStorage was shared by every tab, so a host
  // tab and a join tab in the same browser kept taking over each other's session
  // (the server closes the older socket with 4002) and both reconnected forever.
  // sessionStorage survives reloads, so a real reconnect still resumes the diver.
  try {
    let id = sessionStorage.getItem("aquarium.multiplayer.session");
    if (!id) { id = crypto.randomUUID(); sessionStorage.setItem("aquarium.multiplayer.session", id); }
    return id;
  } catch (_) { return crypto.randomUUID(); }
}

function applyPlayerList(players) {
  swim3d.multiplayerPlayers = Array.isArray(players) ? players.slice(0, 8) : [];
  document.dispatchEvent(new CustomEvent("aquarium:players", { detail: swim3d.multiplayerPlayers }));
}

function applySharedDecor(state) {
  if (!state || typeof state !== "object") return;
  if (!localDecorBackup) localDecorBackup = JSON.parse(JSON.stringify(design.owned || {}));
  for (const id of Object.keys(design.owned)) delete design.owned[id];
  for (const [id, value] of Object.entries(state)) {
    if (!value || typeof value !== "object") continue;
    design.owned[id] = { x: clamp(Number(value.x) || 0.5, 0.05, 0.95), visible: value.visible !== false };
  }
  emit("design", { type: "sync" });
}

export function sendAquariumChat(text) {
  const socket = swim3d.multiplayerSocket;
  const clean = String(text || "").trim().slice(0, 240);
  if (!clean || !socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify({ type: "chat", text: clean })); return true;
}
export function sendSharedDecor() {
  const socket = swim3d.multiplayerSocket;
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify({ type: "decorUpdate", decor: design.owned })); return true;
}
export function sendRoomControl(action, extra = {}) {
  const socket = swim3d.multiplayerSocket;
  if (!socket || socket.readyState !== WebSocket.OPEN || !swim3d.multiplayerIsHost) return false;
  socket.send(JSON.stringify({ type: "roomControl", action, ...extra })); return true;
}

function createDiverNameTag(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(2, 20, 30, 0.78)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(12, 18, 488, 92, 28);
  else ctx.rect(12, 18, 488, 92);
  ctx.fill();
  ctx.strokeStyle = 'rgba(117, 225, 239, 0.8)'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#e9fcff'; ctx.font = 'bold 43px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(name || 'Diver').slice(0, 20), 256, 65, 450);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, sizeAttenuation: true });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.35, 0.34, 1);
  sprite.position.set(0, 1.05, 0);
  sprite.userData.displayName = String(name || 'Diver').slice(0, 20);
  return sprite;
}

export function updateOtherDiver(id, pos, yaw, pitch, name = 'Diver') {
  if (!swim3d.scene || !pos) return;
  const safeName = String(name || 'Diver').slice(0, 20);
  if (!swim3d.otherDivers.has(id)) {
    const model = createGhostDiver();
    const initial = new THREE.Vector3(pos.x, pos.y, pos.z);
    model.position.copy(initial);
    model.rotation.set(pitch, yaw, 0);
    const nameTag = createDiverNameTag(safeName);
    model.add(nameTag);
    swim3d.scene.add(model);
    swim3d.otherDivers.set(id, {
      model, nameTag, name: safeName,
      pos: initial.clone(), targetPos: initial.clone(),
      yaw, pitch, targetYaw: yaw, targetPitch: pitch,
    });
    return;
  }
  const diver = swim3d.otherDivers.get(id);
  diver.targetPos.set(pos.x, pos.y, pos.z);
  diver.targetYaw = yaw;
  diver.targetPitch = pitch;
  if (safeName !== diver.name) {
    diver.name = safeName;
    const replacement = createDiverNameTag(safeName);
    diver.model.remove(diver.nameTag);
    diver.nameTag?.material?.map?.dispose();
    diver.nameTag?.material?.dispose();
    diver.nameTag = replacement;
    diver.model.add(replacement);
  }
}

function disposeObject3D(root) {
  root.traverse((object) => {
    object.geometry?.dispose?.();
    const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of materials) {
      material.map?.dispose?.();
      material.dispose?.();
    }
  });
}

export function removeOtherDiver(id) {
  const diver = swim3d.otherDivers.get(id);
  if (diver) {
    swim3d.scene?.remove(diver.model);
    disposeObject3D(diver.model); // includes the name tag sprite and its texture
    swim3d.otherDivers.delete(id);
  }
}

export function createGhostDiver() {
  // Remote players use the same detailed diver geometry as the local player,
  // but keep their own limb references so their swim animation is independent.
  const group = buildDiver({ registerAsLocal: false });
  group.name = "remote-player-diver";

  // Give remote players a subtle cyan identity while keeping the suit readable.
  group.traverse((object) => {
    if (!object.isMesh || !object.material) return;
    const cloneAndTint = (source) => {
      const material = source.clone();
      // Keep remote divers fully opaque so they read as solid 3D characters,
      // not translucent ghost/decoy silhouettes.
      material.transparent = false;
      material.opacity = 1;
      material.depthWrite = true;
      if (material.color) material.color.lerp(new THREE.Color(0x75d9ee), 0.16);
      if (material.emissive) {
        material.emissive.lerp(new THREE.Color(0x063746), 0.22);
        material.emissiveIntensity = Math.max(material.emissiveIntensity || 0, 0.12);
      }
      return material;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(cloneAndTint)
      : cloneAndTint(object.material);
  });
  return group;
}

export function startDemoMultiplayer() {
  if (!swim3d.settings.multiplayerEnabled) return;
  // Demo mode: add AI-controlled ghost divers
  swim3d.multiplayerEnabled = true;
  const numDemoDivers = swim3d.settings.demoDiverCount ?? 2;
  for (let i = 0; i < numDemoDivers; i++) {
    const id = 'demo_' + i;
    const model = createGhostDiver();
    model.position.set(
      (i === 0 ? -2 : 2),
      2.2,
      (i === 0 ? 1 : -1)
    );
    swim3d.scene.add(model);
    swim3d.otherDivers.set(id, {
      model,
      pos: model.position.clone(),
      yaw: 0,
      pitch: 0,
      aiPhase: Math.random() * Math.PI * 2,
    });
  }
}

export function updateMultiplayer(dt) {
  if (!swim3d.multiplayerEnabled) return;
  if (!swim3d.settings.showOtherDivers) {
    for (const diver of swim3d.otherDivers.values()) diver.model.visible = false;
  } else {
    for (const diver of swim3d.otherDivers.values()) diver.model.visible = true;
  }
  // Smoothly interpolate remote diver transforms between network packets.
  const remoteAlpha = 1 - Math.exp(-dt * 13);
  for (const [id, diver] of swim3d.otherDivers) {
    if (!swim3d.settings.showOtherDivers) continue;
    if (!id.startsWith('demo_')) {
      diver.pos.lerp(diver.targetPos, remoteAlpha);
      diver.model.position.copy(diver.pos);
      const yawDelta = Math.atan2(Math.sin(diver.targetYaw - diver.yaw), Math.cos(diver.targetYaw - diver.yaw));
      diver.yaw += yawDelta * remoteAlpha;
      diver.pitch += (diver.targetPitch - diver.pitch) * remoteAlpha;
      diver.model.rotation.set(diver.pitch, diver.yaw, 0);
    }
    if (id.startsWith('demo_')) {
      diver.aiPhase += dt * 0.5;
      const targetX = Math.sin(diver.aiPhase) * 3;
      const targetZ = Math.cos(diver.aiPhase) * 2;
      diver.pos.x += (targetX - diver.pos.x) * 0.01;
      diver.pos.z += (targetZ - diver.pos.z) * 0.01;
      diver.model.position.copy(diver.pos);
      diver.model.rotation.y = diver.aiPhase;
    }

    const phase = (diver.animTime = (diver.animTime || 0) + dt) * 4.2;
    const movement = id.startsWith('demo_') ? 0.8 : 0.55;
    for (const arm of diver.model.userData.animationArms || []) {
      const side = arm.userData.side || 1;
      arm.rotation.x = Math.sin(phase + side * 0.5) * movement * 0.42;
      arm.rotation.z = side * (0.18 + Math.sin(phase * 0.6) * 0.05);
    }
    for (const leg of diver.model.userData.animationLegs || []) {
      const side = leg.userData.side || 1;
      leg.rotation.x = Math.sin(phase + side * 0.9) * movement * 0.5;
    }
  }
  // Send at 15 Hz instead of every animation frame to keep multiplayer light.
  const now = performance.now();
  if (now - swim3d.multiplayerLastSent >= 50) {
    swim3d.multiplayerLastSent = now;
    sendMultiplayerUpdate();
  }
  publishFishSnapshot();
}

export function updateSwim3DLighting() {
  const hour = (swim3d.t / 50) % 24;
  const hemi = swim3d.hemi;
  const sun = swim3d.sun;
  const fill = swim3d.headLight; // reuse headLight as fill
  if (!hemi || !sun) return;
  // Day/night cycle
  let hemiIntensity, sunIntensity, fillIntensity;
  if (hour < 6) {
    const t = hour / 6;
    hemiIntensity = 1.1 + t * 0.4;
    sunIntensity = 1.45 + t * 0.8;
    fillIntensity = 3.5 + t * 1.5;
  } else if (hour < 12) {
    hemiIntensity = 1.5;
    sunIntensity = 2.25;
    fillIntensity = 5;
  } else if (hour < 18) {
    const t = (hour - 12) / 6;
    hemiIntensity = 1.5 - t * 0.4;
    sunIntensity = 2.25 - t * 0.8;
    fillIntensity = 5 - t * 1.5;
  } else {
    const t = (hour - 18) / 6;
    hemiIntensity = 0.7 - t * 0.3;
    sunIntensity = 0.65 - t * 0.3;
    fillIntensity = 2 - t * 1;
  }
  hemi.intensity = Math.max(0.2, hemiIntensity);
  sun.intensity = Math.max(0.3, sunIntensity);
  if (fill) fill.intensity = Math.max(0.5, fillIntensity);
  // Adjust caustic opacity based on time
  if (swim3d.caustic) {
    swim3d.caustic.material.opacity = 0.1 + (Math.sin(hour * Math.PI / 12) + 1) * 0.1;
  }
  // Night mode: add bioluminescent glow to fish
  const isNight = hour >= 18 || hour < 6;
  for (const entry of swim3d.fish.values()) {
    const body = entry.group.children[0];
    if (body && body.material) {
      body.material.emissiveIntensity = isNight ? 0.25 : 0.045;
    }
  }
}

export function resizeSwim3D() {
  if (!swim3d.renderer || !swim3d.camera) return;
  const canvas = swim3d.canvas;
  const width = Math.max(320, canvas.clientWidth || window.innerWidth);
  const height = Math.max(320, canvas.clientHeight || window.innerHeight);
  swim3d.renderer.setSize(width, height, false);
  swim3d.camera.aspect = width / height;
  swim3d.camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ enter / leave

export function enterSwim3D() {
  initSwim3D();
  if (!swim3d.ready) return;
  swim3d.active = true;
  swim3d.first = viewCamera.swimFirst;
  swim3d.keys.clear();
  swim3d.drag = null;
  document.body.classList.add("swim3d");
  if (!swim3d.started) {
    swim3d.started = true;
    swim3d.pos.set(0, 2.35, -0.55);
    swim3d.vel.set(0, 0, 0);
    swim3d.yaw = 0;
    swim3d.pitch = -0.04;
    swim3d.zoom = 1;
  }
  syncFish3D();
  // Apply settings
  if (swim3d.fishRoot) swim3d.fishRoot.visible = swim3d.settings.showFish;
  for (const bubble of swim3d.bubbles) bubble.visible = swim3d.settings.showBubbles;
  for (const bubble of swim3d.exhale) bubble.visible = swim3d.settings.showBubbles;
  resizeSwim3D();
  swim3d.oxygen = 1.0;
  swim3d.t = performance.now() / 1000;
  // Hide multiplayer notice initially
  const notice = document.getElementById('multiplayerNotice');
  if (notice) {
    notice.style.display = 'none';
  }
  // Resume the lobby the player already chose (if any); never auto-create one.
  initMultiplayer();
}

export function leaveSwim3D() {
  if (!swim3d.active) return;
  swim3d.active = false;
  swim3d.drag = null;
  swim3d.keys.clear();
  document.body.classList.remove("swim3d");
}

function feedPellet3D() {
  if (!swim3d.active || !swim3d.scene || !swim3d.pelletMat) return;
  const socket = swim3d.multiplayerSocket;
  const connected = !!socket && socket.readyState === WebSocket.OPEN;
  const cp = Math.cos(swim3d.pitch);
  const forward = new THREE.Vector3(
    -Math.sin(swim3d.yaw) * cp,
    Math.sin(swim3d.pitch),
    -Math.cos(swim3d.yaw) * cp
  ).normalize();

  // Release food from the cap of the canister actually attached to the diver's
  // right hand. Fallback is only used before the diver model has initialized.
  const spawnPos = new THREE.Vector3();
  if (swim3d.tube && swim3d.scene) {
    swim3d.tube.updateWorldMatrix(true, false);
    spawnPos.set(0, 0.326, 0).applyMatrix4(swim3d.tube.matrixWorld);
  } else {
    spawnPos.copy(swim3d.pos).addScaledVector(forward, 0.8);
    spawnPos.y += 0.12;
  }
  const baseVelocity = forward.clone().multiplyScalar(0.9).add(new THREE.Vector3(0, 0.28, 0));

  // A short sprinkle of several realistic sinking pellets, each with its own
  // stable ID so the server can replicate/eat/remove every piece independently.
  for (let i = 0; i < 4; i++) {
    const id = `${swim3d.multiplayerClientId || 'local'}-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`;
    const spawn = spawnPos.clone().add(new THREE.Vector3(rand(-0.035, 0.035), rand(-0.015, 0.025), rand(-0.035, 0.035)));
    const velocity = baseVelocity.clone().add(new THREE.Vector3(rand(-0.22, 0.22), rand(-0.12, 0.18), rand(-0.22, 0.22)));
    const pellet = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.026, 3, 7), swim3d.pelletMat);
    pellet.rotation.set(rand(-0.8, 0.8), rand(0, Math.PI), rand(-0.8, 0.8));
    pellet.position.copy(spawn);
    pellet.userData = {
      vel: velocity.clone(), age: 0, eaten: false,
      networked: connected, networkId: connected ? id : null,
      target: spawn.clone(),
    };
    swim3d.scene.add(pellet);
    swim3d.pellets.push(pellet);
    if (connected) {
      socket.send(JSON.stringify({
        type: 'pelletSpawn',
        pellet: { id, x: spawn.x, y: spawn.y, z: spawn.z, vx: velocity.x, vy: velocity.y, vz: velocity.z },
      }));
    }
  }
}

export function isSwim3DActive() {
  return swim3d.active;
}

// ------------------------------------------------------------------ update

function moveDiver(dt) {
  const keys = swim3d.keys;
  let forward = 0;
  let strafe = 0;
  let vertical = 0;

  if (keys.has("KeyW") || keys.has("ArrowUp")) forward += 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) forward -= 1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) strafe -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) strafe += 1;
  if (keys.has("Space")) vertical += 1;
  if (keys.has("ShiftLeft") || keys.has("ShiftRight")) vertical -= 1;

  // The existing joystick writes into swimmer.stick; reuse it here. Up on the
  // stick means forward, so invert its screen-space y.
  const stickX = clamp(swimmer.stick.x, -1, 1);
  const stickY = clamp(swimmer.stick.y, -1, 1);
  if (Math.hypot(stickX, stickY) > 0.06) {
    const sensitivity = swim3d.settings.joystickSensitivity;
    strafe += stickX * sensitivity;
    forward += -stickY * sensitivity;
  }

  // ---- collision with fish ----
  // Fish size affects collision radius: larger fish = larger radius.
  // Keep radius small so fish don't surround and trap the diver.
  for (const fishEntry of swim3d.fish.values()) {
    const fishSize = clamp(fishEntry.fish.size * 0.047, 0.42, 1.75);
    const fishAvoidRadius = 0.4 * (0.5 + fishSize * 0.5);
    const fp = fishEntry.group.position;
    const dx = swim3d.pos.x - fp.x;
    const dy = swim3d.pos.y - fp.y;
    const dz = swim3d.pos.z - fp.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < fishAvoidRadius * fishAvoidRadius) {
      // Push diver away from this fish (gentle, to avoid trapping)
      const d = Math.sqrt(d2);
      const push = (fishAvoidRadius - d) * 1.0;
      swim3d.tmp.set(dx, dy, dz).normalize().multiplyScalar(push);
      swim3d.pos.add(swim3d.tmp);
      // Do NOT zero velocity - allow the diver to keep moving through fish
    }
  }
  // ---- collision with rocks ----
  // Use the 3D room's hardcoded rocks (built in buildRoom()).
  const rockAvoidRadius = 0.9;
  const threeDRockSpots = [
    [-5.1, -3.4, 1.05],
    [-4.35, 2.7, 0.7],
    [4.9, -3.6, 1.15],
    [4.35, 2.9, 0.75],
    [-2.7, -4.05, 0.62],
    [1.8, -4.15, 0.55],
    [5.55, 0.2, 0.7],
  ];
  for (const [rx, ry, rz] of threeDRockSpots) {
    const dx = swim3d.pos.x - rx;
    const dy = swim3d.pos.y - ry;
    const dz = swim3d.pos.z - rz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < rockAvoidRadius * rockAvoidRadius) {
      const d = Math.sqrt(d2);
      const push = (rockAvoidRadius - d) * 5.0;
      swim3d.tmp.set(dx, dy, dz).normalize().multiplyScalar(push);
      swim3d.pos.add(swim3d.tmp);
      // Zero velocity into the obstacle to prevent jitter.
      const nx = dx / (d || 1);
      const ny = dy / (d || 1);
      const nz = dz / (d || 1);
      const velDot = swim3d.vel.x * nx + swim3d.vel.y * ny + swim3d.vel.z * nz;
      if (velDot < 0) {
        swim3d.vel.x -= velDot * nx;
        swim3d.vel.y -= velDot * ny;
        swim3d.vel.z -= velDot * nz;
      }
    }
  }

  const cp = Math.cos(swim3d.pitch);
  const forwardVec = swim3d.tmp.set(
    -Math.sin(swim3d.yaw) * cp,
    Math.sin(swim3d.pitch),
    -Math.cos(swim3d.yaw) * cp
  );
  const rightVec = swim3d.tmp2.set(
    Math.cos(swim3d.yaw),
    0,
    -Math.sin(swim3d.yaw)
  );
  const move = new THREE.Vector3()
    .addScaledVector(forwardVec, forward)
    .addScaledVector(rightVec, strafe);
  move.y += vertical;
  if (move.length() > 1) move.normalize();

  const speed = 2.75;
  const target = move.multiplyScalar(speed);
  const k = 1 - Math.exp(-dt * (move.lengthSq() > 0.001 ? 4.6 : 2.2));
  swim3d.vel.lerp(target, k);
  swim3d.pos.addScaledVector(swim3d.vel, dt);

  // ---- oxygen/stamina depletion ----
  // Deplete oxygen while moving; recover when resting at surface.
  const isMoving = move.lengthSq() > 0.001;
  if (isMoving) {
    swim3d.oxygen = Math.max(0, swim3d.oxygen - swim3d.oxygenDepletionRate * dt);
  } else if (swim3d.pos.y >= TANK.playMaxY - 1.0) {
    // Recover oxygen at surface
    swim3d.oxygen = Math.min(swim3d.oxygenMax, swim3d.oxygen + swim3d.oxygenRecoveryRate * dt);
  }

  // Force surfacing when oxygen is low
  if (swim3d.oxygen < 0.15) {
    // Push diver upward toward surface
    swim3d.vel.y += 0.5 * dt;
  }

  // ---- tank wall bounds (existing) ----
  if (swim3d.pos.x < -TANK.playX) {
    swim3d.pos.x = -TANK.playX;
    if (swim3d.vel.x < 0) swim3d.vel.x = 0;
  } else if (swim3d.pos.x > TANK.playX) {
    swim3d.pos.x = TANK.playX;
    if (swim3d.vel.x > 0) swim3d.vel.x = 0;
  }
  if (swim3d.pos.y < TANK.playMinY) {
    swim3d.pos.y = TANK.playMinY;
    if (swim3d.vel.y < 0) swim3d.vel.y = 0;
  } else if (swim3d.pos.y > TANK.playMaxY) {
    swim3d.pos.y = TANK.playMaxY;
    if (swim3d.vel.y > 0) swim3d.vel.y = 0;
  }
  if (swim3d.pos.z < -TANK.playZ) {
    swim3d.pos.z = -TANK.playZ;
    if (swim3d.vel.z < 0) swim3d.vel.z = 0;
  } else if (swim3d.pos.z > TANK.playZ) {
    swim3d.pos.z = TANK.playZ;
    if (swim3d.vel.z > 0) swim3d.vel.z = 0;
  }
}

function shortedCameraPosition(from, to) {
  let t = 1;
  if (to.x > TANK.camX) t = Math.min(t, (TANK.camX - from.x) / (to.x - from.x));
  if (to.x < -TANK.camX) t = Math.min(t, (-TANK.camX - from.x) / (to.x - from.x));
  if (to.y > TANK.camMaxY) t = Math.min(t, (TANK.camMaxY - from.y) / (to.y - from.y));
  if (to.y < TANK.camMinY) t = Math.min(t, (TANK.camMinY - from.y) / (to.y - from.y));
  if (to.z > TANK.camZ) t = Math.min(t, (TANK.camZ - from.z) / (to.z - from.z));
  if (to.z < -TANK.camZ) t = Math.min(t, (-TANK.camZ - from.z) / (to.z - from.z));
  t = clamp(t, 0.12, 1);
  return from.clone().lerp(to, t * 0.97);
}

function updateDiverAndCamera(dt) {
  const diver = swim3d.diver;
  const first = viewCamera.swimFirst;
  swim3d.first = first;
  const bob = Math.sin(swim3d.t * 1.6) * 0.025;
  const speed = swim3d.vel.length();

  if (diver) {
    diver.visible = !first;
    diver.position.set(swim3d.pos.x, swim3d.pos.y + bob, swim3d.pos.z);
    diver.rotation.y = swim3d.yaw;
    diver.rotation.x = swim3d.pitch;
    diver.rotation.z = clamp(-swim3d.vel.x * 0.05, -0.14, 0.14);
  }

  const phase = swim3d.t * (2.6 + Math.min(2.2, speed * 1.1));
  for (const arm of swim3d.diverArms) {
    const side = arm.userData.side;
    arm.rotation.x = Math.sin(phase + side * 0.5) * (0.25 + Math.min(0.35, speed * 0.15));
    arm.rotation.z = side * (0.18 + Math.sin(phase * 0.6) * 0.05);
  }
  for (const leg of swim3d.diverLegs) {
    const side = leg.userData.side;
    leg.rotation.x = Math.sin(phase + side * 0.9) * (0.26 + Math.min(0.45, speed * 0.18));
  }

  const cp = Math.cos(swim3d.pitch);
  const forward = new THREE.Vector3(
    -Math.sin(swim3d.yaw) * cp,
    Math.sin(swim3d.pitch),
    -Math.cos(swim3d.yaw) * cp
  );

  if (first) {
    const eye = swim3d.pos.clone().addScaledVector(forward, 0.66);
    eye.y += 0.025 + Math.sin(swim3d.t * 2.2) * 0.012;
    swim3d.camera.position.copy(eye);
    swim3d.camera.lookAt(eye.clone().add(forward));
    swim3d.camera.fov += (72 - swim3d.camera.fov) * Math.min(1, dt * 6);
    swim3d.headLight.position.copy(eye).addScaledVector(forward, 0.4);
    swim3d.headLight.intensity = 4.2;
  } else {
    const distance = 4.35 * swim3d.zoom;
    const right = new THREE.Vector3(
      Math.cos(swim3d.yaw),
      0,
      -Math.sin(swim3d.yaw)
    );
    const desired = swim3d.pos
      .clone()
      .addScaledVector(forward, -distance)
      .addScaledVector(right, 1.25)
      .add(new THREE.Vector3(0, 0.88, 0));
    const safe = shortedCameraPosition(swim3d.pos, desired);
    swim3d.camera.position.lerp(safe, 1 - Math.exp(-dt * 7));
    const look = swim3d.pos.clone().addScaledVector(forward, 1.5);
    look.y += 0.06;
    swim3d.camera.lookAt(look);
    swim3d.camera.fov += (56 - swim3d.camera.fov) * Math.min(1, dt * 6);
    swim3d.headLight.position.copy(swim3d.pos).addScaledVector(forward, 0.3);
    swim3d.headLight.intensity = 2.4;
  }
  swim3d.camera.updateProjectionMatrix();
}

function updateEnvironment(dt) {
  const light = world.palette.light;
  const day = new THREE.Color(0x0a3446);
  const dusk = new THREE.Color(0x061c29);
  const night = new THREE.Color(0x020b13);
  const bg = new THREE.Color();
  if (light > 0.36) bg.lerpColors(dusk, day, (light - 0.36) / 0.64);
  else bg.lerpColors(night, dusk, light / 0.36);
  if (swim3d.scene) {
    swim3d.scene.background.copy(bg);
    swim3d.scene.fog.color.copy(bg);
    swim3d.scene.fog.density = 0.038 + (1 - light) * 0.016;
  }
  if (swim3d.hemi) swim3d.hemi.intensity = 0.35 + light * 1.05;
  if (swim3d.sun) swim3d.sun.intensity = 0.18 + light * 1.3;
  if (swim3d.renderer) swim3d.renderer.toneMappingExposure = 0.78 + light * 0.32;

  if (swim3d.surfaceGeo) {
    const pos = swim3d.surfaceGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(
        i,
        Math.sin(x * 0.95 + swim3d.t * 1.15) * 0.045 +
          Math.cos(z * 0.8 - swim3d.t * 0.9) * 0.035
      );
    }
    pos.needsUpdate = true;
    swim3d.surfaceGeo.computeVertexNormals();
  }

  if (swim3d.causticTex) {
    swim3d.causticTex.offset.x = swim3d.t * 0.008;
    swim3d.causticTex.offset.y = swim3d.t * 0.005;
    swim3d.causticTex.rotation = Math.sin(swim3d.t * 0.08) * 0.08;
  }

  for (const blade of swim3d.blades) {
    const sway = Math.sin(swim3d.t * blade.userData.speed + blade.userData.phase);
    blade.rotation.z = blade.userData.baseZ + sway * 0.1;
    blade.rotation.x = blade.userData.baseX + Math.cos(swim3d.t * 0.7 + blade.userData.phase) * 0.045;
  }

  for (const shaft of swim3d.shafts) {
    shaft.material.opacity =
      shaft.userData.baseOpacity * (0.65 + 0.35 * Math.sin(swim3d.t * 0.45 + shaft.userData.phase));
  }
}

function updatePellets(dt) {
  // Network pellets are server-authoritative. Clients only interpolate toward
  // server snapshots; they never apply their own gravity or expiry to shared food.
  for (let i = swim3d.pellets.length - 1; i >= 0; i--) {
    const pellet = swim3d.pellets[i];
    const u = pellet.userData;
    if (u.networked) {
      if (u.target) pellet.position.lerp(u.target, 1 - Math.exp(-dt * 20));
      const speed = u.vel?.length?.() || 0;
      if (speed > 0.025) {
        pellet.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), u.vel.clone().normalize());
      }
    } else {
      u.age += dt;
      pellet.position.addScaledVector(u.vel, dt);
      u.vel.y -= 0.6 * dt;
      u.vel.multiplyScalar(1 - dt * 0.3);
      if (pellet.position.y < 0.3) {
        pellet.position.y = 0.3;
        u.vel.y = Math.abs(u.vel.y) * 0.4;
      }
      if (pellet.position.x > TANK.playX - 0.3) {
        pellet.position.x = TANK.playX - 0.3;
        u.vel.x = -Math.abs(u.vel.x) * 0.5;
      }
      if (pellet.position.x < -TANK.playX + 0.3) {
        pellet.position.x = -TANK.playX + 0.3;
        u.vel.x = Math.abs(u.vel.x) * 0.5;
      }
      if (pellet.position.z > TANK.playZ - 0.3) {
        pellet.position.z = TANK.playZ - 0.3;
        u.vel.z = -Math.abs(u.vel.z) * 0.5;
      }
      if (pellet.position.z < -TANK.playZ + 0.3) {
        pellet.position.z = -TANK.playZ + 0.3;
        u.vel.z = Math.abs(u.vel.z) * 0.5;
      }
    }
    if (u.eaten || (!u.networked && u.age > 12)) {
      swim3d.scene.remove(pellet);
      pellet.geometry?.dispose();
      swim3d.pellets.splice(i, 1);
    }
  }
}

export function updateSwim3D(dt) {
  if (!swim3d.active || !swim3d.renderer || !swim3d.scene) { console.warn('bail', swim3d.active, !!swim3d.renderer, !!swim3d.scene); return; }
  swim3d.t += dt;
  updateSwim3DLighting();
  moveDiver(dt);
  updateMultiplayer(dt);
  updateDiverAndCamera(dt);
  updateFish(dt, true);
  // Apply fish density filter once per frame (not per fish).
  const totalFish = swim3d.fish.size;
  const showCount = Math.ceil(totalFish * (swim3d.settings.fishDensity / 20));
  let idx = 0;
  for (const entry of swim3d.fish.values()) {
    entry.group.visible = swim3d.settings.showFish && idx < showCount;
    idx++;
  }
  updatePellets(dt);
  updateBubbles(dt);
  updateEnvironment(dt);
  swim3d.renderer.render(swim3d.scene, swim3d.camera);
}
