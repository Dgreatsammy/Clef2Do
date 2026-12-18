import { describe, expect, it } from 'vitest';
import { normalise, normaliseGerman, searchCatalogue } from '../search.ts';
import type { LibraryEntry } from '../libraryTypes.ts';

function entry(id: string, over: Partial<LibraryEntry>): LibraryEntry {
  return {
    id,
    title: id,
    altTitles: [],
    composer: 'Nobody',
    lyricist: null,
    arranger: null,
    translator: null,
    tune: null,
    category: ['Song'],
    key: '1 sharp',
    keyChanges: false,
    format: 'MXL',
    parts: '',
    partCount: 1,
    satb: false,
    file: `${id}.mxl`,
    bytes: 1,
    sha256: '0'.repeat(64),
    fileRights: '',
    source: {} as LibraryEntry['source'],
    ...over,
  };
}

const ENTRIES = [
  entry('winter', { title: 'Der Winter', composer: 'Corona Schröter', category: ['Seasons'] }),
  entry('koenige', { title: 'Die heiligen drei Könige', altTitles: ['The three kings'], composer: 'Peter Cornelius', category: ['Christmas', 'Sacred song'] }),
  entry('wintry', { title: 'Song', altTitles: ['A winter night'], composer: 'Ludwig van Beethoven', tune: 'LOBE DEN HERREN', lyricist: 'Goethe' }),
];
const ids = (q: string): string[] => searchCatalogue(ENTRIES, q).map((e) => e.id);

describe('normalise', () => {
  it('lowercases, strips accents and collapses punctuation', () => {
    expect(normalise('  Könige,  Op.8 — no.1 ')).toBe('konige op 8 no 1');
    expect(normaliseGerman('Könige Schröter Süß Äpfel')).toBe('koenige schroeter suess aepfel');
  });
});

describe('searchCatalogue', () => {
  it('returns everything in catalogue order for an empty or blank query', () => {
    expect(ids('')).toEqual(['winter', 'koenige', 'wintry']);
    expect(ids('   ')).toEqual(['winter', 'koenige', 'wintry']);
  });
  it('matches diacritics both ways', () => {
    expect(ids('koenige')).toEqual(['koenige']);
    expect(ids('Könige')).toEqual(['koenige']);
    expect(ids('konige')).toEqual(['koenige']);
    expect(ids('schroter')).toEqual(['winter']);
    expect(ids('Schröter')).toEqual(['winter']);
    expect(ids('schroeter')).toEqual(['winter']);
  });
  it('searches categories, alternative titles, tune and lyricist', () => {
    expect(ids('christmas')).toEqual(['koenige']);
    expect(ids('three kings')).toEqual(['koenige']);
    expect(ids('lobe den')).toEqual(['wintry']);
    expect(ids('goethe')).toEqual(['wintry']);
  });
  it('requires every word to match, in any order', () => {
    expect(ids('cornelius sacred')).toEqual(['koenige']);
    expect(ids('sacred winter')).toEqual([]);
    expect(ids('kings three')).toEqual(['koenige']);
  });
  it('returns nothing when nothing matches', () => {
    expect(ids('zzzz')).toEqual([]);
  });
  it('ranks title prefix matches first, then catalogue order', () => {
    expect(ids('winter')).toEqual(['winter', 'wintry']);
    expect(searchCatalogue([...ENTRIES].reverse(), 'winter').map((e) => e.id)).toEqual(['wintry', 'winter']);
    expect(ids('son')).toEqual(['wintry', 'winter', 'koenige']);
    const prefixed = [entry('a', { title: 'Hymn of winter' }), entry('b', { title: 'Winter hymn' })];
    expect(searchCatalogue(prefixed, 'winter').map((e) => e.id)).toEqual(['b', 'a']);
  });
});
