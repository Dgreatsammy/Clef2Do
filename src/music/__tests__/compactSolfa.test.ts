// Compact-style chromatic vocabulary and Do-based minor reading (D-054). Expected values are written by hand
// from the approved table, not computed with the code under test.
import { describe, expect, it } from 'vitest';
import { compactSolfaForPitch, solfaForPitch } from '../solfa/convert.ts';
import { majorTonic, minorTonic } from '../solfa/majorKey.ts';
import { COMPACT_CHROMATIC_SYLLABLES, COMPACT_SYLLABLES, compactSyllableFor } from '../solfa/syllables.ts';
import type { KeySignature, Pitch } from '../types.ts';

const p = (step: Pitch['step'], alter = 0, octave = 4): Pitch => ({ step, alter, octave });
const major = (fifths: number): KeySignature => ({ fifths, mode: 'major' });
const minor = (fifths: number): KeySignature => ({ fifths, mode: 'minor' });

/** What the compact style shows for a pitch: the syllable, or 'UNSUPPORTED', or 'MICRO'. */
function show(pitch: Pitch, key: KeySignature): string {
  const r = compactSolfaForPitch(pitch, key);
  if (r.kind === 'syllable') return r.syllable;
  return r.kind === 'microtonal' ? 'MICRO' : 'UNSUPPORTED';
}

describe('minorTonic', () => {
  // [fifths, letter, alter, pitch class], written by hand: the 6th degree of the relative major.
  const TABLE: [number, string, number, number][] = [
    [-7, 'A', -1, 8], [-6, 'E', -1, 3], [-5, 'B', -1, 10], [-4, 'F', 0, 5], [-3, 'C', 0, 0], [-2, 'G', 0, 7], [-1, 'D', 0, 2],
    [0, 'A', 0, 9], [1, 'E', 0, 4], [2, 'B', 0, 11], [3, 'F', 1, 6], [4, 'C', 1, 1], [5, 'G', 1, 8], [6, 'D', 1, 3], [7, 'A', 1, 10],
  ];
  for (const [fifths, letter, alter, pitchClass] of TABLE) {
    it(`${fifths} fifths: ${letter}${['♭', '', '♯'][alter + 1]} minor`, () => {
      expect(minorTonic(fifths)).toEqual({ letter, alter, pitchClass });
    });
  }

  it('is the 6th degree of the major scale of the same key signature', () => {
    for (let f = -7; f <= 7; f++) {
      const m = majorTonic(f);
      expect(minorTonic(f).pitchClass).toBe((m.pitchClass + 9) % 12);
    }
  });

  it('rejects a key signature outside -7..7 like majorTonic does', () => {
    expect(() => minorTonic(8)).toThrow(RangeError);
    expect(() => minorTonic(-8)).toThrow(RangeError);
    expect(() => minorTonic(1.5)).toThrow(RangeError);
  });
});

describe('approved vocabulary', () => {
  it('has exactly the nine approved chromatic syllables (D-054, plus me from D-102), spelled exactly', () => {
    expect(COMPACT_CHROMATIC_SYLLABLES).toEqual({
      '1,1': 'de', '2,1': 'ri', '3,1': 'me', '4,1': 'fi', '5,1': 'se', '6,1': 'le', '3,-1': 'moh', '6,-1': 'loh', '7,-1': 'toh',
    });
    expect([...COMPACT_SYLLABLES].sort()).toEqual(['d', 'de', 'f', 'fi', 'l', 'le', 'loh', 'm', 'me', 'moh', 'r', 'ri', 's', 'se', 't', 'toh']);
  });

  it('maps each (degree, alteration) as approved, and nothing else', () => {
    expect(compactSyllableFor(1, 1)).toBe('de');
    expect(compactSyllableFor(2, 1)).toBe('ri');
    expect(compactSyllableFor(3, 1)).toBe('me'); // D-102: raised Mi, by spelling
    expect(compactSyllableFor(4, 0)).toBe('f'); // a natural Fa stays f
    expect(compactSyllableFor(4, 1)).toBe('fi');
    expect(compactSyllableFor(5, 1)).toBe('se');
    expect(compactSyllableFor(6, 1)).toBe('le');
    expect(compactSyllableFor(3, -1)).toBe('moh');
    expect(compactSyllableFor(6, -1)).toBe('loh');
    expect(compactSyllableFor(7, -1)).toBe('toh');
    // the other enharmonic readings stay
    expect(compactSyllableFor(7, 1)).toBe('d');
    expect(compactSyllableFor(4, -1)).toBe('m');
    expect(compactSyllableFor(1, -1)).toBe('t');
    // no approved mapping: lowered Re, lowered Sol, doubles
    expect(compactSyllableFor(2, -1)).toBeNull();
    expect(compactSyllableFor(5, -1)).toBeNull();
    for (const degree of [1, 2, 3, 4, 5, 6, 7] as const) {
      for (const alteration of [-2, 2, 3, -3]) expect(compactSyllableFor(degree, alteration)).toBeNull();
    }
    for (const bad of ['re', 'ra', 'tah', 'so', 'tah', 'di', 'si', 'li']) {
      expect(COMPACT_SYLLABLES).not.toContain(bad);
    }
  });
});

describe('compactSolfaForPitch: major keys', () => {
  it('C major: every approved chromatic syllable', () => {
    expect(show(p('C', 1), major(0))).toBe('de');
    expect(show(p('D', 1), major(0))).toBe('ri');
    expect(show(p('F', 1), major(0))).toBe('fi');
    expect(show(p('G', 1), major(0))).toBe('se');
    expect(show(p('A', 1), major(0))).toBe('le');
    expect(show(p('E', -1), major(0))).toBe('moh');
    expect(show(p('A', -1), major(0))).toBe('loh');
    expect(show(p('B', -1), major(0))).toBe('toh');
  });

  it('C major: diatonic readings are unchanged; raised Mi reads me (D-102); the other enharmonic readings stay', () => {
    expect(['C', 'D', 'E', 'F', 'G', 'A', 'B'].map((s) => show(p(s as Pitch['step']), major(0)))).toEqual(['d', 'r', 'm', 'f', 's', 'l', 't']);
    expect(show(p('E', 1), major(0))).toBe('me'); // D-102: a note spelled as raised Mi
    expect(show(p('F', 0), major(0))).toBe('f'); // a natural F is still f
    expect(show(p('B', 1), major(0))).toBe('d');
    expect(show(p('F', -1), major(0))).toBe('m');
    expect(show(p('C', -1), major(0))).toBe('t');
  });

  it('D-102: raised Mi is read against the key, in any key, with the register of the letter E (as m)', () => {
    // F major (Do = F): A♯ is raised Mi; A natural is plain m.
    expect(show(p('A', 1), major(-1))).toBe('me');
    expect(show(p('A', 0), major(-1))).toBe('m');
    // G major (Do = G): B♯ is raised Mi; C♯... is fi, C natural is f.
    expect(show(p('B', 1), major(1))).toBe('me');
    expect(show(p('C', 0), major(1))).toBe('f');
    // E♭ major (Do = E♭): G♯ is raised Mi; A♭ is f.
    expect(show(p('G', 1), major(-3))).toBe('me');
    expect(show(p('A', -1), major(-3))).toBe('f');
    // Do-based minor (A minor, Do = A): the plain third is C♯ (m), C natural is moh, and raised Mi is C double sharp.
    expect(show(p('C', 1), { fifths: 0, mode: 'minor' })).toBe('m');
    expect(show(p('C', 0), { fifths: 0, mode: 'minor' })).toBe('moh');
    expect(show(p('C', 2), { fifths: 0, mode: 'minor' })).toBe('me');
    // The register is that of the written letter, so me sits exactly where m would (E♯4 and E4 share an octave).
    const reg = (pitch: Pitch) => {
      const r = compactSolfaForPitch(pitch, major(0), { referenceMedian: 60 });
      return r.kind === 'syllable' ? r.register : null;
    };
    expect(reg({ step: 'E', alter: 1, octave: 4 })).toBe(reg({ step: 'E', alter: 0, octave: 4 }));
    expect(reg({ step: 'E', alter: 1, octave: 5 })).toBe(reg({ step: 'E', alter: 0, octave: 5 }));
    expect(reg({ step: 'E', alter: 1, octave: 3 })).toBe(reg({ step: 'E', alter: 0, octave: 3 }));
  });

  it('C major: no approved mapping is not invented or replaced by a neighbour', () => {
    expect(show(p('D', -1), major(0))).toBe('UNSUPPORTED');
    expect(show(p('G', -1), major(0))).toBe('UNSUPPORTED');
    expect(show(p('C', 2), major(0))).toBe('UNSUPPORTED');
    expect(show(p('D', -2), major(0))).toBe('UNSUPPORTED');
    expect(show(p('F', 2), major(0))).toBe('UNSUPPORTED');
    expect(compactSolfaForPitch(p('D', -1), major(0))).toEqual({ kind: 'not-yet-supported', reason: 'no-approved-syllable', degree: 2, alteration: -1, register: 0 });
  });

  it('key signatures with accidentals: the reference moves with Do', () => {
    // G major (Do = G): F♯ is plain ti, F natural is lowered Ti.
    expect(show(p('F', 1), major(1))).toBe('t');
    expect(show(p('F', 0), major(1))).toBe('toh');
    expect(show(p('C', 1), major(1))).toBe('fi');
    // F major (Do = F): B♭ is plain fa; B natural is raised Fa.
    expect(show(p('B', -1), major(-1))).toBe('f');
    expect(show(p('B', 0), major(-1))).toBe('fi');
    // E♭ major (Do = E♭): A♭ plain fa, A natural fi, G♭ moh, C♭ loh.
    expect(show(p('A', -1), major(-3))).toBe('f');
    expect(show(p('A', 0), major(-3))).toBe('fi');
    expect(show(p('G', -1), major(-3))).toBe('moh');
    expect(show(p('C', -1), major(-3))).toBe('loh');
    // F♯ major (6 sharps, Do = F♯): E♯ is plain ti, E natural toh, F natural is lowered Do = ti.
    expect(show(p('E', 1), major(6))).toBe('t');
    expect(show(p('E', 0), major(6))).toBe('toh');
    expect(show(p('F', 0), major(6))).toBe('t');
  });

  it('unknown mode is read as major, with modeAssumed set', () => {
    const r = compactSolfaForPitch(p('F', 1), { fifths: 0, mode: 'unknown' });
    expect(r).toEqual({ kind: 'syllable', syllable: 'fi', degree: 4, alteration: 1, modeAssumed: true, register: 0 });
    expect(compactSolfaForPitch(p('F', 1), major(0))).toMatchObject({ modeAssumed: false });
  });
});

describe('compactSolfaForPitch: minor keys are Do-based on the minor tonic', () => {
  const scale = (letters: Pitch[], key: KeySignature): string[] => letters.map((x) => show(x, key));
  const NATURAL = 'd r moh f s loh toh d'.split(' ');

  it('A minor natural scale: d r moh f s loh toh d', () => {
    expect(scale([p('A'), p('B'), p('C'), p('D'), p('E'), p('F'), p('G'), p('A', 0, 5)], minor(0))).toEqual(NATURAL);
  });

  it('E minor (1 sharp) natural scale', () => {
    expect(scale([p('E'), p('F', 1), p('G'), p('A'), p('B'), p('C'), p('D'), p('E', 0, 5)], minor(1))).toEqual(NATURAL);
  });

  it('C minor (3 flats) natural scale', () => {
    expect(scale([p('C'), p('D'), p('E', -1), p('F'), p('G'), p('A', -1), p('B', -1), p('C', 0, 5)], minor(-3))).toEqual(NATURAL);
  });

  it('A♭ minor (7 flats) and A♯ minor (7 sharps) natural scales', () => {
    expect(scale([p('A', -1), p('B', -1), p('C', -1), p('D', -1), p('E', -1), p('F', -1), p('G', -1)], minor(-7))).toEqual(NATURAL.slice(0, 7));
    expect(scale([p('A', 1), p('B', 1), p('C', 1), p('D', 1), p('E', 1), p('F', 1), p('G', 1)], minor(7))).toEqual(NATURAL.slice(0, 7));
  });

  it('raised seventh (harmonic) is plain t and raised sixth (melodic) is plain l', () => {
    expect(show(p('G', 1), minor(0))).toBe('t');
    expect(show(p('F', 1), minor(0))).toBe('l');
    expect(show(p('D', 1), minor(1))).toBe('t'); // E minor: raised 7th is D♯
    expect(show(p('C', 1), minor(1))).toBe('l'); // E minor: raised 6th is C♯
  });

  it('the same syllables apply as in major, decided from the pitch (A minor, Do = A)', () => {
    expect(show(p('A', 1), minor(0))).toBe('de');
    expect(show(p('B', 1), minor(0))).toBe('ri');
    expect(show(p('D', 1), minor(0))).toBe('fi');
    expect(show(p('E', 1), minor(0))).toBe('se');
    expect(show(p('F', 2), minor(0))).toBe('le');
    expect(show(p('C', 0), minor(0))).toBe('moh');
    expect(show(p('F', 0), minor(0))).toBe('loh');
    expect(show(p('G', 0), minor(0))).toBe('toh');
  });

  it('minor: lowered Re (B♭ in A minor) and lowered Sol (E♭) have no approved syllable', () => {
    expect(show(p('B', -1), minor(0))).toBe('UNSUPPORTED');
    expect(show(p('E', -1), minor(0))).toBe('UNSUPPORTED');
    expect(show(p('A', 2), minor(0))).toBe('UNSUPPORTED');
  });

  it('a minor key is read by its own tonic, not by the major key with the same signature', () => {
    // 0 fifths: C is plain Do in C major but lowered Mi in A minor.
    expect(show(p('C'), major(0))).toBe('d');
    expect(show(p('C'), minor(0))).toBe('moh');
  });

  it('does not touch the standard engine: solfaForPitch still refuses minor keys', () => {
    expect(solfaForPitch(p('A'), minor(0))).toEqual({ kind: 'unsupported', reason: 'minor-key', register: 0 });
    expect(solfaForPitch(p('C', 1), major(0))).toEqual({ kind: 'degree', degree: 1, alteration: 1, modeAssumed: false, register: 0 });
  });
});

describe('compactSolfaForPitch: microtones', () => {
  it('a non-integer alter stays microtonal in every mode', () => {
    expect(compactSolfaForPitch(p('C', 0.5), major(0))).toEqual({ kind: 'microtonal', register: 0 });
    // A minor: Do = A4, so C4 lies in the octave below (D-058).
    expect(compactSolfaForPitch(p('C', -0.5), minor(0))).toEqual({ kind: 'microtonal', register: -1 });
    expect(compactSolfaForPitch(p('C', 0.5), { fifths: 0, mode: 'unknown' })).toEqual({ kind: 'microtonal', register: 0 });
  });
});
