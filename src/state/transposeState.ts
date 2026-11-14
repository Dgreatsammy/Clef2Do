// Transposition shift for the loaded score (transpose-print Req 2.4; D-037). Pure: no React or DOM.
import type { Score } from '../music/types.ts';

export interface TransposeState {
  /** The score the shift was chosen for. A different score means the shift no longer applies. */
  forScore: Score | null;
  /** Semitones, -6..+6; 0 is the original key. */
  shift: number;
}

export type TransposeAction = { type: 'set'; score: Score; shift: number } | { type: 'reset' };

export const initialTransposeState: TransposeState = { forScore: null, shift: 0 };

export function transposeReducer(_state: TransposeState, action: TransposeAction): TransposeState {
  switch (action.type) {
    case 'set':
      return { forScore: action.score, shift: Number.isInteger(action.shift) ? action.shift : 0 };
    case 'reset':
      return initialTransposeState;
  }
}

/** The shift in force for `score`: 0 unless it was chosen for this very score (a new import resets it). */
export function shiftFor(state: TransposeState, score: Score | null): number {
  return score !== null && state.forScore === score ? state.shift : 0;
}
