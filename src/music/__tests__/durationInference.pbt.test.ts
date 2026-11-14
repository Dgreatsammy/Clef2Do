// Feature: score-model-import, Property 8: Duration inference round trip
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { inferDurationType } from '../rhythm/duration.ts';
import type { DurationType } from '../types.ts';

// Independent oracle: each (type, dots) as an exact fraction of a quarter note.
const PAIRS: { durationType: DurationType; dotCount: 0 | 1 | 2; num: number; den: number }[] = [
  { durationType: 'whole', dotCount: 0, num: 4, den: 1 },
  { durationType: 'whole', dotCount: 1, num: 6, den: 1 },
  { durationType: 'whole', dotCount: 2, num: 7, den: 1 },
  { durationType: 'half', dotCount: 0, num: 2, den: 1 },
  { durationType: 'half', dotCount: 1, num: 3, den: 1 },
  { durationType: 'half', dotCount: 2, num: 7, den: 2 },
  { durationType: 'quarter', dotCount: 0, num: 1, den: 1 },
  { durationType: 'quarter', dotCount: 1, num: 3, den: 2 },
  { durationType: 'quarter', dotCount: 2, num: 7, den: 4 },
  { durationType: 'eighth', dotCount: 0, num: 1, den: 2 },
  { durationType: 'eighth', dotCount: 1, num: 3, den: 4 },
  { durationType: 'eighth', dotCount: 2, num: 7, den: 8 },
  { durationType: '16th', dotCount: 0, num: 1, den: 4 },
  { durationType: '16th', dotCount: 1, num: 3, den: 8 },
  { durationType: '16th', dotCount: 2, num: 7, den: 16 },
  { durationType: '32nd', dotCount: 0, num: 1, den: 8 },
  { durationType: '32nd', dotCount: 1, num: 3, den: 16 },
  { durationType: '32nd', dotCount: 2, num: 7, den: 32 },
];

const matchedArb = fc.constantFrom(...PAIRS).chain((p) =>
  // ticks = divisions * num / den is an integer exactly when den divides divisions (num/den is reduced).
  fc.integer({ min: 1, max: Math.floor(1920 / p.den) }).map((k) => ({ p, divisions: k * p.den, ticks: k * p.num })),
);

describe('Property 8: Duration inference round trip', () => {
  it('infers the original (type, dotCount) from exact ticks', () => {
    fc.assert(
      fc.property(matchedArb, ({ p, divisions, ticks }) => {
        expect(inferDurationType(ticks, divisions)).toEqual({ durationType: p.durationType, dotCount: p.dotCount });
      }),
      { numRuns: 300 },
    );
  });

  it('returns null for ticks matching no (type, dotCount) pair', () => {
    fc.assert(
      fc.property(
        fc
          .record({ ticks: fc.integer({ min: 1, max: 20000 }), divisions: fc.integer({ min: 1, max: 1920 }) })
          .filter(({ ticks, divisions }) => !PAIRS.some((p) => ticks * p.den === p.num * divisions)),
        ({ ticks, divisions }) => {
          expect(inferDurationType(ticks, divisions)).toBeNull();
        },
      ),
      { numRuns: 300 },
    );
  });
});
