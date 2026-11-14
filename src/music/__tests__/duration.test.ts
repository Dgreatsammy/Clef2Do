import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { ImportError } from '../../import/errors.ts';
import { inferDurationType, interpretDuration } from '../rhythm/duration.ts';
import type { DurationType } from '../types.ts';

const TYPES: DurationType[] = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd'];

// [numerator, denominator] for dotCount 0, 1, 2 (all reduced)
const EXPECTED: Record<DurationType, [number, number][]> = {
  whole: [[4, 1], [6, 1], [7, 1]],
  half: [[2, 1], [3, 1], [7, 2]],
  quarter: [[1, 1], [3, 2], [7, 4]],
  eighth: [[1, 2], [3, 4], [7, 8]],
  '16th': [[1, 4], [3, 8], [7, 16]],
  '32nd': [[1, 8], [3, 16], [7, 32]],
};

describe('interpretDuration', () => {
  for (const type of TYPES) {
    for (const dots of [0, 1, 2] as const) {
      const [n, d] = EXPECTED[type][dots] ?? [0, 0];
      it(`${type} with ${dots} dot(s) is ${n}/${d}`, () => {
        expect(interpretDuration(type, dots)).toEqual({ numerator: n, denominator: d });
      });
    }
  }

  it('spot checks', () => {
    expect(interpretDuration('quarter', 0)).toEqual({ numerator: 1, denominator: 1 });
    expect(interpretDuration('quarter', 1)).toEqual({ numerator: 3, denominator: 2 });
    // tasks.md 9.4 says eighth/2 is 7/16; (1/2) x (7/4) = 7/8, and 7/16 is 16th/2 (Req 9.2, 9.4).
    expect(interpretDuration('eighth', 2)).toEqual({ numerator: 7, denominator: 8 });
    expect(interpretDuration('16th', 2)).toEqual({ numerator: 7, denominator: 16 });
  });

  it('halves between adjacent undotted types', () => {
    for (let i = 0; i < TYPES.length - 1; i++) {
      const longer = interpretDuration(TYPES[i] as DurationType, 0);
      const shorter = interpretDuration(TYPES[i + 1] as DurationType, 0);
      expect(longer.numerator * shorter.denominator).toBe(2 * shorter.numerator * longer.denominator);
    }
  });

  it('rejects an unknown type', () => {
    const bad = 'breve' as unknown as DurationType;
    expect(() => interpretDuration(bad, 0)).toThrow(ImportError);
    expect(caught(() => interpretDuration(bad, 0))).toMatchObject({ code: 'DURATION_UNKNOWN_TYPE' });
    expect(() => interpretDuration(bad, 0)).toThrow(/breve/);
  });

  it('rejects inherited property names as types', () => {
    const bad = 'toString' as unknown as DurationType;
    expect(caught(() => interpretDuration(bad, 0))).toMatchObject({ code: 'DURATION_UNKNOWN_TYPE' });
  });

  it('rejects an invalid dot count', () => {
    for (const bad of [3, -1, 1.5, Number.NaN]) {
      const dots = bad as unknown as 0 | 1 | 2;
      expect(caught(() => interpretDuration('quarter', dots))).toMatchObject({ code: 'DURATION_INVALID_DOT_COUNT' });
    }
  });

  it('keeps error messages within 200 characters', () => {
    const long = 'x'.repeat(500) as unknown as DurationType;
    try {
      interpretDuration(long, 0);
      expect(true).toBe(false);
    } catch (e) {
      expect(e).toBeInstanceOf(ImportError);
      expect((e as Error).message.length).toBeLessThanOrEqual(200);
    }
  });
});

describe('inferDurationType', () => {
  it('round trips all 18 (type, dots) pairs at several divisions', () => {
    for (const dpq of [1, 2, 4, 8, 16, 24, 96, 480, 960]) {
      for (const type of TYPES) {
        for (const dots of [0, 1, 2] as const) {
          const f = interpretDuration(type, dots);
          const ticks = (f.numerator * dpq) / f.denominator;
          if (Number.isInteger(ticks)) {
            expect(inferDurationType(ticks, dpq)).toEqual({ durationType: type, dotCount: dots });
          }
        }
      }
    }
  });

  it('infers all 18 pairs at divisions 32 (every duration is an integer)', () => {
    for (const type of TYPES) {
      for (const dots of [0, 1, 2] as const) {
        const f = interpretDuration(type, dots);
        const ticks = (f.numerator * 32) / f.denominator;
        expect(inferDurationType(ticks, 32)).toEqual({ durationType: type, dotCount: dots });
      }
    }
  });

  it('uses exact integer arithmetic: 3 ticks at divisions 2 is a dotted quarter', () => {
    expect(inferDurationType(3, 2)).toEqual({ durationType: 'quarter', dotCount: 1 });
  });

  it('works with large divisions', () => {
    expect(inferDurationType(960, 960)).toEqual({ durationType: 'quarter', dotCount: 0 });
    expect(inferDurationType(2880, 960)).toEqual({ durationType: 'half', dotCount: 1 });
    expect(inferDurationType(120, 960)).toEqual({ durationType: '32nd', dotCount: 0 });
  });

  it('returns null for tuplet or unmatched durations', () => {
    expect(inferDurationType(1, 3)).toBeNull(); // triplet quarter-ish
    expect(inferDurationType(2, 3)).toBeNull();
    expect(inferDurationType(5, 4)).toBeNull();
    expect(inferDurationType(5, 1)).toBeNull();
    expect(inferDurationType(1, 16)).toBeNull(); // shorter than a 32nd
  });

  it('returns null for non-integer, zero or negative input', () => {
    expect(inferDurationType(1.5, 1)).toBeNull();
    expect(inferDurationType(1, 1.5)).toBeNull();
    expect(inferDurationType(0, 4)).toBeNull();
    expect(inferDurationType(-4, 4)).toBeNull();
    expect(inferDurationType(4, 0)).toBeNull();
    expect(inferDurationType(4, -4)).toBeNull();
    expect(inferDurationType(Number.NaN, 4)).toBeNull();
    expect(inferDurationType(Number.POSITIVE_INFINITY, 4)).toBeNull();
  });
});
