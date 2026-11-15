// @vitest-environment happy-dom
// Feature: shared-staff voices (D-042), Property: timing reconstruction round trip.
// Two voices that each fill a 4/4 measure are cut into chunks and written in a random
// interleaved order, moving the cursor with <backup> and <forward> as notation programs do.
// Parsing must give back exactly the two original voices, in time order, and nothing else.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { ATTRS, measureXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const MEASURE = 16; // divisions 4, 4/4
const LENGTHS = [1, 2, 3, 4, 6, 8, 12, 16]; // each matches a supported note type at divisions 4
const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

interface Ev {
  step: (typeof STEPS)[number];
  octave: number;
  rest: boolean;
  duration: number;
}

/** Durations that fill the measure exactly. */
const fillArb: fc.Arbitrary<number[]> = fc
  .array(fc.constantFrom(...LENGTHS), { minLength: 1, maxLength: 16 })
  .map((ds) => {
    const out: number[] = [];
    let left = MEASURE;
    for (const d of ds) {
      if (left === 0) break;
      const take = LENGTHS.filter((l) => l <= Math.min(d, left)).pop() ?? 1;
      out.push(take);
      left -= take;
    }
    while (left > 0) {
      const take = LENGTHS.filter((l) => l <= left).pop() ?? 1;
      out.push(take);
      left -= take;
    }
    return out;
  });

const voiceArb: fc.Arbitrary<Ev[]> = fillArb.chain((ds) =>
  fc.tuple(
    ...ds.map((duration) =>
      fc.record({ step: fc.constantFrom(...STEPS), octave: fc.integer({ min: 2, max: 5 }), rest: fc.boolean(), duration: fc.constant(duration) }),
    ),
  ),
);

function noteXml(e: Ev, voice: string): string {
  const what = e.rest ? '<rest/>' : `<pitch><step>${e.step}</step><octave>${e.octave}</octave></pitch>`;
  return `<note>${what}<duration>${e.duration}</duration><voice>${voice}</voice></note>`;
}

/** Cuts a voice into consecutive chunks at the given cut points. */
function chunks(events: Ev[], cuts: number[]): { start: number; events: Ev[] }[] {
  const points = [...new Set(cuts.map((c) => c % (events.length + 1)))].filter((c) => c > 0 && c < events.length).sort((a, b) => a - b);
  const out: { start: number; events: Ev[] }[] = [];
  let from = 0;
  let start = 0;
  for (const p of [...points, events.length]) {
    const part = events.slice(from, p);
    out.push({ start, events: part });
    start += part.reduce((s, e) => s + e.duration, 0);
    from = p;
  }
  return out;
}

const caseArb = fc.record({
  a: voiceArb,
  b: voiceArb,
  cutsA: fc.array(fc.nat(20), { maxLength: 4 }),
  cutsB: fc.array(fc.nat(20), { maxLength: 4 }),
  order: fc.array(fc.nat(1000), { minLength: 10, maxLength: 10 }),
});

describe('shared-staff timing reconstruction (property)', () => {
  it('any interleaving of two voices written with backup/forward is rebuilt exactly', () => {
    fc.assert(
      fc.property(caseArb, ({ a, b, cutsA, cutsB, order }) => {
        const pieces = [
          ...chunks(a, cutsA).map((c) => ({ ...c, voice: '1' })),
          ...chunks(b, cutsB).map((c) => ({ ...c, voice: '2' })),
        ];
        // Random document order that keeps each voice's chunks in any order (onsets decide).
        const shuffled = pieces
          .map((p, i) => ({ p, key: order[i % order.length] ?? i }))
          .sort((x, y) => x.key - y.key)
          .map((x) => x.p);
        let cursor = 0;
        let body = ATTRS;
        for (const piece of shuffled) {
          if (piece.start < cursor) body += `<backup><duration>${cursor - piece.start}</duration></backup>`;
          if (piece.start > cursor) body += `<forward><duration>${piece.start - cursor}</duration></forward>`;
          for (const e of piece.events) body += noteXml(e, piece.voice);
          cursor = piece.start + piece.events.reduce((s, e) => s + e.duration, 0);
        }
        const xml = scoreXml({ list: scorePartXml('P1', 'Soprano Alto'), parts: partXml('P1', measureXml('1', body)) });
        const raw = parseMusicXml(xml);
        expect(raw.parts.map((p) => p.voiceSplit?.voice)).toEqual(['1', '2']);
        const strip = (evs: (typeof raw.parts)[number]['measures'][number]['events']): Ev[] =>
          evs.map((e) => ({
            step: e.kind === 'note' ? e.pitch.step : 'C',
            octave: e.kind === 'note' ? e.pitch.octave : 0,
            rest: e.kind === 'rest',
            duration: e.duration,
          }));
        const norm = (evs: Ev[]): Ev[] => evs.map((e) => (e.rest ? { step: 'C', octave: 0, rest: true, duration: e.duration } : e));
        expect(strip(raw.parts[0]?.measures[0]?.events ?? [])).toEqual(norm(a));
        expect(strip(raw.parts[1]?.measures[0]?.events ?? [])).toEqual(norm(b));
        // And the score builds: each voice fills the measure exactly once.
        const score = buildScore(raw);
        expect(score.parts).toHaveLength(2);
      }),
      { numRuns: 300 },
    );
  });
});
