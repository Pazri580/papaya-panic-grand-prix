// Drawing Papaya Island and everything on it.
//
// The static island (ocean, sand, grass, road, kerbs, scenery) is painted once
// onto an offscreen canvas the size of the world; each frame blits the camera
// window out of it and draws the moving parts on top: crates, hazards, karts,
// particles and the HUD. That keeps the frame cheap enough for a locked 60fps
// while the island itself can be as richly decorated as we like.

import { BOOST_PADS, ROAD_HALF, SAMPLES, SHORTCUT, WORLD, pointAt } from './track.js';
import { ITEM_INFO } from './items.js';
import { formatRaceTime, ordinal } from './karts.js';

export const VIEW = { width: 1280, height: 720 };

const INK = '#17301f';
const PAPER = '#fff8e7';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function roadPath(ctx, lateral = 0) {
  ctx.beginPath();
  for (let i = 0; i < SAMPLES.length; i++) {
    const s = SAMPLES[i];
    const x = s.x + s.nx * lateral, y = s.y + s.ny * lateral;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawPalm(ctx, palm, scale = 1) {
  const { x, y, r, lean } = palm;
  const h = (34 + r * 26) * scale;
  const topX = x + Math.cos(lean) * h * 0.35;
  const topY = y - h;
  ctx.fillStyle = 'rgba(20,60,30,0.25)';
  ctx.beginPath(); ctx.ellipse(x + 14 * scale, y + 8 * scale, 30 * scale, 11 * scale, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a5a33';
  ctx.lineWidth = 7 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + (topX - x) * 0.3, y - h * 0.55, topX, topY); ctx.stroke();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + lean;
    const len = (38 + r * 16) * scale;
    ctx.strokeStyle = i % 2 ? '#2e9e4f' : '#37b85c';
    ctx.lineWidth = 6 * scale;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(topX + Math.cos(a) * len * 0.7, topY + Math.sin(a) * len * 0.35 - 12 * scale,
      topX + Math.cos(a) * len, topY + Math.sin(a) * len * 0.62 + 8 * scale);
    ctx.stroke();
  }
  ctx.fillStyle = '#6b4423';
  ctx.beginPath(); ctx.arc(topX - 5 * scale, topY + 5 * scale, 5 * scale, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(topX + 6 * scale, topY + 6 * scale, 5 * scale, 0, Math.PI * 2); ctx.fill();
}

function drawTent(ctx, tent) {
  const colors = ['#ff5964', '#ffb400', '#00a896', '#4361ee'];
  const c = colors[Math.floor(tent.r * colors.length) % colors.length];
  ctx.fillStyle = 'rgba(20,60,30,0.22)';
  ctx.beginPath(); ctx.ellipse(tent.x + 8, tent.y + 16, 52, 16, 0, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? PAPER : c;
    ctx.beginPath();
    ctx.moveTo(tent.x, tent.y - 44);
    const a1 = (i / 8) * Math.PI, a2 = ((i + 1) / 8) * Math.PI;
    ctx.lineTo(tent.x + Math.cos(a1) * 56, tent.y + 14 + Math.sin(a1) * 12);
    ctx.lineTo(tent.x + Math.cos(a2) * 56, tent.y + 14 + Math.sin(a2) * 12);
    ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = '#8a5a33'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(tent.x, tent.y - 44); ctx.lineTo(tent.x, tent.y - 62); ctx.stroke();
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.moveTo(tent.x, tent.y - 62); ctx.lineTo(tent.x + 26, tent.y - 54); ctx.lineTo(tent.x, tent.y - 46); ctx.closePath(); ctx.fill();
}

// Paint the whole island once. Returns the offscreen canvas.
export function paintIsland(scenery) {
  const canvas = document.createElement('canvas');
  canvas.width = WORLD.width;
  canvas.height = WORLD.height;
  const ctx = canvas.getContext('2d');

  // Ocean with soft wave bands.
  const sea = ctx.createLinearGradient(0, 0, 0, WORLD.height);
  sea.addColorStop(0, '#1b9aaa');
  sea.addColorStop(0.55, '#118ab2');
  sea.addColorStop(1, '#0b6e8c');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 5;
  for (let i = 0; i < 46; i++) {
    const y = 40 + i * 46 + Math.sin(i * 2.3) * 12;
    ctx.beginPath();
    for (let x = -40; x <= WORLD.width + 40; x += 90) {
      const yy = y + Math.sin(x * 0.008 + i) * 9;
      if (x === -40) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }

  // Island: sand rim, then grass with mow stripes.
  const islandPath = (inset) => {
    ctx.beginPath();
    const cx = WORLD.width / 2, cy = WORLD.height / 2;
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const wobble = 1 + Math.sin(a * 3 + 1.2) * 0.035 + Math.cos(a * 5) * 0.02;
      const x = cx + Math.cos(a) * (WORLD.width / 2 - inset) * wobble;
      const y = cy + Math.sin(a) * (WORLD.height / 2 - inset) * wobble;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };
  islandPath(26); ctx.fillStyle = '#f7dc9a'; ctx.fill();
  islandPath(88); ctx.fillStyle = '#63bb5e'; ctx.fill();
  ctx.save();
  islandPath(88); ctx.clip();
  for (let x = -WORLD.height; x < WORLD.width; x += 150) {
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x + 75, 0); ctx.lineTo(x + 75 + WORLD.height * 0.35, WORLD.height);
    ctx.lineTo(x + WORLD.height * 0.35, WORLD.height);
    ctx.closePath(); ctx.fill();
  }
  // Lagoon in the infield, north of centre.
  const lagoon = ctx.createRadialGradient(1290, 900, 40, 1290, 900, 330);
  lagoon.addColorStop(0, '#5fd4e3');
  lagoon.addColorStop(0.8, '#23a7c4');
  lagoon.addColorStop(1, '#17849f');
  ctx.fillStyle = lagoon;
  ctx.beginPath(); ctx.ellipse(1290, 900, 340, 215, -0.25, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.ellipse(1290, 900, 340, 215, -0.25, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 4;
  for (const [lx, ly, lw] of [[1120, 850, 90], [1330, 950, 130], [1240, 800, 70]]) {
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.quadraticCurveTo(lx + lw / 2, ly - 14, lx + lw, ly); ctx.stroke();
  }
  ctx.restore();

  // Dirt shortcut through the palm grove (sandy, slower, shorter).
  const cutA = pointAt(SHORTCUT.from, 0), cutB = pointAt(SHORTCUT.to, 0);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#e8c87e';
  ctx.lineWidth = 118;
  ctx.beginPath(); ctx.moveTo(cutA.x, cutA.y);
  ctx.quadraticCurveTo((cutA.x + cutB.x) / 2 + 60, (cutA.y + cutB.y) / 2, cutB.x, cutB.y); ctx.stroke();
  ctx.strokeStyle = '#dcb96a';
  ctx.lineWidth = 92;
  ctx.setLineDash([26, 34]);
  ctx.beginPath(); ctx.moveTo(cutA.x, cutA.y);
  ctx.quadraticCurveTo((cutA.x + cutB.x) / 2 + 60, (cutA.y + cutB.y) / 2, cutB.x, cutB.y); ctx.stroke();
  ctx.setLineDash([]);

  // Road: sand shoulder, red/white kerbs, asphalt, polished centre, edge lines.
  ctx.lineJoin = 'round';
  roadPath(ctx); ctx.strokeStyle = '#e9cf8f'; ctx.lineWidth = ROAD_HALF * 2 + 44; ctx.stroke();
  roadPath(ctx); ctx.strokeStyle = '#e63946'; ctx.lineWidth = ROAD_HALF * 2 + 20;
  ctx.setLineDash([46, 46]); ctx.stroke();
  roadPath(ctx); ctx.strokeStyle = PAPER; ctx.lineDashOffset = 46; ctx.stroke();
  ctx.setLineDash([]); ctx.lineDashOffset = 0;
  roadPath(ctx); ctx.strokeStyle = '#454a54'; ctx.lineWidth = ROAD_HALF * 2; ctx.stroke();
  roadPath(ctx); ctx.strokeStyle = '#515763'; ctx.lineWidth = ROAD_HALF * 1.62; ctx.stroke();
  roadPath(ctx); ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = ROAD_HALF * 0.9; ctx.stroke();
  for (const side of [-1, 1]) {
    roadPath(ctx, side * (ROAD_HALF - 9));
    ctx.strokeStyle = 'rgba(255,248,231,0.9)';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  roadPath(ctx);
  ctx.strokeStyle = 'rgba(255,209,102,0.55)';
  ctx.lineWidth = 5;
  ctx.setLineDash([34, 44]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Boost pads: glowing chevron strips.
  for (const pad of BOOST_PADS) {
    const p = pointAt(pad.at, pad.lateral);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.heading);
    ctx.fillStyle = 'rgba(255,140,0,0.30)';
    roundRect(ctx, -52, -44, 104, 88, 14); ctx.fill();
    ctx.strokeStyle = '#ffb703';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    for (const off of [-30, 2, 34]) {
      ctx.beginPath();
      ctx.moveTo(off - 14, -30); ctx.lineTo(off + 14, 0); ctx.lineTo(off - 14, 30);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Start/finish checker band.
  const line = pointAt(0, 0);
  ctx.save();
  ctx.translate(line.x, line.y);
  ctx.rotate(line.heading);
  const sq = 24;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < Math.floor((ROAD_HALF * 2) / sq); col++) {
      ctx.fillStyle = (row + col) % 2 ? '#1d1d1d' : PAPER;
      ctx.fillRect(-sq + row * sq, -ROAD_HALF + col * sq, sq, sq);
    }
  }
  ctx.restore();

  // Scenery under the karts: flowers, bushes, rocks, tents, palms.
  const petalColors = ['#ff8fab', '#ffd60a', '#ffffff', '#c77dff', '#ff9770'];
  for (const f of scenery.flowers) {
    ctx.fillStyle = petalColors[Math.floor(f.r * petalColors.length) % petalColors.length];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + f.lean;
      ctx.beginPath(); ctx.arc(f.x + Math.cos(a) * 5, f.y + Math.sin(a) * 5, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#ffb703';
    ctx.beginPath(); ctx.arc(f.x, f.y, 3.4, 0, Math.PI * 2); ctx.fill();
  }
  for (const b of scenery.bushes) {
    ctx.fillStyle = 'rgba(20,60,30,0.20)';
    ctx.beginPath(); ctx.ellipse(b.x + 8, b.y + 10, 34, 13, 0, 0, Math.PI * 2); ctx.fill();
    for (const [ox, oy, r] of [[-18, 4, 20], [16, 6, 22], [0, -12, 26]]) {
      ctx.fillStyle = '#2f9e44';
      ctx.beginPath(); ctx.arc(b.x + ox, b.y + oy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#40c057';
      ctx.beginPath(); ctx.arc(b.x + ox - 6, b.y + oy - 7, r * 0.55, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (const rock of scenery.rocks) {
    ctx.fillStyle = 'rgba(20,60,30,0.20)';
    ctx.beginPath(); ctx.ellipse(rock.x + 7, rock.y + 9, 26, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9aa5b1';
    ctx.beginPath();
    ctx.moveTo(rock.x - 24, rock.y + 10);
    ctx.lineTo(rock.x - 12, rock.y - 16 - rock.r * 10);
    ctx.lineTo(rock.x + 10, rock.y - 20 - rock.r * 8);
    ctx.lineTo(rock.x + 26, rock.y + 8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c3ccd6';
    ctx.beginPath();
    ctx.moveTo(rock.x - 12, rock.y - 16 - rock.r * 10);
    ctx.lineTo(rock.x + 10, rock.y - 20 - rock.r * 8);
    ctx.lineTo(rock.x + 4, rock.y + 2);
    ctx.lineTo(rock.x - 8, rock.y + 2);
    ctx.closePath(); ctx.fill();
  }
  for (const tent of scenery.tents) drawTent(ctx, tent);
  for (const palm of scenery.palms) drawPalm(ctx, palm);

  // Grandstand beside the start straight, full of dot spectators.
  const stand = pointAt(0.012, -(ROAD_HALF + 150));
  ctx.save();
  ctx.translate(stand.x, stand.y);
  ctx.rotate(stand.heading);
  ctx.fillStyle = 'rgba(20,60,30,0.25)';
  roundRect(ctx, -170, -64, 360, 150, 18); ctx.fill();
  ctx.fillStyle = '#38618c';
  roundRect(ctx, -180, -78, 360, 140, 16); ctx.fill();
  const crowd = ['#ff5964', '#ffd60a', '#ffffff', '#00c2a8', '#f15bb5', '#4361ee'];
  for (let row = 0; row < 5; row++) {
    for (let seat = 0; seat < 26; seat++) {
      ctx.fillStyle = crowd[(row * 7 + seat * 3) % crowd.length];
      ctx.beginPath();
      ctx.arc(-158 + seat * 12.6, -52 + row * 24, 5.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#ff5964';
  roundRect(ctx, -196, -104, 392, 34, 12); ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.font = '900 24px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PAPAYA PANIC GP', 0, -79);
  ctx.restore();

  return canvas;
}

// Bunting and the start gantry are drawn live so flags can flutter.
export function drawGantry(ctx, time) {
  const left = pointAt(0, ROAD_HALF + 34);
  const right = pointAt(0, -(ROAD_HALF + 34));
  ctx.strokeStyle = '#5b3a1e';
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  for (const post of [left, right]) {
    ctx.beginPath(); ctx.moveTo(post.x, post.y + 26); ctx.lineTo(post.x, post.y - 64); ctx.stroke();
  }
  ctx.strokeStyle = '#7c4a21';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(left.x, left.y - 64);
  ctx.quadraticCurveTo((left.x + right.x) / 2, (left.y + right.y) / 2 - 88, right.x, right.y - 64);
  ctx.stroke();
  const flagColors = ['#ff5964', '#ffd60a', '#00c2a8', '#4361ee', '#f15bb5', '#ff9770'];
  for (let i = 0; i < 14; i++) {
    const t = (i + 0.5) / 14;
    const x = left.x + (right.x - left.x) * t;
    const y = left.y + (right.y - left.y) * t - 64 - Math.sin(t * Math.PI) * 22 + Math.sin(time * 3 + i) * 3;
    ctx.fillStyle = flagColors[i % flagColors.length];
    ctx.beginPath();
    ctx.moveTo(x - 13, y); ctx.lineTo(x + 13, y); ctx.lineTo(x, y + 30);
    ctx.closePath(); ctx.fill();
  }
}

export function drawCrate(ctx, crate, time) {
  if (!crate.active) return;
  const bob = Math.sin(time * 2.6 + crate.bob) * 5;
  ctx.fillStyle = 'rgba(20,60,30,0.28)';
  ctx.beginPath(); ctx.ellipse(crate.x, crate.y + 24, 26, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(crate.x, crate.y + bob);
  ctx.rotate(Math.sin(time * 1.8 + crate.bob) * 0.16);
  const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 44);
  glow.addColorStop(0, 'rgba(255,214,64,0.55)');
  glow.addColorStop(1, 'rgba(255,214,64,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffb703';
  roundRect(ctx, -23, -23, 46, 46, 9); ctx.fill();
  ctx.fillStyle = '#fb8500';
  roundRect(ctx, -23, -23, 46, 15, 8); ctx.fill();
  ctx.strokeStyle = '#9c5700';
  ctx.lineWidth = 3.5;
  roundRect(ctx, -23, -23, 46, 46, 9); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-23, 0); ctx.lineTo(23, 0); ctx.stroke();
  // A papaya stamped on the lid.
  ctx.fillStyle = '#ff7b00';
  ctx.beginPath(); ctx.ellipse(0, 3, 10, 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2e9e4f';
  ctx.beginPath(); ctx.ellipse(4, -13, 8, 4, -0.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function drawPeel(ctx, peel) {
  ctx.fillStyle = 'rgba(20,60,30,0.25)';
  ctx.beginPath(); ctx.ellipse(peel.x, peel.y + 6, 20, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd60a';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(peel.x + Math.cos(a) * 11, peel.y + Math.sin(a) * 8, 11, 5.5, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#f4a259';
  ctx.beginPath(); ctx.arc(peel.x, peel.y, 7, 0, Math.PI * 2); ctx.fill();
}

export function drawDurian(ctx, durian) {
  const lift = durian.height * 90;
  ctx.fillStyle = 'rgba(20,60,30,0.30)';
  ctx.beginPath(); ctx.ellipse(durian.x, durian.y + 8, 16 - durian.height * 6, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(durian.x, durian.y - lift);
  ctx.rotate(durian.age * 9);
  ctx.fillStyle = '#6a994e';
  ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#386641';
  ctx.lineWidth = 3;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 13, Math.sin(a) * 13);
    ctx.lineTo(Math.cos(a) * 23, Math.sin(a) * 23);
    ctx.stroke();
  }
  ctx.fillStyle = '#a7c957';
  ctx.beginPath(); ctx.arc(-5, -5, 7, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// One kart, drawn nose-up in local space then rotated to its heading.
export function drawKart(ctx, kart, time) {
  ctx.save();
  ctx.translate(kart.x, kart.y);
  ctx.fillStyle = 'rgba(15,40,25,0.32)';
  ctx.beginPath(); ctx.ellipse(4, 12, 40, 20, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(kart.angle);

  if (kart.boostTimer > 0) {
    const flame = 34 + Math.sin(time * 42 + kart.id) * 12;
    for (const side of [-13, 13]) {
      const grad = ctx.createLinearGradient(-34, side, -34 - flame, side);
      grad.addColorStop(0, 'rgba(255,240,170,0.95)');
      grad.addColorStop(0.45, 'rgba(255,140,0,0.85)');
      grad.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-32, side - 8);
      ctx.lineTo(-34 - flame, side);
      ctx.lineTo(-32, side + 8);
      ctx.closePath(); ctx.fill();
    }
  }

  // Wheels.
  ctx.fillStyle = '#22252b';
  for (const [wx, wy] of [[24, -24], [24, 24], [-24, -25], [-24, 25]]) {
    roundRect(ctx, wx - 11, wy - 7, 22, 14, 5); ctx.fill();
    ctx.fillStyle = '#e8edf2';
    ctx.beginPath(); ctx.arc(wx, wy, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#22252b';
  }
  // Body shell with a lighter nose and racing stripe.
  ctx.fillStyle = kart.color;
  roundRect(ctx, -36, -24, 74, 48, 16); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(18, -17); ctx.lineTo(46, -7); ctx.lineTo(46, 7); ctx.lineTo(18, 17);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = kart.accent;
  roundRect(ctx, -36, -6, 80, 12, 6); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  roundRect(ctx, -30, -20, 52, 9, 5); ctx.fill();
  // Side pods and rear wing.
  ctx.fillStyle = kart.color;
  roundRect(ctx, -14, -31, 34, 10, 5); ctx.fill();
  roundRect(ctx, -14, 21, 34, 10, 5); ctx.fill();
  ctx.fillStyle = INK;
  roundRect(ctx, -44, -27, 10, 54, 4); ctx.fill();
  ctx.fillStyle = kart.accent;
  roundRect(ctx, -44, -27, 10, 12, 4); ctx.fill();
  roundRect(ctx, -44, 15, 10, 12, 4); ctx.fill();
  // Seat, driver suit and helmet with visor.
  ctx.fillStyle = '#2b2d42';
  roundRect(ctx, -22, -15, 30, 30, 9); ctx.fill();
  ctx.fillStyle = kart.accent;
  ctx.beginPath(); ctx.arc(-4, 0, 13, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = kart.helmet;
  ctx.beginPath(); ctx.arc(-3, 0, 11.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = kart.color;
  ctx.beginPath(); ctx.arc(-3, 0, 11.5, -0.9, 0.9); ctx.lineTo(-3, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#17301f';
  roundRect(ctx, 3, -7, 7, 14, 3); ctx.fill();
  // Steering wheel.
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.arc(13, 0, 7, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  if (kart.shieldTimer > 0) {
    const pulse = 52 + Math.sin(time * 5 + kart.id) * 4;
    ctx.strokeStyle = 'rgba(0,194,168,0.85)';
    ctx.fillStyle = 'rgba(0,194,168,0.16)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(kart.x, kart.y, pulse, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(kart.x, kart.y, pulse, time * 2, time * 2 + 1.1); ctx.stroke();
  }
  if (kart.spinTimer > 0) {
    ctx.fillStyle = '#ffd60a';
    ctx.font = '900 26px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) {
      const a = time * 7 + (i / 3) * Math.PI * 2;
      ctx.fillText('★', kart.x + Math.cos(a) * 30, kart.y - 34 + Math.sin(a) * 8);
    }
  }
}

function panel(ctx, x, y, w, h, fill = 'rgba(10,38,34,0.72)') {
  ctx.fillStyle = fill;
  roundRect(ctx, x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,209,102,0.55)';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 14); ctx.stroke();
}

function hudText(ctx, text, x, y, size, color = PAPER, align = 'left', weight = 900) {
  ctx.font = `${weight} ${size}px "Trebuchet MS", sans-serif`;
  ctx.textAlign = align;
  ctx.lineWidth = Math.max(3, size / 7);
  ctx.strokeStyle = 'rgba(10,38,34,0.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

export function drawItemIcon(ctx, item, cx, cy, size) {
  const info = ITEM_INFO[item];
  ctx.save();
  ctx.translate(cx, cy);
  const s = size / 48;
  ctx.scale(s, s);
  if (item === 'chili') {
    ctx.fillStyle = '#ff3b30';
    ctx.beginPath();
    ctx.moveTo(-6, -16);
    ctx.quadraticCurveTo(20, -4, 10, 18);
    ctx.quadraticCurveTo(4, 26, -6, 22);
    ctx.quadraticCurveTo(4, 4, -14, -8);
    ctx.quadraticCurveTo(-16, -16, -6, -16);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#2e9e4f';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-8, -14); ctx.quadraticCurveTo(-16, -24, -6, -27); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(2, 2, 4, 10, 0.5, 0, Math.PI * 2); ctx.fill();
  } else if (item === 'shield') {
    ctx.fillStyle = '#8a5a33';
    ctx.beginPath(); ctx.arc(0, 2, 19, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#a9713f';
    ctx.beginPath(); ctx.arc(-6, -5, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5b3a1e';
    for (const [dx, dy] of [[-7, -4], [6, -6], [0, 7]]) {
      ctx.beginPath(); ctx.arc(dx, dy, 3.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(0,194,168,0.9)';
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(0, 2, 24, 0, Math.PI * 2); ctx.stroke();
  } else if (item === 'peel') {
    ctx.fillStyle = '#ffd60a';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * 12, Math.sin(a) * 10 + 4, 13, 6, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f4a259';
    ctx.beginPath(); ctx.arc(0, 4, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#2e9e4f';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(3, -16); ctx.stroke();
  } else if (item === 'durian') {
    ctx.fillStyle = '#6a994e';
    ctx.beginPath(); ctx.arc(0, 2, 18, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#386641';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 14, 2 + Math.sin(a) * 14);
      ctx.lineTo(Math.cos(a) * 24, 2 + Math.sin(a) * 24);
      ctx.stroke();
    }
    ctx.fillStyle = '#a7c957';
    ctx.beginPath(); ctx.arc(-6, -4, 7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  return info;
}

// Race HUD: place, lap, clocks, speed, item slot, standings tower, minimap.
export function drawHud(ctx, race) {
  const player = race.karts[0];
  // Place + lap, top left.
  panel(ctx, 18, 16, 252, 104);
  hudText(ctx, ordinal(player.place), 36, 82, 62, player.place === 1 ? '#ffd60a' : PAPER);
  hudText(ctx, `of ${race.karts.length}`, 150, 82, 26, '#cfe8d8');
  hudText(ctx, `LAP ${Math.min(player.lap, race.totalLaps)}/${race.totalLaps}`, 36, 112, 27, '#ffd60a');

  // Clocks, top centre.
  panel(ctx, 470, 16, 340, 74);
  hudText(ctx, formatRaceTime(race.time), 640, 58, 40, PAPER, 'center');
  const lapNow = player.finished ? player.lastLap : race.time - player.lapStart;
  hudText(ctx, `LAP ${formatRaceTime(lapNow)}   BEST ${formatRaceTime(player.bestLap)}`, 640, 84, 19, '#cfe8d8', 'center', 700);

  // Item slot, top right.
  panel(ctx, 1112, 16, 150, 118);
  hudText(ctx, 'ITEM  [E]', 1187, 44, 19, '#cfe8d8', 'center', 700);
  if (player.roulette > 0) {
    const keys = Object.keys(ITEM_INFO);
    const shown = keys[Math.floor(race.time * 14) % keys.length];
    drawItemIcon(ctx, shown, 1187, 88, 56);
  } else if (player.item) {
    drawItemIcon(ctx, player.item, 1187, 86, 58);
    hudText(ctx, ITEM_INFO[player.item].short, 1187, 128, 17, ITEM_INFO[player.item].color, 'center');
  } else {
    ctx.strokeStyle = 'rgba(255,248,231,0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 7]);
    roundRect(ctx, 1158, 56, 58, 58, 12); ctx.stroke();
    ctx.setLineDash([]);
    hudText(ctx, '—', 1187, 98, 34, 'rgba(255,248,231,0.5)', 'center');
  }

  // Standings tower, left.
  const sorted = [...race.karts].sort((a, b) => a.place - b.place);
  panel(ctx, 18, 136, 218, 30 + sorted.length * 30);
  hudText(ctx, 'STANDINGS', 34, 164, 17, '#ffd60a', 'left', 800);
  sorted.forEach((kart, i) => {
    const y = 194 + i * 30;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,209,102,0.28)';
      roundRect(ctx, 26, y - 20, 202, 27, 8); ctx.fill();
    }
    ctx.fillStyle = kart.color;
    roundRect(ctx, 34, y - 15, 22, 16, 4); ctx.fill();
    hudText(ctx, `${kart.place}. ${kart.isPlayer ? 'You' : kart.name}`, 64, y, 18,
      kart.isPlayer ? '#ffd60a' : PAPER, 'left', kart.isPlayer ? 900 : 700);
    if (kart.finished) hudText(ctx, '🏁', 222, y, 16, PAPER, 'right');
  });

  // Minimap, bottom right.
  const mapX = 1032, mapY = 500, mapW = 230, mapH = 168;
  panel(ctx, mapX - 10, mapY - 10, mapW + 20, mapH + 20);
  const sx = mapW / WORLD.width, sy = mapH / WORLD.height;
  ctx.beginPath();
  SAMPLES.forEach((s, i) => {
    const x = mapX + s.x * sx, y = mapY + s.y * sy;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.strokeStyle = '#e9cf8f';
  ctx.lineWidth = 13;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = '#454a54';
  ctx.lineWidth = 8;
  ctx.stroke();
  for (const kart of race.karts) {
    ctx.fillStyle = kart.color;
    ctx.strokeStyle = kart.isPlayer ? '#ffffff' : 'rgba(10,38,34,0.7)';
    ctx.lineWidth = kart.isPlayer ? 3 : 1.5;
    ctx.beginPath();
    ctx.arc(mapX + kart.x * sx, mapY + kart.y * sy, kart.isPlayer ? 7 : 5, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }

  // Speedometer, bottom left.
  const kmh = Math.round(Math.abs(player.speed) * 0.42);
  panel(ctx, 18, 612, 218, 92);
  hudText(ctx, `${kmh}`, 118, 678, 56, player.boostTimer > 0 ? '#ffb703' : PAPER, 'right');
  hudText(ctx, 'km/h', 128, 678, 22, '#cfe8d8');
  const barW = 182;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundRect(ctx, 36, 686, barW, 9, 5); ctx.fill();
  ctx.fillStyle = player.boostTimer > 0 ? '#ff8500' : '#00c2a8';
  roundRect(ctx, 36, 686, barW * Math.min(1, Math.abs(player.speed) / 648), 9, 5); ctx.fill();
  if (player.drifting) {
    hudText(ctx, player.driftCharge > 1.15 ? 'DRIFT BOOST READY!' : 'DRIFTING…', 36, 640, 19,
      player.driftCharge > 1.15 ? '#ff8500' : '#ffd60a');
  }

  if (player.wrongWay) {
    hudText(ctx, '⚠ WRONG WAY!', 640, 170, 44, '#ff5964', 'center');
  }
  if (race.banner && race.banner.until > race.time) {
    const age = race.banner.until - race.time;
    ctx.globalAlpha = Math.min(1, age / 0.4);
    hudText(ctx, race.banner.text, 640, 210, 58, '#ffd60a', 'center');
    ctx.globalAlpha = 1;
  }
}

export function drawCountdown(ctx, race) {
  const stage = Math.ceil(race.countdown);   // 3, 2, 1, then GO
  ctx.fillStyle = 'rgba(6,30,28,0.22)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  panel(ctx, 455, 104, 370, 118);
  hudText(ctx, 'PAPAYA PANIC GP', 640, 150, 36, '#ffd60a', 'center');
  hudText(ctx, `${race.totalLaps} laps · 8 karts · items on`, 640, 184, 22, PAPER, 'center', 700);
  hudText(ctx, 'Hold W to rev — release on GO!', 640, 212, 20, '#cfe8d8', 'center', 700);
  // Start lights.
  for (let i = 0; i < 3; i++) {
    const lit = stage <= 3 - i && race.countdown > 0;
    ctx.fillStyle = '#17301f';
    ctx.beginPath(); ctx.arc(572 + i * 68, 292, 30, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = lit ? '#ff3b30' : 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(572 + i * 68, 292, 23, 0, Math.PI * 2); ctx.fill();
  }
  hudText(ctx, race.countdown > 0 ? String(Math.max(1, stage)) : 'GO!', 640, 428, 96,
    race.countdown > 0 ? PAPER : '#7bf1a8', 'center');
}

export const MENU_LAYOUT = {
  startButton: { x: 490, y: 512, w: 300, h: 72 },
  swatches: { x: 470, y: 428, size: 44, gap: 14 },
};

export function drawMenu(ctx, race, time) {
  // Dim the island preview behind the title card.
  const shade = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  shade.addColorStop(0, 'rgba(6,40,44,0.30)');
  shade.addColorStop(1, 'rgba(6,40,44,0.62)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  hudText(ctx, 'PAPAYA PANIC', 640, 128, 96, '#ffd60a', 'center');
  hudText(ctx, 'GRAND PRIX', 640, 196, 64, PAPER, 'center');
  hudText(ctx, 'Eight karts. Three laps. One very slippery island.', 640, 240, 26, '#d9f2e2', 'center', 700);

  panel(ctx, 330, 268, 620, 140);
  const lines = [
    ['W A S D / ←↑↓→', 'drive & steer'],
    ['SHIFT (hold in a turn)', 'drift — release for a boost'],
    ['E or right-click', 'use item (chili, shield, peel, durian)'],
    ['Mouse hold', 'steer toward the cursor'],
  ];
  lines.forEach(([keys, what], i) => {
    const y = 302 + i * 28;
    hudText(ctx, keys, 560, y, 21, '#ffd60a', 'right', 800);
    hudText(ctx, what, 580, y, 21, PAPER, 'left', 700);
  });

  hudText(ctx, 'Pick your kart colour:', 640, 442, 22, PAPER, 'center', 800);
  const { swatches } = MENU_LAYOUT;
  race.kartColors.forEach((color, i) => {
    const x = swatches.x + i * (swatches.size + swatches.gap);
    ctx.fillStyle = color;
    roundRect(ctx, x, swatches.y + 14, swatches.size, swatches.size, 10); ctx.fill();
    if (i === race.colorChoice) {
      ctx.strokeStyle = '#ffd60a';
      ctx.lineWidth = 5;
      roundRect(ctx, x - 4, swatches.y + 10, swatches.size + 8, swatches.size + 8, 13); ctx.stroke();
    }
  });

  const btn = MENU_LAYOUT.startButton;
  const pulse = 1 + Math.sin(time * 4) * 0.02;
  ctx.save();
  ctx.translate(btn.x + btn.w / 2, btn.y + btn.h / 2);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = '#ff5964';
  roundRect(ctx, -btn.w / 2, -btn.h / 2, btn.w, btn.h, 18); ctx.fill();
  ctx.strokeStyle = '#ffd60a';
  ctx.lineWidth = 4;
  roundRect(ctx, -btn.w / 2, -btn.h / 2, btn.w, btn.h, 18); ctx.stroke();
  hudText(ctx, '🏁  START RACE', 0, 14, 36, PAPER, 'center');
  ctx.restore();
  hudText(ctx, 'Tip: the dirt cut through the palm grove is shorter — but sandy. Bring a chili.', 640, 640, 21, '#d9f2e2', 'center', 700);
  hudText(ctx, 'P pause · R back on road · M mute', 640, 672, 19, 'rgba(217,242,226,0.75)', 'center', 700);
}

export const RESULTS_LAYOUT = {
  againButton: { x: 490, y: 596, w: 300, h: 64 },
};

export function drawResults(ctx, race) {
  ctx.fillStyle = 'rgba(6,30,28,0.55)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  const player = race.karts[0];
  const headline = player.place === 1 ? '🏆 YOU WIN THE PAPAYA CUP!'
    : player.place <= 3 ? `🏁 Podium! You finished ${ordinal(player.place)}`
    : `You finished ${ordinal(player.place)}`;
  hudText(ctx, headline, 640, 104, 54, '#ffd60a', 'center');
  hudText(ctx, `Race time ${formatRaceTime(player.finishTime)} · Best lap ${formatRaceTime(player.bestLap)}`,
    640, 146, 25, PAPER, 'center', 700);

  panel(ctx, 400, 172, 480, 48 + race.karts.length * 42);
  hudText(ctx, 'FINAL STANDINGS', 640, 204, 22, '#ffd60a', 'center', 800);
  const sorted = [...race.karts].sort((a, b) => a.place - b.place);
  sorted.forEach((kart, i) => {
    const y = 246 + i * 42;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,209,102,0.30)';
      roundRect(ctx, 416, y - 27, 448, 38, 10); ctx.fill();
    }
    hudText(ctx, `${kart.place}.`, 452, y, 26, kart.place === 1 ? '#ffd60a' : PAPER, 'right');
    ctx.fillStyle = kart.color;
    roundRect(ctx, 466, y - 20, 30, 22, 5); ctx.fill();
    hudText(ctx, kart.isPlayer ? 'You' : kart.name, 510, y, 25,
      kart.isPlayer ? '#ffd60a' : PAPER, 'left', kart.isPlayer ? 900 : 700);
    const gap = kart.finishTime != null && sorted[0].finishTime != null
      ? (kart.place === 1 ? formatRaceTime(kart.finishTime) : `+${(kart.finishTime - sorted[0].finishTime).toFixed(2)}s`)
      : '—';
    hudText(ctx, gap, 856, y, 22, '#cfe8d8', 'right', 700);
  });

  const btn = RESULTS_LAYOUT.againButton;
  ctx.fillStyle = '#00a896';
  roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 16); ctx.fill();
  ctx.strokeStyle = '#ffd60a';
  ctx.lineWidth = 4;
  roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 16); ctx.stroke();
  hudText(ctx, '↻  RACE AGAIN', btn.x + btn.w / 2, btn.y + 42, 30, PAPER, 'center');
}
