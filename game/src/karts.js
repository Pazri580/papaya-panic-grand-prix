// Karts and drivers for Papaya Panic Grand Prix.
//
// One physics step drives every kart, human or AI: the player feeds it keys,
// the AI drivers feed it the same {throttle, steer, drift} shape from their
// own reading of the centreline. Velocity is kept as a vector and split into
// forward/lateral parts each step; grip bleeds off the lateral part, and
// holding drift lowers grip while sharpening the turn, which is what makes a
// held slide charge up a mini-boost on release.

import { ROAD_HALF, SAMPLES, SAMPLE_COUNT, gridSlot, nearestSample, pointAt } from './track.js';

export const RACERS = [
  { name: 'You',        color: '#ff5964', accent: '#ffe74c', helmet: '#ffffff' },
  { name: 'Mango Mabel', color: '#ffb400', accent: '#7c3f00', helmet: '#fff3d6' },
  { name: 'Captain Kelp', color: '#00a896', accent: '#f0f3bd', helmet: '#e8fff9' },
  { name: 'Pina Colada', color: '#f15bb5', accent: '#fee440', helmet: '#ffffff' },
  { name: 'Basil Bolt',  color: '#43aa8b', accent: '#f9c74f', helmet: '#eafff3' },
  { name: 'Taro Turbo',  color: '#7b2ff7', accent: '#00f5d4', helmet: '#f3e8ff' },
  { name: 'Sandy Scoot', color: '#f4845f', accent: '#38618c', helmet: '#fff1e6' },
  { name: 'Lagoon Lou',  color: '#4361ee', accent: '#4cc9f0', helmet: '#e6f4ff' },
];

const BASE_TOP_SPEED = 452;     // world units per second on asphalt
const BOOST_TOP_SPEED = 648;
const REVERSE_TOP = 150;
const ENGINE_ACCEL = 330;
const BRAKE_DECEL = 560;

export function makeKart(id, slot) {
  const start = gridSlot(slot);
  const style = RACERS[id];
  return {
    id, slot,
    name: style.name, color: style.color, accent: style.accent, helmet: style.helmet,
    isPlayer: id === 0,
    x: start.x, y: start.y, angle: start.heading,
    vx: 0, vy: 0, speed: 0,
    sampleIndex: start.index, lateral: slot % 2 === 0 ? -42 : 42,
    progress: -slot * 2,              // in centreline samples; grid order breaks ties
    lap: 1, finished: false, finishTime: null, place: slot + 1,
    lapStart: 0, lastLap: null, bestLap: null,
    item: null, roulette: 0,           // roulette counts down while the item slot spins
    boostTimer: 0, shieldTimer: 0, spinTimer: 0, invulnTimer: 0,
    driftDir: 0, driftCharge: 0, drifting: false,
    offroad: false, wrongWay: false, wheelSpin: 0,
    ai: {
      skill: 0.9 + ((id * 37) % 10) / 100,       // 0.90 .. 0.99 of perfect pace
      lane: (slot % 2 === 0 ? -1 : 1) * (18 + (id * 13) % 34),
      laneTimer: 2 + id,
      itemTimer: 0,
      wobble: id * 1.7,
    },
  };
}

export function resetKartToRoad(kart) {
  const p = pointAt(kart.sampleIndex / SAMPLE_COUNT, 0);
  kart.x = p.x; kart.y = p.y; kart.angle = p.heading;
  kart.vx = Math.cos(p.heading) * 60;
  kart.vy = Math.sin(p.heading) * 60;
  kart.spinTimer = 0;
  kart.invulnTimer = Math.max(kart.invulnTimer, 1);
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// Advance one kart by dt seconds under the given controls.
// Returns event flags the race director turns into sound and particles.
export function stepKart(kart, input, dt, raceTime) {
  const events = { driftBoost: 0, enteredOffroad: false };
  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  let forward = kart.vx * fx + kart.vy * fy;
  let lateralVel = -kart.vx * fy + kart.vy * fx;

  if (kart.spinTimer > 0) {
    kart.spinTimer -= dt;
    kart.angle += dt * 11;
    forward *= Math.max(0, 1 - dt * 2.6);
    lateralVel *= Math.max(0, 1 - dt * 3);
    kart.drifting = false;
    kart.driftCharge = 0;
  } else {
    const speedRatio = Math.min(1, Math.abs(forward) / BASE_TOP_SPEED);
    // Steering bites hardest at mid speed and eases off flat-out.
    let turnRate = 2.55 * (0.35 + 0.85 * Math.min(1, Math.abs(forward) / 190)) * (1 - 0.28 * speedRatio);
    const wantDrift = input.drift && Math.abs(forward) > 215 && input.steer !== 0;
    if (wantDrift && !kart.drifting) { kart.drifting = true; kart.driftDir = Math.sign(input.steer); kart.driftCharge = 0; }
    if (kart.drifting) {
      if (!input.drift || Math.abs(forward) < 120) {
        if (kart.driftCharge > 0.55) {
          kart.boostTimer = Math.max(kart.boostTimer, kart.driftCharge > 1.15 ? 1.05 : 0.55);
          events.driftBoost = kart.driftCharge;
        }
        kart.drifting = false; kart.driftCharge = 0;
      } else {
        kart.driftCharge = Math.min(1.6, kart.driftCharge + dt);
        turnRate *= 1.5;
      }
    }
    const steerAmount = kart.drifting
      ? kart.driftDir * (0.55 + 0.45 * Math.max(0, input.steer * kart.driftDir))
      : input.steer;
    if (forward < -5) kart.angle -= steerAmount * turnRate * dt;   // reversing flips steering
    else kart.angle += steerAmount * turnRate * dt;

    const boosting = kart.boostTimer > 0;
    let topSpeed = boosting ? BOOST_TOP_SPEED : BASE_TOP_SPEED;
    if (kart.offroad && !boosting) topSpeed *= 0.52;               // sand and grass drag
    if (kart.offroad && boosting) topSpeed *= 0.82;

    if (input.throttle > 0) {
      const headroom = Math.max(0, 1 - forward / topSpeed);
      forward += ENGINE_ACCEL * (boosting ? 1.7 : 1) * headroom * dt * input.throttle;
    } else if (input.throttle < 0) {
      if (forward > 12) forward -= BRAKE_DECEL * dt;
      else forward = Math.max(-REVERSE_TOP, forward - ENGINE_ACCEL * 0.55 * dt);
    }
    if (boosting && forward < BOOST_TOP_SPEED * 0.92) forward += 520 * dt;
    forward -= forward * (kart.offroad ? 0.55 : 0.16) * dt;      // rolling drag
    if (Math.abs(forward) > topSpeed && !boosting) forward -= (Math.abs(forward) - topSpeed) * 1.8 * dt * Math.sign(forward);
  }

  // Grip: kill sideways velocity fast on asphalt, slower mid-drift.
  const grip = kart.drifting ? 2.1 : 9.5;
  lateralVel *= Math.exp(-grip * dt);

  const nfx = Math.cos(kart.angle), nfy = Math.sin(kart.angle);
  kart.vx = nfx * forward - nfy * lateralVel;
  kart.vy = nfy * forward + nfx * lateralVel;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.speed = forward;
  kart.wheelSpin += forward * dt * 0.09;

  if (kart.boostTimer > 0) kart.boostTimer -= dt;
  if (kart.shieldTimer > 0) kart.shieldTimer -= dt;
  if (kart.invulnTimer > 0) kart.invulnTimer -= dt;

  // Progress along the lap, unwrapped so laps and places fall out of one number.
  const near = nearestSample(kart.x, kart.y, kart.sampleIndex);
  let delta = near.index - kart.sampleIndex;
  if (delta > SAMPLE_COUNT / 2) delta -= SAMPLE_COUNT;
  if (delta < -SAMPLE_COUNT / 2) delta += SAMPLE_COUNT;
  kart.progress += delta;
  kart.sampleIndex = near.index;
  const wasOffroad = kart.offroad;
  kart.lateral = near.lateral;
  kart.offroad = Math.abs(near.lateral) > ROAD_HALF + 6;
  events.enteredOffroad = kart.offroad && !wasOffroad;
  kart.wrongWay = delta < 0 && forward > 60 && raceTime > 2;
  return events;
}

// The AI driver: aim at a point up the road, brake for the curve it can see,
// drift the tight ones, wander between lanes, and quietly rubber-band so the
// pack stays a race instead of a parade. `gapToPlayer` is in samples.
export function aiControls(kart, dt, raceTime, gapToPlayer) {
  const ai = kart.ai;
  ai.laneTimer -= dt;
  if (ai.laneTimer <= 0) {
    ai.laneTimer = 2.5 + ((kart.id * 29 + Math.floor(raceTime)) % 5);
    ai.lane = Math.sin(raceTime * 0.37 + ai.wobble) * 52;
  }
  const lookAhead = 26 + Math.abs(kart.speed) * 0.085;
  const targetIndex = (kart.sampleIndex + Math.round(lookAhead)) % SAMPLE_COUNT;
  const target = pointAt(targetIndex / SAMPLE_COUNT, ai.lane);
  const desired = Math.atan2(target.y - kart.y, target.x - kart.x);
  const diff = wrapAngle(desired - kart.angle);
  const steer = Math.max(-1, Math.min(1, diff * 2.4));

  // Slowest curve in the next stretch sets the cornering speed.
  let worstCurve = 0;
  for (let k = 6; k < 46; k += 5) {
    worstCurve = Math.max(worstCurve, SAMPLES[(kart.sampleIndex + k) % SAMPLE_COUNT].curve);
  }
  let pace = ai.skill;
  if (gapToPlayer > 130) pace *= 1.045;        // far behind: find a little extra
  else if (gapToPlayer < -130) pace *= 0.965;  // far ahead: ease off, keep it close
  const cornerSpeed = BASE_TOP_SPEED * pace * Math.max(0.34, 1 - worstCurve * 1.05);
  const throttle = kart.speed < cornerSpeed + 26 ? 1 : (kart.speed > cornerSpeed + 95 ? -0.7 : 0);
  const drift = worstCurve > 0.42 && kart.speed > 300 && Math.abs(diff) > 0.18;
  return { throttle, steer, drift };
}

// Should this AI kart fire its item right now? Boosts on straights, shields
// when someone is close behind, peels when chased, durians at a kart ahead.
export function aiWantsItem(kart, karts, dt) {
  if (!kart.item || kart.roulette > 0 || kart.spinTimer > 0) return false;
  kart.ai.itemTimer -= dt;
  if (kart.ai.itemTimer > 0) return false;
  const ahead = karts.some((o) => o !== kart && !o.finished &&
    o.progress - kart.progress > 4 && o.progress - kart.progress < 46);
  const behind = karts.some((o) => o !== kart && !o.finished &&
    kart.progress - o.progress > 2 && kart.progress - o.progress < 30);
  const straight = SAMPLES[(kart.sampleIndex + 20) % SAMPLE_COUNT].curve < 0.16;
  switch (kart.item) {
    case 'chili': return straight && kart.speed > 240;
    case 'shield': return behind || kart.place <= 2;
    case 'peel': return behind;
    case 'durian': return ahead;
    default: return false;
  }
}

export function formatRaceTime(seconds) {
  if (seconds == null || !isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export function ordinal(place) {
  const suffix = place === 1 ? 'st' : place === 2 ? 'nd' : place === 3 ? 'rd' : 'th';
  return `${place}${suffix}`;
}
