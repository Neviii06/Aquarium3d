#!/usr/bin/env node
// Simple WebSocket multiplayer server for Virtual Aquarium
// Run with: node server.cjs
// This runs alongside: npx vite dev --host 0.0.0.0 --port 3001

const http = require('http');
const https = require('https');
const fs = require('fs');
const WebSocket = require('ws');
const url = require('url');
const { randomUUID } = require('crypto');
const path = require('path');

// Hosting providers (Render, Railway, Fly, ...) inject the port through PORT.
// Falling back to 3003 keeps the local `node server.cjs` workflow unchanged.
const HTTP_PORT = Number(process.env.PORT) || 3003;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3005;

// HTTP server
const httpServer = http.createServer((req, res) => {
  if ((req.url || '').split('?')[0] === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, uptime: Math.round(process.uptime()), rooms: rooms.size }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Virtual Aquarium Multiplayer Server (HTTP)');
});

httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
  console.log('HTTP Multiplayer server running on http://0.0.0.0:' + HTTP_PORT);
});

// HTTPS server (if cert exists)
let httpsServer = null;
let httpsWss = null;
try {
  const key = fs.readFileSync('/tmp/server.key');
  const cert = fs.readFileSync('/tmp/server.crt');
  httpsServer = https.createServer({ key, cert }, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Virtual Aquarium Multiplayer Server (HTTPS)');
  });
  httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
    console.log('HTTPS Multiplayer server running on https://0.0.0.0:' + HTTPS_PORT);
  });
} catch (e) {
  console.log('HTTPS not available:', e.message);
}

// Room management shared across both servers
const rooms = new Map();
const ROOM_SAVE_DIR = path.join(__dirname, 'room-saves');
try { fs.mkdirSync(ROOM_SAVE_DIR, { recursive: true }); } catch (_) {}
const roomFile = (code) => path.join(ROOM_SAVE_DIR, `${code}.json`);
function loadRoomData(code) { try { const d = JSON.parse(fs.readFileSync(roomFile(code), 'utf8')); return d && typeof d === 'object' ? d : {}; } catch (_) { return {}; } }
function saveRoomData(code, room) {
  try {
    const data = { fishSnapshot: room.fishSnapshot || null, decorState: room.decorState || {}, savedAt: Date.now() };
    const tmp = roomFile(code) + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, roomFile(code));
  } catch (err) { console.warn('Room save failed:', err.message); }
}
function playerList(room) { return [...room].map(p => ({ id:p._clientId, name:p._lastDiverState?.name || 'Diver', color:p._color || '#63d8e8', isHost:p._clientId === room.hostId })); }
function broadcastPlayers(code) { const room=rooms.get(code); if(room) broadcastToRoom(code,{type:'playerList',players:playerList(room),hostId:room.hostId}); }

// ---- Limits (abuse protection) ----
const MAX_ROOM_SIZE = 8;                       // players per lobby
const MAX_PAYLOAD_BYTES = 1.5 * 1024 * 1024;   // fish snapshots may carry custom artwork
const MAX_SMALL_MESSAGE_BYTES = 2048;          // everything except fishSnapshot
const MAX_ARTWORK_CHARS = 400 * 1024;          // per custom fish image
const MAX_ARTWORK_TOTAL_CHARS = 1.2 * 1024 * 1024;
const MIN_DIVER_UPDATE_MS = 20;                // cap diver updates at ~50 Hz per client
const PELLET_BUCKET_SIZE = 40;                 // burst allowance per client
const PELLET_REFILL_PER_SEC = 20;
const HEARTBEAT_MS = 30000;
const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

const num = (v, fallback, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

// Rebuild the host's fish roster from a whitelist of fields so a client can
// never relay arbitrary objects, oversized images or non-image URLs.
function sanitizeSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.fish)) return null;
  let artworkBudget = MAX_ARTWORK_TOTAL_CHARS;
  const fish = [];
  for (const raw of snapshot.fish.slice(0, 120)) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id ?? '').slice(0, 80);
    if (!id) continue;
    const traits = raw.traits && typeof raw.traits === 'object' ? raw.traits : {};
    const f = {
      id,
      defId: typeof raw.defId === 'string' && SAFE_ID_RE.test(raw.defId) ? raw.defId : null,
      variantId: typeof raw.variantId === 'string' && SAFE_ID_RE.test(raw.variantId) ? raw.variantId : 'base',
      name: String(raw.name ?? 'Fish').replace(/[<>]/g, '').slice(0, 40) || 'Fish',
      size: num(raw.size, 1, 0.1, 500),
      traits: {
        curiosity: num(traits.curiosity, 0.5, 0, 1),
        bold: num(traits.bold, 0.5, 0, 1),
        social: num(traits.social, 0.5, 0, 1),
        energy: num(traits.energy, 0.7, 0, 1),
      },
      custom: null,
    };
    if (raw.custom && typeof raw.custom === 'object') {
      const c = raw.custom;
      let art = null;
      if (typeof c.dataURL === 'string' && c.dataURL.length <= MAX_ARTWORK_CHARS &&
          c.dataURL.length <= artworkBudget && DATA_URL_RE.test(c.dataURL)) {
        art = c.dataURL;
        artworkBudget -= art.length;
      }
      f.custom = {
        id: String(c.id ?? id).slice(0, 80),
        name: String(c.name ?? f.name).replace(/[<>]/g, '').slice(0, 40),
        width: num(c.width, 66, 8, 400),
        speed: num(c.speed, 34, 1, 200),
        wiggle: num(c.wiggle, 1, 0, 5),
        avgColor: typeof c.avgColor === 'string' && COLOR_RE.test(c.avgColor) ? c.avgColor : '#8fd6ff',
        dataURL: art,
      };
    }
    if (!f.defId && !f.custom) continue;
    fish.push(f);
  }
  return { fish, sentAt: Date.now() };
}

const TANK_BOUNDS = { x: 5.7, yMin: 0.72, yMax: 5.15, z: 4.25 };
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function randomBetween(min, max) { return min + Math.random() * (max - min); }

function createFishState(id) {
  const position = {
    x: randomBetween(-TANK_BOUNDS.x + 0.5, TANK_BOUNDS.x - 0.5),
    y: randomBetween(TANK_BOUNDS.yMin + 0.4, TANK_BOUNDS.yMax - 0.4),
    z: randomBetween(-TANK_BOUNDS.z + 0.5, TANK_BOUNDS.z - 0.5),
  };
  return {
    id, x: position.x, y: position.y, z: position.z,
    tx: randomBetween(-TANK_BOUNDS.x + 0.5, TANK_BOUNDS.x - 0.5),
    ty: randomBetween(TANK_BOUNDS.yMin + 0.4, TANK_BOUNDS.yMax - 0.4),
    tz: randomBetween(-TANK_BOUNDS.z + 0.5, TANK_BOUNDS.z - 0.5),
    dx: 1, dy: 0, dz: 0,
    speed: randomBetween(0.38, 0.72),
    turnRate: randomBetween(1.2, 2.0),
    retargetAt: Date.now() + randomBetween(1800, 4200),
  };
}

function packFishState(f) {
  return { id: f.id, x: f.x, y: f.y, z: f.z, dx: f.dx, dy: f.dy, dz: f.dz };
}

function packPelletState(p) {
  return { id: p.id, x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, age: p.age };
}

function tickPellets() {
  const dt = 0.05;
  const now = Date.now();
  for (const [roomCode, room] of rooms) {
    if (!room.pellets || room.pellets.size === 0) continue;
    for (const [id, p] of room.pellets) {
      p.age += dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vy -= 0.6 * dt;
      const drag = 1 - dt * 0.3;
      p.vx *= drag; p.vy *= drag; p.vz *= drag;
      if (p.y < 0.3) { p.y = 0.3; p.vy = Math.abs(p.vy) * 0.4; }
      if (p.x > TANK_BOUNDS.x - 0.3) { p.x = TANK_BOUNDS.x - 0.3; p.vx = -Math.abs(p.vx) * 0.5; }
      if (p.x < -TANK_BOUNDS.x + 0.3) { p.x = -TANK_BOUNDS.x + 0.3; p.vx = Math.abs(p.vx) * 0.5; }
      if (p.z > TANK_BOUNDS.z - 0.3) { p.z = TANK_BOUNDS.z - 0.3; p.vz = -Math.abs(p.vz) * 0.5; }
      if (p.z < -TANK_BOUNDS.z + 0.3) { p.z = -TANK_BOUNDS.z + 0.3; p.vz = Math.abs(p.vz) * 0.5; }
      if (p.age > 12) {
        room.pellets.delete(id);
        broadcastToRoom(roomCode, { type: 'pelletRemoved', id });
      }
    }
    broadcastToRoom(roomCode, { type: 'pelletState', pellets: [...room.pellets.values()].map(packPelletState), serverTime: now });
  }
}

function mergedFishSnapshot(room) {
  const hostFish = Array.isArray(room.hostFishSnapshot?.fish) ? room.hostFishSnapshot.fish : [];
  const merged = new Map(hostFish.map((fish) => [String(fish.id), fish]));
  for (const contribution of room.fishContributions.values()) {
    for (const fish of contribution.fish || []) merged.set(String(fish.id), fish);
  }
  // Keep the aggregate roster within the same artwork budget as a single
  // client snapshot so broadcasting to the room never exceeds maxPayload.
  let artworkBudget = MAX_ARTWORK_TOTAL_CHARS;
  const fish = [...merged.values()].slice(0, 120).map((entry) => {
    if (!entry.custom?.dataURL) return entry;
    const art = entry.custom.dataURL;
    if (art.length > artworkBudget) return { ...entry, custom: { ...entry.custom, dataURL: null } };
    artworkBudget -= art.length;
    return entry;
  });
  return { fish, sentAt: Date.now() };
}

function tickFishRooms() {
  const now = Date.now();
  const dt = 0.05;
  for (const [roomCode, room] of rooms) {
    if (!room.fishState || room.fishState.size === 0) continue;
    const packed = [];
    for (const fish of room.fishState.values()) {
      const dx = fish.tx - fish.x;
      const dy = fish.ty - fish.y;
      const dz = fish.tz - fish.z;
      const distance = Math.hypot(dx, dy, dz) || 1;
      const desiredX = dx / distance;
      const desiredY = dy / distance;
      const desiredZ = dz / distance;
      const turn = 1 - Math.exp(-fish.turnRate * dt);
      fish.dx += (desiredX - fish.dx) * turn;
      fish.dy += (desiredY - fish.dy) * turn;
      fish.dz += (desiredZ - fish.dz) * turn;
      const dirLength = Math.hypot(fish.dx, fish.dy, fish.dz) || 1;
      fish.dx /= dirLength; fish.dy /= dirLength; fish.dz /= dirLength;
      fish.x = clamp(fish.x + fish.dx * fish.speed * dt, -TANK_BOUNDS.x, TANK_BOUNDS.x);
      fish.y = clamp(fish.y + fish.dy * fish.speed * dt, TANK_BOUNDS.yMin, TANK_BOUNDS.yMax);
      fish.z = clamp(fish.z + fish.dz * fish.speed * dt, -TANK_BOUNDS.z, TANK_BOUNDS.z);
      if (distance < 0.45 || now >= fish.retargetAt) {
        fish.tx = randomBetween(-TANK_BOUNDS.x + 0.5, TANK_BOUNDS.x - 0.5);
        fish.ty = randomBetween(TANK_BOUNDS.yMin + 0.4, TANK_BOUNDS.yMax - 0.4);
        fish.tz = randomBetween(-TANK_BOUNDS.z + 0.5, TANK_BOUNDS.z - 0.5);
        fish.retargetAt = now + randomBetween(1800, 4200);
      }
      packed.push(packFishState(fish));
    }
    broadcastToRoom(roomCode, { type: 'fishState', fish: packed });
  }
}

// Server-side clock keeps shared fish moving even when the host browser tab is hidden.
setInterval(() => { tickPellets(); }, 50);

function handleConnection(ws, req) {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname || '';
  const match = pathname.match(/\/swim-multiplayer-([A-Za-z0-9_-]+)$/);
  const roomCode = match ? match[1].toUpperCase() : 'default';
  const existingRoom = rooms.get(roomCode);
  if (existingRoom && existingRoom.size >= MAX_ROOM_SIZE) {
    // 1013 = "try again later"; the client treats it as "room full" and won't retry.
    ws.close(1013, 'Room full');
    return;
  }
  const room = existingRoom || new Set();
  rooms.set(roomCode, room);

  // Give every browser tab a stable identity. The old implementation used
  // the literal id "self" for everyone, so all remote divers overwrote one another.
  const requestedClientId = String(parsedUrl.query.client || '');
  ws._clientId = /^[a-f0-9-]{36}$/i.test(requestedClientId) ? requestedClientId : randomUUID();
  ws._roomCode = roomCode;
  ws._lastDiverState = null;
  ws._lastDiverAt = 0;
  ws._pelletTokens = PELLET_BUCKET_SIZE;
  ws._pelletRefillAt = Date.now();
  ws._chatTokens = 5;
  ws._chatRefillAt = Date.now();
  ws._alive = true;
  ws.on('pong', () => { ws._alive = true; });
  if (!room._loaded) { const saved = loadRoomData(roomCode); room.fishSnapshot = saved.fishSnapshot || null; room.hostFishSnapshot = saved.fishSnapshot || null; room.decorState = saved.decorState || {}; room._loaded = true; }
  if (!room.decorState) room.decorState = {};
  if (!room.resumeStates) room.resumeStates = new Map();
  if (!room.hostId) room.hostId = ws._clientId;
  ws._color = ['#63d8e8','#ffb86b','#a6e3a1','#cba6f7','#f38ba8','#89b4fa','#f9e2af','#94e2d5'][room.size % 8];
  if (!room.fishState) room.fishState = new Map(); // retained for legacy clients
  if (!room.fishContributions) room.fishContributions = new Map();
  if (!room.pellets) room.pellets = new Map();

  const existingPeers = [];
  for (const peer of room) {
    if (peer.readyState === WebSocket.OPEN && peer._lastDiverState) {
      existingPeers.push(peer._lastDiverState);
    }
  }

  // Give each joining player a different starting position so diver models
  // do not spawn directly on top of one another. Positions stay inside the tank.
  const spawnSlots = [
    { x: 0, y: 2.2, z: 1.15 },
    { x: 1.45, y: 2.2, z: 0.25 },
    { x: -1.45, y: 2.2, z: 0.25 },
    { x: 0, y: 3.0, z: -1.25 },
    { x: 1.35, y: 1.65, z: -1.15 },
    { x: -1.35, y: 1.65, z: -1.15 },
  ];
  const resumeState = room.resumeStates.get(ws._clientId);
  const spawn = resumeState?.pos ? { ...resumeState.pos } : { ...spawnSlots[room.size % spawnSlots.length] };

  for (const oldPeer of room) { if (oldPeer._clientId === ws._clientId) { oldPeer._superseded = true; room.delete(oldPeer); try { oldPeer.close(4002, 'Session resumed'); } catch (_) {} } }
  room.add(ws);
  console.log(`Client ${ws._clientId} connected to room: ${roomCode}`);
  ws.send(JSON.stringify({
    type: 'welcome', id: ws._clientId, peers: existingPeers, players: playerList(room), hostId: room.hostId, decorState: room.decorState, decorLocked: !!room.decorLocked, spawn,
    isHost: room.hostId === ws._clientId,
    fishSnapshot: room.fishSnapshot || null,
    fishState: room.fishState ? [...room.fishState.values()].map(packFishState) : [],
    pellets: room.pellets ? [...room.pellets.values()].map(packPelletState) : [],
  }));
  broadcastToRoom(roomCode, { type: 'peerJoined', id: ws._clientId }, ws);
  broadcastPlayers(roomCode);

  ws.on('message', (message) => {
    try {
      if (message.length > MAX_PAYLOAD_BYTES) return;
      const data = JSON.parse(message);
      if (!data || typeof data !== 'object') return;
      if (data.type !== 'fishSnapshot' && data.type !== 'fishContribution' && message.length > MAX_SMALL_MESSAGE_BYTES) return;

      if (data.type === 'fishSnapshot' && ws._clientId === room.hostId) {
        // The host owns the base roster; joiner contributions are merged into
        // it instead of being erased by the next host refresh.
        const clean = sanitizeSnapshot(data.snapshot);
        if (clean) {
          room.hostFishSnapshot = clean;
          room.fishSnapshot = mergedFishSnapshot(room);
          saveRoomData(roomCode, room);
          broadcastToRoom(roomCode, { type: 'fishSnapshot', snapshot: room.fishSnapshot });
        }
        return;
      }
      if (data.type === 'fishContribution' && ws._clientId !== room.hostId) {
        // Each joiner owns only their contribution. Replacing it on update
        // supports future removal/edit operations without touching host fish.
        const clean = sanitizeSnapshot(data.snapshot);
        if (clean) {
          const namespaced = clean.fish.map((fish) => ({
            ...fish,
            id: String(fish.id).startsWith(`joiner:${ws._clientId}:`)
              ? fish.id : `joiner:${ws._clientId}:${fish.id}`,
          }));
          room.fishContributions.set(ws._clientId, { fish: namespaced });
          room.fishSnapshot = mergedFishSnapshot(room);
          saveRoomData(roomCode, room);
          broadcastToRoom(roomCode, { type: 'fishSnapshot', snapshot: room.fishSnapshot });
        }
        return;
      }

      if (data.type === 'chat') {
        const now = Date.now();
        ws._chatTokens = Math.min(5, ws._chatTokens + (now - ws._chatRefillAt) / 1000);
        ws._chatRefillAt = now;
        if (ws._chatTokens < 1) return;
        ws._chatTokens -= 1;
        const messageText = String(data.text || '').replace(/[<>]/g, '').trim().slice(0, 240);
        if (!messageText) return;
        const chat = { type:'chat', id:ws._clientId, name:ws._lastDiverState?.name || 'Diver', color:ws._color, text:messageText, at:Date.now() };
        broadcastToRoom(roomCode, chat);
        ws.send(JSON.stringify(chat));
        return;
      }
      if (data.type === 'decorUpdate') {
        if (room.decorLocked && ws._clientId !== room.hostId) { ws.send(JSON.stringify({type:'decorRejected',decorState:room.decorState || {},reason:'Decorations are locked by the host.'})); return; }
        if (!data.decor || typeof data.decor !== 'object') return;
        const clean = {};
        for (const [id, value] of Object.entries(data.decor).slice(0, 40)) {
          if (!SAFE_ID_RE.test(id) || !value || typeof value !== 'object') continue;
          clean[id] = { x:num(value.x,0.5,0.05,0.95), visible:value.visible !== false };
        }
        room.decorState = clean; saveRoomData(roomCode, room);
        broadcastToRoom(roomCode,{type:'decorState',decorState:clean}); return;
      }
      if (data.type === 'roomControl' && ws._clientId === room.hostId) {
        if (data.action === 'lockDecor') room.decorLocked = !!data.locked;
        if (data.action === 'kick') {
          const target = [...room].find(p => p._clientId === String(data.target || ''));
          if (target && target !== ws) target.close(4001,'Removed by host');
        }
        broadcastToRoom(roomCode,{type:'roomSettings',decorLocked:!!room.decorLocked,hostId:room.hostId}); return;
      }
      if (data.type === 'pelletSpawn') {
        if (!room.pellets) room.pellets = new Map();
        if (room.pellets.size >= 120) return;
        const nowMs = Date.now();
        ws._pelletTokens = Math.min(PELLET_BUCKET_SIZE,
          ws._pelletTokens + ((nowMs - ws._pelletRefillAt) / 1000) * PELLET_REFILL_PER_SEC);
        ws._pelletRefillAt = nowMs;
        if (ws._pelletTokens < 1) return;
        ws._pelletTokens -= 1;
        const p = data.pellet || {};
        // Pellet ids must be namespaced with the sender's own id so one player
        // can never overwrite another player's pellets.
        const id = String(p.id || '').slice(0, 100);
        if (!id.startsWith(ws._clientId + '-') || room.pellets.has(id)) return;
        const number = (v, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
        const pellet = {
          id,
          x: clamp(number(p.x), -TANK_BOUNDS.x + 0.3, TANK_BOUNDS.x - 0.3),
          y: clamp(number(p.y, 2), 0.3, TANK_BOUNDS.yMax),
          z: clamp(number(p.z), -TANK_BOUNDS.z + 0.3, TANK_BOUNDS.z - 0.3),
          vx: clamp(number(p.vx), -5, 5), vy: clamp(number(p.vy), -5, 5), vz: clamp(number(p.vz), -5, 5),
          age: 0,
        };
        room.pellets.set(id, pellet);
        broadcastToRoom(roomCode, { type: 'pelletSpawn', pellet: packPelletState(pellet) });
        return;
      }
      if (data.type === 'pelletEaten') {
        const id = String(data.id || '');
        if (room.pellets && room.pellets.delete(id)) {
          broadcastToRoom(roomCode, { type: 'pelletRemoved', id });
        }
        return;
      }
      if (data.type === 'diverUpdate') {
        const nowMs = Date.now();
        if (nowMs - ws._lastDiverAt < MIN_DIVER_UPDATE_MS) return;
        ws._lastDiverAt = nowMs;
        const pos = data.pos || {};
        const state = {
          type: 'diverUpdate',
          id: ws._clientId,
          name: String(data.name || 'Diver').replace(/[<>"']/g, '').trim().slice(0, 20) || 'Diver',
          pos: {
            x: clamp(Number(pos.x) || 0, -TANK_BOUNDS.x, TANK_BOUNDS.x),
            y: clamp(Number(pos.y) || 0, TANK_BOUNDS.yMin, TANK_BOUNDS.yMax),
            z: clamp(Number(pos.z) || 0, -TANK_BOUNDS.z, TANK_BOUNDS.z),
          },
          yaw: Number(data.yaw) || 0,
          pitch: Number(data.pitch) || 0,
        };
        ws._lastDiverState = state;
        room.resumeStates.set(ws._clientId, state);
        broadcastToRoom(roomCode, state, ws);
        if (!ws._lastListedName || ws._lastListedName !== state.name) { ws._lastListedName = state.name; broadcastPlayers(roomCode); }
      }
    } catch (e) {
      // Ignore malformed messages.
    }
  });

  ws.on('close', () => {
    const currentRoom = rooms.get(roomCode);
    if (currentRoom && !ws._superseded) {
      currentRoom.delete(ws);
      if (ws._lastDiverState) currentRoom.resumeStates?.set(ws._clientId, ws._lastDiverState);
      broadcastToRoom(roomCode, { type: 'diverLeave', id: ws._clientId });
      broadcastPlayers(roomCode);
      currentRoom.fishContributions?.delete(ws._clientId);
      if (currentRoom.hostId === ws._clientId && currentRoom.size > 0) {
        const nextHost = currentRoom.values().next().value;
        currentRoom.hostId = nextHost?._clientId || null;
        // Preserve the current shared roster when authority transfers.
        currentRoom.hostFishSnapshot = currentRoom.fishSnapshot || currentRoom.hostFishSnapshot;
        currentRoom.fishContributions?.clear();
        broadcastToRoom(roomCode, { type: 'hostChanged', hostId: currentRoom.hostId });
        saveRoomData(roomCode, currentRoom);
        broadcastPlayers(roomCode);
      }
      if (currentRoom.size === 0) rooms.delete(roomCode);
    }
    console.log(`Client ${ws._clientId} disconnected from room: ${roomCode}`);
  });

  ws.on('error', (error) => console.error('WebSocket error:', error));
}

function broadcastToRoom(roomCode, message, senderWs) {
  const room = rooms.get(roomCode);
  if (!room) return;
  
  const msg = JSON.stringify(message);
  room.forEach((client) => {
    if (client !== senderWs && client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  });
}

// WebSocket server on HTTP
const wssHttp = new WebSocket.Server({ server: httpServer, maxPayload: MAX_PAYLOAD_BYTES });
wssHttp.on('connection', handleConnection);

// WebSocket server on HTTPS (if available)
let wssHttps = null;
if (httpsServer) {
  wssHttps = new WebSocket.Server({ server: httpsServer, maxPayload: MAX_PAYLOAD_BYTES });
  wssHttps.on('connection', handleConnection);
}

// Drop dead connections (closed laptops, lost Wi-Fi, idle proxies) so their
// divers don't linger and rooms free up.
function heartbeat(wss) {
  setInterval(() => {
    wss.clients.forEach((client) => {
      if (client._alive === false) { client.terminate(); return; }
      client._alive = false;
      try { client.ping(); } catch (_) { /* ignore */ }
    });
  }, HEARTBEAT_MS);
}
heartbeat(wssHttp);
if (typeof wssHttps !== 'undefined' && wssHttps) heartbeat(wssHttps);

console.log('Multiplayer server started. Share the lobby code with friends.');