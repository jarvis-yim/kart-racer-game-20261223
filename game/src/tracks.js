// Track definitions and closed-spline sampling.
// A track is a loop of control points; we sample a Catmull-Rom spline through
// them to get the centerline, per-sample tangent/normal and curvature.

export const TRACKS = [
  {
    id: 'sunny',
    name: 'Sunny Circuit',
    laps: 3,
    roadHalf: 92,
    theme: {
      grass: '#3f9e4d', grassDark: '#379145', road: '#4a4f5e', roadEdge: '#f5f5f5',
      kerbA: '#e33f3f', kerbB: '#f7f7f7', sand: '#e8d28a', water: '#3d8fd1',
      tree: '#1f6b34', treeTop: '#2c8a46', sky: '#8fd3f4',
    },
    points: [
      [0, -640], [520, -600], [880, -380], [820, -60], [980, 240], [720, 520],
      [300, 430], [60, 640], [-420, 600], [-760, 380], [-620, 60], [-900, -220],
      [-700, -520], [-320, -460],
    ],
  },
  {
    id: 'harbor',
    name: 'Harbor Loop',
    laps: 3,
    roadHalf: 86,
    theme: {
      grass: '#c9b478', grassDark: '#bda468', road: '#565b66', roadEdge: '#ffffff',
      kerbA: '#2463c9', kerbB: '#f7f7f7', sand: '#eed9a0', water: '#2b7fc4',
      tree: '#2e7d5b', treeTop: '#3a9a72', sky: '#a8dcf0',
    },
    points: [
      [0, -700], [430, -660], [700, -420], [560, -140], [860, 60], [900, 420],
      [520, 640], [120, 470], [-180, 700], [-640, 620], [-880, 300], [-640, 20],
      [-880, -300], [-560, -600], [-220, -480],
    ],
  },
  {
    id: 'volcano',
    name: 'Volcano GP',
    laps: 3,
    roadHalf: 84,
    theme: {
      grass: '#4a3b47', grassDark: '#42323f', road: '#3c3f4a', roadEdge: '#ffd9a0',
      kerbA: '#ff7a1a', kerbB: '#2b2b33', sand: '#8a6a52', water: '#ff5a1a',
      tree: '#2f2a33', treeTop: '#4a4250', sky: '#f2a65a',
    },
    points: [
      [0, -680], [460, -600], [820, -640], [1020, -360], [800, -80], [980, 180],
      [760, 560], [340, 420], [120, 680], [-300, 560], [-560, 720], [-900, 420],
      [-700, 60], [-940, -260], [-620, -560], [-260, -420],
    ],
  },
];

// Catmull-Rom interpolation between p1 and p2 with neighbours p0, p3.
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build sampled centerline. Returns { pts:[{x,y,tx,ty,nx,ny,curve}], length, bounds }
export function buildTrack(def, samplesPerSeg) {
  const per = samplesPerSeg || 26;
  const cp = def.points;
  const n = cp.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = cp[(i - 1 + n) % n], p1 = cp[i], p2 = cp[(i + 1) % n], p3 = cp[(i + 2) % n];
    for (let j = 0; j < per; j++) raw.push(catmull(p0, p1, p2, p3, j / per));
  }
  const m = raw.length;
  const pts = [];
  let length = 0;
  for (let i = 0; i < m; i++) {
    const prev = raw[(i - 1 + m) % m], next = raw[(i + 1) % m];
    let tx = next[0] - prev[0], ty = next[1] - prev[1];
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    const seg = Math.hypot(raw[(i + 1) % m][0] - raw[i][0], raw[(i + 1) % m][1] - raw[i][1]);
    length += seg;
    pts.push({ x: raw[i][0], y: raw[i][1], tx, ty, nx: -ty, ny: tx, curve: 0, dist: 0 });
  }
  // Cumulative distance + curvature (angle change over a window ahead).
  let acc = 0;
  for (let i = 0; i < m; i++) {
    pts[i].dist = acc;
    const a = pts[i], b = pts[(i + 1) % m];
    acc += Math.hypot(b.x - a.x, b.y - a.y);
  }
  for (let i = 0; i < m; i++) {
    const a = pts[i], b = pts[(i + 14) % m];
    const cross = a.tx * b.ty - a.ty * b.tx;
    const dot = a.tx * b.tx + a.ty * b.ty;
    pts[i].curve = Math.abs(Math.atan2(cross, dot));
  }
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const p of pts) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  return { def, pts, length, bounds: { minX, minY, maxX, maxY } };
}

// Nearest centerline sample to (x,y), searching a window around hint index.
// Returns { idx, dist (signed lateral), along (0..1 fraction of lap) }.
export function nearestOnTrack(track, x, y, hint) {
  const pts = track.pts, m = pts.length;
  let best = hint || 0, bestD2 = Infinity;
  const search = (i) => {
    const dx = x - pts[i].x, dy = y - pts[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  };
  if (hint == null) {
    for (let i = 0; i < m; i++) search(i);
  } else {
    for (let k = -40; k <= 40; k++) search(((hint + k) % m + m) % m);
    // If the window edge won, the kart teleported; fall back to full scan.
    const off = ((best - hint) % m + m) % m;
    if (off === 40 || off === m - 40) {
      bestD2 = Infinity;
      for (let i = 0; i < m; i++) search(i);
    }
  }
  const p = pts[best];
  const lateral = (x - p.x) * p.nx + (y - p.y) * p.ny;
  return { idx: best, lateral, along: p.dist / track.length };
}
