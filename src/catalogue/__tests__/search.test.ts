import { describe, expect, it } from 'vitest';
import { describeRights, parseMetreQuery, searchHymns } from '../search.ts';
import type { HymnCatalogue } from '../types.ts';
import { syntheticCatalogue } from './fixtures.ts';

const cat = (): HymnCatalogue => syntheticCatalogue();
const ids = (q: string, c = cat(), editionId?: string | null): string[] => searchHymns(c, q, { editionId }).map((r) => r.hymn.id);

describe('catalogue search (synthetic fixtures)', () => {
  it('returns every hymn for an empty query', () => {
    expect(ids('')).toHaveLength(4);
  });

  describe('edition and number', () => {
    it('finds a number inside the chosen edition only', () => {
      expect(ids('5', cat(), 'ed-one')).toEqual(['syn-alpha']);
      expect(ids('5', cat(), 'ed-two')).toEqual(['syn-beta']);
    });
    it('reads an edition short name and a number in the query', () => {
      expect(ids('Book Two 5')).toEqual(['syn-beta']);
      expect(ids('book one no. 12a')).toEqual(['syn-beta']);
      expect(ids('Book Two number 17')).toEqual(['syn-alpha']);
    });
    it('lists a bare number per edition, each match labelled with its edition', () => {
      const r = searchHymns(cat(), 'number 5');
      expect(r.map((x) => x.hymn.id)).toEqual(['syn-alpha', 'syn-beta']);
      expect(r[0]!.matchedOn[0]).toBe('Number 5 in Synthetic Book One');
      expect(r[1]!.matchedOn[0]).toBe('Number 5 in Synthetic Book Two');
      expect(r[0]!.entries.find((e) => e.matched)?.edition.id).toBe('ed-one');
    });
    it('keeps the entry (edition and number) apart from the hymn identity', () => {
      const alpha = searchHymns(cat(), 'Synthetic Alpha')[0]!;
      expect(alpha.hymn.id).toBe('syn-alpha');
      expect(alpha.entries.map((e) => `${e.edition.id}:${e.entry.number}`).sort()).toEqual(['ed-one:5', 'ed-two:17']);
    });
    it('distinguishes 12a from 12 and does not search a number as text', () => {
      expect(ids('12')).toEqual([]);
      expect(ids('12a')).toEqual(['syn-beta']);
      expect(ids('6')).toEqual([]);
    });
    it('lists one edition in number order when only the edition is given', () => {
      expect(ids('', cat(), 'ed-two')).toEqual(['syn-beta', 'syn-gamma', 'syn-alpha']);
      expect(ids('Book Two')).toEqual(['syn-beta', 'syn-gamma', 'syn-alpha']);
    });
  });

  describe('text fields', () => {
    it('searches title, alternative title and first line (where allowed)', () => {
      expect(ids('alpha')).toEqual(['syn-alpha']);
      expect(ids('alpha prime')).toEqual(['syn-alpha']);
      expect(ids('opening words')).toEqual(['syn-beta']);
    });
    it('is accent-insensitive in both directions', () => {
      expect(ids('beta')).toEqual(['syn-beta']);
      expect(ids('Béta')).toEqual(['syn-beta']);
      expect(ids('synthetic bêta')).toEqual(['syn-beta']);
    });
    it('searches tune names and alternative names, and the author', () => {
      expect(ids('synthetic one').sort()).toEqual(['syn-alpha', 'syn-beta']);
      expect(ids('tune uno').sort()).toEqual(['syn-alpha', 'syn-beta']);
      expect(ids('A. Author')).toEqual(['syn-alpha']);
    });
    it('searches topic and language', () => {
      expect(ids('praise')).toEqual(['syn-alpha']);
      expect(ids('harvest')).toEqual(['syn-gamma']);
      expect(ids('yoruba')).toEqual(['syn-gamma']);
      expect(ids('english')).toContain('syn-alpha');
      expect(ids('english')).not.toContain('syn-gamma');
    });
    it('puts an exact or prefix title match first', () => {
      expect(ids('synthetic')[0]).toBe('syn-alpha');
      expect(searchHymns(cat(), 'synthetic gamma')[0]!.hymn.id).toBe('syn-gamma');
    });
  });

  describe('metre normalisation', () => {
    it('reads 8.7.8.7, 87 87 and 8787 as one metre', () => {
      for (const q of ['8.7.8.7', '87 87', '8787', 'metre 8.7.8.7', '8-7-8-7']) {
        expect(ids(q).sort()).toEqual(['syn-alpha', 'syn-beta']);
      }
      expect(parseMetreQuery('8.7.8.7 D')).toEqual({ digits: '8787', doubled: true });
      expect(parseMetreQuery('hello')).toBeNull();
    });
    it('narrows to doubled metres with D, and does not match a different metre', () => {
      expect(ids('8.7.8.7 D')).toEqual(['syn-beta']);
      expect(ids('8686')).toEqual([]);
    });
    it('matches a tune metre as well, and never invents an association from a metre', () => {
      const c = cat();
      c.hymns[2]!.metre = '8.7.8.7';
      expect(ids('8787', c)).toContain('syn-gamma');
      expect(c.associations.some((a) => a.hymnId === 'syn-gamma')).toBe(false);
      expect(searchHymns(c, '8787').find((r) => r.hymn.id === 'syn-gamma')!.tunes).toEqual([]);
    });
  });

  describe('tunes shared by several hymns', () => {
    it('lists the other hymns that use each tune', () => {
      const alpha = searchHymns(cat(), 'Synthetic Alpha')[0]!;
      const one = alpha.tunes.find((t) => t.tune.id === 'syn-tune-one')!;
      expect(one.otherHymns).toEqual([{ id: 'syn-beta', title: 'Synthetic Béta' }]);
      const two = alpha.tunes.find((t) => t.tune.id === 'syn-tune-two')!;
      expect(two.otherHymns).toEqual([]);
      expect(two.role).toBe('alternative');
      expect(two.verses).toBe('2,3');
      expect(alpha.tunes[0]!.role).toBe('primary');
    });
    it('keeps the edition scope of a pairing', () => {
      const beta = searchHymns(cat(), 'Synthetic Béta')[0]!;
      expect(beta.tunes[0]!.editionId).toBe('ed-one');
      expect(beta.tunes[0]!.otherHymns.map((h) => h.id)).toEqual(['syn-alpha']);
    });
  });

  describe('rights restrictions', () => {
    it('searches and shows lyrics only where showFullLyrics is permitted', () => {
      const r = searchHymns(cat(), 'zebra');
      expect(r.map((x) => x.hymn.id)).toEqual(['syn-alpha']);
      expect(r[0]!.lyricSnippet).toBe('A zebra crossed the river');
      expect(r[0]!.matchedOn).toContain('Matches the lyrics');
    });
    it('does not search or show lyrics when the rights do not allow it, even if the data holds them', () => {
      const c = cat();
      c.rights.find((x) => x.id === 'r-alpha')!.uses.showFullLyrics = false;
      expect(searchHymns(c, 'zebra')).toEqual([]);
      const c2 = cat();
      c2.hymns[1]!.lyrics = 'hidden quokka words';
      expect(searchHymns(c2, 'quokka')).toEqual([]);
      for (const r of searchHymns(c, '')) expect(r.lyricSnippet).toBeNull();
    });
    it('does not search or show a first line without showFirstLine', () => {
      const c = cat();
      c.hymns[2]!.firstLine = 'Hidden gamma opening';
      expect(searchHymns(c, 'hidden gamma opening')).toEqual([]);
      expect(searchHymns(c, 'gamma')[0]!.firstLine).toBeNull();
      expect(searchHymns(cat(), 'Synthetic Béta')[0]!.firstLine).toBe('Beta opening words');
    });
    it('keeps unknown and restricted hymns listable, with no playable score', () => {
      for (const id of ['syn-gamma', 'syn-delta']) {
        const r = searchHymns(cat(), 'synthetic').find((x) => x.hymn.id === id)!;
        expect(r.playableScore).toBeNull();
      }
    });
    it('offers a playable score only with publishScore and playable', () => {
      expect(searchHymns(cat(), 'Synthetic Alpha')[0]!.playableScore?.id).toBe('sc-alpha');
      expect(searchHymns(cat(), 'Synthetic Béta')[0]!.playableScore).toBeNull();
      const c = cat();
      c.rights.find((x) => x.id === 'r-sc-alpha')!.uses.publishScore = false;
      expect(searchHymns(c, 'Synthetic Alpha')[0]!.playableScore).toBeNull();
    });
    it('describes rights in plain words', () => {
      expect(describeRights(cat().rights[0])).toMatch(/public domain/i);
      expect(describeRights(cat().rights[1])).toBe('Shared under CC BY 3.0');
      expect(describeRights(cat().rights[2])).toMatch(/not yet established/i);
      expect(describeRights(cat().rights[3])).toMatch(/restricted/i);
      expect(describeRights(undefined)).toMatch(/not recorded/i);
    });
    it('says so when the only basis is the score file\'s own rights statement', () => {
      const pd = { ...cat().rights[0]!, sourceStatedOnly: true };
      expect(describeRights(pd)).toBe('Public domain as stated by the score file’s source; not independently verified');
      const cc = { ...cat().rights[1]!, sourceStatedOnly: true };
      expect(describeRights(cc)).toBe('Shared under CC BY 3.0, as stated by the score file’s source; not independently verified');
    });
  });
});
