// Sunset Showdown — hand-in program.
//
// Copies game/ and screenshots/ from this repository into the output
// directory and writes dossier.json there, using the kit's
// buildDossier helper. Standard library only; runs on Node 22.
// The output directory is /output in the grader, or
// $MAKEFUN_OUTPUT_DIR when set (local runs).
import { cp, mkdir, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const caps = { text_max_bytes: 163840, dossier_max_bytes: 1572864 };

// Count files under a directory, recursively — the hand-in is
// worthless if a copy silently produced an empty folder.
async function countFiles(dir) {
  let n = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    n += entry.isDirectory()
      ? await countFiles(path.join(dir, entry.name))
      : 1;
  }
  return n;
}

const dossier = await buildDossier(repoRoot, caps);
if (dossier.length > caps.dossier_max_bytes) {
  throw new Error(`dossier too big: ${dossier.length} bytes`);
}

await mkdir(path.join(outDir, 'game'), { recursive: true });
await mkdir(path.join(outDir, 'screenshots'), { recursive: true });
await cp(path.join(repoRoot, 'game'), path.join(outDir, 'game'), {
  recursive: true,
});
await cp(
  path.join(repoRoot, 'screenshots'),
  path.join(outDir, 'screenshots'),
  { recursive: true },
);
await writeFile(path.join(outDir, 'dossier.json'), dossier);
const gameFiles = await countFiles(path.join(outDir, 'game'));
const shotFiles = await countFiles(path.join(outDir, 'screenshots'));
if (gameFiles === 0 || shotFiles === 0) {
  throw new Error(
    `empty output: ${gameFiles} game files, ${shotFiles} screenshots`,
  );
}
console.log(
  `Sunset Showdown: dossier ${dossier.length} bytes, ${gameFiles} game files, ${shotFiles} screenshots -> ${outDir}`,
);
