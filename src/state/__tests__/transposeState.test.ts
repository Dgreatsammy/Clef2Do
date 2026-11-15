import { describe, it, expect } from 'vitest';
import type { Score } from '../../music/types.ts';
import { initialTransposeState, shiftFor, transposeReducer } from '../transposeState.ts';

const a: Score = { title: 'A', repeatMeasures: [], parts: [] };
const b: Score = { title: 'B', repeatMeasures: [], parts: [] };

describe('transposeState', () => {
  it('starts at 0', () => {
    expect(shiftFor(initialTransposeState, a)).toBe(0);
    expect(shiftFor(initialTransposeState, null)).toBe(0);
  });

  it('applies the shift to the score it was chosen for only', () => {
    const state = transposeReducer(initialTransposeState, { type: 'set', score: a, shift: 3 });
    expect(shiftFor(state, a)).toBe(3);
    expect(shiftFor(state, b)).toBe(0);
    expect(shiftFor(state, null)).toBe(0);
  });

  it('resets to 0', () => {
    const state = transposeReducer({ forScore: a, shift: -2 }, { type: 'reset' });
    expect(shiftFor(state, a)).toBe(0);
  });

  it('ignores a non-integer shift', () => {
    expect(transposeReducer(initialTransposeState, { type: 'set', score: a, shift: 1.5 }).shift).toBe(0);
  });
});
