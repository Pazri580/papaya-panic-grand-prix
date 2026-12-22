// Papaya Panic Grand Prix — race director.
//
// Owns the game state (menu, countdown, racing, results), the fixed-step
// simulation loop, player input (keyboard and mouse), kart-to-kart bumps,
// item effects, lap and place bookkeeping, particles and the camera. The
// island, karts and HUD are drawn by render.js; physics and AI live in
// karts.js; crates and hazards in items.js; the circuit in track.js.

import { BOOST_PADS, SAMPLE_COUNT, WORLD, buildScenery, pointAt, seededRandom } from './track.js';
import { aiControls, aiWantsItem, makeKart, ordinal, resetKartToRoad, stepKart } from './karts.js';
import { buildCrateField, drawItem, dropPeel, lobDurian, stepCrates, stepHazards } from './items.js';
import {
  MENU_LAYOUT, RESULTS_LAYOUT, VIEW, drawCountdown, drawCrate, drawDurian, drawGantry,
  drawHud, drawKart, drawMenu, drawPeel, drawResults, paintIsland,
} from './render.js';
import { IslandAudio } from './audio.js';

const TOTAL_LAPS = 3;
const STEP = 1 / 60;
const KART_COLORS = ['#ff5964', '#ff8c42', '#ffd60a', '#06d6a0', '#118ab2', '#9b5de5'];

const canvas = document.getElementById('race-canvas');
const ctx = canvas.getContext('2d');
const audio = new IslandAudio();
const island = paintIsland(buildScenery());

const race = {
  state: 'menu',           // menu | countdown | racing | results
  paused: false,
  time: 0,
  countdown: 0,
  totalLaps: TOTAL_LAPS,
  karts: [],
  crates: buildCrateField(),
  hazards: [],
  particles: [],
  banner: null,
  colorChoice: 0,
  kartColors: KART_COLORS,
  camera: { x: WORLD.width / 2, y: WORLD.height / 2, zoom: 0.34 },
  rand: seededRandom(987654321),
  resultsAt: 0,
  goFlashUntil: 0,
  wrongWayTimer: 0,        // seconds spent driving against the circuit
  wrongWay: false,
};

function placeKartsOnGrid() {
  race.karts = [];
  // Player starts 4th: close enough to fight for the lead, far enough to
  // have someone to chase through the first corners.
  const slots = [3, 0, 1, 2, 4, 5, 6, 7];
  for (let id = 0; id < 8; id++) race.karts.push(makeKart(id, slots[id]));
  const player = race.karts[0];
  player.color = KART_COLORS[race.colorChoice];
  updatePlaces();
}

function resetRace() {
  race.time = 0;
  race.wrongWayTimer = 0;
  race.wrongWay = false;
  race.crates = buildCrateField();
  race.hazards = [];
  race.particles = [];
  race.banner = null;
  race.rand = seededRandom(987654321);
  placeKartsOnGrid();
}

function startRace() {
  resetRace();
  race.state = 'countdown';
  race.countdown = 3.4;
  race.paused = false;
  audio.unlock();
  audio.startEngine();
  snapCameraToGrid();
}

function showBanner(text, seconds = 2.2) {
  race.banner = { text, until: race.time + seconds };
}

function updatePlaces() {
  const sorted = [...race.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((kart, i) => { kart.place = i + 1; });
}

// --- particles -------------------------------------------------------------
function spawnParticles(x, y, count, options) {
  const { color, speed = 160, life = 0.6, size = 5, spread = Math.PI * 2, angle = 0, gravity = 0 } = options;
  for (let i = 0; i < count; i++) {
    const a = angle + (race.rand() - 0.5) * spread;
    const v = speed * (0.35 + race.rand() * 0.85);
    race.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: life * (0.6 + race.rand() * 0.7), maxLife: life,
      color: Array.isArray(color) ? color[Math.floor(race.rand() * color.length)] : color,
      size: size * (0.6 + race.rand() * 0.9), gravity,
    });
  }
}

function stepParticles(dt) {
  for (const p of race.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.gravity * dt;
    p.vx *= Math.exp(-1.6 * dt);
    p.vy *= Math.exp(-1.6 * dt);
  }
  race.particles = race.particles.filter((p) => p.life > 0);
}

// --- items -----------------------------------------------------------------
function useItem(kart) {
  if (!kart.item || kart.roulette > 0 || kart.spinTimer > 0 || race.state !== 'racing') return;
  const item = kart.item;
  kart.item = null;
  if (item === 'chili') {
    kart.boostTimer = Math.max(kart.boostTimer, 2.2);
    spawnParticles(kart.x, kart.y, 22, { color: ['#ff8500', '#ffb703', '#ff3b30'], speed: 220, life: 0.5, size: 6 });
    if (kart.isPlayer) { audio.boost(); showBanner('🌶 Chili Boost!', 1.1); }
  } else if (item === 'shield') {
    kart.shieldTimer = 9;
    if (kart.isPlayer) { audio.shieldUp(); showBanner('🥥 Coconut Shield!', 1.1); }
  } else if (item === 'peel') {
    race.hazards.push(dropPeel(kart));
    if (kart.isPlayer) { audio.peelDrop(); showBanner('🥭 Mango Peel dropped!', 1.1); }
  } else if (item === 'durian') {
    race.hazards.push(lobDurian(kart));
    if (kart.isPlayer) { audio.durianThrow(); showBanner('Durian away!', 1.1); }
  }
}

function hitKart(kart, source) {
  if (kart.finished || kart.invulnTimer > 0 || kart.spinTimer > 0) return false;
  if (kart.shieldTimer > 0) {
    kart.shieldTimer = 0;
    kart.invulnTimer = 1.6;
    spawnParticles(kart.x, kart.y, 18, { color: ['#00c2a8', '#ffffff'], speed: 240, life: 0.5, size: 5 });
    if (kart.isPlayer) { audio.shieldPop(); showBanner('Shield blocked it!', 1.4); }
    return true;
  }
  kart.spinTimer = 1.15;
  kart.boostTimer = 0;
  kart.invulnTimer = 2.2;
  spawnParticles(kart.x, kart.y, 16, { color: ['#ffd60a', '#ffffff'], speed: 200, life: 0.55, size: 5 });
  if (kart.isPlayer) { audio.spinOut(); showBanner(source === 'peel' ? 'Slipped on a mango peel!' : 'Durian hit!', 1.6); }
  return true;
}

function checkCratesAndPads(kart) {
  if (!kart.item && kart.roulette <= 0 && !kart.finished) {
    for (const crate of race.crates) {
      if (!crate.active) continue;
      const dx = crate.x - kart.x, dy = crate.y - kart.y;
      if (dx * dx + dy * dy < 44 * 44) {
        crate.active = false;
        crate.respawn = 6;
        kart.roulette = 0.85;
        kart.pendingItem = drawItem(kart.place, race.rand);
        kart.ai.itemTimer = 1.2 + (kart.id % 3) * 0.7;
        spawnParticles(crate.x, crate.y, 12, { color: ['#ffd60a', '#ffb703'], speed: 170, life: 0.45, size: 5 });
        if (kart.isPlayer) audio.pickup();
        break;
      }
    }
  }
  for (const pad of BOOST_PADS) {
    const p = pointAt(pad.at, pad.lateral);
    const dx = p.x - kart.x, dy = p.y - kart.y;
    if (dx * dx + dy * dy < 62 * 62 && kart.boostTimer < 0.55 && Math.abs(kart.speed) > 120) {
      kart.boostTimer = Math.max(kart.boostTimer, 0.95);
      if (kart.isPlayer) audio.boost();
    }
  }
}

function checkHazards() {
  const remaining = [];
  for (const hazard of race.hazards) {
    if (hazard.kind === 'peel') {
      let consumed = false;
      if (hazard.armDelay <= 0) {
        for (const kart of race.karts) {
          if (kart.id === hazard.owner && hazard.age < 2.5) continue;
          const dx = kart.x - hazard.x, dy = kart.y - hazard.y;
          if (dx * dx + dy * dy < 34 * 34 && hitKart(kart, 'peel')) { consumed = true; break; }
        }
      }
      if (!consumed) remaining.push(hazard);
    } else {
      remaining.push(hazard);
    }
  }
  race.hazards = stepHazards(remaining, STEP, (durian) => {
    spawnParticles(durian.x, durian.y, 26, { color: ['#6a994e', '#a7c957', '#386641'], speed: 280, life: 0.6, size: 6 });
    for (const kart of race.karts) {
      if (kart.id === durian.owner) continue;
      const dx = kart.x - durian.x, dy = kart.y - durian.y;
      if (dx * dx + dy * dy < 98 * 98) hitKart(kart, 'durian');
    }
  });
  // A durian that meets a kart mid-flight bursts on contact.
  for (const hazard of race.hazards) {
    if (hazard.kind !== 'durian' || hazard.age < 0.18) continue;
    for (const kart of race.karts) {
      if (kart.id === hazard.owner) continue;
      const dx = kart.x - hazard.x, dy = kart.y - hazard.y;
      if (dx * dx + dy * dy < 40 * 40) { hazard.age = 0.85; break; }
    }
  }
}

// --- lap and finish bookkeeping --------------------------------------------
function updateLap(kart) {
  if (kart.finished) return;
  const lapsDone = Math.floor(kart.progress / SAMPLE_COUNT);
  if (!kart.crossedStart && kart.progress >= 0) {
    kart.crossedStart = true;
    kart.lapStart = race.time;
  }
  if (lapsDone >= 1 && lapsDone > (kart.lapsCounted || 0)) {
    kart.lapsCounted = lapsDone;
    const lapTime = race.time - kart.lapStart;
    kart.lastLap = lapTime;
    if (kart.bestLap == null || lapTime < kart.bestLap) kart.bestLap = lapTime;
    kart.lapStart = race.time;
    if (lapsDone >= race.totalLaps) {
      kart.finished = true;
      kart.finishTime = race.time;
      if (kart.isPlayer) onPlayerFinished();
    } else if (kart.isPlayer) {
      const finalLap = lapsDone === race.totalLaps - 1;
      showBanner(finalLap ? '🏁 FINAL LAP!' : `Lap ${lapsDone + 1} — ${lapTime.toFixed(2)}s`, 2.4);
      audio.lapJingle(finalLap);
    }
  }
  kart.lap = Math.min(race.totalLaps, lapsDone + 1);
}

function onPlayerFinished() {
  updatePlaces();
  race.state = 'results';
  race.resultsAt = race.time;
  audio.fanfare();
  const player = race.karts[0];
  for (let i = 0; i < 5; i++) {
    spawnParticles(player.x + (race.rand() - 0.5) * 500, player.y - 160 - race.rand() * 160, 34, {
      color: ['#ff5964', '#ffd60a', '#00c2a8', '#4361ee', '#f15bb5'],
      speed: 260, life: 1.8, size: 6, gravity: 320,
    });
  }
}

// --- input -------------------------------------------------------------------
const keys = new Set();
const mouse = { x: 0, y: 0, down: false };
// On-screen touch buttons (shown on coarse pointers / first touch). Each
// flag mirrors a held button so playerControls can merge touch with the
// keyboard and mouse instead of treating them as separate schemes.
const touch = { left: false, right: false, gas: false, brake: false, drift: false };
let autopilotPlayer = false;    // screenshot and smoke-test driver

function playerControls() {
  if (autopilotPlayer) {
    const player = race.karts[0];
    return aiControls(player, STEP, race.time, 0);
  }
  const up = keys.has('KeyW') || keys.has('ArrowUp') || touch.gas;
  const down = keys.has('KeyS') || keys.has('ArrowDown') || touch.brake;
  let steer = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft') || touch.left) steer -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight') || touch.right) steer += 1;
  if (mouse.down && race.state === 'racing') {
    // Steer toward the cursor: convert screen point to world, compare headings.
    const player = race.karts[0];
    const worldX = race.camera.x + (mouse.x - VIEW.width / 2) / race.camera.zoom;
    const worldY = race.camera.y + (mouse.y - VIEW.height / 2) / race.camera.zoom;
    let diff = Math.atan2(worldY - player.y, worldX - player.x) - player.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    steer = Math.max(-1, Math.min(1, diff * 2.2));
  }
  return {
    throttle: up ? 1 : down ? -1 : (mouse.down && race.state === 'racing' ? 1 : 0),
    steer,
    drift: keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Space') || touch.drift,
  };
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (VIEW.width / rect.width),
    y: (event.clientY - rect.top) * (VIEW.height / rect.height),
  };
}

function inside(point, rect) {
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}

canvas.addEventListener('pointerdown', (event) => {
  audio.unlock();
  const point = canvasPoint(event);
  mouse.x = point.x; mouse.y = point.y;
  if (event.button === 2) {
    if (race.state === 'racing') useItem(race.karts[0]);
    return;
  }
  mouse.down = true;
  if (race.state === 'menu') {
    const { swatches, startButton } = MENU_LAYOUT;
    race.kartColors.forEach((_, i) => {
      const rect = { x: swatches.x + i * (swatches.size + swatches.gap), y: swatches.y + 14, w: swatches.size, h: swatches.size };
      if (inside(point, rect)) {
        race.colorChoice = i;
        race.karts[0].color = KART_COLORS[i];
        audio.click();
      }
    });
    if (inside(point, startButton)) { audio.click(); startRace(); }
  } else if (race.state === 'results' && inside(point, RESULTS_LAYOUT.againButton)) {
    audio.click();
    startRace();
  }
});
canvas.addEventListener('pointermove', (event) => {
  const point = canvasPoint(event);
  mouse.x = point.x; mouse.y = point.y;
});
window.addEventListener('pointerup', () => { mouse.down = false; });
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('keydown', (event) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
  audio.unlock();
  keys.add(event.code);
  if (event.repeat) return;
  if (event.code === 'KeyE' || event.code === 'Enter') {
    if (race.state === 'racing') useItem(race.karts[0]);
    else if (race.state === 'menu' || race.state === 'results') startRace();
  }
  if (event.code === 'KeyP' || event.code === 'Escape') {
    if (race.state === 'racing' || race.state === 'countdown') race.paused = !race.paused;
  }
  if (event.code === 'KeyR' && race.state === 'racing') resetKartToRoad(race.karts[0]);
  if (event.code === 'KeyM') audio.toggleMute();
});
window.addEventListener('keyup', (event) => keys.delete(event.code));

// Touch buttons: hold-to-drive pedals and steering on the left, item and
// pause as taps. The overlay only appears on coarse pointers (or after the
// first real touch), so desktop screenshots and mouse play stay clean.
const touchOverlay = document.getElementById('touch-controls');
function revealTouchControls() { document.body.classList.add('touch'); }
if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) revealTouchControls();
window.addEventListener('touchstart', revealTouchControls, { once: true, passive: true });

function bindHoldButton(id, flag) {
  const el = document.getElementById(id);
  if (!el) return;
  const press = (event) => {
    event.preventDefault();
    audio.unlock();
    touch[flag] = true;
    el.classList.add('held');
    if (event.pointerId != null && el.setPointerCapture) {
      try { el.setPointerCapture(event.pointerId); } catch { /* capture is best-effort */ }
    }
  };
  const release = (event) => {
    event.preventDefault();
    touch[flag] = false;
    el.classList.remove('held');
  };
  el.addEventListener('pointerdown', press);
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('contextmenu', (event) => event.preventDefault());
}
bindHoldButton('touch-left', 'left');
bindHoldButton('touch-right', 'right');
bindHoldButton('touch-gas', 'gas');
bindHoldButton('touch-brake', 'brake');
bindHoldButton('touch-drift', 'drift');

const itemButton = document.getElementById('touch-item');
if (itemButton) {
  itemButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    audio.unlock();
    if (race.state === 'racing') useItem(race.karts[0]);
    else if (race.state === 'menu' || race.state === 'results') startRace();
  });
}
const pauseButton = document.getElementById('touch-pause');
if (pauseButton) {
  pauseButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (race.state === 'racing' || race.state === 'countdown') race.paused = !race.paused;
  });
}
if (touchOverlay) {
  // Buttons must never fall through to the canvas mouse-steer underneath.
  touchOverlay.addEventListener('pointerdown', (event) => event.stopPropagation());
}

// Losing the tab mid-race should not cost a lap: auto-pause on hide/blur.
// Resuming stays manual (P, Esc or the pause button) so the player chooses
// the moment, exactly like a deliberate pause.
function autoPause() {
  if (race.state === 'racing' || race.state === 'countdown') race.paused = true;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });
window.addEventListener('blur', autoPause);

// --- simulation --------------------------------------------------------------
function simulateStep() {
  if (race.state === 'countdown') {
    const before = Math.ceil(race.countdown);
    race.countdown -= STEP;
    const after = Math.ceil(race.countdown);
    if (after !== before && after >= 1) audio.countBeep(false);
    if (race.countdown <= 0) {
      race.state = 'racing';
      race.time = 0;
      race.goFlashUntil = 0.9;
      showBanner('GO!', 0.9);
      audio.countBeep(true);
    }
    // Karts sit on the grid; a held throttle just makes exhaust puffs.
    if (playerControls().throttle > 0 && race.rand() < 0.5) {
      const p = race.karts[0];
      spawnParticles(p.x - Math.cos(p.angle) * 44, p.y - Math.sin(p.angle) * 44, 2,
        { color: 'rgba(255,255,255,0.8)', speed: 60, life: 0.4, size: 5 });
    }
    stepParticles(STEP);
    return;
  }
  if (race.state !== 'racing' && race.state !== 'results') {
    stepParticles(STEP);
    return;
  }

  race.time += STEP;
  const player = race.karts[0];

  for (const kart of race.karts) {
    let controls;
    if (kart.isPlayer && race.state === 'racing') controls = playerControls();
    else controls = aiControls(kart, STEP, race.time, player.progress - kart.progress);
    if (kart.finished) controls = { ...controls, throttle: Math.min(controls.throttle, 0.35) };

    const events = stepKart(kart, controls, STEP, race.time);
    if (events.driftBoost > 0) {
      spawnParticles(kart.x, kart.y, 14, { color: ['#ffb703', '#ff8500'], speed: 200, life: 0.4, size: 5 });
      if (kart.isPlayer) audio.boost();
    }
    if (kart.drifting && race.rand() < 0.85) {
      spawnParticles(kart.x - Math.cos(kart.angle) * 26, kart.y - Math.sin(kart.angle) * 26, 2, {
        color: kart.driftCharge > 1.15 ? '#ff8500' : kart.driftCharge > 0.55 ? '#4cc9f0' : '#e8edf2',
        speed: 130, life: 0.32, size: 4,
      });
    }
    if (kart.offroad && Math.abs(kart.speed) > 150 && race.rand() < 0.7) {
      spawnParticles(kart.x, kart.y + 10, 2, { color: ['#e8c87e', '#d9b96a'], speed: 110, life: 0.5, size: 6 });
    }
    if (kart.boostTimer > 0 && race.rand() < 0.9) {
      spawnParticles(kart.x - Math.cos(kart.angle) * 46, kart.y - Math.sin(kart.angle) * 46, 2,
        { color: ['#ff8500', '#ffd60a'], speed: 90, life: 0.3, size: 6 });
    }

    if (kart.roulette > 0) {
      kart.roulette -= STEP;
      if (kart.roulette <= 0) {
        kart.item = kart.pendingItem;
        kart.pendingItem = null;
        if (kart.isPlayer) audio.itemReady();
      }
    }
    if (!kart.isPlayer || autopilotPlayer) {
      if (aiWantsItem(kart, race.karts, STEP)) useItem(kart);
    }
    checkCratesAndPads(kart);
    updateLap(kart);
  }

  // Kart-to-kart bumps: soft circles push apart, faster kart sheds speed.
  for (let i = 0; i < race.karts.length; i++) {
    for (let j = i + 1; j < race.karts.length; j++) {
      const a = race.karts[i], b = race.karts[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;
      if (distSq > 0.01 && distSq < 58 * 58) {
        const dist = Math.sqrt(distSq);
        const push = (58 - dist) / 2;
        const nx = dx / dist, ny = dy / dist;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (closing > 40) {
          a.vx -= nx * closing * 0.45; a.vy -= ny * closing * 0.45;
          b.vx += nx * closing * 0.45; b.vy += ny * closing * 0.45;
          if ((a.isPlayer || b.isPlayer) && closing > 130) audio.bump();
          spawnParticles((a.x + b.x) / 2, (a.y + b.y) / 2, 6, { color: '#ffffff', speed: 140, life: 0.3, size: 4 });
        }
      }
    }
  }

  stepCrates(race.crates, STEP);
  checkHazards();
  stepParticles(STEP);
  updatePlaces();

  // Wrong-way detection: compare the player's heading with the circuit
  // tangent at their progress. A spin-out or a three-point turn points the
  // kart backwards briefly, so only warn after most of a second of actually
  // driving against the track at speed.
  if (race.state === 'racing' && !player.finished && player.speed > 90 && player.spinTimer <= 0) {
    const here = pointAt(player.progress / SAMPLE_COUNT, 0);
    const ahead = pointAt((player.progress + 6) / SAMPLE_COUNT, 0);
    const tangent = Math.atan2(ahead.y - here.y, ahead.x - here.x);
    let diff = player.angle - tangent;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    race.wrongWayTimer = Math.cos(diff) < -0.35 ? race.wrongWayTimer + STEP : 0;
  } else {
    race.wrongWayTimer = 0;
  }
  race.wrongWay = race.wrongWayTimer > 0.8;

  if (race.state === 'results' && race.time - race.resultsAt > 25) {
    // Give stragglers a projected finish so the table is complete.
    for (const kart of race.karts) {
      if (!kart.finished) {
        kart.finished = true;
        kart.finishTime = race.time + Math.max(0, (race.totalLaps * SAMPLE_COUNT - kart.progress)) / 11;
      }
    }
    updatePlaces();
  }
}

// --- camera ------------------------------------------------------------------
function snapCameraToGrid() {
  const p = pointAt(-0.012, 0);
  race.camera.x = p.x;
  race.camera.y = p.y;
  race.camera.zoom = 0.92;
}

function updateCamera(dt) {
  const player = race.karts[0];
  let targetX, targetY, targetZoom;
  if (race.state === 'menu') {
    targetX = WORLD.width / 2;
    targetY = WORLD.height / 2;
    targetZoom = 0.345;
  } else if (race.state === 'countdown') {
    const p = pointAt(-0.012, 0);
    targetX = p.x; targetY = p.y; targetZoom = 0.92;
  } else {
    targetX = player.x + player.vx * 0.34;
    targetY = player.y + player.vy * 0.34;
    targetZoom = 0.94 - Math.min(1, Math.abs(player.speed) / 648) * 0.16;
  }
  const ease = 1 - Math.exp(-dt * (race.state === 'menu' ? 2.2 : 4.2));
  race.camera.x += (targetX - race.camera.x) * ease;
  race.camera.y += (targetY - race.camera.y) * ease;
  race.camera.zoom += (targetZoom - race.camera.zoom) * ease;
}

// --- drawing -----------------------------------------------------------------
function draw(now) {
  const { camera } = race;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b6e8c';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.translate(VIEW.width / 2, VIEW.height / 2);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);
  ctx.drawImage(island, 0, 0);
  drawGantry(ctx, now);
  for (const crate of race.crates) drawCrate(ctx, crate, now);
  for (const hazard of race.hazards) {
    if (hazard.kind === 'peel') drawPeel(ctx, hazard);
    else drawDurian(ctx, hazard);
  }
  const drawOrder = [...race.karts].sort((a, b) => a.y - b.y);
  for (const kart of drawOrder) drawKart(ctx, kart, now);
  for (const p of race.particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (race.state === 'menu') drawMenu(ctx, race, now);
  else if (race.state === 'countdown') { drawHud(ctx, race); drawCountdown(ctx, race); }
  else if (race.state === 'racing') drawHud(ctx, race);
  else if (race.state === 'results') drawResults(ctx, race);
  if (race.state === 'racing' && race.wrongWay && !race.paused) {
    // Flashing pill under the top HUD: hard to miss, gone the moment the
    // kart points back down the circuit.
    const flash = Math.floor(now * 3) % 2 === 0;
    ctx.fillStyle = flash ? 'rgba(214,40,57,0.92)' : 'rgba(120,10,24,0.92)';
    const w = 340, h = 56, x = VIEW.width / 2 - w / 2, y = 92;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 28);
    ctx.fill();
    ctx.font = '900 32px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff8e7';
    ctx.fillText('⚠ WRONG WAY!', VIEW.width / 2, y + h / 2 + 1);
    ctx.textBaseline = 'alphabetic';
  }
  if (race.paused) {
    ctx.fillStyle = 'rgba(6,30,28,0.55)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.font = '900 64px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff8e7';
    ctx.fillText('PAUSED', VIEW.width / 2, VIEW.height / 2);
    ctx.font = '700 24px "Trebuchet MS", sans-serif';
    ctx.fillText('P to resume · R back on road · M mute', VIEW.width / 2, VIEW.height / 2 + 48);
  }
}

// --- main loop -----------------------------------------------------------------
let lastTimestamp = performance.now();
let accumulator = 0;
let frozenShot = false;

function frame(timestamp) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (timestamp - lastTimestamp) / 1000);
  lastTimestamp = timestamp;
  if (!frozenShot && !race.paused) {
    accumulator += dt;
    let guard = 0;
    while (accumulator >= STEP && guard++ < 8) {
      simulateStep();
      accumulator -= STEP;
    }
    updateCamera(dt);
    const player = race.karts[0];
    if (race.state === 'racing') audio.engine(Math.abs(player.speed) / 648, player.boostTimer > 0);
    else if (race.state === 'countdown') audio.engine(playerControls().throttle > 0 ? 0.45 : 0.08, false);
  }
  draw(frozenShot ? 12.5 : timestamp / 1000);
}

// --- deterministic screenshot scenes -------------------------------------------
// ?shot=menu | grid | race | results renders a fixed moment of the real game:
// the simulation is stepped synchronously with the autopilot driving, then
// frozen, so screenshots are reproducible renders, never composites.
function setupShot(mode) {
  frozenShot = true;
  if (mode === 'menu') {
    resetRace();
    race.state = 'menu';
    race.camera = { x: WORLD.width / 2, y: WORLD.height / 2, zoom: 0.345 };
    return;
  }
  autopilotPlayer = true;
  startRace();
  // The autopilot stands in for a good human driver in these scenes.
  race.karts[0].ai.skill = 1.0;
  if (mode === 'grid') {
    race.countdown = 2.35;
    const p = pointAt(0.004, 0);
    race.camera.x = p.x;
    race.camera.y = p.y;
    race.camera.zoom = 0.8;
    return;
  }
  race.countdown = 0.01;
  const targetSteps = mode === 'results' ? 60 * 240 : 60 * 41;
  for (let i = 0; i < targetSteps; i++) {
    simulateStep();
    if (mode === 'results' && race.state === 'results' && race.time - race.resultsAt > 6) break;
  }
  if (mode === 'race') {
    const player = race.karts[0];
    if (!player.item && player.roulette <= 0) player.item = 'chili';
    player.spinTimer = 0;
    player.boostTimer = Math.max(player.boostTimer, 1.4);
    showBanner(`Lap ${player.lap} — keep pushing!`, 3);
  }
  // Settle the camera exactly on the action.
  for (let i = 0; i < 90; i++) updateCamera(STEP);
  race.camera.x = race.karts[0].x + race.karts[0].vx * 0.34;
  race.camera.y = race.karts[0].y + race.karts[0].vy * 0.34;
}

resetRace();
const shotMode = new URLSearchParams(location.search).get('shot');
if (shotMode) setupShot(shotMode);
requestAnimationFrame(frame);

// Small handle for automated smoke tests: state, a way to start, and a way to
// fast-forward the fixed-step simulation without waiting for real time.
window.__papaya = {
  race,
  startRace,
  setAutopilot(value) { autopilotPlayer = value; },
  step(seconds) {
    const steps = Math.round(seconds / STEP);
    for (let i = 0; i < steps; i++) simulateStep();
  },
  summary() {
    const player = race.karts[0];
    return {
      state: race.state,
      time: race.time,
      playerPlace: player.place,
      playerLap: player.lap,
      playerProgress: Math.round(player.progress),
      playerSpeed: Math.round(player.speed),
      wrongWay: race.wrongWay,
      paused: race.paused,
      finished: race.karts.filter((k) => k.finished).length,
    };
  },
};
