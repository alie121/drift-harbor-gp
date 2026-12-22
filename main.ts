// main.ts — hand-in program for Drift Harbor GP (make.fun best kart racer game).
// Copies game/ and screenshots/ from this repository into the output directory
// (MAKEFUN_OUTPUT_DIR outside the grader, /output inside it) and writes
// dossier.json with buildDossier from the kit's vendor library. Deterministic:
// the same repository writes identical bytes on every run. Node 22+, no deps.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const repoDir = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

// Clear the output directory's children only — never the directory itself,
// whose parent is read-only in the grader.
mkdirSync(outDir, { recursive: true });
for (const entry of readdirSync(outDir)) {
  rmSync(join(outDir, entry), { recursive: true, force: true });
}

for (const part of ["game", "screenshots"]) {
  const src = join(repoDir, part);
  if (!existsSync(src)) throw new Error(`main.ts: missing ${part}/ in the repository`);
  cpSync(src, join(outDir, part), { recursive: true });
}

const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
});
writeFileSync(join(outDir, "dossier.json"), dossier);
console.log(`Drift Harbor GP: wrote game/, screenshots/ and dossier.json (${dossier.length} bytes) to ${outDir}`);
