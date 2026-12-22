# Papaya Panic Grand Prix

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/Pazri580/papaya-panic-grand-prix/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/Pazri580/papaya-panic-grand-prix/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

A tropical kart racer that runs in a desktop browser from static files — no
build step, no network requests, no libraries. Eight karts line up on Papaya
Island for three laps past the lagoon, through the palm grove and around the
hairpin. Drift the corners to charge a boost, grab item crates for chili
boosts, coconut shields, mango peels and lobbed durians, and mind the dirt
shortcut: it is shorter, but the sand is slow without a chili in hand.

## Play

Open `game/index.html` in Chrome, or serve it:

```sh
node serve.ts          # then visit http://localhost:8080
```

| Input | Action |
| --- | --- |
| W A S D / arrow keys | drive and steer |
| Shift (hold through a turn) | drift — release for a mini-boost |
| E or right-click | use the item in your slot |
| Mouse hold | steer toward the cursor (and accelerate) |
| Touch buttons | on-screen steer, GAS / BRAKE / DRIFT holds, ITEM and pause taps (appear on touch devices) |
| P / R / M | pause / back on road / mute |

Drive against the circuit for more than a moment and a flashing WRONG WAY
warning appears until you turn back; hiding the tab or losing focus
auto-pauses the race instead of costing you a lap.

Items are drawn by race position — leaders get defensive peels and shields,
the back of the pack gets chili boosts and durians — so a bad first lap is
always recoverable. The HUD shows your place, lap counter, race and lap
clocks, best lap, speed, item slot, a live standings tower and a minimap.

## How it is built

Plain ES modules under `game/src/`, one job each:

- `track.js` — the Papaya Island circuit: a closed spline sampled into a
  centreline that physics, AI, lap counting and the minimap all share,
  plus the grid, crate rows, boost pads, shortcut and seeded scenery.
- `karts.js` — kart physics (grip, drifting, off-road drag, spin-outs) and
  the AI drivers, who read the same centreline, brake for curves, drift the
  tight ones and rubber-band just enough to keep the pack honest.
- `items.js` — crate field, position-weighted item draw, dropped peels and
  lobbed durians.
- `render.js` — the island painted once to an offscreen canvas (ocean, sand,
  mow-striped grass, kerbs, lagoon, palms, grandstand), then karts, crates,
  particles and HUD drawn per frame.
- `audio.js` — a small WebAudio synth: engine, countdown, pickups, boosts,
  spin-outs and jingles, with no audio files.
- `main.js` — race director: menu, countdown, racing and results states,
  fixed-step simulation, input, collisions, lap/place bookkeeping, camera,
  and deterministic `?shot=` scenes used for the screenshots.

`main.ts` at the root is the make.fun entry program: it copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` with the
vendored library in `vendor/makefun-game.ts` (copied from the kit unchanged).

## License

MIT — see `LICENSE`. All art, names and sounds are original to this game.
