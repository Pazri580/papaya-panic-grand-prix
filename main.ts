// Papaya Panic Grand Prix — make.fun entry program (Node 22, standard library only).
//
// The game itself is the static site under game/ (open game/index.html in a
// desktop browser, or run `node serve.ts` and visit the printed address).
// This program hands the entry in: it copies game/ and screenshots/ from
// beside this file into the output directory and writes dossier.json there
// with the vendored make.fun library, which is the summary the judge reads.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoDir = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The caps the scorer enforces: a 160 KiB dossier text budget, at most four
// screenshots of 256 KiB, and game/ within 993 entries / 48 MiB / 1000-byte
// paths, so a local run refuses exactly what the gate would refuse.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyEntry(): void {
  mkdirSync(outputDir, { recursive: true });
  cpSync(join(repoDir, 'game'), join(outputDir, 'game'), { recursive: true });
  const shots = join(repoDir, 'screenshots');
  mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
  if (existsSync(shots)) {
    cpSync(shots, join(outputDir, 'screenshots'), { recursive: true });
  }
}

copyEntry();
try {
  writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, caps));
  console.log(`Papaya Panic Grand Prix: game/, screenshots/ and dossier.json written to ${outputDir}`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`No dossier written — the entry breaks a gate rule: ${err.message}`);
    console.error('Fix the named file, then run again; the grader keeps its own output, so this local run is where refusals are read.');
    process.exitCode = 1;
  } else {
    throw err;
  }
}
