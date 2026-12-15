import { describe, expect, it } from 'vitest';
import {
  buildLibraryLink,
  buildPracticeLink,
  findLinkedPart,
  libraryLinkPart,
  linkNameOfPart,
  parseAnyPracticeLink,
  parseLibraryLink,
} from '../practiceLink.ts';

const context = { samples: ['alleluia', 'evening-song'], partNames: ['Soprano', 'Alto', 'Tenor', 'Bass'] };
const p = (name: string, voice: string | null = null, split: unknown = null) => ({ name, voice, split });

describe('buildLibraryLink / parseLibraryLink', () => {
  it('builds and reads the library fragment', () => {
    const url = buildLibraryLink('https://x.test/app/', { library: 'lift-every-voice-and-sing', shift: 2, part: 'Tenor' });
    expect(url).toBe('https://x.test/app/#library=lift-every-voice-and-sing&shift=2&part=Tenor');
    expect(parseLibraryLink(url.slice(url.indexOf('#')))).toEqual({ library: 'lift-every-voice-and-sing', shift: 2, part: 'Tenor' });
  });

  it('omits a zero shift and no part, and replaces an existing fragment', () => {
    expect(buildLibraryLink('https://x.test/#old', { library: 'at-calvary', shift: 0, part: null })).toBe('https://x.test/#library=at-calvary');
    expect(parseLibraryLink('#library=at-calvary')).toEqual({ library: 'at-calvary', shift: 0, part: null });
  });

  it('round-trips negative shifts and a part name with spaces and symbols', () => {
    const part = 'Piano & Voice #2 (ü)';
    const url = buildLibraryLink('https://x.test/', { library: 'at-calvary', shift: -3, part });
    expect(url).not.toContain(' ');
    expect(url.slice(url.indexOf('#')).includes('&Voice')).toBe(false);
    expect(parseLibraryLink(url.slice(url.indexOf('#')))).toEqual({ library: 'at-calvary', shift: -3, part });
  });

  it('keeps sample links building exactly as before', () => {
    expect(buildPracticeLink('https://x.test/', { sample: 'alleluia', shift: 2, part: 'Alto' })).toBe('https://x.test/#sample=alleluia&shift=2&part=Alto');
  });

  it.each([
    [''],
    ['#'],
    ['#library='],
    ['#library'],
    ['#shift=2&part=Alto'],
    ['#library=UPPER'],
    ['#library=has space'],
    ['#library=-leading'],
    ['#library=a/b'],
    ['#library=..%2F..%2Fetc'],
    ['#library=%00'],
    ['#library=%E0%A4%A'],
    ['#library=a&library=b'],
    ['#library=' + 'a'.repeat(5000)],
    ['#' + 'x=1&'.repeat(500) + 'library=at-calvary'],
  ])('rejects %j', (hash) => {
    expect(parseLibraryLink(hash)).toBeNull();
  });

  it('ignores unknown keys', () => {
    expect(parseLibraryLink('#utm=1&library=at-calvary&foo=bar')).toEqual({ library: 'at-calvary', shift: 0, part: null });
  });

  it.each([['abc'], ['1.5'], ['7'], ['-7'], ['99'], ['100'], [''], ['2&shift=3'], ['%20'], ['1e1']])('drops the bad shift %j and keeps the score', (shift) => {
    expect(parseLibraryLink(`#library=at-calvary&shift=${shift}`)?.shift).toBe(0);
  });

  it('accepts shifts -6 to 6 and normalises -0', () => {
    expect(parseLibraryLink('#library=a&shift=-6')?.shift).toBe(-6);
    expect(parseLibraryLink('#library=a&shift=%2B6')?.shift).toBe(6);
    expect(Object.is(parseLibraryLink('#library=a&shift=-0')?.shift, 0)).toBe(true);
  });

  it('treats a repeated shift or part key as absent', () => {
    expect(parseLibraryLink('#library=a&shift=2&shift=3')?.shift).toBe(0);
    expect(parseLibraryLink('#library=a&part=Alto&part=Tenor')?.part).toBeNull();
  });

  it('drops an empty, huge or control-character part', () => {
    expect(parseLibraryLink('#library=a&part=')?.part).toBeNull();
    expect(parseLibraryLink('#library=a&part=' + 'x'.repeat(300))?.part).toBeNull();
    expect(parseLibraryLink('#library=a&part=A%00B')?.part).toBeNull();
  });
});

describe('parseAnyPracticeLink precedence', () => {
  it('reads a sample link exactly as before', () => {
    expect(parseAnyPracticeLink('#sample=alleluia&shift=2&part=Alto', context)).toEqual({ kind: 'sample', sample: 'alleluia', shift: 2, part: 'Alto' });
  });
  it('reads a library link', () => {
    expect(parseAnyPracticeLink('#library=at-calvary&part=Piano', context)).toEqual({ kind: 'library', library: 'at-calvary', shift: 0, part: 'Piano' });
  });
  it('lets a known sample win when both are present, in either order', () => {
    expect(parseAnyPracticeLink('#library=at-calvary&sample=alleluia', context)?.kind).toBe('sample');
    expect(parseAnyPracticeLink('#sample=alleluia&library=at-calvary&part=Alto', context)).toMatchObject({ kind: 'sample', sample: 'alleluia', part: 'Alto' });
  });
  it('falls back to the library when the sample is unknown', () => {
    expect(parseAnyPracticeLink('#sample=nope&library=at-calvary', context)).toMatchObject({ kind: 'library', library: 'at-calvary' });
  });
  it('returns null for nothing usable', () => {
    expect(parseAnyPracticeLink('', context)).toBeNull();
    expect(parseAnyPracticeLink('#sample=nope', context)).toBeNull();
    expect(parseAnyPracticeLink('#library=BAD', context)).toBeNull();
  });
});

describe('part names for library links', () => {
  const satb = [p('Soprano', 'Soprano'), p('Alto', 'Alto'), p('Tenor', 'Tenor'), p('Bass', 'Bass')];
  it('uses the voice for SATB parts', () => {
    expect(satb.map(linkNameOfPart)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    expect(findLinkedPart(satb, 'Tenor')).toBe(2);
    expect(libraryLinkPart(satb, 2)).toEqual({ part: 'Tenor', omitted: false });
    expect(libraryLinkPart(satb, null)).toEqual({ part: null, omitted: false });
  });
  it('uses a unique source part name when there is no voice', () => {
    const parts = [p('Voice'), p('Piano')];
    expect(findLinkedPart(parts, 'Piano')).toBe(1);
    expect(libraryLinkPart(parts, 1)).toEqual({ part: 'Piano', omitted: false });
  });
  it('never links an ambiguous name, a split part or an empty name', () => {
    const twoPianos = [p('Piano'), p('Piano')];
    expect(findLinkedPart(twoPianos, 'Piano')).toBe(-1);
    expect(libraryLinkPart(twoPianos, 0)).toEqual({ part: null, omitted: true });
    expect(libraryLinkPart([p('Piano', null, { voice: 1 })], 0)).toEqual({ part: null, omitted: true });
    expect(libraryLinkPart([p('  ')], 0)).toEqual({ part: null, omitted: true });
  });
  it('does not match a part whose name differs by case', () => {
    expect(findLinkedPart(satb, 'tenor')).toBe(-1);
  });
});
