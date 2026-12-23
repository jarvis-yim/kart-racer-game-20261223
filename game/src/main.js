// TURBO KART GP — a top-down kart racer.
// 8 karts, 3 tracks, drift boosts, item boxes, AI rivals, synthesized audio.
// Everything is procedural canvas art; the game runs fully offline.

import { TRACKS, buildTrack, nearestOnTrack } from './tracks.js';
import {
  audioInit, audioToggleMute, audioMuted, sfx,
  engineStart, engineUpdate, engineStop, musicStart, musicStop,
} from './audio.js';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function fitCanvas() {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = Math.floor(W * s) + 'px';
  canvas.style.height = Math.floor(H * s) + 'px';
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// ---------- seeded RNG ----------
const params = new URLSearchParams(location.search);
let rngState = (parseInt(params.get('seed') || '7', 10) >>> 0) || 7;
function rng() {
  rngState ^= rngState << 13; rngState >>>= 0;
  rngState ^= rngState >> 17;
  rngState ^= rngState << 5; rngState >>>= 0;
  return rngState / 4294967296;
}
function rngRange(a, b) { return a + rng() * (b - a); }
function rngPick(arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }

// ---------- constants ----------
const RACERS = [
  { name: 'YOU', color: '#e33f3f', dark: '#a11f1f', helmet: '#ffd23f' },
  { name: 'BLAZE', color: '#ff7a1a', dark: '#b34d05', helmet: '#ffffff' },
  { name: 'VIPER', color: '#2fae4e', dark: '#1c7031', helmet: '#111111' },
  { name: 'NOVA', color: '#7b4fd0', dark: '#4e2c8f', helmet: '#ffd23f' },
  { name: 'TURBO', color: '#2463c9', dark: '#163d7d', helmet: '#ff5a5a' },
  { name: 'PEACH', color: '#ff7fb0', dark: '#c44a7d', helmet: '#ffffff' },
  { name: 'ROCKY', color: '#8a6a52', dark: '#5d4634', helmet: '#ffd23f' },
  { name: 'COMET', color: '#19b8c4', dark: '#0e7c85', helmet: '#111111' },
];
const DIFFS = [
  { id: 'rookie', name: 'ROOKIE', aiSpeed: 0.885, aiAggro: 0.4 },
  { id: 'pro', name: 'PRO', aiSpeed: 0.945, aiAggro: 0.7 },
  { id: 'turbo', name: 'TURBO', aiSpeed: 0.995, aiAggro: 1.0 },
];
const ITEMS = ['boost', 'shield', 'banana'];
const ITEM_LABEL = { boost: 'TURBO', shield: 'SHIELD', banana: 'BANANA' };

// ---------- game state ----------
const G = {
  screen: 'title', // title | countdown | race | pause | finish
  trackIdx: 0,
  diffIdx: 1,
  track: null,
  trackCanvas: null,
  trackOrigin: { x: 0, y: 0 },
  karts: [],
  boxes: [],
  bananas: [],
  particles: [],
  raceTime: 0,
  countdown: 0,
  countdownStep: 4,
  goFlash: 0,
  finishDelay: -1,
  standings: [],
  message: '',
  messageT: 0,
  shot: params.get('shot') || '',
  time: 0,
  shake: 0,
  wrongWayT: 0,
};
const player = () => G.karts[0];

// ---------- input ----------
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false, drift: false, item: false };
let pointer = { x: 0, y: 0, down: false, clicked: false };

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys[k] = true;
  audioInit();
  handleKeyPress(k);
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
canvas.addEventListener('pointerdown', (e) => {
  audioInit();
  const p = canvasPos(e);
  pointer = { x: p.x, y: p.y, down: true, clicked: true };
  updateTouchButtons(p, true);
});
canvas.addEventListener('pointermove', (e) => {
  const p = canvasPos(e);
  pointer.x = p.x; pointer.y = p.y;
  if (pointer.down) updateTouchButtons(p, true);
});
const endPointer = () => {
  pointer.down = false;
  for (const k in touch) touch[k] = false;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// On-screen driving buttons (also clickable with a mouse).
const BTNS = [
  { id: 'left', x: 26, y: H - 118, w: 92, h: 92, label: '◀' },
  { id: 'right', x: 132, y: H - 118, w: 92, h: 92, label: '▶' },
  { id: 'drift', x: 238, y: H - 118, w: 92, h: 92, label: 'DRIFT' },
  { id: 'brake', x: W - 238, y: H - 118, w: 92, h: 92, label: 'BRAKE' },
  { id: 'gas', x: W - 132, y: H - 118, w: 92, h: 92, label: 'GAS' },
  { id: 'item', x: 238, y: H - 232, w: 92, h: 92, label: 'ITEM' },
];
function updateTouchButtons(p, down) {
  if (G.screen !== 'race' && G.screen !== 'countdown') return;
  for (const b of BTNS) {
    touch[b.id] = down && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  }
  if (touch.item) useItem(player());
}

function input() {
  return {
    steer: ((keys['arrowleft'] || keys['a'] || touch.left) ? -1 : 0) +
           ((keys['arrowright'] || keys['d'] || touch.right) ? 1 : 0),
    gas: !!(keys['arrowup'] || keys['w'] || touch.gas),
    brake: !!(keys['arrowdown'] || keys['s'] || touch.brake),
    drift: !!(keys['shift'] || keys['x'] || touch.drift),
  };
}

function handleKeyPress(k) {
  if (k === 'm') { audioToggleMute(); return; }
  if (G.screen === 'title') {
    if (k === 'arrowleft' || k === 'a') { G.trackIdx = (G.trackIdx + TRACKS.length - 1) % TRACKS.length; sfx.click(); }
    if (k === 'arrowright' || k === 'd') { G.trackIdx = (G.trackIdx + 1) % TRACKS.length; sfx.click(); }
    if (k === 'arrowup' || k === 'w') { G.diffIdx = (G.diffIdx + DIFFS.length - 1) % DIFFS.length; sfx.click(); }
    if (k === 'arrowdown' || k === 's') { G.diffIdx = (G.diffIdx + 1) % DIFFS.length; sfx.click(); }
    if (k === 'enter' || k === ' ') startRace();
  } else if (G.screen === 'race' || G.screen === 'countdown') {
    if (k === 'p' || k === 'escape') pauseGame();
    if (k === ' ' || k === 'enter' || k === 'c') useItem(player());
  } else if (G.screen === 'pause') {
    if (k === 'p' || k === 'escape' || k === 'enter') resumeGame();
    if (k === 'r') startRace();
    if (k === 'q') toTitle();
  } else if (G.screen === 'finish') {
    if (k === 'enter' || k === 'r' || k === ' ') startRace();
    if (k === 'q' || k === 'escape') toTitle();
  }
}

// ---------- track pre-render ----------
function renderTrackCanvas(track) {
  const def = track.def, th = def.theme;
  const pad = 420;
  const b = track.bounds;
  const ox = b.minX - pad, oy = b.minY - pad;
  const w = Math.ceil(b.maxX - b.minX + pad * 2);
  const h = Math.ceil(b.maxY - b.minY + pad * 2);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.translate(-ox, -oy);

  // Ground with mow stripes.
  g.fillStyle = th.grass;
  g.fillRect(ox, oy, w, h);
  g.fillStyle = th.grassDark;
  const stripe = 150;
  for (let x = Math.floor(ox / stripe) * stripe; x < ox + w; x += stripe * 2) {
    g.fillRect(x, oy, stripe, h);
  }
  // Speckle texture.
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    g.fillRect(ox + rng() * w, oy + rng() * h, 5, 5);
  }

  const pts = track.pts, m = pts.length;
  const strokePath = (width, style, offset) => {
    g.beginPath();
    for (let i = 0; i <= m; i++) {
      const p = pts[i % m];
      const x = p.x + p.nx * (offset || 0), y = p.y + p.ny * (offset || 0);
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
    g.lineWidth = width;
    g.strokeStyle = style;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.stroke();
  };

  // Sand runoff, then kerbs (alternating segments), then asphalt.
  strokePath(def.roadHalf * 2 + 52, th.sand, 0);
  for (let i = 0; i < m; i += 4) {
    const p = pts[i], q = pts[(i + 4) % m];
    g.beginPath();
    g.moveTo(p.x, p.y); g.lineTo(q.x, q.y);
    g.lineWidth = def.roadHalf * 2 + 20;
    g.strokeStyle = (Math.floor(i / 4) % 2 === 0) ? th.kerbA : th.kerbB;
    g.lineCap = 'butt';
    g.stroke();
  }
  strokePath(def.roadHalf * 2, th.road, 0);
  // Asphalt shading speckle along the road.
  for (let i = 0; i < m; i += 2) {
    const p = pts[i];
    const off = rngRange(-def.roadHalf + 12, def.roadHalf - 12);
    g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.07)';
    g.beginPath();
    g.arc(p.x + p.nx * off, p.y + p.ny * off, rngRange(4, 11), 0, Math.PI * 2);
    g.fill();
  }
  // Edge lines + dashed center line.
  strokePath(7, th.roadEdge, def.roadHalf - 9);
  strokePath(7, th.roadEdge, -def.roadHalf + 9);
  g.setLineDash([34, 30]);
  strokePath(6, 'rgba(255,255,255,0.55)', 0);
  g.setLineDash([]);

  // Start/finish checker strip at sample 0.
  const s0 = pts[0];
  const ang = Math.atan2(s0.ty, s0.tx);
  g.save();
  g.translate(s0.x, s0.y);
  g.rotate(ang);
  const cell = 22, rows = 2, cols = Math.floor((def.roadHalf * 2) / cell);
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      g.fillStyle = (r + col) % 2 === 0 ? '#151515' : '#f7f7f7';
      g.fillRect(-cell / 2 + r * cell - cell / 2, -def.roadHalf + col * cell, cell, cell);
    }
  }
  g.restore();

  // Decorations away from the road: trees / rocks / flowers / tire stacks.
  const nearRoad = (x, y, margin) => {
    for (let i = 0; i < m; i += 3) {
      const dx = x - pts[i].x, dy = y - pts[i].y;
      if (dx * dx + dy * dy < margin * margin) return true;
    }
    return false;
  };
  for (let i = 0; i < 340; i++) {
    const x = ox + rng() * w, y = oy + rng() * h;
    if (nearRoad(x, y, def.roadHalf + 58)) continue;
    const kind = rng();
    if (kind < 0.62) {
      const r = rngRange(20, 40);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.beginPath(); g.ellipse(x + 7, y + 9, r, r * 0.82, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = th.tree;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = th.treeTop;
      g.beginPath(); g.arc(x - r * 0.25, y - r * 0.3, r * 0.66, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.beginPath(); g.arc(x - r * 0.38, y - r * 0.45, r * 0.3, 0, Math.PI * 2); g.fill();
    } else if (kind < 0.8) {
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.beginPath(); g.ellipse(x + 5, y + 6, 20, 14, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#9aa0ab';
      g.beginPath(); g.arc(x, y, rngRange(11, 19), 0, Math.PI * 2); g.fill();
      g.fillStyle = '#b8bec9';
      g.beginPath(); g.arc(x - 4, y - 5, rngRange(6, 10), 0, Math.PI * 2); g.fill();
    } else {
      const cols = ['#ffd23f', '#ff7fb0', '#ffffff', '#ff9f43'];
      for (let f = 0; f < 7; f++) {
        g.fillStyle = rngPick(cols);
        g.beginPath();
        g.arc(x + rngRange(-26, 26), y + rngRange(-26, 26), rngRange(3, 5.5), 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  // Tire stacks hugging the outside of corners.
  for (let i = 0; i < m; i += 9) {
    const p = pts[i];
    if (p.curve < 0.32) continue;
    const side = (p.tx * pts[(i + 14) % m].ty - p.ty * pts[(i + 14) % m].tx) > 0 ? -1 : 1;
    const x = p.x + p.nx * side * (def.roadHalf + 34);
    const y = p.y + p.ny * side * (def.roadHalf + 34);
    for (let t = 0; t < 3; t++) {
      g.fillStyle = t % 2 === 0 ? '#22242c' : '#e33f3f';
      g.beginPath(); g.arc(x, y - t * 3, 15 - t * 2, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#0e0f13';
      g.beginPath(); g.arc(x, y - t * 3, 6.5 - t, 0, Math.PI * 2); g.fill();
    }
  }
  return { canvas: c, ox, oy };
}

function ensureTrack() {
  const def = TRACKS[G.trackIdx];
  if (G.track && G.track.def === def) return;
  G.track = buildTrack(def);
  const r = renderTrackCanvas(G.track);
  G.trackCanvas = r.canvas;
  G.trackOrigin = { x: r.ox, y: r.oy };
}

// ---------- race setup ----------
function makeKart(i, gridPos) {
  const track = G.track, pts = track.pts, m = pts.length;
  const row = Math.floor(gridPos / 2), col = gridPos % 2;
  const back = 46 + row * 74;
  const idx = ((m - Math.round(back / (track.length / m))) % m + m) % m;
  const p = pts[idx];
  const lateral = col === 0 ? -40 : 40;
  return {
    id: i,
    name: RACERS[i].name,
    color: RACERS[i].color, dark: RACERS[i].dark, helmet: RACERS[i].helmet,
    isPlayer: i === 0,
    x: p.x + p.nx * lateral, y: p.y + p.ny * lateral,
    angle: Math.atan2(p.ty, p.tx),
    vx: 0, vy: 0,
    nearIdx: idx, lateral, along: p.dist / track.length,
    lap: 1, progress: -back / track.length, lastAlong: p.dist / track.length,
    lapStart: 0, lapTimes: [], bestLap: Infinity,
    item: null, roulette: 0, rouletteItem: null,
    boostT: 0, shieldT: 0, spinT: 0, spinDir: 1,
    drifting: false, driftCharge: 0, driftDir: 0,
    offroad: false, finished: false, finishTime: 0, position: gridPos + 1,
    skill: i === 0 ? 1 : rngRange(0.93, 1.0),
    laneOffset: rngRange(-0.45, 0.45),
    laneTimer: rngRange(2, 6),
    itemTimer: rngRange(1.5, 4),
    wobble: rng() * Math.PI * 2,
  };
}

function startRace() {
  ensureTrack();
  const track = G.track;
  // Grid: player starts 4th so there is overtaking to do.
  const gridOrder = [1, 2, 3, 0, 4, 5, 6, 7];
  G.karts = RACERS.map((_, i) => makeKart(i, gridOrder.indexOf(i)));
  // Item boxes: 4 clusters around the lap, 3 across.
  G.boxes = [];
  const m = track.pts.length;
  for (const frac of [0.16, 0.4, 0.63, 0.87]) {
    const idx = Math.floor(frac * m);
    const p = track.pts[idx];
    for (const lat of [-0.5, 0, 0.5]) {
      G.boxes.push({
        x: p.x + p.nx * lat * track.def.roadHalf,
        y: p.y + p.ny * lat * track.def.roadHalf,
        active: true, respawn: 0, phase: rng() * Math.PI * 2,
      });
    }
  }
  G.bananas = [];
  G.particles = [];
  G.raceTime = 0;
  G.countdown = 3.6;
  G.countdownStep = 4;
  G.goFlash = 0;
  G.finishDelay = -1;
  G.standings = [];
  G.message = '';
  G.screen = 'countdown';
  updatePositions();
  audioInit();
  engineStart();
  musicStop();
}

function toTitle() {
  G.screen = 'title';
  engineStop();
  musicStop();
}
function pauseGame() {
  if (G.screen !== 'race' && G.screen !== 'countdown') return;
  G.pausedFrom = G.screen;
  G.screen = 'pause';
  engineUpdate(0, false);
}
function resumeGame() {
  G.screen = G.pausedFrom || 'race';
}

// ---------- items ----------
function grantItem(kart) {
  // Racers further back draw stronger items.
  const pos = kart.position;
  const roll = rng();
  let item;
  if (pos <= 2) item = roll < 0.45 ? 'banana' : roll < 0.8 ? 'shield' : 'boost';
  else if (pos <= 5) item = roll < 0.4 ? 'boost' : roll < 0.7 ? 'shield' : 'banana';
  else item = roll < 0.62 ? 'boost' : roll < 0.85 ? 'shield' : 'banana';
  kart.roulette = 0.85;
  kart.rouletteItem = item;
}

function useItem(kart) {
  if (!kart || G.screen !== 'race' || kart.finished || kart.spinT > 0) return;
  if (!kart.item || kart.roulette > 0) return;
  const item = kart.item;
  kart.item = null;
  if (item === 'boost') {
    kart.boostT = Math.max(kart.boostT, 2.3);
    if (kart.isPlayer) { sfx.boost(); G.shake = Math.max(G.shake, 3); }
    spawnFlames(kart, 26);
  } else if (item === 'shield') {
    kart.shieldT = 9;
    if (kart.isPlayer) sfx.shield();
  } else if (item === 'banana') {
    const bx = kart.x - Math.cos(kart.angle) * 44;
    const by = kart.y - Math.sin(kart.angle) * 44;
    G.bananas.push({ x: bx, y: by, owner: kart.id, age: 0 });
    if (kart.isPlayer) sfx.banana();
  }
}

function spawnFlames(kart, count) {
  for (let i = 0; i < count; i++) {
    const back = kart.angle + Math.PI + rngRange(-0.35, 0.35);
    G.particles.push({
      x: kart.x - Math.cos(kart.angle) * 26, y: kart.y - Math.sin(kart.angle) * 26,
      vx: Math.cos(back) * rngRange(120, 260) + kart.vx * 0.4,
      vy: Math.sin(back) * rngRange(120, 260) + kart.vy * 0.4,
      life: rngRange(0.25, 0.55), maxLife: 0.55,
      size: rngRange(7, 15), kind: 'flame',
    });
  }
}
function spawnSparks(kart, color) {
  for (let i = 0; i < 3; i++) {
    G.particles.push({
      x: kart.x + rngRange(-16, 16), y: kart.y + rngRange(-16, 16),
      vx: -kart.vx * 0.25 + rngRange(-70, 70), vy: -kart.vy * 0.25 + rngRange(-70, 70),
      life: rngRange(0.2, 0.45), maxLife: 0.45, size: rngRange(3, 6),
      kind: 'spark', color,
    });
  }
}
function spawnDust(kart) {
  G.particles.push({
    x: kart.x + rngRange(-18, 18), y: kart.y + rngRange(-18, 18),
    vx: -kart.vx * 0.15 + rngRange(-30, 30), vy: -kart.vy * 0.15 + rngRange(-30, 30),
    life: rngRange(0.4, 0.9), maxLife: 0.9, size: rngRange(8, 16), kind: 'dust',
  });
}

// ---------- driving ----------
const BASE_MAX = 438;
function kartSpeed(k) { return Math.hypot(k.vx, k.vy); }
function forwardSpeed(k) { return k.vx * Math.cos(k.angle) + k.vy * Math.sin(k.angle); }

function driveKart(k, ctrl, dt) {
  const track = G.track;
  const fx = Math.cos(k.angle), fy = Math.sin(k.angle);
  let fSpeed = k.vx * fx + k.vy * fy;
  let lSpeed = -k.vx * fy + k.vy * fx;

  const diff = DIFFS[G.diffIdx];
  let maxSpeed = BASE_MAX * (k.isPlayer ? 1 : k.skill * diff.aiSpeed);
  // Gentle rubber-banding keeps the pack honest but beatable.
  if (!k.isPlayer && G.karts.length) {
    const gap = (player().progress - k.progress) * track.length;
    if (gap > 700) maxSpeed *= 1.045;
    else if (gap < -700) maxSpeed *= 0.955;
  }
  if (k.boostT > 0) maxSpeed = 612;
  if (k.offroad && k.boostT <= 0) maxSpeed = Math.min(maxSpeed, 196);

  if (k.spinT > 0) {
    k.spinT -= dt;
    k.angle += k.spinDir * 9.5 * dt * Math.min(1, k.spinT * 2);
    fSpeed *= Math.pow(0.12, dt);
    lSpeed *= Math.pow(0.12, dt);
  } else {
    // Steering authority grows with speed, then eases off at top end.
    const steerAuthority = Math.min(1, Math.abs(fSpeed) / 130) * (1 - Math.min(0.35, Math.abs(fSpeed) / 1600));
    const driftBoost = k.drifting ? 1.55 : 1;
    k.angle += ctrl.steer * 2.55 * steerAuthority * driftBoost * dt * (fSpeed < 0 ? -1 : 1);

    if (ctrl.gas && fSpeed < maxSpeed) {
      fSpeed = Math.min(maxSpeed, fSpeed + (k.boostT > 0 ? 560 : 385) * dt);
    }
    if (ctrl.brake) {
      if (fSpeed > 30) fSpeed -= 620 * dt;
      else fSpeed = Math.max(-150, fSpeed - 260 * dt);
    }
    // Drag + rolling resistance toward the cap.
    if (fSpeed > maxSpeed) fSpeed = Math.max(maxSpeed, fSpeed - 340 * dt);
    else if (!ctrl.gas) fSpeed -= fSpeed * 0.55 * dt;
    if (k.offroad && fSpeed > 0) fSpeed -= 150 * dt;
  }

  // Grip: lateral velocity bleeds off fast, slower while drifting.
  const grip = k.drifting ? 2.1 : 9.5;
  lSpeed *= Math.exp(-grip * dt);

  const nfx = Math.cos(k.angle), nfy = Math.sin(k.angle);
  k.vx = nfx * fSpeed - nfy * lSpeed;
  k.vy = nfy * fSpeed + nfx * lSpeed;
  k.x += k.vx * dt;
  k.y += k.vy * dt;

  // Track position bookkeeping.
  const near = nearestOnTrack(track, k.x, k.y, k.nearIdx);
  k.nearIdx = near.idx;
  k.lateral = near.lateral;
  k.offroad = Math.abs(near.lateral) > track.def.roadHalf - 6;
  let dAlong = near.along - k.lastAlong;
  if (dAlong < -0.5) dAlong += 1;
  if (dAlong > 0.5) dAlong -= 1;
  k.progress += dAlong;
  k.lastAlong = near.along;
  k.along = near.along;

  const totalLaps = track.def.laps;
  const lapNow = Math.min(totalLaps, Math.max(1, Math.floor(k.progress) + 1));
  if (lapNow > k.lap && G.screen === 'race') {
    const lapTime = G.raceTime - k.lapStart;
    k.lapTimes.push(lapTime);
    if (lapTime < k.bestLap) k.bestLap = lapTime;
    k.lapStart = G.raceTime;
    k.lap = lapNow;
    if (k.isPlayer) {
      if (lapNow === totalLaps) { showMessage('FINAL LAP!'); sfx.finalLap(); }
      else { showMessage('LAP ' + lapNow); sfx.lap(); }
    }
  }
  if (!k.finished && k.progress >= totalLaps && G.screen === 'race') {
    k.finished = true;
    k.finishTime = G.raceTime;
    const lapTime = G.raceTime - k.lapStart;
    k.lapTimes.push(lapTime);
    if (lapTime < k.bestLap) k.bestLap = lapTime;
    if (k.isPlayer) onPlayerFinish();
  }
}

function aiControl(k, dt) {
  const track = G.track, pts = track.pts, m = pts.length;
  const speed = kartSpeed(k);
  // Aim at a point ahead on the racing line, offset by a wandering lane.
  k.laneTimer -= dt;
  if (k.laneTimer <= 0) {
    k.laneTimer = rngRange(2.5, 6);
    k.laneOffset = rngRange(-0.5, 0.5);
  }
  const lookAhead = k.offroad ? 8 : Math.round(16 + speed * 0.055);
  const target = pts[(k.nearIdx + lookAhead) % m];
  // Cut toward the apex: bias lane against upcoming curvature direction.
  const ahead = pts[(k.nearIdx + 30) % m];
  const cross = target.tx * ahead.ty - target.ty * ahead.tx;
  const apexBias = Math.max(-0.55, Math.min(0.55, cross * 1.4));
  // Off the road: abandon the racing line and head straight back to center.
  const lane = k.offroad ? 0 : (k.laneOffset * 0.6 + apexBias) * track.def.roadHalf;
  const txp = target.x + target.nx * lane;
  const typ = target.y + target.ny * lane;

  let desired = Math.atan2(typ - k.y, txp - k.x);
  // Avoid the kart directly ahead by nudging the aim sideways.
  for (const other of G.karts) {
    if (other === k) continue;
    const dx = other.x - k.x, dy = other.y - k.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 110 * 110) {
      const rel = Math.atan2(dy, dx) - k.angle;
      const wrapped = Math.atan2(Math.sin(rel), Math.cos(rel));
      if (Math.abs(wrapped) < 0.5) desired += wrapped > 0 ? -0.38 : 0.38;
    }
  }
  let diff = desired - k.angle;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  const steer = Math.max(-1, Math.min(1, diff * 2.6));

  // Brake for curvature ahead, scaled by difficulty aggression.
  const curveAhead = Math.max(pts[(k.nearIdx + 12) % m].curve, pts[(k.nearIdx + 26) % m].curve);
  const diffCfg = DIFFS[G.diffIdx];
  let cornerSpeed = 470 - curveAhead * (300 - diffCfg.aiAggro * 70);
  if (k.offroad) cornerSpeed = Math.min(cornerSpeed, 235);
  // Heading far off the racing line (hairpin, recovery): slow right down.
  if (Math.abs(diff) > 0.85) cornerSpeed = Math.min(cornerSpeed, 165);
  let gas = speed < cornerSpeed + 25 || k.boostT > 0;
  let brake = speed > cornerSpeed + 55 && Math.abs(diff) > 0.3;

  // Stuck detection: barely moving mid-race means circling or wedged —
  // reverse out briefly, then try again.
  if (speed < 45 && G.raceTime > 2 && !k.finished) k.stuckT = (k.stuckT || 0) + dt;
  else if (speed >= 90) k.stuckT = 0;
  if ((k.stuckT || 0) > 1.0) {
    if (k.stuckT < 1.7) return { steer: -Math.sign(diff || 1), gas: false, brake: true, drift: false };
    k.stuckT = 0;
  }
  // Facing back down the track: turn around instead of driving the wrong way.
  if (Math.abs(diff) > 2.4 && speed > 60) { gas = false; brake = true; }

  // Drift through long corners sometimes, then release for the mini-boost.
  const wantDrift = curveAhead > 0.42 && speed > 300 && Math.abs(steer) > 0.55;
  if (k.drifting && k.driftCharge > rngRange(0.8, 1.3)) {
    // handled by shared drift logic when drift input drops
  }

  // Item usage: boost on straights, shield when threatened, banana anytime.
  k.itemTimer -= dt;
  if (k.item && k.roulette <= 0 && k.itemTimer <= 0) {
    k.itemTimer = rngRange(1.2, 3.2);
    if (k.item === 'boost' && curveAhead < 0.3) useItem(k);
    else if (k.item === 'shield') useItem(k);
    else if (k.item === 'banana' && rng() < 0.75) useItem(k);
  }
  return { steer, gas, brake, drift: wantDrift };
}

function updateDrift(k, ctrl, dt) {
  const speed = kartSpeed(k);
  const canDrift = ctrl.drift && Math.abs(ctrl.steer) > 0.25 && speed > 205 && k.spinT <= 0;
  if (canDrift && !k.drifting) {
    k.drifting = true;
    k.driftDir = Math.sign(ctrl.steer);
    k.driftCharge = 0;
  }
  if (k.drifting) {
    if (!ctrl.drift || speed < 140) {
      // Release: cash in the charge.
      if (k.driftCharge >= 1.5) { k.boostT = Math.max(k.boostT, 1.5); if (k.isPlayer) sfx.boost(); spawnFlames(k, 22); }
      else if (k.driftCharge >= 0.7) { k.boostT = Math.max(k.boostT, 0.85); if (k.isPlayer) sfx.boost(); spawnFlames(k, 14); }
      k.drifting = false;
      k.driftCharge = 0;
    } else {
      k.driftCharge += dt;
      const tier = k.driftCharge >= 1.5 ? '#ff9f43' : k.driftCharge >= 0.7 ? '#39c2ff' : '#e8e8e8';
      if (k.isPlayer || rng() < 0.5) spawnSparks(k, tier);
      if (k.isPlayer && Math.floor(G.time * 12) % 3 === 0) sfx.drift();
    }
  }
}

function updatePositions() {
  const sorted = [...G.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((k, i) => { k.position = i + 1; });
  return sorted;
}

function showMessage(text) {
  G.message = text;
  G.messageT = 2.2;
}

function onPlayerFinish() {
  updatePositions();
  showMessage('FINISH!');
  sfx.finish();
  G.finishDelay = 2.4;
  musicStart();
}

function finalizeStandings() {
  const sorted = updatePositions();
  G.standings = sorted.map((k) => {
    let total = k.finishTime;
    if (!k.finished) {
      // Project remaining distance at current pace for a fair estimate.
      const remain = Math.max(0, (G.track.def.laps - k.progress) * G.track.length);
      const pace = Math.max(180, kartSpeed(k));
      total = G.raceTime + remain / pace;
    }
    return { kart: k, total, estimated: !k.finished };
  });
  G.screen = 'finish';
  engineStop();
}

function updateRace(dt) {
  G.raceTime += dt;
  const p = player();
  for (const k of G.karts) {
    if (k.boostT > 0) { k.boostT -= dt; if (rng() < 0.85) spawnFlames(k, 2); }
    if (k.shieldT > 0) k.shieldT -= dt;
    if (k.roulette > 0) {
      k.roulette -= dt;
      if (k.roulette <= 0) {
        k.item = k.rouletteItem;
        k.rouletteItem = null;
        if (k.isPlayer) sfx.pickup();
      }
    }
    const ctrl = k.isPlayer && !G.autopilot ? input() : aiControl(k, dt);
    if (k.finished) { ctrl.gas = true; ctrl.brake = false; ctrl.drift = false; }
    updateDrift(k, ctrl, dt);
    driveKart(k, ctrl, dt);
    if (k.offroad && kartSpeed(k) > 120 && rng() < 0.6) spawnDust(k);
  }

  // Kart-vs-kart collisions: circle push + speed exchange + bump.
  for (let i = 0; i < G.karts.length; i++) {
    for (let j = i + 1; j < G.karts.length; j++) {
      const a = G.karts[i], b = G.karts[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      const minD = 46;
      if (d2 > 0.01 && d2 < minD * minD) {
        const d = Math.sqrt(d2);
        const nx = dx / d, ny = dy / d;
        const push = (minD - d) / 2;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const relVn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (relVn < 0) {
          const impulse = -relVn * 0.62;
          a.vx -= nx * impulse; a.vy -= ny * impulse;
          b.vx += nx * impulse; b.vy += ny * impulse;
          if ((a.isPlayer || b.isPlayer) && -relVn > 90) {
            sfx.bump();
            G.shake = Math.max(G.shake, 4);
          }
        }
      }
    }
  }

  // Item boxes.
  for (const box of G.boxes) {
    if (!box.active) {
      box.respawn -= dt;
      if (box.respawn <= 0) box.active = true;
      continue;
    }
    for (const k of G.karts) {
      if (k.item || k.roulette > 0 || k.finished) continue;
      const dx = k.x - box.x, dy = k.y - box.y;
      if (dx * dx + dy * dy < 42 * 42) {
        box.active = false;
        box.respawn = 6;
        grantItem(k);
        if (k.isPlayer) sfx.click();
        break;
      }
    }
  }

  // Bananas.
  for (const ban of G.bananas) ban.age += dt;
  G.bananas = G.bananas.filter((ban) => {
    for (const k of G.karts) {
      if (k.id === ban.owner && ban.age < 1.2) continue;
      if (k.spinT > 0 || k.finished) continue;
      const dx = k.x - ban.x, dy = k.y - ban.y;
      if (dx * dx + dy * dy < 34 * 34) {
        if (k.shieldT > 0) {
          k.shieldT = 0;
          if (k.isPlayer) { showMessage('SHIELD BLOCKED IT!'); sfx.shield(); }
        } else {
          k.spinT = 1.15;
          k.spinDir = rng() < 0.5 ? -1 : 1;
          k.boostT = 0;
          k.drifting = false;
          if (k.isPlayer) { showMessage('BANANA!'); sfx.spin(); G.shake = Math.max(G.shake, 5); }
        }
        return false;
      }
    }
    return ban.age < 45;
  });

  updatePositions();

  // Wrong-way detection for the player.
  const pNear = G.track.pts[p.nearIdx];
  const headingDot = Math.cos(p.angle) * pNear.tx + Math.sin(p.angle) * pNear.ty;
  if (headingDot < -0.45 && kartSpeed(p) > 90 && !p.finished) {
    G.wrongWayT += dt;
    if (G.wrongWayT > 0.7 && Math.floor(G.time * 2) % 2 === 0) sfx.wrongWay();
  } else {
    G.wrongWayT = 0;
  }

  if (G.finishDelay > 0) {
    G.finishDelay -= dt;
    if (G.finishDelay <= 0) finalizeStandings();
  }
  engineUpdate(Math.min(1, kartSpeed(p) / 612), p.boostT > 0);
}

function updateParticles(dt) {
  for (const pt of G.particles) {
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= Math.exp(-2.2 * dt);
    pt.vy *= Math.exp(-2.2 * dt);
  }
  G.particles = G.particles.filter((pt) => pt.life > 0);
}

// ---------- rendering helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align, weight) {
  ctx.font = (weight || 800) + ' ' + size + 'px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function outlinedText(str, x, y, size, color, align) {
  ctx.font = '900 ' + size + 'px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(4, size / 7);
  ctx.strokeStyle = 'rgba(10,12,24,0.85)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function fmtTime(t) {
  if (!isFinite(t) || t == null) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}
function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th'); }

function drawKart(k) {
  ctx.save();
  ctx.translate(k.x, k.y);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(4, 7, 30, 19, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(k.angle);
  // Wheels.
  ctx.fillStyle = '#15161c';
  for (const [wx, wy] of [[16, -19], [16, 13], [-18, -20], [-18, 14]]) {
    rr(wx - 8, wy, 17, 9, 3); ctx.fill();
  }
  ctx.fillStyle = '#3a3d47';
  for (const [wx, wy] of [[16, -19], [16, 13], [-18, -20], [-18, 14]]) {
    ctx.beginPath(); ctx.arc(wx, wy + 4.5, 3, 0, Math.PI * 2); ctx.fill();
  }
  // Body.
  const grad = ctx.createLinearGradient(0, -18, 0, 18);
  grad.addColorStop(0, k.color);
  grad.addColorStop(1, k.dark);
  ctx.fillStyle = grad;
  rr(-27, -17, 56, 34, 12); ctx.fill();
  // Nose cone + stripe.
  ctx.fillStyle = k.dark;
  rr(14, -11, 17, 22, 8); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  rr(-24, -4, 52, 8, 4); ctx.fill();
  // Seat + driver.
  ctx.fillStyle = '#23242e';
  rr(-16, -12, 22, 24, 7); ctx.fill();
  ctx.fillStyle = k.dark;
  ctx.beginPath(); ctx.arc(-4, 0, 10.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = k.helmet;
  ctx.beginPath(); ctx.arc(-3, 0, 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(20,24,40,0.9)';
  rr(1, -6.5, 7, 13, 3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.arc(-6, -3.5, 3.2, 0, Math.PI * 2); ctx.fill();
  // Spoiler.
  ctx.fillStyle = k.dark;
  rr(-32, -20, 8, 40, 3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  text(String(k.id + 1), -28, 0, 13, '#ffffff');
  ctx.restore();

  if (k.shieldT > 0) {
    ctx.save();
    ctx.translate(k.x, k.y);
    const pulse = 1 + Math.sin(G.time * 6) * 0.05;
    ctx.strokeStyle = 'rgba(80,200,255,0.9)';
    ctx.lineWidth = 3.5;
    ctx.fillStyle = 'rgba(80,200,255,0.16)';
    ctx.beginPath(); ctx.arc(0, 0, 40 * pulse, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 34 * pulse, G.time * 2.4, G.time * 2.4 + 1.6); ctx.stroke();
    ctx.restore();
  }
  if (!k.isPlayer) {
    text(k.name, k.x, k.y - 42, 15, 'rgba(255,255,255,0.92)');
  } else {
    // Player marker chevron.
    const bob = Math.sin(G.time * 5) * 3;
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = 'rgba(10,12,24,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(k.x - 11, k.y - 58 + bob);
    ctx.lineTo(k.x + 11, k.y - 58 + bob);
    ctx.lineTo(k.x, k.y - 43 + bob);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
}

function drawItemBox(box) {
  const bob = Math.sin(G.time * 3.2 + box.phase) * 4;
  const squish = Math.abs(Math.cos(G.time * 2.6 + box.phase));
  ctx.save();
  ctx.translate(box.x, box.y + bob);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(0, 20 - bob, 17, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.scale(0.45 + squish * 0.55, 1);
  const grad = ctx.createLinearGradient(0, -19, 0, 19);
  grad.addColorStop(0, '#ffe45e');
  grad.addColorStop(1, '#ff9f1a');
  ctx.fillStyle = grad;
  rr(-19, -19, 38, 38, 8); ctx.fill();
  ctx.strokeStyle = '#b35c00';
  ctx.lineWidth = 3;
  rr(-19, -19, 38, 38, 8); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  rr(-19, -19, 38, 15, 8); ctx.fill();
  outlinedText('?', 0, 1, 30, '#ffffff');
  ctx.restore();
}

function drawBanana(ban) {
  ctx.save();
  ctx.translate(ban.x, ban.y);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(2, 5, 15, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(Math.sin(ban.x * 0.1) * 0.6);
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, -4, 13, 0.25 * Math.PI, 0.95 * Math.PI); ctx.stroke();
  ctx.strokeStyle = '#e0a800';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, -4, 13, 0.3 * Math.PI, 0.9 * Math.PI); ctx.stroke();
  ctx.fillStyle = '#7a5a1e';
  ctx.fillRect(-2.5, -20, 5, 7);
  ctx.restore();
}

function drawWorld() {
  const p = player();
  const zoom = 1.02;
  let camX = p.x + Math.cos(p.angle) * 70;
  let camY = p.y + Math.sin(p.angle) * 70;
  if (G.shake > 0) {
    camX += rngRange(-G.shake, G.shake);
    camY += rngRange(-G.shake, G.shake);
  }
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-camX, -camY);
  ctx.drawImage(G.trackCanvas, G.trackOrigin.x, G.trackOrigin.y);
  for (const ban of G.bananas) drawBanana(ban);
  for (const box of G.boxes) if (box.active) drawItemBox(box);
  // Particles under karts (dust) then flames over.
  for (const pt of G.particles) {
    if (pt.kind !== 'dust') continue;
    ctx.fillStyle = 'rgba(210,190,150,' + (0.35 * pt.life / pt.maxLife) + ')';
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
  }
  const sorted = [...G.karts].sort((a, b) => a.y - b.y);
  for (const k of sorted) drawKart(k);
  for (const pt of G.particles) {
    if (pt.kind === 'dust') continue;
    const a = pt.life / pt.maxLife;
    if (pt.kind === 'flame') {
      ctx.fillStyle = a > 0.6 ? 'rgba(255,210,63,' + a + ')' : a > 0.3 ? 'rgba(255,122,26,' + a + ')' : 'rgba(227,63,63,' + a + ')';
    } else {
      ctx.fillStyle = pt.color || '#ffffff';
      ctx.globalAlpha = a;
    }
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size * (pt.kind === 'flame' ? a : 1), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // Speed vignette while boosting.
  if (p.boostT > 0) {
    const grad = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.85);
    grad.addColorStop(0, 'rgba(255,150,30,0)');
    grad.addColorStop(1, 'rgba(255,110,20,0.30)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawMinimap() {
  const track = G.track, b = track.bounds;
  const mw = 218, mh = 158, mx = W - mw - 22, my = 20;
  ctx.fillStyle = 'rgba(12,15,28,0.62)';
  rr(mx, my, mw, mh, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 2;
  rr(mx, my, mw, mh, 14); ctx.stroke();
  const pad = 16;
  const sx = (mw - pad * 2) / (b.maxX - b.minX);
  const sy = (mh - pad * 2) / (b.maxY - b.minY);
  const s = Math.min(sx, sy);
  const ox = mx + mw / 2 - (b.minX + b.maxX) / 2 * s;
  const oy = my + mh / 2 - (b.minY + b.maxY) / 2 * s;
  ctx.beginPath();
  track.pts.forEach((p, i) => {
    const x = ox + p.x * s, y = oy + p.y * s;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = '#3c4152';
  ctx.lineWidth = 4.5;
  ctx.stroke();
  for (const k of G.karts) {
    if (k.isPlayer) continue;
    ctx.fillStyle = k.color;
    ctx.beginPath(); ctx.arc(ox + k.x * s, oy + k.y * s, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  const p = player();
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath(); ctx.arc(ox + p.x * s, oy + p.y * s, 7.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#15161c'; ctx.lineWidth = 2.5; ctx.stroke();
}

function drawItemSlot() {
  const p = player();
  const x = 26, y = 196, size = 92;
  ctx.fillStyle = 'rgba(12,15,28,0.62)';
  rr(x, y, size, size, 16); ctx.fill();
  ctx.strokeStyle = p.item ? '#ffd23f' : 'rgba(255,255,255,0.3)';
  ctx.lineWidth = p.item ? 4 : 2;
  rr(x, y, size, size, 16); ctx.stroke();
  text('ITEM', x + size / 2, y + 16, 14, 'rgba(255,255,255,0.75)');
  if (p.roulette > 0) {
    const spin = ITEMS[Math.floor(G.time * 14) % ITEMS.length];
    drawItemIcon(spin, x + size / 2, y + 52, 1);
  } else if (p.item) {
    drawItemIcon(p.item, x + size / 2, y + 50, 1.15);
    text(ITEM_LABEL[p.item], x + size / 2, y + size - 12, 15, '#ffd23f');
  } else {
    text('—', x + size / 2, y + 54, 34, 'rgba(255,255,255,0.35)');
  }
  if (p.shieldT > 0) text('SHIELD ' + Math.ceil(p.shieldT) + 's', x + size / 2, y + size + 18, 16, '#7fd8ff');
}

function drawItemIcon(item, cx, cy, scale) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  if (item === 'boost') {
    ctx.fillStyle = '#ff7a1a';
    ctx.beginPath();
    ctx.moveTo(0, -22); ctx.quadraticCurveTo(15, -4, 9, 16);
    ctx.quadraticCurveTo(4, 8, 0, 20); ctx.quadraticCurveTo(-4, 8, -9, 16);
    ctx.quadraticCurveTo(-15, -4, 0, -22);
    ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.quadraticCurveTo(8, 2, 4, 14);
    ctx.quadraticCurveTo(0, 8, -4, 14); ctx.quadraticCurveTo(-8, 2, 0, -8);
    ctx.fill();
  } else if (item === 'shield') {
    ctx.fillStyle = '#39c2ff';
    ctx.beginPath();
    ctx.moveTo(0, -22); ctx.lineTo(17, -14); ctx.lineTo(17, 4);
    ctx.quadraticCurveTo(17, 17, 0, 23);
    ctx.quadraticCurveTo(-17, 17, -17, 4);
    ctx.lineTo(-17, -14); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(0, -15); ctx.lineTo(10, -10); ctx.lineTo(10, 3);
    ctx.quadraticCurveTo(10, 11, 0, 16);
    ctx.quadraticCurveTo(-10, 11, -10, 3);
    ctx.lineTo(-10, -10); ctx.closePath(); ctx.fill();
  } else {
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, -6, 15, 0.2 * Math.PI, 0.98 * Math.PI); ctx.stroke();
    ctx.fillStyle = '#7a5a1e';
    ctx.fillRect(-3, -26, 6, 8);
  }
  ctx.restore();
}

function drawHUD() {
  const p = player();
  const totalLaps = G.track.def.laps;
  // Position + lap, top-left, big.
  ctx.fillStyle = 'rgba(12,15,28,0.62)';
  rr(22, 20, 252, 158, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
  rr(22, 20, 252, 158, 16); ctx.stroke();
  outlinedText(ordinal(p.position), 88, 72, 64, p.position === 1 ? '#ffd23f' : '#ffffff');
  text('/ 8', 168, 88, 30, 'rgba(255,255,255,0.8)', 'left');
  text('LAP ' + Math.min(p.lap, totalLaps) + ' / ' + totalLaps, 148, 138, 34, '#ffffff');
  drawItemSlot();

  // Race clock + best lap, top-center.
  ctx.fillStyle = 'rgba(12,15,28,0.62)';
  rr(W / 2 - 150, 20, 300, 86, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  rr(W / 2 - 150, 20, 300, 86, 16); ctx.stroke();
  outlinedText(fmtTime(G.raceTime), W / 2, 52, 44, '#ffffff');
  text('BEST LAP  ' + fmtTime(p.bestLap), W / 2, 88, 19, '#ffd23f');

  drawMinimap();

  // Standings tower, right side under minimap.
  const sorted = updatePositions();
  const tx = W - 196, ty = 196;
  ctx.fillStyle = 'rgba(12,15,28,0.55)';
  rr(tx, ty, 174, 8 * 27 + 14, 12); ctx.fill();
  sorted.forEach((k, i) => {
    const y = ty + 22 + i * 27;
    if (k.isPlayer) {
      ctx.fillStyle = 'rgba(255,210,63,0.28)';
      rr(tx + 5, y - 12, 164, 24, 6); ctx.fill();
    }
    ctx.fillStyle = k.color;
    ctx.beginPath(); ctx.arc(tx + 22, y, 8, 0, Math.PI * 2); ctx.fill();
    text(String(i + 1), tx + 42, y, 17, '#ffffff', 'left');
    text(k.name, tx + 62, y, 17, k.isPlayer ? '#ffd23f' : '#ffffff', 'left');
    if (k.finished) text('FIN', tx + 164, y, 14, '#7dff9a', 'right');
  });

  // Speedometer, bottom-right above touch buttons.
  const kmh = Math.round(kartSpeed(p) * 0.42);
  ctx.fillStyle = 'rgba(12,15,28,0.62)';
  rr(W - 252, H - 252, 226, 104, 16); ctx.fill();
  ctx.strokeStyle = p.boostT > 0 ? '#ff9f43' : 'rgba(255,255,255,0.25)';
  ctx.lineWidth = p.boostT > 0 ? 4 : 2;
  rr(W - 252, H - 252, 226, 104, 16); ctx.stroke();
  outlinedText(String(kmh), W - 148, H - 208, 58, p.boostT > 0 ? '#ffb347' : '#ffffff', 'right');
  text('km/h', W - 134, H - 192, 22, 'rgba(255,255,255,0.85)', 'left');
  // Boost / drift charge bar.
  const barX = W - 232, barY = H - 172, barW = 186;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  rr(barX, barY, barW, 12, 6); ctx.fill();
  let frac = 0, barColor = '#39c2ff';
  if (p.boostT > 0) { frac = Math.min(1, p.boostT / 2.3); barColor = '#ff9f43'; }
  else if (p.drifting) {
    frac = Math.min(1, p.driftCharge / 1.5);
    barColor = p.driftCharge >= 1.5 ? '#ff9f43' : p.driftCharge >= 0.7 ? '#39c2ff' : '#e8e8e8';
  }
  if (frac > 0) {
    ctx.fillStyle = barColor;
    rr(barX, barY, Math.max(12, barW * frac), 12, 6); ctx.fill();
  }
  text(p.boostT > 0 ? 'BOOST!' : p.drifting ? 'DRIFT CHARGE' : 'DRIFT = SHIFT', W - 139, H - 140, 15, 'rgba(255,255,255,0.8)');

  // Touch / mouse driving buttons.
  for (const b of BTNS) {
    const active = touch[b.id];
    ctx.fillStyle = active ? 'rgba(255,210,63,0.55)' : 'rgba(12,15,28,0.45)';
    rr(b.x, b.y, b.w, b.h, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2;
    rr(b.x, b.y, b.w, b.h, 18); ctx.stroke();
    text(b.label, b.x + b.w / 2, b.y + b.h / 2, b.label.length > 1 ? 19 : 34, '#ffffff');
  }

  if (G.messageT > 0) {
    const scale = 1 + Math.max(0, G.messageT - 1.9) * 0.9;
    ctx.save();
    ctx.translate(W / 2, 210);
    ctx.scale(scale, scale);
    outlinedText(G.message, 0, 0, 62, '#ffd23f');
    ctx.restore();
  }
  if (G.wrongWayT > 0.7) {
    if (Math.floor(G.time * 3) % 2 === 0) outlinedText('⚠ WRONG WAY ⚠', W / 2, 300, 52, '#ff5a5a');
  }
  if (audioMuted()) text('MUTED (M)', W / 2, H - 24, 17, 'rgba(255,255,255,0.75)');
}

// ---------- screens ----------
function drawTitleBackdrop() {
  ensureTrack();
  // Slow pan over the selected track.
  const b = G.track.bounds;
  const cx = (b.minX + b.maxX) / 2 + Math.sin(G.time * 0.07) * 260;
  const cy = (b.minY + b.maxY) / 2 + Math.cos(G.time * 0.05) * 170;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(0.62, 0.62);
  ctx.translate(-cx, -cy);
  ctx.drawImage(G.trackCanvas, G.trackOrigin.x, G.trackOrigin.y);
  ctx.restore();
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(10,13,28,0.55)');
  grad.addColorStop(0.55, 'rgba(10,13,28,0.25)');
  grad.addColorStop(1, 'rgba(10,13,28,0.78)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
}

const titleButtons = [];
function drawTitle() {
  drawTitleBackdrop();
  titleButtons.length = 0;

  // Checkered flag strip.
  for (let i = 0; i < 64; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#151515' : '#f7f7f7';
    ctx.fillRect(i * 20, 0, 20, 16);
    ctx.fillStyle = i % 2 === 0 ? '#f7f7f7' : '#151515';
    ctx.fillRect(i * 20, 16, 20, 16);
  }

  ctx.save();
  ctx.translate(W / 2, 118);
  ctx.rotate(-0.02);
  outlinedText('TURBO KART GP', 0, 0, 96, '#ffd23f');
  ctx.restore();
  text('8 karts · 3 laps · drift, boost and banana your way to the podium!', W / 2, 178, 24, '#ffffff');

  // Track select cards.
  const cardW = 330, cardH = 168, gap = 26;
  const startX = W / 2 - (cardW * 3 + gap * 2) / 2;
  TRACKS.forEach((def, i) => {
    const x = startX + i * (cardW + gap), y = 222;
    const selected = i === G.trackIdx;
    ctx.fillStyle = selected ? 'rgba(255,210,63,0.92)' : 'rgba(14,17,32,0.82)';
    rr(x, y, cardW, cardH, 18); ctx.fill();
    ctx.strokeStyle = selected ? '#ffffff' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = selected ? 5 : 2;
    rr(x, y, cardW, cardH, 18); ctx.stroke();
    // Mini track outline.
    const preview = buildTrack(def, 10);
    const b = preview.bounds;
    const s = Math.min((cardW - 70) / (b.maxX - b.minX), 92 / (b.maxY - b.minY));
    const ox = x + cardW / 2 - (b.minX + b.maxX) / 2 * s;
    const oy = y + 62 - (b.minY + b.maxY) / 2 * s;
    ctx.beginPath();
    preview.pts.forEach((p, j) => {
      const px = ox + p.x * s, py = oy + p.y * s;
      if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = selected ? '#15161c' : '#ffffff';
    ctx.lineWidth = 9; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = def.theme.road;
    ctx.lineWidth = 5.5; ctx.stroke();
    text(def.name.toUpperCase(), x + cardW / 2, y + 128, 27, selected ? '#15161c' : '#ffffff');
    text(def.laps + ' LAPS', x + cardW / 2, y + 152, 17, selected ? 'rgba(21,22,28,0.75)' : 'rgba(255,255,255,0.7)');
    titleButtons.push({ x, y, w: cardW, h: cardH, action: () => { G.trackIdx = i; ensureTrack(); sfx.click(); } });
  });
  text('◀ ▶  choose track', W / 2, 414, 19, 'rgba(255,255,255,0.85)');

  // Difficulty pills.
  const pillW = 196, pillH = 54, pillGap = 20;
  const pillX = W / 2 - (pillW * 3 + pillGap * 2) / 2;
  DIFFS.forEach((d, i) => {
    const x = pillX + i * (pillW + pillGap), y = 438;
    const selected = i === G.diffIdx;
    ctx.fillStyle = selected ? '#e33f3f' : 'rgba(14,17,32,0.82)';
    rr(x, y, pillW, pillH, 27); ctx.fill();
    ctx.strokeStyle = selected ? '#ffffff' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = selected ? 4 : 2;
    rr(x, y, pillW, pillH, 27); ctx.stroke();
    text(d.name, x + pillW / 2, y + pillH / 2 + 1, 26, '#ffffff');
    titleButtons.push({ x, y, w: pillW, h: pillH, action: () => { G.diffIdx = i; sfx.click(); } });
  });
  text('▲ ▼  difficulty', W / 2, 516, 19, 'rgba(255,255,255,0.85)');

  // Start button.
  const bw = 380, bh = 78, bx = W / 2 - bw / 2, by = 540;
  const pulse = 1 + Math.sin(G.time * 4) * 0.015;
  ctx.save();
  ctx.translate(W / 2, by + bh / 2);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = '#2fae4e';
  rr(-bw / 2, -bh / 2, bw, bh, 20); ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
  rr(-bw / 2, -bh / 2, bw, bh, 20); ctx.stroke();
  outlinedText('🏁 START RACE', 0, 2, 40, '#ffffff');
  ctx.restore();
  titleButtons.push({ x: bx, y: by, w: bw, h: bh, action: () => startRace() });

  text('WASD / Arrows drive · SHIFT drift · SPACE item · P pause · M mute', W / 2, 656, 21, '#ffffff');
  text('Grab ? boxes for TURBO, SHIELD and BANANA. Drift through corners to charge a boost!', W / 2, 688, 19, 'rgba(255,255,255,0.8)');
}

function drawCountdown() {
  drawWorld();
  drawHUD();
  const step = Math.ceil(G.countdown - 0.6);
  if (G.countdown > 0.6) {
    const frac = (G.countdown - 0.6) % 1;
    const scale = 1.35 - frac * 0.35;
    ctx.save();
    ctx.translate(W / 2, 300);
    ctx.scale(scale, scale);
    outlinedText(String(Math.min(3, step)), 0, 0, 150, '#ffd23f');
    ctx.restore();
    // Start lights.
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < 4 - step ? '#e33f3f' : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(W / 2 - 70 + i * 70, 180, 26, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(10,12,24,0.8)'; ctx.lineWidth = 4; ctx.stroke();
    }
    text(G.track.def.name + ' — ' + DIFFS[G.diffIdx].name, W / 2, 452, 30, '#ffffff');
  } else if (G.goFlash > 0) {
    outlinedText('GO!', W / 2, 300, 150, '#2fae4e');
  }
}

const pauseButtons = [];
function drawPause() {
  drawWorld();
  drawHUD();
  ctx.fillStyle = 'rgba(10,13,28,0.66)';
  ctx.fillRect(0, 0, W, H);
  pauseButtons.length = 0;
  outlinedText('PAUSED', W / 2, 200, 84, '#ffffff');
  const items = [
    ['▶  RESUME  (P)', () => resumeGame()],
    ['↻  RESTART RACE  (R)', () => startRace()],
    ['🏠  QUIT TO TITLE  (Q)', () => toTitle()],
  ];
  items.forEach(([label, action], i) => {
    const bw = 430, bh = 68, bx = W / 2 - bw / 2, by = 280 + i * 92;
    ctx.fillStyle = 'rgba(20,24,44,0.95)';
    rr(bx, by, bw, bh, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2;
    rr(bx, by, bw, bh, 16); ctx.stroke();
    text(label, W / 2, by + bh / 2 + 1, 29, '#ffffff');
    pauseButtons.push({ x: bx, y: by, w: bw, h: bh, action });
  });
  text(audioMuted() ? 'Sound: OFF (M to unmute)' : 'Sound: ON (M to mute)', W / 2, 590, 21, 'rgba(255,255,255,0.85)');
}

const finishButtons = [];
function drawFinish() {
  drawWorld();
  ctx.fillStyle = 'rgba(10,13,28,0.62)';
  ctx.fillRect(0, 0, W, H);
  finishButtons.length = 0;
  const p = player();
  const place = p.position;
  const headline = place === 1 ? '🏆 CHAMPION!' : place <= 3 ? '🎉 PODIUM FINISH!' : '🏁 RACE COMPLETE';
  outlinedText(headline, W / 2, 84, 72, place === 1 ? '#ffd23f' : '#ffffff');
  const rating = place === 1 ? 'S' : place === 2 ? 'A' : place === 3 ? 'B' : place <= 5 ? 'C' : 'D';
  text('You finished ' + ordinal(place) + ' of 8 · Total ' + fmtTime(p.finishTime) +
       ' · Best lap ' + fmtTime(p.bestLap) + ' · Rating ' + rating, W / 2, 140, 27, '#ffffff');

  const panelW = 640, panelX = W / 2 - panelW / 2, panelY = 172;
  ctx.fillStyle = 'rgba(14,17,32,0.92)';
  rr(panelX, panelY, panelW, 8 * 46 + 26, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2;
  rr(panelX, panelY, panelW, 8 * 46 + 26, 18); ctx.stroke();
  G.standings.forEach((row, i) => {
    const k = row.kart;
    const y = panelY + 36 + i * 46;
    if (k.isPlayer) {
      ctx.fillStyle = 'rgba(255,210,63,0.30)';
      rr(panelX + 10, y - 20, panelW - 20, 40, 10); ctx.fill();
    }
    text(ordinal(i + 1), panelX + 62, y, 30, i === 0 ? '#ffd23f' : '#ffffff');
    ctx.fillStyle = k.color;
    ctx.beginPath(); ctx.arc(panelX + 122, y, 14, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2; ctx.stroke();
    text(k.name + (k.isPlayer ? '  (YOU)' : ''), panelX + 152, y, 28, k.isPlayer ? '#ffd23f' : '#ffffff', 'left');
    text(fmtTime(row.total) + (row.estimated ? ' *' : ''), panelX + panelW - 34, y, 28, '#ffffff', 'right');
  });
  text('* projected from race pace', W / 2, panelY + 8 * 46 + 48, 17, 'rgba(255,255,255,0.65)');

  const bw = 340, bh = 70;
  const buttons = [
    ['↻  RACE AGAIN (R)', W / 2 - bw - 16, () => startRace()],
    ['🏠  TITLE (Q)', W / 2 + 16, () => toTitle()],
  ];
  for (const [label, bx, action] of buttons) {
    const by = H - 104;
    ctx.fillStyle = label.includes('AGAIN') ? '#2fae4e' : 'rgba(20,24,44,0.95)';
    rr(bx, by, bw, bh, 16); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
    rr(bx, by, bw, bh, 16); ctx.stroke();
    text(label, bx + bw / 2, by + bh / 2 + 1, 27, '#ffffff');
    finishButtons.push({ x: bx, y: by, w: bw, h: bh, action });
  }
}

function handleClicks() {
  if (!pointer.clicked) return;
  pointer.clicked = false;
  const list = G.screen === 'title' ? titleButtons
    : G.screen === 'pause' ? pauseButtons
    : G.screen === 'finish' ? finishButtons : [];
  for (const b of list) {
    if (pointer.x >= b.x && pointer.x <= b.x + b.w && pointer.y >= b.y && pointer.y <= b.y + b.h) {
      b.action();
      return;
    }
  }
}

// ---------- screenshot staging ----------
function placeKartAt(k, progressFrac, lateralFrac, speed) {
  const track = G.track, pts = track.pts, m = pts.length;
  const lapPart = Math.floor(progressFrac);
  const frac = progressFrac - lapPart;
  const idx = Math.floor(frac * m) % m;
  const p = pts[idx];
  const lat = lateralFrac * track.def.roadHalf;
  k.x = p.x + p.nx * lat;
  k.y = p.y + p.ny * lat;
  k.angle = Math.atan2(p.ty, p.tx);
  k.vx = p.tx * speed;
  k.vy = p.ty * speed;
  k.nearIdx = idx;
  k.lateral = lat;
  k.along = p.dist / track.length;
  k.lastAlong = k.along;
  k.progress = lapPart + k.along;
  k.lap = Math.min(track.def.laps, lapPart + 1);
  k.lapStart = 0;
}

function stageShot(name) {
  ensureTrack();
  if (name === 'cover') {
    G.screen = 'title';
    return;
  }
  startRace();
  G.autopilot = true;
  G.screen = 'race';
  G.countdown = 0;
  if (name === 'race') {
    G.raceTime = 26.4;
    const order = [0.352, 0.341, 0.330, 0.318, 0.306, 0.295, 0.283, 0.270];
    const lanes = [0.1, -0.35, 0.45, -0.15, 0.3, -0.5, 0.15, -0.3];
    // Player sits 3rd, lap 2, pack around.
    const placement = [2, 0, 1, 3, 4, 5, 6, 7];
    G.karts.forEach((k, i) => {
      const slot = placement[i];
      placeKartAt(k, 1 + order[slot], lanes[slot], 405 - slot * 6);
      k.lapTimes = [19.8];
      k.bestLap = 19.8;
      k.lapStart = G.raceTime - 6.6;
    });
    player().item = 'shield';
    showMessage('LAP 2');
    G.messageT = 1.6;
  } else if (name === 'item') {
    G.raceTime = 47.9;
    const order = [0.618, 0.604, 0.590, 0.577, 0.563, 0.550, 0.536, 0.521];
    const lanes = [-0.2, 0.4, -0.45, 0.15, -0.3, 0.5, -0.1, 0.3];
    const placement = [1, 0, 2, 3, 4, 5, 6, 7];
    G.karts.forEach((k, i) => {
      const slot = placement[i];
      placeKartAt(k, 2 + order[slot], lanes[slot], 420 - slot * 5);
      k.lapTimes = [19.6, 19.1];
      k.bestLap = 19.1;
      k.lapStart = G.raceTime - 9.2;
    });
    const p = player();
    p.boostT = 1.9;
    p.item = 'banana';
    G.karts[2].shieldT = 6;
    spawnFlames(p, 30);
    showMessage('FINAL LAP!');
    G.messageT = 1.7;
  } else if (name === 'finish') {
    G.raceTime = 59.8;
    const totals = [57.4, 58.6, 59.8, 61.2, 62.7, 64.1, 65.8, 67.5];
    const placement = [2, 0, 1, 3, 4, 5, 6, 7];
    G.karts.forEach((k, i) => {
      const slot = placement[i];
      placeKartAt(k, 2 + 0.93 - slot * 0.012, (slot % 2 === 0 ? -0.25 : 0.3), 360);
      k.finished = slot < 3;
      k.finishTime = totals[slot];
      k.lapTimes = [20.4, 19.7, 19.7];
      k.bestLap = 19.7;
    });
    const p = player();
    p.finished = true;
    p.finishTime = totals[2];
    updatePositions();
    finalizeStandings();
    // Keep staged totals for the photo.
    G.standings.forEach((row, i) => { row.total = totals[i]; row.estimated = i >= 3; });
  }
  updatePositions();
}

// ---------- main loop ----------
let lastTs = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
  lastTs = ts;
  G.time += dt;
  if (G.messageT > 0) G.messageT -= dt;
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 14);

  if (G.screen === 'countdown') {
    G.countdown -= dt;
    const step = Math.ceil(G.countdown - 0.6);
    if (step !== G.countdownStep && step >= 1 && step <= 3) {
      G.countdownStep = step;
      sfx.countBeep();
    }
    // Karts rev on the grid; player may steer the wheel but not move.
    if (G.countdown <= 0.6 && G.countdownStep !== 0) {
      G.countdownStep = 0;
      G.goFlash = 0.6;
      sfx.goBeep();
      musicStart();
    }
    if (G.countdown <= 0) {
      G.screen = 'race';
      for (const k of G.karts) k.lapStart = 0;
    }
    engineUpdate(input().gas ? 0.55 : 0.12, false);
  } else if (G.screen === 'race') {
    if (G.goFlash > 0) G.goFlash -= dt;
    updateRace(dt);
  }
  if (G.screen === 'race' || G.screen === 'countdown' || G.screen === 'finish') {
    updateParticles(dt);
  }

  handleClicks();

  ctx.clearRect(0, 0, W, H);
  if (G.screen === 'title') drawTitle();
  else if (G.screen === 'countdown') drawCountdown();
  else if (G.screen === 'race') { drawWorld(); drawHUD(); if (G.goFlash > 0) outlinedText('GO!', W / 2, 300, 150, '#2fae4e'); }
  else if (G.screen === 'pause') drawPause();
  else if (G.screen === 'finish') drawFinish();
}

// Debug/testing hook (also handy for screenshot staging).
window.__kart = { G, startRace, stageShot, player, useItem, updateRace };

ensureTrack();
if (G.shot) stageShot(G.shot);
requestAnimationFrame(frame);
