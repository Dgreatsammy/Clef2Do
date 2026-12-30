import { describe, expect, it } from 'vitest';
import { validateCatalogue } from '../validate.ts';
import type { HymnCatalogue } from '../types.ts';
import { LIBRARY, SHA_A, syntheticCatalogue } from './fixtures.ts';

function errorsOf(change: (c: HymnCatalogue) => void, library = LIBRARY): string[] {
  const c = syntheticCatalogue();
  change(c);
  const r = validateCatalogue(c, { library });
  return r.ok ? [] : r.errors;
}
const has = (errors: string[], part: string): boolean => errors.some((e) => e.includes(part));

describe('validateCatalogue (synthetic fixtures)', () => {
  it('accepts the synthetic catalogue', () => {
    const r = validateCatalogue(syntheticCatalogue(), { library: LIBRARY });
    expect(r.ok).toBe(true);
  });

  it('rejects non-objects and unsupported versions without throwing', () => {
    expect(validateCatalogue(null, { library: LIBRARY }).ok).toBe(false);
    expect(validateCatalogue([], { library: LIBRARY }).ok).toBe(false);
    expect(validateCatalogue({ ...syntheticCatalogue(), schemaVersion: 2 }, { library: LIBRARY }).ok).toBe(false);
  });

  describe('links', () => {
    it('requires https: for a licence URL and for an association source URL', () => {
      for (const bad of ['http://example.test/by', 'javascript:alert(1)', 'not a url']) {
        expect(has(errorsOf((c) => { c.rights.find((r) => r.licenceUrl !== null)!.licenceUrl = bad; }), 'licenceUrl must be an https: link'), bad).toBe(true);
        expect(has(errorsOf((c) => { c.associations[0]!.source.url = bad; }), 'source.url must be an https: link'), bad).toBe(true);
      }
      expect(errorsOf((c) => { c.associations[0]!.source.url = 'https://example.test/x'; })).toEqual([]);
    });
  });

  describe('relationships', () => {
    it('allows many-to-many: one hymn with two tunes, one tune with two hymns, primary and alternative, verses', () => {
      const c = syntheticCatalogue();
      const forAlpha = c.associations.filter((a) => a.hymnId === 'syn-alpha');
      expect(forAlpha.map((a) => a.role).sort()).toEqual(['alternative', 'primary']);
      expect(forAlpha.find((a) => a.role === 'alternative')?.verses).toBe('2,3');
      expect(c.associations.filter((a) => a.tuneId === 'syn-tune-one').map((a) => a.hymnId).sort()).toEqual(['syn-alpha', 'syn-beta']);
      expect(validateCatalogue(c, { library: LIBRARY }).ok).toBe(true);
    });

    it('rejects dangling references', () => {
      expect(has(errorsOf((c) => { c.editionEntries[0]!.hymnId = 'nope'; }), 'unknown hymn')).toBe(true);
      expect(has(errorsOf((c) => { c.editionEntries[0]!.editionId = 'nope'; }), 'unknown edition')).toBe(true);
      expect(has(errorsOf((c) => { c.associations[0]!.tuneId = 'nope'; }), 'unknown tune')).toBe(true);
      expect(has(errorsOf((c) => { c.associations[0]!.hymnId = 'nope'; }), 'unknown hymn')).toBe(true);
      expect(has(errorsOf((c) => { c.hymns[0]!.topics = ['nope']; }), 'unknown topic')).toBe(true);
      expect(has(errorsOf((c) => { c.scores[0]!.hymnId = 'nope'; }), 'unknown hymn')).toBe(true);
      expect(has(errorsOf((c) => { c.verifications[0]!.subjectId = 'nope'; }), 'unknown subject')).toBe(true);
    });

    it('rejects two primary tunes for one hymn in the same scope, and an association with no source', () => {
      expect(has(errorsOf((c) => { c.associations[1]!.role = 'primary'; }), 'second primary')).toBe(true);
      expect(has(errorsOf((c) => { c.associations[0]!.source = { name: '', url: null, note: '' }; }), 'needs a source')).toBe(true);
      expect(has(errorsOf((c) => { delete (c.associations[0] as unknown as Record<string, unknown>).source; }), 'needs a source')).toBe(true);
    });

    it('lets the same hymn have a primary in two different edition scopes', () => {
      const c = syntheticCatalogue();
      c.associations.push({ ...c.associations[1]!, id: 'a4', tuneId: 'syn-tune-two', role: 'primary', editionId: 'ed-two' });
      expect(validateCatalogue(c, { library: LIBRARY }).ok).toBe(true);
    });
  });

  describe('edition numbering', () => {
    it('lets one hymn carry different numbers in two editions', () => {
      const c = syntheticCatalogue();
      const numbers = c.editionEntries.filter((e) => e.hymnId === 'syn-alpha').map((e) => `${e.editionId}:${e.number}`);
      expect(numbers).toEqual(['ed-one:5', 'ed-two:17']);
    });

    it('allows the same number in two editions for two different hymns', () => {
      const c = syntheticCatalogue();
      const fives = c.editionEntries.filter((e) => e.number === '5').map((e) => e.hymnId);
      expect(fives).toEqual(['syn-alpha', 'syn-beta']);
      expect(validateCatalogue(c, { library: LIBRARY }).ok).toBe(true);
    });

    it('rejects a duplicate number inside one edition, and an upper-case suffix', () => {
      expect(has(errorsOf((c) => { c.editionEntries.push({ ...c.editionEntries[0]!, hymnId: 'syn-gamma' }); }), 'used twice')).toBe(true);
      expect(has(errorsOf((c) => { c.editionEntries.push({ ...c.editionEntries[1]!, number: '12A', hymnId: 'syn-gamma' }); }), 'edition-local string')).toBe(true);
    });

    it('rejects a numeric id: a hymn number is never an id', () => {
      expect(has(errorsOf((c) => { c.hymns[0]!.id = '123'; }), 'only digits')).toBe(true);
    });

    it('rejects a number that is not an edition-local string', () => {
      expect(has(errorsOf((c) => { (c.editionEntries[0] as unknown as { number: unknown }).number = 5; }), 'edition-local string')).toBe(true);
      expect(has(errorsOf((c) => { c.editionEntries[0]!.number = 'five'; }), 'edition-local string')).toBe(true);
    });

    it('rejects duplicate ids and ids that are not slugs', () => {
      expect(has(errorsOf((c) => { c.tunes[1]!.id = c.tunes[0]!.id; }), 'duplicate id')).toBe(true);
      expect(has(errorsOf((c) => { c.tunes[1]!.id = 'Not A Slug'; }), 'lower-case slug')).toBe(true);
    });
  });

  describe('rights gating', () => {
    it('rejects a hymn with no hymn-text RightsRecord', () => {
      expect(has(errorsOf((c) => { c.rights = c.rights.filter((r) => r.subjectId !== 'syn-gamma'); }), 'no hymn-text RightsRecord')).toBe(true);
    });

    it('rejects a first line the rights do not allow', () => {
      expect(has(errorsOf((c) => { c.hymns[2]!.firstLine = 'A line the rights hide'; }), 'do not allow showFirstLine')).toBe(true);
      expect(has(errorsOf((c) => { c.editionEntries[0]!.printedFirstLine = 'x'; c.editionEntries[0]!.hymnId = 'syn-gamma'; }), 'printedFirstLine')).toBe(true);
    });

    it('rejects full lyrics unless showFullLyrics is permitted', () => {
      expect(has(errorsOf((c) => { c.hymns[1]!.lyrics = 'Some words'; }), 'do not allow showFullLyrics')).toBe(true);
      expect(has(errorsOf((c) => { c.hymns[3]!.lyrics = 'Some words'; }), 'do not allow showFullLyrics')).toBe(true);
    });

    it('rejects unknown or restricted rights that permit anything beyond listing', () => {
      expect(has(errorsOf((c) => { c.rights.find((r) => r.id === 'r-gamma')!.uses.publishScore = true; }), 'listMetadata only')).toBe(true);
      expect(has(errorsOf((c) => { c.rights.find((r) => r.id === 'r-delta')!.uses.showFirstLine = true; }), 'listMetadata only')).toBe(true);
    });

    it('requires a licence and URL for licensed, and a reference id for permission-granted', () => {
      expect(has(errorsOf((c) => { c.rights.find((r) => r.id === 'r-beta')!.licenceUrl = null; }), 'licensed needs')).toBe(true);
      expect(has(errorsOf((c) => { c.rights.find((r) => r.id === 'r-alpha')!.status = 'permission-granted'; }), 'needs an evidenceRef')).toBe(true);
      expect(errorsOf((c) => { const r = c.rights.find((x) => x.id === 'r-alpha')!; r.status = 'permission-granted'; r.evidenceRef = 'ref-0042'; })).toEqual([]);
    });

    it('rejects a file that carries private evidence, at any depth', () => {
      expect(has(errorsOf((c) => { (c.rights[0] as unknown as Record<string, unknown>).evidence = 'a letter'; }), 'evidence must stay private')).toBe(true);
      expect(has(errorsOf((c) => { (c.rights[0] as unknown as Record<string, unknown>).privateEvidence = 'a letter'; }), 'evidence must stay private')).toBe(true);
      expect(has(errorsOf((c) => { (c.hymns[0] as unknown as Record<string, unknown>).meta = { evidenceText: 'x' }; }), 'evidence must stay private')).toBe(true);
    });

    it('requires one edition-listing record whose status matches the edition', () => {
      expect(has(errorsOf((c) => { c.rights = c.rights.filter((r) => r.id !== 'r-ed-one'); }), 'no edition-listing')).toBe(true);
      expect(has(errorsOf((c) => { c.editions[0]!.rightsStatus = 'unknown'; }), 'does not match')).toBe(true);
    });
  });

  describe('playable scores', () => {
    it('accepts a playable score only with publishScore, an existing library entry, a matching sha and a passing check', () => {
      expect(errorsOf(() => {})).toEqual([]);
    });
    it('rejects playable without publishScore', () => {
      expect(has(errorsOf((c) => { c.rights.find((r) => r.id === 'r-sc-alpha')!.uses.publishScore = false; }), 'do not allow publishScore')).toBe(true);
      expect(has(errorsOf((c) => { c.scores[1]!.playable = true; }), 'do not allow publishScore')).toBe(true);
    });
    it('rejects playable when the library entry is missing or the sha differs', () => {
      expect(has(errorsOf(() => {}, []), 'not an existing library entry')).toBe(true);
      expect(has(errorsOf((c) => { c.scores[0]!.libraryEntryId = 'lib-zzz'; }), 'not an existing library entry')).toBe(true);
      expect(has(errorsOf((c) => { c.scores[0]!.sha256 = 'c'.repeat(64); }), 'differs from the library entry')).toBe(true);
      expect(has(errorsOf((c) => { c.scores[0]!.libraryEntryId = null; }), 'not an existing library entry')).toBe(true);
    });
    it('rejects playable without a passing score VerificationRecord', () => {
      expect(has(errorsOf((c) => { c.verifications = []; }), 'no passing score VerificationRecord')).toBe(true);
      expect(has(errorsOf((c) => { c.verifications[0]!.result = 'partial'; }), 'no passing score VerificationRecord')).toBe(true);
    });
    it('rejects a score whose format or hymn differs from its library entry, when the entry says', () => {
      const lib = [{ id: 'lib-a', sha256: SHA_A, format: 'MXL' as const, hymnId: 'syn-alpha' }, LIBRARY[1]!];
      expect(errorsOf(() => {}, lib)).toEqual([]);
      expect(has(errorsOf((c) => { c.scores[0]!.format = 'MusicXML'; }, lib), 'differs from the library entry\'s MXL')).toBe(true);
      expect(has(errorsOf((c) => { c.scores[0]!.hymnId = 'syn-beta'; }, lib), 'differs from the library entry\'s hymn syn-alpha')).toBe(true);
    });
    it('lists a non-playable score without any of that', () => {
      expect(SHA_A).toHaveLength(64);
      expect(errorsOf((c) => { c.scores[1]!.libraryEntryId = null; })).toEqual([]);
    });
  });

  describe('hymn text length (no hymn text in notes or alternative titles)', () => {
    it('accepts alternative titles up to 80 characters and notes up to 500', () => {
      expect(errorsOf((c) => { c.hymns[0]!.altTitles = ['x'.repeat(80)]; c.hymns[0]!.notes = 'n'.repeat(500); })).toEqual([]);
    });
    it('rejects an alternative title over 80 characters', () => {
      expect(has(errorsOf((c) => { c.hymns[0]!.altTitles = ['x'.repeat(81)]; }), 'altTitles has an entry longer than 80')).toBe(true);
    });
    it('rejects notes over 500 characters', () => {
      expect(has(errorsOf((c) => { c.hymns[0]!.notes = 'n'.repeat(501); }), 'notes is longer than 500')).toBe(true);
    });
  });

  describe('basis fields', () => {
    it('rejects a sourceStatedOnly that is not true or false, and an unknown source kind', () => {
      expect(has(errorsOf((c) => { (c.rights[0] as unknown as Record<string, unknown>).sourceStatedOnly = 'yes'; }), 'sourceStatedOnly must be true or false')).toBe(true);
      expect(has(errorsOf((c) => { (c.associations[0]!.source as unknown as Record<string, unknown>).kind = 'blog'; }), 'source.kind must be')).toBe(true);
    });
  });

  describe('requests and demonstration data', () => {
    it('rejects a catalogue file that contains local requests', () => {
      const c = { ...syntheticCatalogue(), requests: [{ id: 'r' }] };
      const r = validateCatalogue(c, { library: LIBRARY });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.errors.some((e) => e.includes('local requests must never be part of the catalogue'))).toBe(true);
      const d = { ...syntheticCatalogue(), communityRequests: [] };
      expect(validateCatalogue(d, { library: LIBRARY }).ok).toBe(false);
    });
    it('requires entries of a demonstration edition to be marked demo', () => {
      expect(has(errorsOf((c) => { c.editions[0]!.demo = true; }), 'must be marked demo')).toBe(true);
      expect(errorsOf((c) => { c.editions[0]!.demo = true; c.editionEntries.forEach((e) => { if (e.editionId === 'ed-one') e.demo = true; }); c.associations[2]!.demo = true; })).toEqual([]);
    });
    it('rejects malformed metre, verses and dates', () => {
      expect(has(errorsOf((c) => { c.hymns[0]!.metre = 'eight seven'; }), 'must look like')).toBe(true);
      expect(has(errorsOf((c) => { c.associations[0]!.verses = 'first'; }), 'verses')).toBe(true);
      expect(has(errorsOf((c) => { c.dataVersion = 'yesterday'; }), 'dataVersion')).toBe(true);
    });
  });
});
