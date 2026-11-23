import { describe, expect, it } from 'vitest';
import { AccidentalState, BASS, TREBLE, cancellationMarks, ledgerPositions, keySignatureMarks, staffClef, staffPosition, stemDirectionFor } from '../staffGeometry.ts';

describe('staff positions', () => {
  it('places pitches for each clef', () => {
    expect(staffPosition({ step: 'G', octave: 4 }, TREBLE)).toBe(2);
    expect(staffPosition({ step: 'E', octave: 4 }, TREBLE)).toBe(0);
    expect(staffPosition({ step: 'C', octave: 4 }, TREBLE)).toBe(-2);
    expect(staffPosition({ step: 'F', octave: 3 }, BASS)).toBe(6);
    expect(staffPosition({ step: 'C', octave: 4 }, BASS)).toBe(10);
    const alto = staffClef({ sign: 'C', line: 3, octaveChange: 0 });
    expect(staffPosition({ step: 'C', octave: 4 }, alto)).toBe(4);
    const tenor = staffClef({ sign: 'C', line: 4, octaveChange: 0 });
    expect(staffPosition({ step: 'C', octave: 4 }, tenor)).toBe(6);
    const treble8 = staffClef({ sign: 'G', line: 2, octaveChange: -1 });
    expect(staffPosition({ step: 'G', octave: 3 }, treble8)).toBe(2);
  });
  it('substitutes treble for signs it cannot draw', () => {
    expect(staffClef({ sign: 'TAB', line: null, octaveChange: 0 }).substituted).toBe(true);
    expect(staffClef({ sign: 'percussion', line: null, octaveChange: 0 }).glyph).toBe('percussion');
  });
  it('lists ledger lines outside the staff', () => {
    expect(ledgerPositions(-2)).toEqual([-2]);
    expect(ledgerPositions(-3)).toEqual([-2]);
    expect(ledgerPositions(-4)).toEqual([-2, -4]);
    expect(ledgerPositions(10)).toEqual([10]);
    expect(ledgerPositions(12)).toEqual([10, 12]);
    expect(ledgerPositions(4)).toEqual([]);
  });
  it('chooses stem direction from the middle line', () => {
    expect(stemDirectionFor([2])).toBe('up');
    expect(stemDirectionFor([4])).toBe('down');
    expect(stemDirectionFor([6])).toBe('down');
    expect(stemDirectionFor([0, 5])).toBe('up');
  });
});

describe('key signatures', () => {
  it('puts sharps and flats on the usual lines in treble and bass', () => {
    expect(keySignatureMarks(2, TREBLE).map((m) => m.position)).toEqual([8, 5]);
    expect(keySignatureMarks(-2, TREBLE).map((m) => m.position)).toEqual([4, 7]);
    expect(keySignatureMarks(1, BASS)[0]?.position).toBe(6);
    expect(keySignatureMarks(-1, BASS)[0]?.position).toBe(2);
    expect(keySignatureMarks(7, TREBLE)).toHaveLength(7);
    expect(keySignatureMarks(0, TREBLE)).toEqual([]);
  });
  it('cancels with naturals only what disappears', () => {
    expect(cancellationMarks(3, 1, TREBLE)).toHaveLength(2);
    expect(cancellationMarks(2, -1, TREBLE)).toHaveLength(2);
    expect(cancellationMarks(1, 3, TREBLE)).toHaveLength(0);
  });
});

describe('accidentals', () => {
  it('prints only what the key and the bar do not already give', () => {
    const s = new AccidentalState({ fifths: 1 });
    expect(s.next({ step: 'F', alter: 1, octave: 4 })).toBeNull();
    expect(s.next({ step: 'F', alter: 0, octave: 4 })).toBe('natural');
    expect(s.next({ step: 'F', alter: 0, octave: 4 })).toBeNull();
    expect(s.next({ step: 'F', alter: 1, octave: 5 })).toBeNull();
    expect(s.next({ step: 'C', alter: 1, octave: 4 })).toBe('sharp');
    expect(s.next({ step: 'C', alter: 1, octave: 4 })).toBeNull();
    expect(s.next({ step: 'B', alter: -1, octave: 4 })).toBe('flat');
    expect(s.next({ step: 'G', alter: 2, octave: 4 })).toBe('double-sharp');
  });
});
