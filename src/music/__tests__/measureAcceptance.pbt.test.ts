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

// D-090 changes the rule: a measure that does not fit its time signature is no longer rejected. It is read as
// written (flagged `irregular`, with cells for its written length). Only a measure with no events at all (S = 0) is an error.
describe('Property 9: Measure acceptance rule (D-090: read as written)', () => {
  it('a measure with S > 0 is accepted; it is flagged irregular exactly when the old rule would have rejected it; S = 0 is MEASURE_DURATION_MISMATCH', () => {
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
        const fits = implicit ? s > 0 && s * e.den <= e.num : s * e.den === e.num;
        if (s === 0) {
          let thrown: unknown;
          try {
            buildScore(raw);
          } catch (err) {
            thrown = err;
          }
          expect(thrown).toBeInstanceOf(ImportError);
          expect((thrown as ImportError).code).toBe('MEASURE_DURATION_MISMATCH');
          return;
        }
        const m = buildScore(raw).parts[0]?.measures[0];
        expect(m).toBeDefined();
        expect(m?.irregular !== undefined).toBe(!fits);
        if (m?.irregular !== undefined) {
          expect(m.irregular.writtenTicks).toBe(s);
          // Every written tick is in some cell: the events are all there, none dropped.
          expect(m.beatCells.flatMap((c) => c.events).reduce((n, ev) => n + ev.durationTicks, 0)).toBe(s);
        }
      }),
      { numRuns: 300 },
    );
  });
});
