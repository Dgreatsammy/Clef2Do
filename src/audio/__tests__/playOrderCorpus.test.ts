// @vitest-environment happy-dom
// Play order on real files (D-062). The corpora are read in place and never copied into the repo; a
// file that is absent is skipped, and nothing runs unless the variables SOLFA_W3C_SUITE_DIR and
// SOLFA_COMPACT_CORPUS_DIR are set. Every expected order below was worked out by hand from the
// barlines, endings and directions of the file (listed beside it), not read back from the code.
import { describe, expect, it } from 'vitest';
import { runImportPipeline } from '../../import/pipeline.ts';
import { buildTimeline } from '../timeline.ts';
import { MAX_PLAY_ORDER, playOrderOf } from '../playOrder.ts';
import type { Score } from '../../music/types.ts';

interface NodeFs {
  existsSync: (p: string) => boolean;
  readFileSync: (p: string) => Uint8Array & { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const env = import.meta.env as Record<string, string | undefined>;
const CORPUS = env.SOLFA_COMPACT_CORPUS_DIR ?? '/nonexistent-corpus';
const SUITE = env.SOLFA_W3C_SUITE_DIR ?? '/nonexistent-suite';

async function load(path: string): Promise<Score | null> {
  if (!fs.existsSync(path)) return null;
  const bytes = fs.readFileSync(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const result = await runImportPipeline(new File([buffer], path.slice(path.lastIndexOf('/') + 1)));
  if (!result.ok) throw new Error(`${path} was rejected: ${result.error.message}`);
  return result.value;
}

/** Inclusive range of measure positions (0-based). */
const r = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** W3C 45*: positions are measure numbers minus one, except 45h whose numbers are 0, 1, 2, X1, 3. */
const W3C: Array<{ file: string; why: string; order: number[] }> = [
  { file: '45a-SimpleRepeat', why: 'backward repeat times=5 on measure 1, no forward sign', order: [0, 0, 0, 0, 0, 1] },
  { file: '45b-RepeatWithAlternatives', why: 'backward repeat inside ending 1, ending 2 after it', order: [0, 1, 0, 2, 3] },
  {
    file: '45c-RepeatMultipleTimes',
    why: 'forward at 2, backward times=5 at 3, then backward times=3 at 7 returns to the measure after the first backward sign',
    order: [0, ...r(1, 2), ...r(1, 2), ...r(1, 2), ...r(1, 2), ...r(1, 2), ...r(3, 6), ...r(3, 6), ...r(3, 6), 7],
  },
  {
    file: '45c-SimpleRepeat-Nested',
    why: 'forward at 2, backward times=5 at 3, backward times=1 at 7 (one play: no repeat)',
    order: [0, ...r(1, 2), ...r(1, 2), ...r(1, 2), ...r(1, 2), ...r(1, 2), ...r(3, 7)],
  },
  {
    file: '45d-Repeats-MultipleEndings',
    why: 'endings 1 | 2 | 3,5,7 | 4,6 | 8, each but the last closed by a backward sign: eight passes',
    order: [
      0, 1, //                 pass 1: ending 1
      0, 2, 3, 4, //           pass 2: ending 2
      0, 5, 6, 7, 8, //        pass 3: ending 3
      0, 9, //                 pass 4: ending 4
      0, 5, 6, 7, 8, //        pass 5
      0, 9, //                 pass 6
      0, 5, 6, 7, 8, //        pass 7
      0, 10, 11, //            pass 8: ending 8, then measure 12
    ],
  },
  { file: '45h-Repeats-Partial', why: 'backward at 2 (no forward before it), forward at X1 with no backward sign', order: [0, 1, 2, 0, 1, 2, 3, 4] },
  { file: '45g-Repeats-NotEnded', why: 'a forward sign with no backward sign plays once', order: [0, 1] },
  { file: '45j-SimpleRepeat-Start', why: 'a backward sign on the first measure repeats that measure', order: [0, 0, 1] },
  { file: '45k-Repeats-Chords-FiguredBass', why: 'ending 1 with a backward sign, then ending 2', order: [0, 1, 0, 2, 3] },
  {
    file: '45i-Repeats-Nested',
    why: 'ending 1 (measures 2-4) holds a repeat of measure 3 and closes with a backward sign; ending 2 (5-6) holds a repeat of measure 5',
    order: [0, 1, 2, 2, 3, 0, 4, 4, 5, 6],
  },
];

describe.skipIf(!fs.existsSync(SUITE))('play order of the W3C repeat files', () => {
  for (const { file, why, order } of W3C) {
    it(`${file}: ${why}`, async () => {
      const score = await load(`${SUITE}/${file}.musicxml`);
      if (score === null) return;
      const result = playOrderOf(score);
      expect(result.order).toEqual(order);
      expect(result.issues).toEqual([]);
      // The timeline and its highlight cells agree with the order, one cell per beat of every pass.
      const timeline = buildTimeline(score);
      expect(timeline.playOrder ?? r(0, order.length - 1)).toEqual(order);
      for (let i = 1; i < timeline.beatStarts.length; i++) {
        expect(timeline.beatStarts[i]?.startBeat ?? 0).toBeGreaterThan(timeline.beatStarts[i - 1]?.startBeat ?? 0);
      }
    });
  }

  it('the damaged repeat files (45e, 45f) give a finite order, start at the beginning and never invent a jump', async () => {
    for (const file of ['45e-Repeats-Combination', '45e-Repeats-Nested-Alternatives', '45f-Repeats-InvalidEndings']) {
      const score = await load(`${SUITE}/${file}.musicxml`);
      if (score === null) continue;
      const { order } = playOrderOf(score);
      expect(order[0]).toBe(0);
      expect(order.length).toBeLessThan(MAX_PLAY_ORDER);
      expect(order.every((m) => m >= 0 && m < (score.parts[0]?.measures.length ?? 0))).toBe(true);
    }
  });

  it('45e-Repeats-Combination reports its two endings without a number', async () => {
    const score = await load(`${SUITE}/45e-Repeats-Combination.musicxml`);
    if (score === null) return;
    expect(playOrderOf(score).issues).toEqual([
      { kind: 'endingNumber', measureIndex: 1 },
      { kind: 'endingNumber', measureIndex: 2 },
    ]);
  });

  it('double and final barlines in 46a never repeat', async () => {
    const score = await load(`${SUITE}/46a-Barlines.musicxml`);
    if (score === null) return;
    const count = score.parts[0]?.measures.length ?? 0;
    const hasRepeat = (score.parts[0]?.measures ?? []).some((m) => (m.barlines ?? []).some((b) => b.repeat !== undefined));
    if (!hasRepeat) expect(playOrderOf(score)).toEqual({ order: r(0, count - 1), issues: [], navigated: false });
  });
});

/** Real scores. Positions are 0-based; every file's markings are listed. */
const REAL: Array<{ file: string; why: string; order: number[] }> = [
  {
    file: 'bach/B097.musicxml',
    why: 'forward at 1, ending 1 (6) closes with a backward sign, ending 2 (7)',
    order: [...r(0, 6), ...r(1, 5), ...r(7, 18)],
  },
  { file: 'lieder/9e667ed0fbb0.mxl', why: 'one backward sign with times=3 on the last measure', order: [...r(0, 8), ...r(0, 8), ...r(0, 8)] },
  {
    file: 'lieder/d8ccea2f133b.mxl',
    why: 'forward and segno at 1, Fine at 4, ending 1 (21) with backward, ending 2 (22) with D.S. al Fine',
    order: [...r(0, 21), ...r(1, 20), 22, ...r(1, 4)],
  },
  {
    file: 'lieder/378da9e36a9d.mxl',
    why: 'forward and segno at 1, Fine at 7, ending 1 (32) with backward, ending 2 (33) with D.S. al Fine',
    order: [...r(0, 32), ...r(1, 31), 33, ...r(1, 7)],
  },
  {
    file: 'lieder/fea55e5f29a6.mxl',
    why: 'Fine at 3, ending 1,2,3 (21) with backward times=4, ending 4 (22) with D.C. al Fine',
    order: [...r(0, 21), ...r(0, 21), ...r(0, 21), ...r(0, 20), 22, ...r(0, 3)],
  },
  {
    file: 'lieder/1ebc6a2f0f05.mxl',
    why: 'forward at 5, backward times=4 at 26, To Coda marks whose ids match no coda but no D.C. or D.S., so they are never reached',
    order: [...r(0, 26), ...r(5, 26), ...r(5, 26), ...r(5, 26), ...r(27, 68)],
  },
  {
    file: 'mt/Hungarian_Sonata.mxl',
    why: 'segno at 9, To Coda at 13, D.S. al Coda at 30, coda at 31',
    order: [...r(0, 30), ...r(9, 13), ...r(31, 48)],
  },
];

describe.skipIf(!fs.existsSync(CORPUS))('play order of real scores', () => {
  for (const { file, why, order } of REAL) {
    it(`${file}: ${why}`, async () => {
      const score = await load(`${CORPUS}/${file}`);
      if (score === null) return;
      const result = playOrderOf(score);
      expect(result.order).toEqual(order);
      expect(result.issues).toEqual([]);
      const timeline = buildTimeline(score);
      expect(timeline.playOrder).toEqual(order);
      // Every pass has its own beat cells, in time order, and the cells of a pass belong to its measure.
      const cells = timeline.beatStarts;
      const slotOfCell = cells.map((c) => timeline.slotStartBeats?.findLastIndex((s) => s <= c.startBeat + 1e-9) ?? -1);
      cells.forEach((c, i) => expect(order[slotOfCell[i] ?? -1]).toBe(c.measureIndex));
    });
  }
});
