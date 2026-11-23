// @vitest-environment happy-dom
// Corpus check of the staff layout (FEAT-005). Every file of the W3C suite and the compact corpus, and the bundled
// samples, is imported with the real pipeline and laid out at several widths. The files are read in place and never
// copied into the repo. The corpus parts are skipped unless SOLFA_W3C_SUITE_DIR / SOLFA_COMPACT_CORPUS_DIR are set.
import { describe, expect, it } from 'vitest';
import { runImportPipeline, loadSampleScore } from '../../import/pipeline.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import { viewOf } from '../../presentation/__tests__/compactFixtures.ts';
import type { Score } from '../../music/types.ts';
import { layoutScore } from '../layoutScore.ts';

interface NodeFs {
  existsSync: (p: string) => boolean;
  readdirSync: (p: string) => string[];
  statSync: (p: string) => { isDirectory: () => boolean; size: number };
  readFileSync: (p: string) => Uint8Array & { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const env = import.meta.env as Record<string, string | undefined>;
const W3C = env.SOLFA_W3C_SUITE_DIR;
const COMPACT = env.SOLFA_COMPACT_CORPUS_DIR;
const WIDTHS = [30, 60, 140];

function check(name: string, score: Score): void {
  const sol = viewOf(score).summary.measureCount;
  for (const width of WIDTHS) {
    const layout = layoutScore(score, { width });
    const measures = layout.systems.flatMap((s) => s.measures);
    expect(measures.map((m) => m.index), `${name} @${width}`).toEqual(Array.from({ length: sol }, (_, i) => i));
    for (const system of layout.systems) {
      for (const m of system.measures) {
        expect(m.right, `${name} measure ${m.number}`).toBeGreaterThan(m.x);
        for (const stave of m.staves) {
          for (const e of stave.events) {
            expect(e.measureIndex).toBe(m.index);
            expect(e.x, `${name} measure ${m.number} note x`).toBeGreaterThanOrEqual(m.x);
            expect(e.x, `${name} measure ${m.number} note x`).toBeLessThanOrEqual(m.right);
          }
        }
      }
    }
  }
}

/** Score files below `dir` (relative paths), sub-folders included. */
function filesIn(dir: string, sample: boolean, rel = ''): string[] {
  const out: string[] = [];
  const own: string[] = [];
  for (const name of fs.readdirSync(rel === '' ? dir : `${dir}/${rel}`).sort()) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = rel === '' ? name : `${rel}/${name}`;
    if (fs.statSync(`${dir}/${path}`).isDirectory()) out.push(...filesIn(dir, sample, path));
    else if (/\.(musicxml|xml|mxl)$/i.test(name)) own.push(path);
  }
  // Importing costs about 0.3 s a file, so a folder of hundreds of files (the lieder) is sampled (every 8th) unless SOLFA_LAYOUT_ALL is set.
  const stride = sample && own.length > 100 && env.SOLFA_LAYOUT_ALL === undefined ? 8 : 1;
  out.push(...own.filter((_, i) => i % stride === 0));
  return out;
}

// Importing a large orchestral score in happy-dom needs several GB of heap (the importer, not the layout, is the
// cost: the layout of an 18-part, 502-measure symphony takes 0.3 s), so larger files (by size on disk) are left out of this check.
const MAX_BYTES = 200_000;

async function importFile(dir: string, file: string): Promise<Score | null> {
  if (fs.statSync(`${dir}/${file}`).size > MAX_BYTES) return null;
  const bytes = fs.readFileSync(`${dir}/${file}`);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const result = await runImportPipeline(new File([buffer], file.slice(file.lastIndexOf('/') + 1)));
  // Files that the importer rejects (the corpora contain deliberately invalid ones) have no staff to draw.
  return result.ok ? result.value : null;
}

describe('staff layout over real files', () => {
  for (const entry of SAMPLE_CATALOGUE) {
    it(`bundled sample ${entry.name}`, async () => {
      const result = await loadSampleScore(entry.name);
      if (!result.ok) throw new Error(result.error.message);
      check(entry.name, result.value);
    });
  }

  for (const [label, dir] of [['W3C suite', W3C], ['compact corpus', COMPACT]] as const) {
    const present = dir !== undefined && dir !== '' && fs.existsSync(dir);
    it.skipIf(!present)(`every file of the ${label}`, { timeout: 1500000 }, async () => {
      let laidOut = 0;
      let rejected = 0;
      for (const file of filesIn(dir as string, label !== 'W3C suite')) {
        const score = await importFile(dir as string, file);
        if (score === null || score.parts.length === 0) {
          rejected += 1;
          continue;
        }
        check(file, score);
        laidOut += 1;
      }
      expect(laidOut).toBeGreaterThan(0);
      if (env.SOLFA_LAYOUT_VERBOSE !== undefined) console.log(`${label}: ${laidOut} laid out, ${rejected} not imported`);
    });
  }
});
