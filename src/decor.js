// Decorative props for the design shop. Pure canvas painters, shared by the
// tank renderer and the tiny shop-card thumbnails.

const TAU = Math.PI * 2;

export const DECOR_CATALOG = [
  {
    id: "amphora",
    name: "Amphora",
    cost: 8,
    slot: 0.13,
    blurb: "A sunken pot, still wearing its painted bands.",
  },
  {
    id: "driftwood",
    name: "Driftwood",
    cost: 12,
    slot: 0.36,
    blurb: "Weathered river wood with a few mossy knots.",
  },
  {
    id: "coral",
    name: "Soft coral",
    cost: 16,
    slot: 0.63,
    blurb: "A warm fan of coral that sways in the current.",
  },
  {
    id: "clam",
    name: "Giant clam",
    cost: 18,
    slot: 0.83,
    blurb: "Ridged shell, open just enough to show a pearl.",
  },
  {
    id: "chest",
    name: "Sunken chest",
    cost: 22,
    slot: 0.23,
    blurb: "The lid is open and the coins have spilled out.",
  },
  {
    id: "arch",
    name: "Stone arch",
    cost: 26,
    slot: 0.52,
    blurb: "A mossy arch — fish love to drift through it.",
  },
];

function shadow(ctx, s, width) {
  ctx.beginPath();
  ctx.ellipse(0, 1.5 * s, width * s, 5 * s, 0, 0, TAU);
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  ctx.fill();
}

function amphora(ctx, s) {
  shadow(ctx, s, 26);
  const h = 62 * s;
  ctx.save();
  ctx.rotate(-0.04);

  ctx.strokeStyle = "#8d4a2a";
  ctx.lineWidth = 4.2 * s;
  ctx.beginPath();
  ctx.arc(-13 * s, -h * 0.58, 8.5 * s, Math.PI * 0.55, Math.PI * 1.45);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(13 * s, -h * 0.58, 8.5 * s, -Math.PI * 0.45, Math.PI * 0.45);
  ctx.stroke();

  const g = ctx.createLinearGradient(-16 * s, -h, 16 * s, 0);
  g.addColorStop(0, "#d08a5c");
  g.addColorStop(0.45, "#a85a35");
  g.addColorStop(1, "#552a18");
  ctx.beginPath();
  ctx.moveTo(-11 * s, 0);
  ctx.bezierCurveTo(-30 * s, -h * 0.16, -27 * s, -h * 0.6, -8 * s, -h * 0.68);
  ctx.lineTo(8 * s, -h * 0.68);
  ctx.bezierCurveTo(27 * s, -h * 0.6, 30 * s, -h * 0.16, 11 * s, 0);
  ctx.quadraticCurveTo(0, 4 * s, -11 * s, 0);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, -h * 0.68, 10 * s, 3.4 * s, 0, 0, TAU);
  ctx.fillStyle = "#713a20";
  ctx.fill();

  ctx.strokeStyle = "rgba(45,20,10,0.5)";
  ctx.lineWidth = 1.6 * s;
  for (const band of [
    [-0.36, 16],
    [-0.22, 20],
    [-0.12, 17],
  ]) {
    ctx.beginPath();
    ctx.moveTo(-band[1] * s, h * band[0]);
    ctx.quadraticCurveTo(0, h * band[0] + 3 * s, band[1] * s, h * band[0]);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(255,220,180,0.42)";
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.arc(i * 6 * s, -h * 0.45, 1.3 * s, 0, TAU);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.ellipse(-9 * s, -h * 0.45, 3 * s, 14 * s, 0.1, 0, TAU);
  ctx.fillStyle = "rgba(255,235,210,0.16)";
  ctx.fill();
  ctx.restore();
}

function driftwood(ctx, s) {
  shadow(ctx, s, 44);
  const g = ctx.createLinearGradient(-64 * s, -40 * s, 62 * s, 0);
  g.addColorStop(0, "#4a3222");
  g.addColorStop(0.5, "#8a6444");
  g.addColorStop(1, "#5b3d29");

  ctx.strokeStyle = g;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 10 * s;
  ctx.beginPath();
  ctx.moveTo(-64 * s, -2 * s);
  ctx.bezierCurveTo(-34 * s, -8 * s, -12 * s, -20 * s, 4 * s, -16 * s);
  ctx.bezierCurveTo(26 * s, -12 * s, 44 * s, -24 * s, 62 * s, -26 * s);
  ctx.stroke();

  ctx.lineWidth = 6.5 * s;
  ctx.beginPath();
  ctx.moveTo(-14 * s, -14 * s);
  ctx.quadraticCurveTo(-20 * s, -34 * s, -30 * s, -48 * s);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(20 * s, -14 * s);
  ctx.quadraticCurveTo(26 * s, -36 * s, 38 * s, -46 * s);
  ctx.stroke();

  ctx.strokeStyle = "rgba(220,190,150,0.26)";
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.moveTo(-58 * s, -8 * s);
  ctx.bezierCurveTo(-30 * s, -14 * s, -10 * s, -24 * s, 2 * s, -20 * s);
  ctx.stroke();

  ctx.strokeStyle = "rgba(40,24,14,0.55)";
  ctx.lineWidth = 1.4 * s;
  for (const knot of [-32, 2, 30]) {
    ctx.beginPath();
    ctx.ellipse(knot * s, -18 * s, 3 * s, 1.8 * s, 0.3, 0, TAU);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(110,160,90,0.45)";
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc((-40 + i * 17) * s, -12 * s - (i % 2) * 3 * s, 2.1 * s, 0, TAU);
    ctx.fill();
  }
}

function coral(ctx, s, time) {
  shadow(ctx, s, 28);
  const palette = ["#ff8a74", "#ff6b8a", "#ffb28f"];

  const branch = (x, y, angle, length, width, depth, phase) => {
    const sway = Math.sin((time || 0) * 0.8 + phase) * 2.1 * s;
    const nx = x + Math.cos(angle) * length + sway;
    const ny = y + Math.sin(angle) * length;
    ctx.strokeStyle = palette[depth % palette.length];
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      (x + nx) / 2 + Math.sin(phase) * 3 * s,
      (y + ny) / 2,
      nx,
      ny
    );
    ctx.stroke();
    if (depth > 0) {
      branch(nx, ny, angle - 0.55, length * 0.72, width * 0.7, depth - 1, phase + 1.7);
      branch(nx, ny, angle + 0.5, length * 0.66, width * 0.66, depth - 1, phase + 3.1);
      if (depth === 2) {
        branch(nx, ny, angle + 0.05, length * 0.52, width * 0.6, depth - 1, phase + 4.4);
      }
    } else {
      ctx.fillStyle = "rgba(255,214,196,0.85)";
      ctx.beginPath();
      ctx.arc(nx, ny, width * 0.8, 0, TAU);
      ctx.fill();
    }
  };

  ctx.lineCap = "round";
  branch(0, -2 * s, -Math.PI / 2 - 0.15, 22 * s, 7 * s, 2, 0.2);
  branch(-4 * s, -2 * s, -Math.PI / 2 - 0.55, 18 * s, 6 * s, 2, 1.6);
  branch(5 * s, -2 * s, -Math.PI / 2 + 0.4, 20 * s, 6 * s, 2, 2.8);

  ctx.fillStyle = "#b8564c";
  ctx.beginPath();
  ctx.ellipse(0, -2 * s, 10 * s, 4 * s, 0, 0, TAU);
  ctx.fill();
}

function clam(ctx, s) {
  shadow(ctx, s, 26);
  const y0 = -3 * s;

  const g = ctx.createLinearGradient(-24 * s, -18 * s, 22 * s, 0);
  g.addColorStop(0, "#ffe8df");
  g.addColorStop(0.6, "#e8b7a8");
  g.addColorStop(1, "#b97c72");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-26 * s, y0);
  ctx.quadraticCurveTo(-20 * s, -24 * s, 0, -27 * s);
  ctx.quadraticCurveTo(20 * s, -24 * s, 26 * s, y0);
  ctx.quadraticCurveTo(0, 6 * s, -26 * s, y0);
  ctx.fill();

  ctx.save();
  ctx.translate(-2 * s, -24 * s);
  ctx.rotate(-0.42);
  ctx.beginPath();
  ctx.moveTo(-22 * s, 2 * s);
  ctx.quadraticCurveTo(-16 * s, -18 * s, 0, -22 * s);
  ctx.quadraticCurveTo(16 * s, -18 * s, 22 * s, 2 * s);
  ctx.quadraticCurveTo(0, 7 * s, -22 * s, 2 * s);
  ctx.fillStyle = "#f6d3c6";
  ctx.fill();
  ctx.strokeStyle = "rgba(180,110,100,0.4)";
  ctx.lineWidth = 1.1 * s;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(0, -18 * s);
    ctx.lineTo(i * 6.5 * s, 4 * s);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = "rgba(170,100,92,0.38)";
  ctx.lineWidth = 1.1 * s;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(0, -25 * s);
    ctx.quadraticCurveTo(i * 8 * s, -10 * s, i * 8.5 * s, 0);
    ctx.stroke();
  }

  const pearl = ctx.createRadialGradient(-3 * s, -20 * s, 0.5 * s, 0, -17 * s, 9 * s);
  pearl.addColorStop(0, "#ffffff");
  pearl.addColorStop(0.5, "#f5e6ff");
  pearl.addColorStop(1, "#c9b6d8");
  ctx.beginPath();
  ctx.arc(0, -17 * s, 6.5 * s, 0, TAU);
  ctx.fillStyle = pearl;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(5 * s, -21 * s, 1.3 * s, 0, TAU);
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.fill();
}

function chest(ctx, s) {
  shadow(ctx, s, 34);

  ctx.fillStyle = "#e8c04f";
  for (const coin of [
    [-26, 0],
    [26, -1],
    [18, 2],
    [-18, 3],
  ]) {
    ctx.beginPath();
    ctx.ellipse(coin[0] * s, coin[1] * s, 6 * s, 2.4 * s, -0.1, 0, TAU);
    ctx.fill();
  }
  ctx.strokeStyle = "#b8912f";
  ctx.lineWidth = 1 * s;
  for (const coin of [
    [-26, 0],
    [26, -1],
  ]) {
    ctx.beginPath();
    ctx.ellipse(coin[0] * s, coin[1] * s, 6 * s, 2.4 * s, -0.1, 0, TAU);
    ctx.stroke();
  }

  const g = ctx.createLinearGradient(0, -30 * s, 0, 0);
  g.addColorStop(0, "#9a6a3c");
  g.addColorStop(1, "#4a2c18");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-27 * s, -2 * s);
  ctx.lineTo(-27 * s, -24 * s);
  ctx.lineTo(27 * s, -24 * s);
  ctx.lineTo(27 * s, -2 * s);
  ctx.quadraticCurveTo(0, 3 * s, -27 * s, -2 * s);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-27 * s, -24 * s);
  ctx.lineTo(-24 * s, -42 * s);
  ctx.lineTo(25 * s, -38 * s);
  ctx.lineTo(27 * s, -24 * s);
  ctx.fillStyle = "#5b351d";
  ctx.fill();

  ctx.fillStyle = "#c2a05a";
  for (const band of [-16, 14]) ctx.fillRect(band * s, -24 * s, 5 * s, 23 * s);
  ctx.fillRect(-27 * s, -27 * s, 54 * s, 4 * s);

  ctx.fillStyle = "#e3c778";
  ctx.fillRect(-4 * s, -17 * s, 8 * s, 8 * s);
  ctx.fillStyle = "#6b4a1c";
  ctx.beginPath();
  ctx.arc(0, -13.5 * s, 1.4 * s, 0, TAU);
  ctx.fill();

  ctx.fillStyle = "rgba(255,235,190,0.12)";
  ctx.fillRect(-27 * s, -24 * s, 54 * s, 3 * s);
}

function arch(ctx, s) {
  shadow(ctx, s, 52);
  const blocks = [
    [-34, -2, 16, 17, -0.04],
    [-35, -19, 17, 17, 0.05],
    [-33, -36, 16, 17, -0.02],
    [18, -2, 16, 17, 0.04],
    [19, -19, 17, 17, -0.05],
    [17, -36, 16, 17, 0.02],
    [-30, -52, 28, 13, 0.03],
    [3, -54, 30, 14, -0.03],
    [-6, -66, 30, 13, 0.02],
  ];

  blocks.forEach((block, index) => {
    const [x, y, w, h, rot] = block;
    ctx.save();
    ctx.translate(x * s, y * s);
    ctx.rotate(rot);
    const g = ctx.createLinearGradient(0, -h * s, 0, h * s);
    g.addColorStop(0, "#a3aab3");
    g.addColorStop(0.55, "#7d858f");
    g.addColorStop(1, "#4c545e");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo((-w / 2) * s, -h * s);
    ctx.lineTo((w / 2) * s, -h * s + 1.5 * s);
    ctx.lineTo((w / 2 - 1) * s, 0);
    ctx.lineTo((-w / 2 + 1.5) * s, 1.5 * s);
    ctx.closePath();
    ctx.fill();
    if (index === 1 || index === 7) {
      ctx.fillStyle = "rgba(95,150,90,0.42)";
      ctx.beginPath();
      ctx.ellipse(-2 * s, -h * s + 2 * s, w * 0.4 * s, 2.1 * s, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  });

  ctx.fillStyle = "rgba(10,20,30,0.16)";
  ctx.beginPath();
  ctx.ellipse(0, -12 * s, 20 * s, 24 * s, 0, 0, TAU);
  ctx.fill();
}

const PAINTERS = { amphora, driftwood, coral, clam, chest, arch };

export function paintDecor(ctx, id, x, groundY, size = 1, alpha = 1, time = 0) {
  const painter = PAINTERS[id];
  if (!painter) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, groundY);
  painter(ctx, size, time);
  ctx.restore();
}

/** Draw a decor thumbnail into a 96x60 (or 192x120) canvas. */
export function paintDecorIcon(canvas, id) {
  const ctx = canvas.getContext("2d");
  const k = Math.max(1, Math.round(canvas.width / 96));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(k, k);
  ctx.translate(48, 52);
  paintDecor(ctx, id, 0, 0, 0.5, 1, 0);
}
