// BotArena — a replayable duel arena for autonomous bots.
// Entry program for the make.fun bounty "Build BotArena".
//
// What this program does (Node 22, standard library only, no network):
//   1. Copies game/ — the whole app as plain static files (index.html,
//      style.css and ES modules under src/, no build step) — into the
//      output directory.
//   2. Copies screenshots/ — four real captures of the running app:
//      live duel, replay, leaderboard, version comparison.
//   3. Writes dossier.json there with buildDossier from the vendored
//      make.fun game library (vendor/makefun-game.ts), unchanged, so the
//      gate can rebuild the identical dossier byte for byte.
//
// The output directory is /output in the grader's sandbox. Locally, set
// MAKEFUN_OUTPUT_DIR to stand in for it, e.g.:
//   mkdir -p /tmp/botarena-out
//   MAKEFUN_OUTPUT_DIR=/tmp/botarena-out node main.ts
//
// The app itself is deterministic: a duel seed plus two bots always
// produces the same 60-order log (30 sealed-bid delivery orders played
// twice with seats swapped), and the seed and log hash are shown on the
// Arena and Replay screens. Nothing in game/ makes a network request.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DossierError,
  type DossierCaps,
} from './vendor/makefun-game.ts';

// Directory holding this file: the repository root, beside game/,
// screenshots/ and vendor/. Resolved from the module URL so the program
// works from any working directory.
const repoRoot = fileURLToPath(new URL('.', import.meta.url));

// Where the handed-in files go. The grader mounts a writable /output;
// MAKEFUN_OUTPUT_DIR overrides it for local runs and checks.
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Mirror one repository folder into the output, creating the destination
// first. cpSync with recursive copies plain files and directories; the
// entry ships no symlinks, so the mirror is exact.
function mirrorFolder(name: string): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  mkdirSync(to, { recursive: true });
  if (existsSync(from)) {
    cpSync(from, to, { recursive: true });
  }
}

mkdirSync(outputDir, { recursive: true });
mirrorFolder('game');
mirrorFolder('screenshots');

// The gate's caps, mirrored so a local run refuses exactly what the
// scorer would refuse: dossier source text, at most four screenshots of
// at most 256 KiB each, and the game tree's file/byte/path limits.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(
    'BotArena: game/, screenshots/ and dossier.json (' +
      dossier.length +
      ' bytes) written to ' +
      outputDir,
  );
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // The grader keeps a run's output from the entrant, so this message is
  // for local runs: it names the first cap or rule the dossier broke.
  console.error('BotArena: no dossier.json written: ' + err.message);
  process.exitCode = 1;
}
