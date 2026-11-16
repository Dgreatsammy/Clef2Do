// Feature: score-model-import, Property 9: Measure acceptance rule
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildScore } from '../buildScore.ts';
import { ImportError } from '../../import/errors.ts';
import { eventsForDurationsArb, expectedTicks, rawMeasure, rawScoreOf, splitArb, timeSignatureArb } from './pbtGenerators.ts';

// S is biased towards the boundary values around E, plus arbitrary lengths (0 means no events).
const caseArb = fc
  .record({ ts: timeSignatureArb, divisions: fc.integer({ min: 1, max: 24 }), implicit: fc.boolean() })
  .chain(({ ts, divisions, implicit }) => {
    const e = expectedTicks(ts, divisions);
    const floorE = Math.floor(e.num / e.den);
    const ceilE = Math.ceil(e.num / e.den);
    const sArb = fc.oneof(
      fc.constantFrom(0, 1, floorE - 1, floorE, ceilE, ceilE + 1, floorE + 1).filter((s) => s >= 0),
      fc.integer({ min: 0, max: 2 * ceilE + 2 }),
    );
    return sArb.chain((s) =>
      splitArb(s, 6).chain((durs) =>
        eventsForDurationsArb(durs).map((events) => ({ ts, divisions, implicit, s, events })),
      ),
    );
  });

describe('Property 9: Measure acceptance rule', () => {
  it('non-implicit accepted iff S == E; implicit accepted iff 0 < S <= E; else MEASURE_DURATION_MISMATCH', () => {
    fc.assert(
      fc.property(caseArb, ({ ts, divisions, implicit, s, events }) => {
        const raw = rawScoreOf([
          {
            id: 'P1',
            name: 'Part',
            abbreviation: '',
            voiceSplit: null,
            measures: [rawMeasure('1', implicit, divisions, ts, events)],
          },
        ]);
        // Exact integer cross-multiplication: S vs E = num / den.
        const e = expectedTicks(ts, divisions);
        const accepted = implicit ? s > 0 && s * e.den <= e.num : s * e.den === e.num;
        if (accepted) {
          const score = buildScore(raw);
          expect(score.parts[0]?.measures).toHaveLength(1);
        } else {
          let thrown: unknown;
          try {
            buildScore(raw);
          } catch (err) {
            thrown = err;
          }
          expect(thrown).toBeInstanceOf(ImportError);
          expect((thrown as ImportError).code).toBe('MEASURE_DURATION_MISMATCH');
        }
      }),
      { numRuns: 300 },
    );
  });
});
