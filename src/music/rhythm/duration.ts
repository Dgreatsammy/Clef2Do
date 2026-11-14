// Duration interpreter and inference (task 6.2; Req 9). Integer arithmetic only.
import { ImportError } from '../../import/errors.ts';
import { gcd } from '../../utils/mathUtils.ts';
import type { DurationType } from '../types.ts';

export type { DurationType } from '../types.ts';

export interface BeatFraction {
  numerator: number;
  denominator: number;
}

const BASE: Readonly<Record<DurationType, BeatFraction>> = {
  whole: { numerator: 4, denominator: 1 },
  half: { numerator: 2, denominator: 1 },
  quarter: { numerator: 1, denominator: 1 },
  eighth: { numerator: 1, denominator: 2 },
  '16th': { numerator: 1, denominator: 4 },
  '32nd': { numerator: 1, denominator: 8 },
};

const DOT_MULTIPLIER: Readonly<Record<0 | 1 | 2, BeatFraction>> = {
  0: { numerator: 1, denominator: 1 },
  1: { numerator: 3, denominator: 2 },
  2: { numerator: 7, denominator: 4 },
};

const TYPES: readonly DurationType[] = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd'];
const DOTS: readonly (0 | 1 | 2)[] = [0, 1, 2];

function reduce(numerator: number, denominator: number): BeatFraction {
  const g = gcd(numerator, denominator);
  return { numerator: numerator / g, denominator: denominator / g };
}

function describe(value: unknown): string {
  return String(value).slice(0, 40);
}

/**
 * Written type and dots to a reduced fraction of a quarter note. Describes written
 * notation only; it is never a source of timing (durationTicks is).
 */
export function interpretDuration(type: DurationType, dotCount: 0 | 1 | 2): BeatFraction {
  if (typeof type !== 'string' || !Object.hasOwn(BASE, type)) {
    throw new ImportError(
      'DURATION_UNKNOWN_TYPE',
      `The note type "${describe(type)}" is not recognised. Supported types are whole, half, quarter, eighth, 16th and 32nd.`,
    );
  }
  if (!Number.isInteger(dotCount) || dotCount < 0 || dotCount > 2) {
    throw new ImportError(
      'DURATION_INVALID_DOT_COUNT',
      `A dot count of ${describe(dotCount)} is not supported. Only 0, 1 or 2 dots are allowed.`,
    );
  }
  const base = BASE[type];
  const mult = DOT_MULTIPLIER[dotCount];
  return reduce(base.numerator * mult.numerator, base.denominator * mult.denominator);
}

interface Candidate {
  durationType: DurationType;
  dotCount: 0 | 1 | 2;
  fraction: BeatFraction;
}

const CANDIDATES: readonly Candidate[] = TYPES.flatMap((durationType) =>
  DOTS.map((dotCount) => ({
    durationType,
    dotCount,
    fraction: interpretDuration(durationType, dotCount),
  })),
);

/**
 * Infers written type and dots from the authoritative tick length by exact rational
 * comparison (Req 9.10-9.12). Returns null for non-integer, non-positive or unmatched input.
 * Never changes durationTicks.
 */
export function inferDurationType(
  durationTicks: number,
  divisionsPerQuarter: number,
): { durationType: DurationType; dotCount: 0 | 1 | 2 } | null {
  if (
    !Number.isInteger(durationTicks) ||
    !Number.isInteger(divisionsPerQuarter) ||
    durationTicks <= 0 ||
    divisionsPerQuarter <= 0
  ) {
    return null;
  }
  const ratio = reduce(durationTicks, divisionsPerQuarter);
  for (const c of CANDIDATES) {
    if (c.fraction.numerator === ratio.numerator && c.fraction.denominator === ratio.denominator) {
      return { durationType: c.durationType, dotCount: c.dotCount };
    }
  }
  return null;
}
