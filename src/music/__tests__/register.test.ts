// Octave / register of a pitch against the tonic (D-058). Expected values are written by hand from the rule:
// register 0 = the tonic octave that begins on the tonic LETTER in scientific octave 4; +1 = d', -1 = d,.
import { describe, expect, it } from 'vitest';
import type { KeySignature, Pitch } from '../types.ts';
import { compactSolfaForPitch, solfaForPitch } from '../solfa/convert.ts';
import { REFERENCE_OCTAVE, diatonicStepsOf, referenceTonic, registerMarks, registerOf, registerSpoken, splitRegisterMarks } from '../solfa/register.ts';
import { MAJOR_DO, MINOR_DO } from '../../presentation/__tests__/registerOracle.ts';

const major = (fifths: number): KeySignature => ({ fifths, mode: 'major' });
const minor = (fifths: number): KeySignature => ({ fifths, mode: 'minor' });
const p = (step: Pitch['step'], alter = 0, octave = 4): Pitch => ({ step, alter, octave });
const reg = (pitch: Pitch, key: KeySignature): number => registerOf(pitch, key);
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

describe('registerOf: the reference register is the tonic letter in octave 4', () => {
  it('REFERENCE_OCTAVE is 4 (middle C octave)', () => {
    expect(REFERENCE_OCTAVE).toBe(4);
  });

  it('every major and minor tonic: Do in octave 4 is unmarked, octaves 2..6 are -2..+2', () => {
    for (const [table, mode] of [[MAJOR_DO, 'major'], [MINOR_DO, 'minor']] as const) {
      for (let fifths = -7; fifths <= 7; fifths++) {
        const [letter, alter] = table[fifths] as [string, number];
        const key: KeySignature = { fifths, mode };
        const tonic = referenceTonic(key);
        expect([tonic.letter, tonic.alter], `${mode} ${fifths}`).toEqual([letter, alter]);
        for (let octave = 2; octave <= 6; octave++) {
          expect(reg(p(letter as Pitch['step'], alter, octave), key), `${mode} ${fifths} Do in octave ${octave}`).toBe(octave - 4);
        }
      }
    }
  });

  it('every major and minor key: the seven letters from Do up are register 0, the letter below Do is -1, the one above the octave is +1', () => {
    for (const [table, mode] of [[MAJOR_DO, 'major'], [MINOR_DO, 'minor']] as const) {
      for (let fifths = -7; fifths <= 7; fifths++) {
        const [letter, tonicAlter] = table[fifths] as [string, number];
        const t = LETTERS.indexOf(letter as (typeof LETTERS)[number]);
        const NATURAL = [0, 2, 4, 5, 7, 9, 11];
        const OFFSETS = [0, 2, 4, 5, 7, 9, 11];
        // The accidental that makes each letter the plain major-scale degree above this Do (so no enharmonic reading applies).
        const alterOf = (k: number): number => {
          const natural = NATURAL[(t + k) % 7] as number;
          const wanted = ((NATURAL[t] as number) + tonicAlter + (OFFSETS[k] as number)) % 12;
          const diff = (((wanted - natural) % 12) + 12) % 12;
          return diff > 6 ? diff - 12 : diff;
        };
        const key: KeySignature = { fifths, mode };
        for (let k = 0; k < 7; k++) {
          const index = t + k; // position above the tonic letter in octave 4
          const step = LETTERS[index % 7] as Pitch['step'];
          const octave = 4 + Math.floor(index / 7);
          const alter = alterOf(k);
          expect(reg(p(step, alter, octave), key), `${mode} ${fifths}: degree ${k + 1}`).toBe(0);
          expect(reg(p(step, alter, octave - 1), key), `${mode} ${fifths}: degree ${k + 1} an octave lower`).toBe(-1);
          expect(reg(p(step, alter, octave + 1), key), `${mode} ${fifths}: degree ${k + 1} an octave higher`).toBe(1);
        }
      }
    }
  });
});

describe('ascending and descending scales (C major)', () => {
  const key = major(0);
  const asc: [Pitch, string][] = [
    [p('C'), 'd'], [p('D'), 'r'], [p('E'), 'm'], [p('F'), 'f'], [p('G'), 's'], [p('A'), 'l'], [p('B'), 't'], [p('C', 0, 5), "d'"],
  ];
  it('d r m f s l t d\'', () => {
    const shown = asc.map(([pitch]) => {
      const r = compactSolfaForPitch(pitch, key);
      if (r.kind !== 'syllable') throw new Error('syllable');
      return r.syllable + registerMarks(r.register);
    });
    expect(shown).toEqual(["d", 'r', 'm', 'f', 's', 'l', 't', "d'"]);
  });
  it("d' t l s f m r d", () => {
    const desc = [...asc].reverse().map(([pitch]) => {
      const r = compactSolfaForPitch(pitch, key);
      if (r.kind !== 'syllable') throw new Error('syllable');
      return r.syllable + registerMarks(r.register);
    });
    expect(desc).toEqual(["d'", 't', 'l', 's', 'f', 'm', 'r', 'd']);
  });
  it('the register depends only on the pitch, not on order or direction', () => {
    const shuffled = [p('C', 0, 5), p('G', 0, 3), p('C'), p('B', 0, 3), p('E', 0, 6), p('C', 0, 2)];
    expect(shuffled.map((x) => reg(x, key))).toEqual([1, -1, 0, -1, 2, -2]);
    expect([...shuffled].reverse().map((x) => reg(x, key))).toEqual([-2, 2, -1, 0, -1, 1]);
  });
  it('the same pitch class in octaves 2..6 is d,, d, d d\' d\'\'', () => {
    const marks = [2, 3, 4, 5, 6].map((o) => 'd' + registerMarks(reg(p('C', 0, o), key)));
    expect(marks).toEqual(['d,,', 'd,', 'd', "d'", "d''"]);
  });
  it('a lower tonic register: C3 is d,, E3 is m, and a melody below the tonic stays below', () => {
    expect(['C', 'E', 'G', 'B'].map((s) => reg(p(s as Pitch['step'], 0, 3), key))).toEqual([-1, -1, -1, -1]);
    expect(['C', 'E', 'G', 'B'].map((s) => reg(p(s as Pitch['step'], 0, 2), key))).toEqual([-2, -2, -2, -2]);
  });
  it('mid-melody crossing: s l t d\' r\' then back down to t l', () => {
    const line = [p('G'), p('A'), p('B'), p('C', 0, 5), p('D', 0, 5), p('B'), p('A')];
    expect(line.map((x) => reg(x, key))).toEqual([0, 0, 0, 1, 1, 0, 0]);
  });
});

describe('transposed keys and different tonics', () => {
  it('G major: Do = G4; D4 is s, (below), F#4 is t, , F#5 is t (inside G4..F#5)', () => {
    const key = major(1);
    expect(reg(p('G'), key)).toBe(0);
    expect(reg(p('D'), key)).toBe(-1);
    expect(reg(p('F', 1), key)).toBe(-1);
    expect(reg(p('F', 1, 5), key)).toBe(0);
    expect(reg(p('G', 0, 5), key)).toBe(1);
  });
  it('B-flat major: Do = Bb4; C5 is r, Bb3 is d, , A5 is t', () => {
    const key = major(-2);
    expect(reg(p('B', -1), key)).toBe(0);
    expect(reg(p('C', 0, 5), key)).toBe(0);
    expect(reg(p('A', 0, 5), key)).toBe(0);
    expect(reg(p('B', -1, 5), key)).toBe(1);
    expect(reg(p('B', -1, 3), key)).toBe(-1);
    expect(reg(p('C'), key)).toBe(-1);
  });
  it('F major: Do = F4; the whole octave F4..E5 is unmarked, E4 is m,', () => {
    const key = major(-1);
    expect([p('F'), p('G'), p('A'), p('B', -1), p('C', 0, 5), p('D', 0, 5), p('E', 0, 5)].map((x) => reg(x, key))).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(reg(p('E'), key)).toBe(-1);
    expect(reg(p('F', 0, 5), key)).toBe(1);
  });
  it('B major (5 sharps) and C-flat major: Do is the B or Cb of octave 4, by the spelled tonic letter', () => {
    expect(reg(p('B'), major(5))).toBe(0);
    expect(reg(p('C', 1, 5), major(5))).toBe(0); // C#5 is Re, above B4, inside B4..A#5
    expect(reg(p('B', 0, 5), major(5))).toBe(1);
    expect(reg(p('C', -1), major(-7))).toBe(0); // Cb4 = B3 sounding; by definition the reference Do of Cb major
    expect(reg(p('C', -1, 5), major(-7))).toBe(1);
  });
});

describe('enharmonic readings keep the SOUNDING register (D-058)', () => {
  const key = major(0);
  it('B#4 sounds C5 and is shown as Do: d\'', () => {
    expect(reg(p('B', 1), key)).toBe(1);
    expect(reg(p('B', 1, 3), key)).toBe(0); // B#3 sounds C4
  });
  it('Cb4 sounds B3 and is shown as Ti: t,', () => {
    expect(reg(p('C', -1), key)).toBe(-1);
    expect(reg(p('C', -1, 5), key)).toBe(0); // Cb5 sounds B4
  });
  it('E#4 = Fa and Fb4 = Mi stay in the register of their letters', () => {
    expect(reg(p('E', 1), key)).toBe(0);
    expect(reg(p('F', -1), key)).toBe(0);
    expect(reg(p('E', 1, 3), key)).toBe(-1);
  });
  it('the same holds in other keys: G major F##4 sounds G4 = Do', () => {
    expect(reg(p('F', 2), major(1))).toBe(0);
    expect(reg(p('A', -1, 4), major(-4))).toBe(0); // Ab major: Do itself
    expect(reg(p('G', 1, 3), major(-4))).toBe(-1); // G#3 = Ab3: d,
  });
  it('a note shown as a LETTER (no syllable) counts by its own letter, not by an enharmonic reading', () => {
    // C## 4 in C major: degree 1 +2, no syllable, shown as C𝄪: stays in octave 4's register.
    expect(reg(p('C', 2), key)).toBe(0);
    expect(reg(p('B', 2), key)).toBe(0);
  });
});

describe('chromatic syllables across the octave boundary (compact vocabulary)', () => {
  const show = (pitch: Pitch, key: KeySignature): string => {
    const r = compactSolfaForPitch(pitch, key);
    return r.kind === 'syllable' ? r.syllable + registerMarks(r.register) : `${r.kind}:${registerMarks(r.register)}`;
  };
  it('toh below d and de above d\' (C major)', () => {
    expect(show(p('B', -1, 3), major(0))).toBe('toh,');
    expect(show(p('B', -1), major(0))).toBe('toh');
    expect(show(p('C', 1), major(0))).toBe('de');
    expect(show(p('C', 1, 5), major(0))).toBe("de'");
    expect(show(p('C', 1, 3), major(0))).toBe('de,');
  });
  it('ri fi se le moh loh in both octaves', () => {
    expect(show(p('D', 1, 5), major(0))).toBe("ri'");
    expect(show(p('F', 1, 3), major(0))).toBe('fi,');
    expect(show(p('G', 1, 5), major(0))).toBe("se'");
    expect(show(p('A', 1, 3), major(0))).toBe('le,');
    expect(show(p('E', -1, 5), major(0))).toBe("moh'");
    expect(show(p('A', -1, 3), major(0))).toBe('loh,');
  });
  it('a note with no approved syllable still carries its register as a letter', () => {
    expect(show(p('D', -1, 5), major(0))).toBe("not-yet-supported:'");
    expect(show(p('D', -1, 3), major(0))).toBe('not-yet-supported:,');
  });
  it('minor key (A minor natural scale over two octaves): d r moh f s loh toh d\' r\' ... and the octave below', () => {
    const k = minor(0);
    const scale = [p('A', 0, 3), p('B', 0, 3), p('C', 0, 4), p('D', 0, 4), p('E', 0, 4), p('F', 0, 4), p('G', 0, 4),
      p('A', 0, 4), p('B', 0, 4), p('C', 0, 5), p('D', 0, 5), p('E', 0, 5), p('F', 0, 5), p('G', 0, 5), p('A', 0, 5)];
    expect(scale.map((x) => show(x, k))).toEqual(['d,', 'r,', 'moh,', 'f,', 's,', 'loh,', 'toh,', 'd', 'r', 'moh', 'f', 's', 'loh', 'toh', "d'"]);
  });
  it('minor keys: the standard engine reports the same register on its letter-name fallback', () => {
    expect(solfaForPitch(p('A', 0, 3), minor(0))).toMatchObject({ kind: 'unsupported', reason: 'minor-key', register: -1 });
    expect(solfaForPitch(p('A', 0, 5), minor(0))).toMatchObject({ register: 1 });
    expect(solfaForPitch(p('C', 0, 4), minor(-3))).toMatchObject({ register: 0 }); // C minor: Do = C4
  });
  it('microtonal pitches carry the register of their letter, in both engines', () => {
    expect(solfaForPitch(p('C', 0.5, 5), major(0))).toEqual({ kind: 'unsupported', reason: 'microtonal', register: 1 });
    expect(compactSolfaForPitch(p('C', -0.5, 3), major(0))).toEqual({ kind: 'microtonal', register: -1 });
  });
});

describe('transposing parts: the register is that of the SOUNDING pitch (D-050, D-058)', () => {
  const C = major(0);
  it('horn in F (diatonic -4, chromatic -7): written C5 sounds F4 in F = d, not d\'', () => {
    const horn = { diatonic: -4, chromatic: -7, octaveChange: 0 };
    expect(registerOf(p('C', 0, 5), C, { transpose: horn })).toBe(0);
    expect(registerOf(p('C', 0, 4), C, { transpose: horn })).toBe(-1); // sounds F3
    expect(registerOf(p('B', 0, 5), C, { transpose: horn })).toBe(0); // sounds E4: Ti... still inside F4..E5
    expect(registerOf(p('C', 0, 6), C, { transpose: horn })).toBe(1); // sounds F5
    // The degree is still the written one (C = Do): the engine does not change it.
    expect(solfaForPitch(p('C', 0, 5), C, { transpose: horn })).toMatchObject({ degree: 1, alteration: 0, register: 0 });
  });
  it('B-flat clarinet with <diatonic> or without it gives the same register', () => {
    const withDiatonic = { diatonic: -1, chromatic: -2, octaveChange: 0 };
    const without = { diatonic: null, chromatic: -2, octaveChange: 0 };
    for (const octave of [3, 4, 5, 6]) {
      for (const step of LETTERS) {
        expect(registerOf(p(step, 0, octave), C, { transpose: without })).toBe(registerOf(p(step, 0, octave), C, { transpose: withDiatonic }));
      }
    }
    // Written D4 sounds C4: r, against the sounding tonic Bb3.. i.e. one octave below Bb4.
    expect(registerOf(p('D'), C, { transpose: withDiatonic })).toBe(-1);
    expect(registerOf(p('D', 0, 5), C, { transpose: withDiatonic })).toBe(0);
  });
  it('tenor written an octave up (octave-change -1): written G4 sounds G3 = s,', () => {
    const tenor = { diatonic: 0, chromatic: 0, octaveChange: -1 };
    expect(registerOf(p('G'), C, { transpose: tenor })).toBe(-1);
    expect(registerOf(p('C', 0, 5), C, { transpose: tenor })).toBe(0); // sounds C4
    expect(registerOf(p('C'), C, { transpose: tenor })).toBe(-1);
    expect(registerOf(p('C', 0, 3), C, { transpose: { diatonic: null, chromatic: 0, octaveChange: -1 } })).toBe(-2);
  });
  it('piccolo (octave-change +1) and double bass (octave-change -1)', () => {
    expect(registerOf(p('C', 0, 4), C, { transpose: { diatonic: 0, chromatic: 0, octaveChange: 1 } })).toBe(1);
    expect(registerOf(p('C', 0, 2), C, { transpose: { diatonic: 0, chromatic: 0, octaveChange: -1 } })).toBe(-3);
  });
  it('alto sax in E-flat (-5, -9), written key G major: written G4 sounds B-flat 3 = Do of the sounding key, one octave down: d,', () => {
    const alto = { diatonic: -5, chromatic: -9, octaveChange: 0 };
    expect(registerOf(p('G'), major(1), { transpose: alto })).toBe(-1);
    expect(registerOf(p('G', 0, 5), major(1), { transpose: alto })).toBe(0); // sounds Bb4
  });
  it('diatonicStepsOf', () => {
    expect(diatonicStepsOf({ diatonic: -4, chromatic: -7, octaveChange: 0 })).toBe(-4);
    expect(diatonicStepsOf({ diatonic: null, chromatic: -7, octaveChange: 0 })).toBe(-4);
    expect(diatonicStepsOf({ diatonic: null, chromatic: -2, octaveChange: 0 })).toBe(-1);
    expect(diatonicStepsOf({ diatonic: null, chromatic: -9, octaveChange: 0 })).toBe(-5);
    expect(diatonicStepsOf({ diatonic: null, chromatic: 2, octaveChange: 0 })).toBe(1);
    expect(diatonicStepsOf({ diatonic: 0, chromatic: 0, octaveChange: -1 })).toBe(-7);
    expect(diatonicStepsOf({ diatonic: null, chromatic: -14, octaveChange: 0 })).toBe(-8);
    expect(diatonicStepsOf({ diatonic: null, chromatic: 12, octaveChange: 0 })).toBe(7);
  });
});

describe('marks, words and splitting', () => {
  it('registerMarks: apostrophes up, commas down, none for 0; never mixed', () => {
    expect([2, 1, 0, -1, -2].map(registerMarks)).toEqual(["''", "'", '', ',', ',,']);
    expect(() => registerMarks(0.5)).toThrow(RangeError);
  });
  it('registerSpoken', () => {
    expect([0, 1, -1, 2, -2, 3].map(registerSpoken)).toEqual(['', 'upper octave', 'lower octave', 'two octaves up', 'two octaves down', 'three octaves up']);
  });
  it('splitRegisterMarks', () => {
    expect(splitRegisterMarks("Do'")).toEqual({ base: 'Do', marks: "'" });
    expect(splitRegisterMarks('moh,,')).toEqual({ base: 'moh', marks: ',,' });
    expect(splitRegisterMarks('F♯')).toEqual({ base: 'F♯', marks: '' });
    expect(splitRegisterMarks("F♯''")).toEqual({ base: 'F♯', marks: "''" });
  });
});
