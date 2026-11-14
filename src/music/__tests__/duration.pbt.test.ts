// Feature: score-model-import, Property 3: Duration positivity | Property 7: Duration halving invariant
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { interpretDuration } from '../rhythm/duration.ts';
import type { DurationType } from '../types.ts';

const TYPES: DurationType[] = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd'];

describe('Property 3: Duration interpreter positivity invariant', () => {
  it('numerator and denominator are integers > 0 for every (type, dotCount)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...TYPES), fc.constantFrom(0 as const, 1 as const, 2 as const), (type, dots) => {
        const f = interpretDuration(type, dots);
        expect(Number.isInteger(f.numerator) && f.numerator > 0).toBe(true);
        expect(Number.isInteger(f.denominator) && f.denominator > 0).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});

describe('Property 7: Duration halving invariant', () => {
  it('each undotted type is exactly twice the next shorter type', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: TYPES.length - 2 }), (i) => {
        const longer = interpretDuration(TYPES[i] as DurationType, 0);
        const shorter = interpretDuration(TYPES[i + 1] as DurationType, 0);
        // longer = 2 * shorter, by exact cross-multiplication
        expect(longer.numerator * shorter.denominator).toBe(2 * shorter.numerator * longer.denominator);
      }),
      { numRuns: 100 },
    );
  });
});
