// Feature: score-model-import, Property 2: Measure duration invariant
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildScore } from '../buildScore.ts';
import type { RawEvent, RawMeasure, RawPart } from '../../import/types.ts';
import { eventsForDurationsArb, isIntegerLength, rawMeasure, rawScoreOf, splitArb, timeSignatureArb } from './pbtGenerators.ts';

// One non-implicit measure whose event ticks sum exactly to E (integer E), with its own divisions.
const measureArb = fc
  .record({ ts: timeSignatureArb, divisions: fc.integer({ min: 1, max: 48 }) })
  .filter(({ ts, divisions }) => isIntegerLength(ts, divisions))
  .chain(({ ts, divisions }) => {
    const total = (ts.beats * divisions * 4) / ts.beatType;
    return splitArb(total).chain((durations) =>
      eventsForDurationsArb(durations).map((events) => ({ ts, divisions, events })),
    );
  });

const partArb = fc.array(measureArb, { minLength: 1, maxLength: 6 });
const scoreArb = fc.array(partArb, { minLength: 1, maxLength: 3 });

describe('Property 2: Measure duration invariant', () => {
  it('per-measure event ticks equal E; no event lost or duplicated', () => {
    fc.assert(
      fc.property(scoreArb, (parts) => {
        const rawParts: RawPart[] = parts.map((ms, pi) => ({
          id: `P${pi + 1}`,
          name: `Part ${pi + 1}`,
          abbreviation: '',
          voiceSplit: null,
          measures: ms.map(
            (m, mi): RawMeasure => rawMeasure(String(mi + 1), false, m.divisions, m.ts, m.events),
          ),
        }));
        const score = buildScore(rawScoreOf(rawParts));
        expect(score.parts).toHaveLength(parts.length);
        parts.forEach((ms, pi) => {
          const part = score.parts[pi];
          expect(part?.measures).toHaveLength(ms.length);
          ms.forEach((input, mi) => {
            const measure = part?.measures[mi];
            if (measure === undefined) throw new Error('missing measure');
            const out = measure.beatCells.flatMap((c) => c.events);
            const expected = (measure.timeSignature.beats * measure.divisionsPerQuarter * 4) / measure.timeSignature.beatType;
            expect(measure.divisionsPerQuarter).toBe(input.divisions);
            expect(out.reduce((s, e) => s + e.durationTicks, 0)).toBe(expected);
            // No loss/duplication: same sequence of kinds and ticks as the input.
            const key = (e: { kind: string; durationTicks?: number; duration?: number }): string =>
              `${e.kind}:${String(e.durationTicks ?? e.duration)}`;
            expect(out.map(key)).toEqual(input.events.map((e: RawEvent) => key(e)));
            expect(out.filter((e) => e.kind === 'note')).toHaveLength(input.events.filter((e) => e.kind === 'note').length);
            expect(out.filter((e) => e.kind === 'rest')).toHaveLength(input.events.filter((e) => e.kind === 'rest').length);
          });
        });
      }),
      { numRuns: 100 },
    );
  });
});
