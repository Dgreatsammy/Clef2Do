import { describe, expect, it } from 'vitest';
import type { Measure, Part, Pitch, VoiceSplit } from '../../types.ts';
import { sourceVoiceLabel } from '../sourceVoiceLabel.ts';

/** The voices of one shared staff of a source part called `name`. */
function staff(name: string, count = 2, over: Partial<VoiceSplit> = {}, sourceId = 'P1'): Part[] {
  return Array.from({ length: count }, (_, i) => {
    const split: VoiceSplit = { sourceId, sourceIndex: 0, voice: String(i + 1), order: i + 1, staff: 1, staves: 1, restFromOtherVoice: [], ...over };
    return { id: `${sourceId}-${i + 1}`, name, voice: null, split, measures: [] } as unknown as Part;
  });
}
const labels = (parts: Part[]): (string | null)[] => parts.map((p) => sourceVoiceLabel(p, parts));

describe('sourceVoiceLabel (D-085)', () => {
  it('names the voices of "Soprano/Alto" and "Tenor/Bass" S, A, T, B', () => {
    const parts = [...staff('Soprano/Alto'), ...staff('Tenor/Bass', 2, {}, 'P2')];
    expect(labels(parts)).toEqual(['S', 'A', 'T', 'B']);
  });
  it('accepts "&", "," and "and" as separators', () => {
    expect(labels(staff('Soprano & Alto'))).toEqual(['S', 'A']);
    expect(labels(staff('Tenor, Bass'))).toEqual(['T', 'B']);
    expect(labels(staff('Soprano and Alto'))).toEqual(['S', 'A']);
  });
  it('uses the source word for names that are not SATB, such as Solo and Descant', () => {
    expect(labels(staff('Solo/Descant'))).toEqual(['Solo', 'Descant']);
  });
  it('keeps the position label when the names do not match the voices on the staff', () => {
    expect(labels(staff('Piano'))).toEqual([null, null]);
    expect(labels(staff('Soprano/Alto', 3))).toEqual([null, null, null]);
    expect(labels(staff('Soprano/Alto', 1))).toEqual([null]);
    expect(labels(staff('Soprano/', 2))).toEqual([null, null]);
    expect(labels(staff('Soprano/Alto', 2, { staves: 2 }))).toEqual([null, null]);
  });
  it('is null for a part that is not a split voice', () => {
    const [p] = staff('Soprano/Alto');
    expect(sourceVoiceLabel({ ...(p as Part), split: null }, [])).toBeNull();
  });
});

/** A voice of a two-staff closed score: `octave` is the octave of its single note, `sign` the clef of its staff. */
function voice(sourceId: string, order: number, sign: string, octave: number, name = ''): Part {
  const pitch: Pitch = { step: 'C', alter: 0, octave };
  const measure = {
    clef: { sign, line: sign === 'G' ? 2 : 4, octaveChange: 0 },
    beatCells: [{ beatIndex: 0, isContinuation: false, events: [{ kind: 'note', pitch }] }],
  } as unknown as Measure;
  const split: VoiceSplit = { sourceId, sourceIndex: 0, voice: String(order), order, staff: 1, staves: 1, restFromOtherVoice: [] };
  return { id: `${sourceId}-${order}`, name, voice: null, split, measures: [measure] } as Part;
}
function closedScore(over: { treble?: [number, number]; bass?: [number, number]; names?: [string, string]; bassSign?: string } = {}): Part[] {
  const [t1, t2] = over.treble ?? [5, 4];
  const [b1, b2] = over.bass ?? [3, 2];
  const [n1, n2] = over.names ?? ['', ''];
  return [voice('P1', 1, 'G', t1, n1), voice('P1', 2, 'G', t2, n1), voice('P2', 1, over.bassSign ?? 'F', b1, n2), voice('P2', 2, over.bassSign ?? 'F', b2, n2)];
}

describe('sourceVoiceLabel: closed score on a treble and a bass staff (D-085 amendment 2)', () => {
  it('labels S, A on the treble staff and T, B on the bass staff when the parts are unnamed', () => {
    expect(labels(closedScore())).toEqual(['S', 'A', 'T', 'B']);
  });
  it('also accepts generic part names', () => {
    expect(labels(closedScore({ names: ['MusicXML Part', 'MusicXML Part'] }))).toEqual(['S', 'A', 'T', 'B']);
  });
  it('keeps position labels when a staff has a name that is not generic', () => {
    expect(labels(closedScore({ names: ['Violin', 'Cello'] }))).toEqual([null, null, null, null]);
  });
  it('keeps position labels when the second staff is not a bass clef', () => {
    expect(labels(closedScore({ bassSign: 'G' }))).toEqual([null, null, null, null]);
  });
  it('keeps position labels when the first voice of a staff sits below the second', () => {
    expect(labels(closedScore({ treble: [4, 5] }))).toEqual([null, null, null, null]);
    expect(labels(closedScore({ bass: [2, 3] }))).toEqual([null, null, null, null]);
  });
  it('keeps position labels when the voices are level, or when one voice has only rests', () => {
    expect(labels(closedScore({ treble: [4, 4] }))).toEqual([null, null, null, null]);
    const parts = closedScore();
    const restOnly = { ...(parts[1] as Part), measures: [{ ...(parts[1] as Part).measures[0], beatCells: [] } as unknown as Measure] };
    expect(labels([parts[0] as Part, restOnly, parts[2] as Part, parts[3] as Part])).toEqual([null, null, null, null]);
  });
  it('keeps position labels when the voices cross in many measures even though the first is higher on average', () => {
    const parts = closedScore();
    const heights = (octaves: number[], base: Part): Part => ({
      ...base,
      measures: octaves.map((octave) => (voice('x', 1, 'G', octave).measures[0] as Measure)),
    });
    const crossing = [heights([7, 4, 4, 4], parts[0] as Part), heights([4, 5, 5, 5], parts[1] as Part)];
    expect(labels([...crossing, parts[2] as Part, parts[3] as Part])).toEqual([null, null, null, null]);
    const mostly = [heights([5, 5, 5, 4], parts[0] as Part), heights([4, 4, 4, 5], parts[1] as Part)];
    expect(labels([...mostly, parts[2] as Part, parts[3] as Part])).toEqual(['S', 'A', 'T', 'B']);
  });
  it('keeps position labels when the score has another part or a staff with other than two voices', () => {
    const other = { ...voice('P3', 1, 'G', 5), split: null } as Part;
    expect(labels([...closedScore(), other])).toEqual([null, null, null, null, null]);
    expect(labels(closedScore().slice(0, 3))).toEqual([null, null, null]);
  });
  it('splits a name of role words only, "S A" and "T B"', () => {
    const parts = [...staff('S A'), ...staff('T B', 2, {}, 'P2')];
    expect(labels(parts)).toEqual(['S', 'A', 'T', 'B']);
    expect(labels(staff('S A', 3))).toEqual([null, null, null]);
  });
});
