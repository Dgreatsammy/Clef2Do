import { describe, it, expect } from 'vitest';
import { identifyParts } from '../satb/identifyParts.ts';
import { SatbVoice } from '../types.ts';

function byName(partName: string): unknown {
  return identifyParts([{ partName, partAbbreviation: '' }])[0];
}

describe('identifyParts name matching', () => {
  const cases: [string, SatbVoice][] = [
    ['Soprano', SatbVoice.Soprano],
    ['S', SatbVoice.Soprano],
    ['Sop', SatbVoice.Soprano],
    ['Alto', SatbVoice.Alto],
    ['A', SatbVoice.Alto],
    ['Alt', SatbVoice.Alto],
    ['Tenor', SatbVoice.Tenor],
    ['T', SatbVoice.Tenor],
    ['Ten', SatbVoice.Tenor],
    ['Bass', SatbVoice.Bass],
    ['B', SatbVoice.Bass],
    ['Bas', SatbVoice.Bass],
  ];
  for (const [name, voice] of cases) {
    it(`maps "${name}" to ${voice}`, () => {
      expect(byName(name)).toBe(voice);
    });
  }

  it('is case-insensitive', () => {
    expect(byName('SOPRANO')).toBe(SatbVoice.Soprano);
    expect(byName('tEnOr')).toBe(SatbVoice.Tenor);
    expect(byName('bAS')).toBe(SatbVoice.Bass);
  });

  it('returns null for an unknown name in a single-part list', () => {
    expect(byName('Violin')).toBeNull();
  });
});

describe('identifyParts abbreviation and priority', () => {
  it('falls back to the abbreviation when the name is unmatched', () => {
    expect(identifyParts([{ partName: 'Voice 1', partAbbreviation: 'S' }])).toEqual([SatbVoice.Soprano]);
    expect(identifyParts([{ partName: 'Voice 2', partAbbreviation: 'alt' }])).toEqual([SatbVoice.Alto]);
  });

  it('partName wins over a conflicting abbreviation', () => {
    expect(identifyParts([{ partName: 'Tenor', partAbbreviation: 'B' }])).toEqual([SatbVoice.Tenor]);
  });
});

describe('identifyParts positional fallback', () => {
  const unmatched = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ partName: `Voice ${i + 1}`, partAbbreviation: `V${i + 1}` }));

  it('assigns S, A, T, B when exactly four parts are all unmatched', () => {
    expect(identifyParts(unmatched(4))).toEqual([
      SatbVoice.Soprano,
      SatbVoice.Alto,
      SatbVoice.Tenor,
      SatbVoice.Bass,
    ]);
  });

  it('returns all null for three unmatched parts', () => {
    expect(identifyParts(unmatched(3))).toEqual([null, null, null]);
  });

  it('returns all null for five unmatched parts', () => {
    expect(identifyParts(unmatched(5))).toEqual([null, null, null, null, null]);
  });

  it('returns an empty list for no parts', () => {
    expect(identifyParts([])).toEqual([]);
  });

  it('does not apply fallback to unmatched parts in a mixed list', () => {
    const parts = [
      { partName: 'Soprano', partAbbreviation: '' },
      { partName: 'Voice 2', partAbbreviation: '' },
      { partName: 'Voice 3', partAbbreviation: '' },
      { partName: 'Bass', partAbbreviation: '' },
    ];
    expect(identifyParts(parts)).toEqual([SatbVoice.Soprano, null, null, SatbVoice.Bass]);
  });

  it('matches only by abbreviation in a mixed list, without positional fallback', () => {
    const parts = [
      { partName: 'Voice 1', partAbbreviation: 'S' },
      { partName: 'Voice 2', partAbbreviation: 'Alt' },
      { partName: 'Voice 3', partAbbreviation: 'V3' },
      { partName: 'Voice 4', partAbbreviation: 'bas' },
    ];
    expect(identifyParts(parts)).toEqual([SatbVoice.Soprano, SatbVoice.Alto, null, SatbVoice.Bass]);
  });

  it('falls back positionally when four parts have unmatched names and unmatched abbreviations', () => {
    const parts = [
      { partName: 'Voice 1', partAbbreviation: 'V1' },
      { partName: 'Voice 2', partAbbreviation: 'V2' },
      { partName: 'Voice 3', partAbbreviation: 'V3' },
      { partName: 'Voice 4', partAbbreviation: 'V4' },
    ];
    expect(identifyParts(parts)).toEqual([SatbVoice.Soprano, SatbVoice.Alto, SatbVoice.Tenor, SatbVoice.Bass]);
  });
});
