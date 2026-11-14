// Sole entry point of the movable-do engine (D-005, D-011, D-034).
// Output is display-neutral: scale degree + chromatic alteration, never syllable strings.
// Pure and synchronous; never mutates its input.
import type { KeySignature, Pitch, Score } from '../types.ts';
import { majorDegree, majorTonic } from './majorKey.ts';

export type SolfaResult =
  | {
      kind: 'degree';
      degree: 1 | 2 | 3 | 4 | 5 | 6 | 7;
      /** Semitones relative to the diatonic pitch of that degree (0 = diatonic). */
      alteration: number;
      /** True when the key's mode was 'unknown' and was converted as major (D-034). */
      modeAssumed: boolean;
    }
  | { kind: 'unsupported'; reason: 'minor-key' | 'microtonal' };

export interface SolfaRest {
  kind: 'rest';
}

export type SolfaEvent = SolfaResult | SolfaRest;

/** Parallel to BeatCell: events[i] corresponds to Score cell events[i]. */
export interface SolfaBeatCell {
  beatIndex: number;
  events: SolfaEvent[];
}

/** Parallel to Measure. */
export interface SolfaMeasure {
  number: string;
  beatCells: SolfaBeatCell[];
}

/** Parallel to Part. */
export interface SolfaPart {
  id: string;
  measures: SolfaMeasure[];
}

/** parts[i].measures[j].beatCells[k].events[m] corresponds to the same indices in the Score. */
export interface SolfaScore {
  parts: SolfaPart[];
}

export function solfaForPitch(pitch: Pitch, key: KeySignature): SolfaResult {
  if (key.mode === 'minor') return { kind: 'unsupported', reason: 'minor-key' };
  if (!Number.isInteger(pitch.alter)) return { kind: 'unsupported', reason: 'microtonal' };
  const { degree, alteration } = majorDegree(pitch, majorTonic(key.fifths));
  return { kind: 'degree', degree, alteration, modeAssumed: key.mode === 'unknown' };
}

export function solfaForScore(score: Score): SolfaScore {
  return {
    parts: score.parts.map((part) => ({
      id: part.id,
      measures: part.measures.map((measure) => ({
        number: measure.number,
        beatCells: measure.beatCells.map((cell) => ({
          beatIndex: cell.beatIndex,
          events: cell.events.map((event): SolfaEvent =>
            event.kind === 'rest' ? { kind: 'rest' } : solfaForPitch(event.pitch, measure.activeKey),
          ),
        })),
      })),
    })),
  };
}
