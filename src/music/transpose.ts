// Whole-score transposition (D-037 items 1 and 2). Pure and synchronous; never mutates its input.
//
// A shift of n semitones is applied as ONE diatonic interval (letter steps + semitones) to every
// pitch, and as the matching number of fifths to every key signature. Movable-do syllables are
// therefore unchanged (D-005); only letter names, the key label and the sounding pitch change.
import type { ChordTone, KeySignature, Measure, Part, Pitch, Score, ScoreEvent } from './types.ts';
import { LETTERS, NATURAL_PITCH_CLASS } from './solfa/majorKey.ts';

export const MIN_SHIFT = -6;
export const MAX_SHIFT = 6;

const MIN_FIFTHS = -7;
const MAX_FIFTHS = 7;
const MAX_ALTER = 2;

function mod(value: number, by: number): number {
  return ((value % by) + by) % by;
}

/**
 * Key signature of the first measure of the first part that states one (D-079). When no part states a key
 * it is the first measure's default: C with the mode 'unknown', because the file states neither (the
 * 'major' stored on such a measure is only a placeholder and must not reach a label). Null for an empty score.
 */
export function firstKeyOf(score: Score): KeySignature | null {
  let fallback: KeySignature | null = null;
  for (const part of score.parts) {
    const measure = part.measures[0];
    if (measure === undefined) continue;
    if (measure.keyStated !== false) return measure.activeKey;
    fallback ??= { ...measure.activeKey, mode: 'unknown' };
  }
  return fallback;
}

function midiNumber(step: Pitch['step'], alter: number, octave: number): number {
  return (octave + 1) * 12 + (NATURAL_PITCH_CLASS[LETTERS.indexOf(step)] as number) + alter;
}

/**
 * Moves `pitch` up by `steps` letters (negative = down) and spells it so that it sounds exactly
 * `semitones` away. The octave follows the B/C boundary. Returns null when the spelling would need
 * an alteration beyond a double flat or double sharp.
 */
export function transposePitch(pitch: Pitch, steps: number, semitones: number): Pitch | null {
  const total = LETTERS.indexOf(pitch.step) + steps;
  const octave = pitch.octave + Math.floor(total / 7);
  const step = LETTERS[mod(total, 7)] as Pitch['step'];
  const alter = midiNumber(pitch.step, pitch.alter, pitch.octave) + semitones - midiNumber(step, 0, octave);
  if (alter < -MAX_ALTER || alter > MAX_ALTER) return null;
  return { step, alter, octave };
}

/**
 * Fifths of the target key for the first key `f0` and a shift of `n` semitones: the fifths value
 * congruent to f0 + 7n (mod 12) within -7..+7 with fewer accidentals; on the F#/Gb tie, sharps when
 * moving up and flats when moving down (D-037 item 2).
 */
function targetFifths(f0: number, n: number): number {
  const low = mod(f0 + 7 * n + 7, 12) - 7; // -7..+4
  const high = low + 12;
  if (high > MAX_FIFTHS) return low;
  if (Math.abs(low) !== Math.abs(high)) return Math.abs(low) < Math.abs(high) ? low : high;
  return n > 0 ? high : low;
}

/**
 * Letter steps of the interval that moves the tonic by `base` letters (mod 7) and sounds `n`
 * semitones. Each fifth is 4 letters up (the rule majorTonic uses), so for `delta` fifths the steps
 * are congruent to 4 * delta (mod 7); the value nearest to n * 7 / 12 gives the direction and size.
 */
function nearestSteps(base: number, n: number): number {
  const ideal = (n * 7) / 12;
  return base + 7 * Math.round((ideal - base) / 7);
}

function transposeMeasure(measure: Measure, delta: number, steps: number, n: number): Measure | null {
  const fifths = measure.activeKey.fifths + delta;
  if (fifths < MIN_FIFTHS || fifths > MAX_FIFTHS) return null;
  let failed = false;
  const beatCells = measure.beatCells.map((cell) => ({
    ...cell,
    events: cell.events.map((event): ScoreEvent => {
      if (event.kind !== 'note') return event;
      const pitch = transposePitch(event.pitch, steps, n);
      if (pitch === null) {
        failed = true;
        return event;
      }
      const moved = { ...event, pitch };
      if (event.chordTones !== undefined) {
        const tones: ChordTone[] = [];
        for (const tone of event.chordTones) {
          const toneMoved = transposePitch(tone.pitch, steps, n);
          if (toneMoved === null) {
            failed = true;
            return event;
          }
          tones.push({ ...tone, pitch: toneMoved });
        }
        moved.chordTones = tones;
      }
      return moved;
    }),
  }));
  if (failed) return null;
  return { ...measure, activeKey: { ...measure.activeKey, fifths }, beatCells };
}

function transposeWith(score: Score, delta: number, steps: number, n: number): Score | null {
  const parts: Part[] = [];
  for (const part of score.parts) {
    const measures: Measure[] = [];
    for (const measure of part.measures) {
      const moved = transposeMeasure(measure, delta, steps, n);
      if (moved === null) return null;
      measures.push(moved);
    }
    parts.push({ ...part, measures });
  }
  return { ...score, parts };
}

/** Transposed score and the key it starts in, or null when the shift is not available. */
function transposeDetailed(score: Score, n: number): { score: Score; key: KeySignature } | null {
  if (!Number.isInteger(n) || n < MIN_SHIFT || n > MAX_SHIFT) return null;
  const first = firstKeyOf(score);
  if (first === null) return null;
  if (n === 0) return { score, key: first };
  const delta = targetFifths(first.fifths, n) - first.fifths;
  // The other enharmonic spelling of the same interval moves 12 fifths the other way and changes
  // the letter steps by one; nearestSteps picks it automatically for the new delta.
  for (const candidate of [delta, delta - 12, delta + 12]) {
    const steps = nearestSteps(mod(4 * candidate, 7), n);
    const moved = transposeWith(score, candidate, steps, n);
    if (moved !== null) return { score: moved, key: { ...first, fifths: first.fifths + candidate } };
  }
  return null;
}

/**
 * Returns a new Score with every pitch and key signature moved by `semitones` (-6..+6), or null
 * when that shift is not available (out-of-range shift, empty score, or a key or pitch that cannot
 * be spelled with at most seven accidentals and double sharps/flats). Shift 0 returns `score`.
 */
export function transposeScore(score: Score, semitones: number): Score | null {
  return transposeDetailed(score, semitones)?.score ?? null;
}

export interface ShiftOption {
  shift: number;
  /** Key at the start of the transposed score; null when not available. */
  key: KeySignature | null;
  available: boolean;
}

/** One entry per shift from -6 to +6, in ascending order. */
export function availableShifts(score: Score): ShiftOption[] {
  const options: ShiftOption[] = [];
  for (let shift = MIN_SHIFT; shift <= MAX_SHIFT; shift++) {
    const result = transposeDetailed(score, shift);
    options.push({ shift, key: result?.key ?? null, available: result !== null });
  }
  return options;
}
