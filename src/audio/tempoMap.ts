// The tempo map of a score and the one place that turns beats into seconds (D-111). Pure: no DOM or Web Audio.
// The scheduler, the recorded-choir planner and everything that reads a position use a TimeMap, so the highlight, the
// sound and the loops cannot drift apart. A score with no tempo marking, or one tempo, has a constant map whose arithmetic
// is exactly the old `beats * (60 / bpm)`.
import { DEFAULT_TEMPO, MAX_TEMPO, MIN_TEMPO } from './tempo.ts';

/** From `beat` on (displayed beats from the start of the score) the score runs at `bpm` displayed beats per minute, as the file states it. */
export interface TempoPoint {
  beat: number;
  bpm: number;
}

/** The tempo control's value for a score: its first stated tempo rounded and kept inside the control's limits, or 80 when it states none. */
export function defaultTempoOf(points: readonly TempoPoint[] | undefined): number {
  const first = points?.[0];
  if (first === undefined) return DEFAULT_TEMPO;
  return Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Math.round(first.bpm)));
}

export interface TimeMap {
  /** True when the tempo never changes: seconds are then exactly `(b - a) * (60 / bpm)`. */
  readonly constant: boolean;
  /** Seconds from beat `a` to beat `b`. */
  seconds(a: number, b: number): number;
  /** The beat reached `seconds` after beat `a`. */
  beatAfter(a: number, seconds: number): number;
  /** Seconds per beat at `beat` (a change at exactly `beat` has taken effect). */
  secondsPerBeatAt(beat: number): number;
  /** The first beat after `beat` where the tempo changes, or Infinity. */
  nextChange(beat: number): number;
}

/** Rates outside this range (a user scale on top of a stated tempo) are held to it, so no segment runs at a silly speed. */
const MIN_RATE = MIN_TEMPO / 2;
const MAX_RATE = MAX_TEMPO * 2;

/**
 * `userBpm` is the tempo control. With no map, or one point, it is the tempo itself. With several points the control scales the
 * whole map so that the first tempo plays at exactly the control's value (what the control shows is what the first section runs at,
 * at its limits too) and every other tempo keeps its ratio to the first. A first tempo of 53.5 therefore opens at the control's 54,
 * as a score with one tempo does. Later tempos are held to MIN_RATE..MAX_RATE only to guard against a silly speed.
 */
export function createTimeMap(points: readonly TempoPoint[] | undefined, userBpm: number): TimeMap {
  if (points === undefined || points.length <= 1) {
    const spb = 60 / userBpm;
    return {
      constant: true,
      seconds: (a, b) => (b - a) * spb,
      beatAfter: (a, s) => a + s * (userBpm / 60),
      secondsPerBeatAt: () => spb,
      nextChange: () => Number.POSITIVE_INFINITY,
    };
  }
  const first = (points[0] as TempoPoint).bpm;
  const scale = first > 0 ? userBpm / first : 1;
  const starts = points.map((p) => p.beat);
  const spbs = points.map((p, i) => 60 / (i === 0 ? userBpm : Math.min(MAX_RATE, Math.max(MIN_RATE, p.bpm * scale))));
  // Index of the segment holding `beat`: the last point at or before it (the first segment also holds everything before it).
  const segmentAt = (beat: number): number => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((starts[mid] as number) <= beat) low = mid;
      else high = mid - 1;
    }
    return low;
  };
  const endOf = (i: number): number => starts[i + 1] ?? Number.POSITIVE_INFINITY;
  const forward = (a: number, b: number): number => {
    let total = 0;
    let at = a;
    for (let i = segmentAt(a); at < b; i++) {
      const to = Math.min(b, endOf(i));
      total += (to - at) * (spbs[i] as number);
      at = to;
    }
    return total;
  };
  return {
    constant: false,
    seconds: (a, b) => (b >= a ? forward(a, b) : -forward(b, a)),
    beatAfter(a, s) {
      let at = a;
      let left = s;
      for (let i = segmentAt(a); ; i++) {
        const spb = spbs[i] as number;
        const room = (endOf(i) - at) * spb;
        if (left <= room) return at + left / spb;
        left -= room;
        at = endOf(i);
      }
    },
    secondsPerBeatAt: (beat) => spbs[segmentAt(beat)] as number,
    nextChange: (beat) => endOf(segmentAt(beat)),
  };
}
