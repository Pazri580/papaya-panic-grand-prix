// Papaya Island circuit geometry.
//
// The lap is one closed Catmull-Rom spline through hand-placed control points:
// a fast start straight along the south beach, a climb up the east side, a tight
// hairpin around the lighthouse rocks, a sweeping northern curve past the lagoon,
// an S-bend through the palm grove and a final kink back onto the straight.
// Everything else in the game (physics, AI, minimap, lap counting) reads the
// sampled centreline built here, so the road the player sees is the road the
// karts are measured against.

export const WORLD = { width: 2800, height: 2050 };
export const ROAD_HALF = 96;          // half the asphalt width, world units
export const SAMPLE_COUNT = 720;      // centreline samples per lap

// Control points, clockwise from the start/finish line on the south straight.
const CONTROL_POINTS = [
  [760, 1680], [1240, 1720], [1720, 1690], [2140, 1560],   // start straight, beach bend
  [2380, 1280], [2400, 950], [2240, 660],                    // east climb
  [1960, 470], [1620, 430],                                  // north-east sweep
  [1330, 520], [1180, 760],                                  // hairpin dip toward the lagoon
  [920, 700], [700, 470], [430, 470],                        // lagoon curve, north-west
  [250, 700], [300, 1020], [520, 1230],                      // west descent, palm S-bend
  [470, 1480], [560, 1650],                                  // final kink onto the straight
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build the sampled centreline: position, unit tangent, unit normal, heading,
// distance along the lap, and a curvature estimate the AI uses to brake.
export function buildCentreline() {
  const n = CONTROL_POINTS.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    const steps = 60;
    for (let s = 0; s < steps; s++) raw.push(catmullRom(p0, p1, p2, p3, s / steps));
  }
  // Resample evenly by arc length so "sample index" is proportional to distance.
  const cumulative = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1], b = raw[i % raw.length];
    cumulative.push(cumulative[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const lapLength = cumulative[raw.length];
  const samples = [];
  let cursor = 0;
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const target = (i / SAMPLE_COUNT) * lapLength;
    while (cursor < raw.length - 1 && cumulative[cursor + 1] < target) cursor++;
    const segLen = Math.max(1e-6, cumulative[cursor + 1] - cumulative[cursor]);
    const f = (target - cumulative[cursor]) / segLen;
    const a = raw[cursor % raw.length], b = raw[(cursor + 1) % raw.length];
    samples.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f });
  }
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = samples[(i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const next = samples[(i + 1) % SAMPLE_COUNT];
    const dx = next.x - prev.x, dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const s = samples[i];
    s.tx = dx / len; s.ty = dy / len;          // tangent, direction of travel
    s.nx = -s.ty; s.ny = s.tx;                 // normal, points left of travel
    s.heading = Math.atan2(s.ty, s.tx);
    s.dist = (i / SAMPLE_COUNT) * lapLength;
  }
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const a = samples[i].heading;
    const b = samples[(i + 14) % SAMPLE_COUNT].heading;
    let turn = b - a;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    samples[i].curve = Math.abs(turn);         // heading change over the next stretch
  }
  return { samples, lapLength };
}

export const CENTRELINE = buildCentreline();
export const SAMPLES = CENTRELINE.samples;
export const LAP_LENGTH = CENTRELINE.lapLength;

// Point on the centreline at a fractional lap position (0 = start line),
// shifted sideways by `lateral` units (positive = left of travel).
export function pointAt(fraction, lateral = 0) {
  const wrapped = ((fraction % 1) + 1) % 1;
  const exact = wrapped * SAMPLE_COUNT;
  const i = Math.floor(exact) % SAMPLE_COUNT;
  const j = (i + 1) % SAMPLE_COUNT;
  const f = exact - Math.floor(exact);
  const a = SAMPLES[i], b = SAMPLES[j];
  const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
  const nx = a.nx + (b.nx - a.nx) * f, ny = a.ny + (b.ny - a.ny) * f;
  const tx = a.tx + (b.tx - a.tx) * f, ty = a.ty + (b.ty - a.ty) * f;
  return { x: x + nx * lateral, y: y + ny * lateral, heading: Math.atan2(ty, tx), index: i };
}

// Nearest centreline sample to (x, y), searching a window around a hint index
// so a kart can never "teleport" its progress across the infield.
export function nearestSample(x, y, hint = 0, window = 90) {
  let best = hint, bestDist = Infinity;
  for (let k = -window; k <= window; k++) {
    const i = (((hint + k) % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
    const s = SAMPLES[i];
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d < bestDist) { bestDist = d; best = i; }
  }
  const s = SAMPLES[best];
  const lateral = (x - s.x) * s.nx + (y - s.y) * s.ny;
  return { index: best, lateral, distance: Math.sqrt(bestDist) };
}

// Full scan, used once when a kart is placed or reset.
export function nearestSampleAnywhere(x, y) {
  return nearestSample(x, y, 0, SAMPLE_COUNT / 2);
}

// Starting grid: eight slots in two staggered columns behind the line.
// Slot 0 is pole position, closest to the line.
export function gridSlot(slot) {
  const row = Math.floor(slot / 2);
  const column = slot % 2 === 0 ? -42 : 42;
  const back = 70 + row * 86;
  const p = pointAt(-back / LAP_LENGTH, column);
  return { x: p.x, y: p.y, heading: p.heading, index: p.index };
}

// Item crate rows: four crates abreast at these lap fractions.
export const CRATE_ROWS = [0.055, 0.21, 0.37, 0.52, 0.68, 0.83, 0.95];
export const CRATE_LATERALS = [-66, -22, 22, 66];

// Boost pads (chevron strips) on the racing line at these lap fractions.
export const BOOST_PADS = [
  { at: 0.135, lateral: 0 }, { at: 0.315, lateral: -30 }, { at: 0.585, lateral: 25 },
  { at: 0.755, lateral: 0 }, { at: 0.905, lateral: -25 },
];

// The dirt shortcut: a sandy cut across the palm grove between two lap
// fractions. It is shorter than the road but the loose surface caps speed,
// so it only pays off with a boost in hand. Drawn and slowed as sand.
export const SHORTCUT = { from: 0.795, to: 0.875 };

// Deterministic scenery: palms, rocks, flowers and tents placed by a seeded
// generator, kept clear of the asphalt so nothing visually blocks the road.
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function buildScenery() {
  const rand = seededRandom(20261222);
  const clearOfRoad = (x, y, margin) => {
    for (let i = 0; i < SAMPLE_COUNT; i += 4) {
      const s = SAMPLES[i];
      const dx = s.x - x, dy = s.y - y;
      if (dx * dx + dy * dy < margin * margin) return false;
    }
    return true;
  };
  const scatter = (count, margin) => {
    const spots = [];
    let guard = 0;
    while (spots.length < count && guard++ < count * 40) {
      const x = 90 + rand() * (WORLD.width - 180);
      const y = 90 + rand() * (WORLD.height - 180);
      if (clearOfRoad(x, y, margin)) spots.push({ x, y, r: rand(), lean: rand() * Math.PI * 2 });
    }
    return spots;
  };
  return {
    palms: scatter(150, ROAD_HALF + 55),
    rocks: scatter(46, ROAD_HALF + 40),
    flowers: scatter(420, ROAD_HALF + 16),
    bushes: scatter(90, ROAD_HALF + 34),
    tents: scatter(9, ROAD_HALF + 130),
  };
}
