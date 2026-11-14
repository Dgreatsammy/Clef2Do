import { describe, it, expect } from 'vitest';
import type { Pitch } from '../types.ts';
import { majorDegree, majorTonic } from '../solfa/majorKey.ts';

/** Independently written, correctly spelled major scales (# sharp, b flat) for fifths -7..+7. */
const SCALES: ReadonlyArray<readonly [number, string]> = [
  [-7, 'Cb Db Eb Fb Gb Ab Bb'],
  [-6, 'Gb Ab Bb Cb Db Eb F'],
  [-5, 'Db Eb F Gb Ab Bb C'],
  [-4, 'Ab Bb C Db Eb F G'],
  [-3, 'Eb F G Ab Bb C D'],
  [-2, 'Bb C D Eb F G A'],
  [-1, 'F G A Bb C D E'],
  [0, 'C D E F G A B'],
  [1, 'G A B C D E F#'],
  [2, 'D E F# G A B C#'],
  [3, 'A B C# D E F# G#'],
  [4, 'E F# G# A B C# D#'],
  [5, 'B C# D# E F# G# A#'],
  [6, 'F# G# A# B C# D# E#'],
  [7, 'C# D# E# F# G# A# B#'],
];

function parse(spelling: string, octave: number): Pitch {
  const step = spelling.charAt(0) as Pitch['step'];
  const accidental = spelling.slice(1);
  return { step, alter: accidental === '#' ? 1 : accidental === 'b' ? -1 : 0, octave };
}

describe('majorTonic', () => {
  const expected: ReadonlyArray<readonly [number, string, number, number]> = [
    // fifths, letter, pitch class, alter
    [-7, 'C', 11, -1],
    [-6, 'G', 6, -1],
    [-5, 'D', 1, -1],
    [-4, 'A', 8, -1],
    [-3, 'E', 3, -1],
    [-2, 'B', 10, -1],
    [-1, 'F', 5, 0],
    [0, 'C', 0, 0],
    [1, 'G', 7, 0],
    [2, 'D', 2, 0],
    [3, 'A', 9, 0],
    [4, 'E', 4, 0],
    [5, 'B', 11, 0],
    [6, 'F', 6, 1],
    [7, 'C', 1, 1],
  ];
  for (const [fifths, letter, pitchClass, alter] of expected) {
    it(`fifths ${fifths} has tonic ${letter} (pc ${pitchClass}, alter ${alter})`, () => {
      expect(majorTonic(fifths)).toEqual({ letter, pitchClass, alter });
    });
  }

  it('rejects out-of-range and non-integer fifths', () => {
    expect(() => majorTonic(8)).toThrow(RangeError);
    expect(() => majorTonic(-8)).toThrow(RangeError);
    expect(() => majorTonic(0.5)).toThrow(RangeError);
  });
});

describe('majorDegree: all 15 key signatures x 7 diatonic notes', () => {
  for (const [fifths, scale] of SCALES) {
    const spellings = scale.split(' ');
    it(`fifths ${fifths}: ${scale}`, () => {
      expect(spellings).toHaveLength(7);
      const tonic = majorTonic(fifths);
      spellings.forEach((spelling, i) => {
        // Vary the octave by position so octave independence is exercised.
        for (const octave of [2, 4, 6]) {
          const result = majorDegree(parse(spelling, octave + (i % 2)), tonic);
          expect(result).toEqual({ degree: i + 1, alteration: 0 });
        }
      });
    });
  }

  it('gives the same result in every octave 0-9', () => {
    const tonic = majorTonic(2); // D major
    for (let octave = 0; octave <= 9; octave++) {
      expect(majorDegree({ step: 'F', alter: 1, octave }, tonic)).toEqual({ degree: 3, alteration: 0 });
      expect(majorDegree({ step: 'F', alter: 0, octave }, tonic)).toEqual({ degree: 3, alteration: -1 });
    }
  });
});
