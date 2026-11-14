import { describe, expect, it } from 'vitest';
import { buildPracticeLink, parsePracticeLink } from '../practiceLink.ts';

const context = { samples: ['alleluia', 'evening-song'], partNames: ['Soprano', 'Alto', 'Tenor', 'Bass'] };

describe('buildPracticeLink', () => {
  it('builds the D-039 fragment', () => {
    expect(buildPracticeLink('https://x.test/app/', { sample: 'alleluia', shift: 2, part: 'Alto' })).toBe(
      'https://x.test/app/#sample=alleluia&shift=2&part=Alto',
    );
  });
  it('omits a zero shift and no part, and replaces an existing fragment', () => {
    expect(buildPracticeLink('https://x.test/#old', { sample: 'evening-song', shift: 0, part: null })).toBe(
      'https://x.test/#sample=evening-song',
    );
  });
  it('keeps negative shifts', () => {
    expect(buildPracticeLink('https://x.test/', { sample: 'alleluia', shift: -3, part: null })).toBe(
      'https://x.test/#sample=alleluia&shift=-3',
    );
  });
});

describe('parsePracticeLink', () => {
  it('reads sample, shift and part', () => {
    expect(parsePracticeLink('#sample=alleluia&shift=2&part=Alto', context)).toEqual({
      sample: 'alleluia',
      shift: 2,
      part: 'Alto',
    });
  });
  it('returns null for an unknown, missing or inherited sample name', () => {
    expect(parsePracticeLink('#sample=nope', context)).toBeNull();
    expect(parsePracticeLink('#shift=2', context)).toBeNull();
    expect(parsePracticeLink('#sample=constructor', context)).toBeNull();
    expect(parsePracticeLink('', context)).toBeNull();
  });
  it('ignores shifts that are not integers in -6..+6', () => {
    for (const bad of ['7', '-7', '1.5', 'abc', '', '1e1', '99']) {
      expect(parsePracticeLink(`#sample=alleluia&shift=${bad}`, context)).toEqual({
        sample: 'alleluia',
        shift: 0,
        part: null,
      });
    }
    expect(parsePracticeLink('#sample=alleluia&shift=-6', context)?.shift).toBe(-6);
    expect(parsePracticeLink('#sample=alleluia&shift=%2B6', context)?.shift).toBe(6);
  });
  it('ignores unknown or wrongly cased part names', () => {
    expect(parsePracticeLink('#sample=alleluia&part=Piano', context)?.part).toBeNull();
    expect(parsePracticeLink('#sample=alleluia&part=alto', context)?.part).toBeNull();
  });
  it('works without a leading #', () => {
    expect(parsePracticeLink('sample=alleluia', context)).toEqual({ sample: 'alleluia', shift: 0, part: null });
  });
  it('normalises a negative zero shift to zero', () => {
    const parsed = parsePracticeLink('#sample=alleluia&shift=-0', context);
    expect(Object.is(parsed?.shift, 0)).toBe(true);
  });
});
