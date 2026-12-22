// Item crates and the four island items.
//
// Crates sit in rows across the road and respawn a few seconds after a kart
// takes one. What a crate gives depends on race position: leaders draw
// defensive peels and shields, the back of the pack draws chili boosts and
// durians, so a bad first lap is recoverable and a runaway leader can still
// be reeled in. Effects themselves are applied by the race director; this
// module owns the crate field, the draw, and the loose hazards on the road.

import { CRATE_LATERALS, CRATE_ROWS, pointAt } from './track.js';

export const ITEM_INFO = {
  chili:  { label: 'Chili Boost',   short: 'CHILI',  color: '#ff3b30', blurb: 'A fiery surge of speed' },
  shield: { label: 'Coconut Shield', short: 'SHIELD', color: '#00c2a8', blurb: 'Blocks one hit' },
  peel:   { label: 'Mango Peel',    short: 'PEEL',   color: '#ffd60a', blurb: 'Drop it behind you' },
  durian: { label: 'Durian Lob',    short: 'DURIAN', color: '#8ac926', blurb: 'Lob it at the kart ahead' },
};

// Draw weights by place (1st .. 8th): [chili, shield, peel, durian].
const DRAW_TABLE = [
  [0.05, 0.35, 0.55, 0.05],
  [0.15, 0.35, 0.40, 0.10],
  [0.30, 0.30, 0.25, 0.15],
  [0.40, 0.25, 0.15, 0.20],
  [0.45, 0.20, 0.10, 0.25],
  [0.50, 0.15, 0.05, 0.30],
  [0.55, 0.10, 0.05, 0.30],
  [0.60, 0.10, 0.00, 0.30],
];
const ITEM_KEYS = ['chili', 'shield', 'peel', 'durian'];

export function drawItem(place, rand) {
  const weights = DRAW_TABLE[Math.max(0, Math.min(7, place - 1))];
  let roll = rand();
  for (let i = 0; i < ITEM_KEYS.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return ITEM_KEYS[i];
  }
  return 'chili';
}

export function buildCrateField() {
  const crates = [];
  for (const rowAt of CRATE_ROWS) {
    for (const lateral of CRATE_LATERALS) {
      const p = pointAt(rowAt, lateral);
      crates.push({ x: p.x, y: p.y, rowAt, lateral, active: true, respawn: 0, bob: (rowAt * 40 + lateral) % 6.28 });
    }
  }
  return crates;
}

export function stepCrates(crates, dt) {
  for (const crate of crates) {
    if (!crate.active) {
      crate.respawn -= dt;
      if (crate.respawn <= 0) crate.active = true;
    }
  }
}

// A dropped mango peel: sits on the road until someone slides on it.
export function dropPeel(kart) {
  return {
    kind: 'peel',
    x: kart.x - Math.cos(kart.angle) * 46,
    y: kart.y - Math.sin(kart.angle) * 46,
    owner: kart.id, age: 0, armDelay: 0.9,
  };
}

// A lobbed durian: flies forward in an arc, then bursts on the first kart or
// patch of road it meets.
export function lobDurian(kart) {
  const speed = Math.max(240, kart.speed) + 330;
  return {
    kind: 'durian',
    x: kart.x + Math.cos(kart.angle) * 40,
    y: kart.y + Math.sin(kart.angle) * 40,
    vx: Math.cos(kart.angle) * speed,
    vy: Math.sin(kart.angle) * speed,
    owner: kart.id, age: 0, height: 0,
  };
}

// Move loose hazards; returns the list still alive. `onBurst(x, y)` fires when
// a durian lands so the director can draw the splat and check the radius.
export function stepHazards(hazards, dt, onBurst) {
  const alive = [];
  for (const hazard of hazards) {
    hazard.age += dt;
    if (hazard.kind === 'peel') {
      if (hazard.armDelay > 0) hazard.armDelay -= dt;
      if (hazard.age < 45) alive.push(hazard);
    } else if (hazard.kind === 'durian') {
      hazard.x += hazard.vx * dt;
      hazard.y += hazard.vy * dt;
      hazard.vx *= Math.exp(-0.55 * dt);
      hazard.vy *= Math.exp(-0.55 * dt);
      hazard.height = Math.sin(Math.min(1, hazard.age / 0.85) * Math.PI);
      if (hazard.age >= 0.85) onBurst(hazard);
      else alive.push(hazard);
    }
  }
  return alive;
}
