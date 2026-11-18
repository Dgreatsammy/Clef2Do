import { describe, it, expect } from 'vitest';
import type { Pitch } from '../../music/types.ts';
import type { SolfaResult } from '../../music/solfa/convert.ts';
import { solfaForPitch } from '../../music/solfa/convert.ts';
import { DIATONIC_SYLLABLES, syllableForDegree } from '../../music/solfa/syllables.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { formatNote, letterName, spokenLetterName } from '../formatNote.ts';

const p = (step: Pitch['step'], alter = 0, octave = 4): Pitch => ({ step, alter, octave });
const deg = (degree: 1 | 2 | 3 | 4 | 5 | 6 | 7, alteration: number, register = 0): SolfaResult => ({
  kind: 'degree',
  degree,
  alteration,
  modeAssumed: false,
  register,
});
const fmt = (r: SolfaResult, pitch: Pitch) => formatNote(r, pitch, DEFAULT_CONVENTIONS);

describe('syllables', () => {
  it('has the seven syllables with Sol', () => {
    expect(DIATONIC_SYLLABLES).toEqual(['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Ti']);
    expect(syllableForDegree(5)).toBe('Sol');
    expect(DIATONIC_SYLLABLES).not.toContain('So');
  });
});

describe('conventions', () => {
  it('records status and reference for each convention', () => {
    expect(DEFAULT_CONVENTIONS.fifthDegree).toEqual({ status: 'decided', ref: 'D-035', value: 'Sol' });
    expect(DEFAULT_CONVENTIONS.chromatic.ref).toBe('U-002');
    expect(DEFAULT_CONVENTIONS.chromatic.status).toBe('unresolved');
    // D-058 (owner's instruction): register marks d' / d, replace the hidden octave of D-019.
    expect(DEFAULT_CONVENTIONS.octave).toEqual({ status: 'decided', ref: 'D-058', value: 'curwen-marks' });
    for (const c of Object.values(DEFAULT_CONVENTIONS)) {
      expect(c.ref).toMatch(/^(D|U)-\d{3}$/);
    }
  });
});

describe('letterName', () => {
  it('uses musical accidental symbols', () => {
    expect(letterName(p('F', 1))).toBe('F♯');
    expect(letterName(p('B', -1))).toBe('B♭');
    expect(letterName(p('C', 2))).toBe('C𝄪');
    expect(letterName(p('E', -2))).toBe('E𝄫');
    expect(letterName(p('G'))).toBe('G');
  });
  it('shows a microtonal alter numerically, never rounded', () => {
    expect(letterName(p('C', 0.5))).toBe('C+0.5');
  });
  it('speaks accidentals as words', () => {
    expect(spokenLetterName(p('F', 1))).toBe('F sharp');
    expect(spokenLetterName(p('B', -1))).toBe('B flat');
  });
});

describe('formatNote', () => {
  it('shows diatonic syllables for alteration 0, with Sol on degree 5', () => {
    expect(fmt(deg(5, 0), p('D', 0))).toEqual({ text: 'Sol', short: 's', register: 0, kind: 'solfa', ariaLabel: 'Sol' });
    expect(fmt(deg(1, 0), p('C')).text).toBe('Do');
    expect(fmt(deg(7, 0), p('B')).text).toBe('Ti');
  });

  it('applies the enharmonic rule (Req 5.3)', () => {
    expect(fmt(deg(3, 1), p('E', 1)).text).toBe('Fa');
    expect(fmt(deg(7, 1, 1), p('B', 1)).text).toBe("Do'");
    expect(fmt(deg(4, -1), p('F', -1)).text).toBe('Mi');
    expect(fmt(deg(1, -1, -1), p('C', -1)).text).toBe('Ti,');
    expect(fmt(deg(3, 1), p('E', 1)).kind).toBe('solfa');
  });

  it('works end to end through the engine for enharmonic spellings', () => {
    const key = { fifths: 0, mode: 'major' as const };
    expect(fmt(solfaForPitch(p('E', 1), key), p('E', 1)).text).toBe('Fa');
    // B#4 sounds C5 and C-flat 4 sounds B3: the register follows the sounding pitch (D-058).
    expect(fmt(solfaForPitch(p('B', 1), key), p('B', 1)).text).toBe("Do'");
    expect(fmt(solfaForPitch(p('F', -1), key), p('F', -1)).text).toBe('Mi');
    expect(fmt(solfaForPitch(p('C', -1), key), p('C', -1)).text).toBe('Ti,');
  });

  it('shows other chromatic notes as letter names with an explanation', () => {
    const r = fmt(deg(4, 1), p('F', 1));
    expect(r.text).toBe('F♯');
    expect(r.kind).toBe('letter');
    expect(r.ariaLabel).toBe('F sharp, chromatic note: sol-fa not decided');
    expect(r.letterReason).toBe('chromatic');
    expect(r.title).toContain('not decided');
    expect(fmt(deg(7, -1), p('B', -1)).text).toBe('B♭');
    expect(fmt(deg(3, 2), p('E', 2)).kind).toBe('letter');
  });

  it('shows letter names for unsupported results', () => {
    const minor = fmt({ kind: 'unsupported', reason: 'minor-key', register: 0 }, p('A'));
    expect(minor.text).toBe('A');
    expect(minor.kind).toBe('letter');
    expect(minor.title).toContain('Minor-key');
    const micro = fmt({ kind: 'unsupported', reason: 'microtonal', register: 0 }, p('C', 0.5));
    expect(micro.kind).toBe('letter');
    expect(micro.text).toBe('C+0.5');
  });

  it('never outputs "So" for any degree, alteration or key', () => {
    for (let degree = 1; degree <= 7; degree++) {
      for (let alteration = -2; alteration <= 2; alteration++) {
        const r = fmt(deg(degree as 1, alteration), p('C', alteration));
        expect(r.text).not.toBe('So');
        expect(r.ariaLabel).not.toMatch(/\bSo\b/);
      }
    }
  });
});

describe('register marks (D-058)', () => {
  it('appends apostrophes for octaves up and commas for octaves down, in text, short and the spoken label', () => {
    expect(fmt(deg(1, 0, 1), p('C', 0, 5))).toMatchObject({ text: "Do'", short: "d'", ariaLabel: 'Do, upper octave', register: 1 });
    expect(fmt(deg(5, 0, -1), p('G', 0, 3))).toMatchObject({ text: 'Sol,', short: 's,', ariaLabel: 'Sol, lower octave' });
    expect(fmt(deg(1, 0, 2), p('C', 0, 6))).toMatchObject({ text: "Do''", short: "d''", ariaLabel: 'Do, two octaves up' });
    expect(fmt(deg(1, 0, -2), p('C', 0, 2))).toMatchObject({ text: 'Do,,', short: 'd,,', ariaLabel: 'Do, two octaves down' });
  });

  it('marks letter names and keeps the reason in the label', () => {
    const r = fmt(deg(4, 1, 1), p('F', 1, 5));
    expect(r.text).toBe("F♯'");
    expect(r.ariaLabel).toBe('F sharp, upper octave, chromatic note: sol-fa not decided');
    expect(fmt({ kind: 'unsupported', reason: 'minor-key', register: -1 }, p('A', 0, 3)).text).toBe('A,');
  });

  it('keeps the enharmonic note in the label after the register', () => {
    expect(fmt(deg(7, 1, 1), p('B', 1)).ariaLabel).toBe('Do, upper octave, written as B sharp');
  });
});
