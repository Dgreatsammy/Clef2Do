// Test-only fast-check generators shared by the property-based tests. Not imported by production code.
import fc from 'fast-check';
import type { RawEvent, RawMeasure, RawPart, RawScore } from '../../import/types.ts';
import type { DurationType, TimeSignature } from '../types.ts';

export const DURATION_TYPES: readonly DurationType[] = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd'];

/** Valid time signatures (beatType a power of two; compound only when beats % 3 === 0 and beats > 3). */
export const timeSignatureArb: fc.Arbitrary<TimeSignature> = fc
  .record({
    beats: fc.integer({ min: 1, max: 16 }),
    beatType: fc.constantFrom(2, 4, 8, 16),
  })
  .filter((t) => !(t.beatType >= 8 && t.beats % 3 === 0 && t.beats <= 3));

/** Expected measure length numerator/denominator: E = num / den ticks. */
export function expectedTicks(ts: TimeSignature, divisions: number): { num: number; den: number } {
  return { num: ts.beats * divisions * 4, den: ts.beatType };
}

export function isIntegerLength(ts: TimeSignature, divisions: number): boolean {
  const e = expectedTicks(ts, divisions);
  return e.num % e.den === 0;
}

const writtenArb = fc.record({
  durationType: fc.constantFrom(...DURATION_TYPES),
  dotCount: fc.constantFrom(0 as const, 1 as const, 2 as const),
});

const pitchArb = fc.record({
  step: fc.constantFrom('A', 'B', 'C', 'D', 'E', 'F', 'G' as const),
  alter: fc.integer({ min: -2, max: 2 }),
  octave: fc.integer({ min: 0, max: 9 }),
});

/** A raw event of the given tick length with an explicit written type (no inference needed). */
export function rawEventArb(duration: number): fc.Arbitrary<RawEvent> {
  const note = fc
    .record({ pitch: pitchArb, w: writtenArb, tieStart: fc.boolean(), tieStop: fc.boolean() })
    .map(
      ({ pitch, w, tieStart, tieStop }): RawEvent => ({
        kind: 'note',
        pitch,
        duration,
        durationType: w.durationType,
        dotCount: w.dotCount,
        tieStart,
        tieStop,
        isChord: false,
        voice: '1',
        lyrics: [],
      }),
    );
  const rest = writtenArb.map(
    (w): RawEvent => ({ kind: 'rest', duration, durationType: w.durationType, dotCount: w.dotCount, voice: '1' }),
  );
  return fc.oneof(note, rest);
}

/** Splits `total` ticks into 1..maxParts positive integer parts. */
export function splitArb(total: number, maxParts = 12): fc.Arbitrary<number[]> {
  if (total <= 0) return fc.constant([]);
  const maxCuts = Math.min(maxParts - 1, total - 1);
  return fc
    .uniqueArray(fc.integer({ min: 1, max: Math.max(1, total - 1) }), { minLength: 0, maxLength: Math.max(0, maxCuts) })
    .map((cuts) => {
      const points = total > 1 ? [0, ...[...cuts].sort((a, b) => a - b), total] : [0, total];
      return points.slice(1).map((p, i) => p - (points[i] ?? 0));
    });
}

export function eventsForDurationsArb(durations: number[]): fc.Arbitrary<RawEvent[]> {
  return fc.tuple(...durations.map((d) => rawEventArb(d))) as fc.Arbitrary<RawEvent[]>;
}

export function rawMeasure(
  number: string,
  implicit: boolean,
  divisions: number | null,
  ts: TimeSignature | null,
  events: RawEvent[],
): RawMeasure {
  return {
    number,
    implicit,
    divisions,
    keys: [],
    times:
      ts === null ? [] : [{ beats: ts.beats, beatType: ts.beatType, measureNumber: number, eventIndex: 0 }],
    events,
  };
}

export function rawScoreOf(parts: RawPart[]): RawScore {
  return { title: null, repeatMeasures: [], parts };
}
