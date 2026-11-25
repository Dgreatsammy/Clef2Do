import { describe, expect, it } from 'vitest';
import type { Part, VoiceSplit } from '../../types.ts';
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
