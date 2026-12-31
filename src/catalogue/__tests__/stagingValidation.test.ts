// Review fixes for the CAC staging pipeline (PR #37): strict record validation (publish never trusts staging.json),
// duplicate and number rules, placeholder markers, row numbers, topic names and personal data. All records are
// synthetic TEST DATA. Nothing here is shipped.
import { describe, expect, it } from 'vitest';
import {
  canonNumber,
  parseBatch,
  publishStaged,
  readBatch,
  readStore,
  STAGING_COLUMNS,
  validateRecord,
  VERIFIER_ROLE,
} from '../staging.ts';
import type { BatchContext, RawRow, StagedHymn, StagingStore } from '../staging.ts';
import type { HymnCatalogue } from '../types.ts';
import type { LibraryFact } from '../importCsv.ts';

const TODAY = '2030-01-01';
const TOPICS = new Map([['praise', 'praise']]);
const SHA = 'a'.repeat(64);
const FACTS = new Map([['test-a.mxl', { exists: true, sha256: SHA, importOk: true }]]);
const ctx = (over: Partial<BatchContext> = {}): BatchContext => ({ file: 'test.csv', today: TODAY, topics: TOPICS, scoreFacts: FACTS, ...over });
const base = (over: RawRow = {}): RawRow => ({
  edition: 'testbook',
  number: '1',
  title: 'TEST DATA Alpha',
  metre: '8.6.8.6',
  topics: 'Praise',
  tune: 'TEST-TUNE-ONE',
  source_name: 'TEST DATA source',
  source_reference: 'TEST DATA reference',
  ...over,
});
const verified = (over: RawRow = {}): RawRow =>
  base({ score_file: 'test-a.mxl', words_rights: 'public-domain-verified', music_rights: 'public-domain-verified', arrangement_rights: 'licensed', licence: 'CC0 1.0', licence_url: 'https://example.test/cc0', status: 'verified', verified_by: 'TEST verifier Jane Doe', verified_on: '2020-01-01', ...over });
const rowsOf = (...data: RawRow[]): { row: number; data: RawRow }[] => data.map((d, i) => ({ row: i + 2, data: d }));
const errs = (r: { issues: { severity: string; reason: string }[] }): string => r.issues.filter((i) => i.severity === 'error').map((i) => i.reason).join(' | ');
const record = (over: RawRow = {}): StagedHymn => {
  const r = parseBatch(rowsOf(verified(over)), ctx());
  expect(errs(r)).toBe('');
  return r.records[0] as StagedHymn;
};
const clone = (r: StagedHymn): Record<string, unknown> => JSON.parse(JSON.stringify(r)) as Record<string, unknown>;
const path = (o: Record<string, unknown>, p: string, value: unknown): Record<string, unknown> => {
  const parts = p.split('.');
  let cur = o;
  for (const k of parts.slice(0, -1)) cur = cur[k] as Record<string, unknown>;
  if (value === undefined) delete cur[parts[parts.length - 1] as string];
  else cur[parts[parts.length - 1] as string] = value;
  return o;
};

describe('validateRecord: a hand-edited or damaged staged record is refused (H1)', () => {
  it('accepts what parseBatch produces, including a verified record', () => {
    expect(validateRecord(record(), TODAY)).toEqual([]);
    expect(validateRecord(parseBatch(rowsOf(base()), ctx()).records[0], TODAY)).toEqual([]);
  });

  const forgeries: [string, string, unknown, string][] = [
    ['declared with another spelling', 'verification.declared', 'Verified', 'exactly "verified" or "unverified"'],
    ['declared as true', 'verification.declared', true, 'exactly "verified" or "unverified"'],
    ['no verifier', 'verification.verifiedBy', null, 'needs verification.verifiedBy'],
    ['blank verifier', 'verification.verifiedBy', '   ', 'needs verification.verifiedBy'],
    ['no date', 'verification.verifiedOn', null, 'needs verification.verifiedOn'],
    ['date in the future', 'verification.verifiedOn', '2031-01-01', 'in the future'],
    ['date not a date', 'verification.verifiedOn', '2020-02-31', 'not a date'],
    ['date in another format', 'verification.verifiedOn', '01/02/2020', 'not a date'],
    ['checksum too short', 'tunes.0.scoreSha256', 'abc', '64 lower-case hex'],
    ['checksum upper case', 'tunes.0.scoreSha256', 'A'.repeat(64), '64 lower-case hex'],
    ['file without checksum', 'tunes.0.scoreSha256', null, 'both be present'],
    ['rights status invented', 'rights.words.status', 'cleared', 'rights.words.status'],
    ['no source name', 'source.name', '', 'source.name'],
    ['source link not https', 'source.url', 'http://example.test/x', 'https'],
    ['licence link not https', 'permission.licenceUrl', 'javascript:alert(1)', 'https'],
    ['licensed without a licence', 'permission.licence', null, 'licensed rights need'],
    ['title is the template placeholder', 'title', 'EXAMPLE-ONLY, DO NOT PUBLISH', 'placeholder'],
    ['tune name from the template', 'tunes.0.name', 'EXAMPLE-TUNE-A', 'EXAMPLE marker'],
    ['source text from the template', 'source.name', 'EXAMPLE source: replace it', 'EXAMPLE marker'],
    ['example edition', 'edition', 'example-only', 'edition'],
    ['number with a leading zero', 'number', '07', 'canonical'],
    ['alternative title longer than the shipped limit', 'altTitles', ['x'.repeat(81)], 'altTitles'],
    ['notes longer than the shipped limit', 'notes', 'n'.repeat(501), 'notes'],
    ['markup in a field', 'author', '<script>x</script>', 'markup'],
    ['metre invented', 'metre', 'banana', 'metre'],
    ['evidence reference that is a sentence', 'permission.evidenceRef', 'Mr Ade emailed me on 3 May (ade@example.test)', 'reference id'],
    ['lyrics with words rights not cleared', 'rights.words.status', 'pending', ''],
  ];
  for (const [name, field, value, expected] of forgeries) {
    it(`refuses ${name}`, () => {
      const forged = path(clone(record()), field, value);
      if (name === 'lyrics with words rights not cleared') path(forged, 'lyrics', { verses: [{ n: 1, text: 'TEST DATA verse' }], refrain: null });
      const found = validateRecord(forged, TODAY);
      expect(found.length, name).toBeGreaterThan(0);
      expect(found.join(' | ')).toContain(expected);
      expect(found[0]).toMatch(/#/);
    });
  }

  it('refuses lyrics that are not authorised', () => {
    const forged = path(clone(record()), 'lyrics', { verses: [{ n: 1, text: 'TEST DATA verse' }], refrain: null });
    expect(validateRecord(forged, TODAY).join()).toContain('not authorised');
  });

  it('reports a record without a verification object as an error, never a TypeError', () => {
    const forged = path(clone(record()), 'verification', undefined);
    expect(() => validateRecord(forged, TODAY)).not.toThrow();
    expect(validateRecord(forged, TODAY).join()).toContain('verification is missing');
    for (const bad of [null, 5, 'x', [], { edition: 1 }]) expect(() => validateRecord(bad, TODAY)).not.toThrow();
    expect(validateRecord(null, TODAY)).not.toEqual([]);
  });

  it('refuses a whole store for one bad record and for a repeated key, naming each record', () => {
    const good = record();
    const bad = path(clone(record({ number: '2', title: 'TEST DATA Beta', tune: 'T2' })), 'verification.verifiedBy', null);
    const read = readStore({ stagingVersion: 1, records: [good, bad] }, TODAY);
    expect(read.ok).toBe(false);
    expect(read.ok ? '' : read.errors.join()).toContain('testbook#2');
    expect(read.ok ? '' : read.errors.join()).not.toContain('testbook#1:');
    const twice = readStore({ stagingVersion: 1, records: [good, good] }, TODAY);
    expect(twice.ok ? '' : twice.errors.join()).toContain('more than once');
  });

  it('brings an older file with "07" to the canonical number when reading it', () => {
    const old = path(clone(record()), 'number', '07');
    const read = readStore({ stagingVersion: 1, records: [old] }, TODAY);
    expect(read.ok && read.store.records[0]?.number).toBe('7');
    const clash = readStore({ stagingVersion: 1, records: [old, path(clone(record()), 'number', '7')] }, TODAY);
    expect(clash.ok).toBe(false);
  });
});

describe('publishStaged re-validates the store and fails closed (H1)', () => {
  const lib: LibraryFact[] = [{ id: 'lib1', sha256: SHA, format: 'MusicXML', key: 'C major', parts: 'SATB', file: 'lib1.musicxml', verified: true, declared: { fileRights: 'CC0', licence: 'CC0 1.0', licenceUrl: 'https://example.test/cc0', sourceName: 'TEST source' } }];
  const cat = (): HymnCatalogue => ({ schemaVersion: 1, dataVersion: '2020-01-01', editions: [{ id: 'testbook', shortName: 'T', title: 'TEST', publisher: null, year: null, version: null, language: 'en', sourceEvidence: 'x', rightsStatus: 'licensed' }], editionEntries: [], hymns: [], tunes: [], associations: [], scores: [], topics: [{ id: 'praise', name: 'Praise', source: 'x' }], rights: [], verifications: [] });
  const store = (records: unknown[]): StagingStore => ({ stagingVersion: 1, records: records as StagedHymn[] });

  it('publishes a valid record with the role in place of the verifier name', () => {
    const r = publishStaged(cat(), store([record()]), lib, TODAY);
    expect(r.errors).toEqual([]);
    expect(r.blocked).toEqual([]);
    expect(r.published).toEqual(['testbook#1']);
    const check = r.catalogue.verifications.find((v) => v.subjectType === 'hymn');
    expect(check?.checker).toBe(VERIFIER_ROLE);
    expect(check?.date).toBe('2020-01-01');
  });

  it('writes nothing when a record claims "verified" with an empty checker (the review forgery)', () => {
    const forged = path(path(path(clone(record()), 'verification.verifiedBy', null), 'verification.verifiedOn', null), 'verification.declared', 'verified');
    const input = cat();
    const before = JSON.stringify(input);
    const r = publishStaged(input, store([record({ number: '2', title: 'TEST DATA Good', tune: 'T2' }), forged]), lib, TODAY);
    expect(r.errors.join()).toContain('needs verification.verifiedBy');
    expect(r.published).toEqual([]);
    expect(JSON.stringify(r.catalogue)).toBe(before);
  });

  it('refuses a missing verification object without throwing', () => {
    const forged = path(clone(record()), 'verification', undefined);
    expect(() => publishStaged(cat(), store([forged]), lib, TODAY)).not.toThrow();
    expect(publishStaged(cat(), store([forged]), lib, TODAY).errors.length).toBeGreaterThan(0);
  });

  it('blocks arrangement rights that disagree with the library entry, and a different licence', () => {
    const pd = publishStaged(cat(), store([record({ arrangement_rights: 'public-domain-verified', licence: '', licence_url: '' })]), lib, TODAY);
    expect(pd.published).toEqual([]);
    expect(pd.blocked[0]?.reason).toContain('disagree with the licence the library entry');
    const other = publishStaged(cat(), store([record({ licence: 'CC BY 4.0', licence_url: 'https://example.test/by' })]), lib, TODAY);
    expect(other.published).toEqual([]);
    expect(other.blocked[0]?.reason).toContain('not the licence the library entry');
    const perm = publishStaged(cat(), store([record({ arrangement_rights: 'permission-granted', evidence_ref: 'REF-1', permission_granted_by: 'TEST grantor', permission_date: '2020-01-01' })]), lib, TODAY);
    expect(perm.published).toEqual([]);
    expect(perm.blocked[0]?.reason).toContain('disagree');
    const noDeclaration = publishStaged(cat(), store([record()]), [{ ...(lib[0] as LibraryFact), declared: undefined }], TODAY);
    expect(noDeclaration.blocked[0]?.reason).toContain('declares no usable licence');
  });

  it('gives each component only the licence or evidence its own status needs, and writes tune rights', () => {
    const r = publishStaged(
      cat(),
      store([record({ words_rights: 'permission-granted', evidence_ref: 'REF-9', permission_granted_by: 'TEST grantor Ade', permission_date: '2020-01-01', music_rights: 'public-domain-verified' })]),
      lib,
      TODAY,
    );
    expect(r.blocked).toEqual([]);
    const rights = r.catalogue.rights;
    const text = rights.find((x) => x.subjectType === 'hymn-text');
    const tune = rights.find((x) => x.subjectType === 'tune');
    const score = rights.find((x) => x.subjectType === 'score');
    expect([text?.status, text?.evidenceRef, text?.licence]).toEqual(['permission-granted', 'REF-9', null]);
    expect([tune?.status, tune?.evidenceRef, tune?.licence, tune?.uses.publishScore]).toEqual(['public-domain-verified', null, null, false]);
    expect([score?.status, score?.evidenceRef, score?.licence]).toEqual(['licensed', null, 'CC0 1.0']);
    expect(score?.source).toContain('Music Practice Library entry "lib1"');
    expect(JSON.stringify(r.catalogue)).not.toContain('TEST grantor Ade');
  });

  it('refuses a tune that already has different rights in the catalogue', () => {
    const first = publishStaged(cat(), store([record()]), lib, TODAY);
    const second = publishStaged(first.catalogue, store([record({ number: '2', title: 'TEST DATA Beta', music_rights: 'licensed' })]), lib, TODAY);
    expect(second.published).toEqual([]);
    expect(second.blocked[0]?.reason).toContain('already has different rights');
  });

  it('never publishes personal fields: no verifier name, no grantor, no permission date, no owner', () => {
    const r = publishStaged(
      cat(),
      store([record({ words_rights: 'permission-granted', evidence_ref: 'REF-9', permission_granted_by: 'TEST grantor Ade Bello', permission_date: '2020-01-02', words_owner: 'TEST owner Chike', compilation_owner: 'TEST compiler' })]),
      lib,
      TODAY,
    );
    const shipped = JSON.stringify(r.catalogue);
    for (const secret of ['TEST verifier Jane Doe', 'TEST grantor Ade Bello', '2020-01-02', 'TEST owner Chike', 'TEST compiler', 'Permission granted by']) expect(shipped, secret).not.toContain(secret);
    expect(shipped).toContain('REF-9');
  });

  it('gives hymn ids that do not depend on the order of the records', () => {
    const a = record({ number: '1', title: 'TEST DATA Same Title', tune: 'T1' });
    const b = record({ number: '2', title: 'TEST DATA Same Title', tune: 'T2' });
    const forward = publishStaged(cat(), store([a, b]), lib, TODAY);
    const reverse = publishStaged(cat(), store([b, a]), lib, TODAY);
    const ids = (c: HymnCatalogue): string[] => c.hymns.map((h) => `${c.editionEntries.find((e) => e.hymnId === h.id)?.number}=${h.id}`).sort();
    expect(ids(forward.catalogue)).toEqual(ids(reverse.catalogue));
    expect(new Set(forward.catalogue.hymns.map((h) => h.id)).size).toBe(2);
  });

  it('copies the display names of new topics, with their diacritics, into the catalogue', () => {
    const names = new Map([['ìgbàgbọ́', 'Ìgbàgbọ́']]);
    const r = publishStaged(cat(), store([{ ...record(), topics: ['ìgbàgbọ́'] }]), lib, TODAY, { topicNames: names });
    // The id must be a slug: use the slug of the name as the real flow does.
    expect(r.errors.length).toBeGreaterThan(0);
    const ok = publishStaged(cat(), store([{ ...record(), topics: ['igbagbo'] }]), lib, TODAY, { topicNames: new Map([['igbagbo', 'Ìgbàgbọ́']]) });
    expect(ok.errors).toEqual([]);
    expect(ok.catalogue.topics.find((t) => t.id === 'igbagbo')?.name).toBe('Ìgbàgbọ́');
  });
});

describe('numbers: leading zeros are the same hymn (M3)', () => {
  it('has one canonical form', () => {
    expect([canonNumber('07'), canonNumber('007a'), canonNumber('0'), canonNumber('00'), canonNumber('12A'), canonNumber('10')]).toEqual(['7', '7a', '0', '0', '12a', '10']);
  });
  it('stages "07" and "7" as one hymn, and keeps the canonical number', () => {
    const r = parseBatch(rowsOf(base({ number: '07' }), base({ number: '7', tune: 'TEST-TUNE-TWO' })), ctx());
    expect(errs(r)).toBe('');
    expect(r.records).toHaveLength(1);
    expect(r.records[0]?.number).toBe('7');
    expect(r.records[0]?.tunes).toHaveLength(2);
  });
  it('finds a published number written with a leading zero', () => {
    const r = parseBatch(rowsOf(base({ number: '07', title: 'TEST DATA Other' })), ctx({ published: new Map([['testbook#7', 'test data alpha']]) }));
    expect(errs(r)).toContain('already published');
  });
});

describe('duplicates are checked against what is already staged and published (M3)', () => {
  const existing = [parseBatch(rowsOf(base({ number: '5', title: 'TEST DATA Gamma Hymn', tune: 'TEST-TUNE-G' })), ctx()).records[0] as StagedHymn];
  it('refuses the same title and tune under another number in a later batch', () => {
    const r = parseBatch(rowsOf(base({ number: '6', title: 'TEST DATA Gamma Hymn', tune: 'TEST-TUNE-G' })), ctx({ existing }));
    expect(errs(r)).toContain('the same title and tune as hymn 5');
    expect(r.records).toEqual([]);
  });
  it('lets the same hymn be staged again under its own number', () => {
    const r = parseBatch(rowsOf(base({ number: '5', title: 'TEST DATA Gamma Hymn', tune: 'TEST-TUNE-G' })), ctx({ existing }));
    expect(errs(r)).toBe('');
  });
  it('refuses a clash with a published hymn of the same edition', () => {
    const r = parseBatch(rowsOf(base({ number: '9', title: 'TEST DATA Delta', tune: 'T-D' })), ctx({ publishedHymns: [{ edition: 'testbook', number: '3', title: 'TEST DATA Delta', tunes: ['T-D'] }] }));
    expect(errs(r)).toContain('already published');
  });
  it('warns about a look-alike title in an earlier batch, and about one that matches an unnumbered published hymn', () => {
    const near = parseBatch(rowsOf(base({ number: '6', title: 'TEST DATA Gamma Hymns', tune: 'OTHER' })), ctx({ existing }));
    expect(near.issues.some((i) => i.severity === 'warning' && i.reason.includes('look alike'))).toBe(true);
    const pub = parseBatch(rowsOf(base({ number: '6', title: 'The Test Data Epsilon Hymn', tune: 'OTHER' })), ctx({ publishedHymns: [{ edition: '', number: '', title: 'Test Data Epsilon Hymn', tunes: [] }] }));
    expect(pub.issues.some((i) => i.severity === 'warning' && i.reason.includes('look alike'))).toBe(true);
    expect(pub.records).toHaveLength(1);
  });
});

describe('template placeholders in any field (LOW)', () => {
  const marked: [string, RawRow][] = [
    ['tune', { tune: 'EXAMPLE-TUNE-A' }],
    ['source_name', { source_name: 'EXAMPLE source: replace with the hymnbook' }],
    ['source_reference', { source_reference: 'EXAMPLE reference' }],
    ['notes', { notes: 'EXAMPLE note' }],
    ['author', { author: 'EXAMPLE author' }],
    ['tune_composer', { tune_composer: 'EXAMPLE composer' }],
    ['edition', { edition: 'example-only' }],
  ];
  for (const [field, over] of marked) {
    it(`refuses ${field} copied from the template, even with a real title`, () => {
      const r = parseBatch(rowsOf(base(over)), ctx());
      expect(r.records).toEqual([]);
      expect(errs(r).toLowerCase()).toMatch(/example|placeholder/);
    });
  }
  it('never creates an example topic, even with --add-topics', () => {
    const r = parseBatch(rowsOf(base({ topics: 'EXAMPLE-TOPIC' })), ctx({ allowNewTopics: true }));
    expect(r.records).toEqual([]);
    expect(r.newTopics).toEqual([]);
    expect(errs(r)).toContain('EXAMPLE marker');
  });
  it('accepts an ordinary word "Example" in lower case, as in a real title', () => {
    expect(errs(parseBatch(rowsOf(base({ title: 'Christ Our Example' })), ctx()))).toBe('');
  });
});

describe('limits match the shipped validator (LOW)', () => {
  it('refuses alternative titles over 80 characters and notes over 500, at stage time', () => {
    expect(errs(parseBatch(rowsOf(base({ alt_titles: 'x'.repeat(81) })), ctx()))).toContain('80 characters');
    expect(errs(parseBatch(rowsOf(base({ alt_titles: `ok; ${'y'.repeat(81)}` })), ctx()))).toContain('80 characters');
    expect(errs(parseBatch(rowsOf(base({ notes: 'n'.repeat(501) })), ctx()))).toContain('500');
    expect(errs(parseBatch(rowsOf(base({ alt_titles: 'x'.repeat(80), notes: 'n'.repeat(500) })), ctx()))).toBe('');
  });
});

describe('evidence references are ids, not text (M7)', () => {
  it('refuses a reference with spaces or an e-mail address', () => {
    const over = { words_rights: 'permission-granted', permission_granted_by: 'TEST grantor', permission_date: '2020-01-01' };
    expect(errs(parseBatch(rowsOf(base({ ...over, evidence_ref: 'email from Mr Ade 3 May' })), ctx()))).toContain('short id');
    expect(errs(parseBatch(rowsOf(base({ ...over, evidence_ref: 'ade@example.test' })), ctx()))).toContain('short id');
    expect(errs(parseBatch(rowsOf(base({ ...over, evidence_ref: 'PERM-2024/03' })), ctx()))).toBe('');
  });
});

describe('row numbers follow the spreadsheet after blank lines (LOW)', () => {
  it('reports the row the owner sees', () => {
    const header = STAGING_COLUMNS.join(',');
    const batch = readBatch(`${header}\n,,,\n\ntestbook,1,"a\nb"\ntestbook,2,x,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,extra,more\n`, 'x.csv');
    expect(batch.rows.map((r) => r.row)).toEqual([4, 5]);
    expect(batch.issues.filter((i) => i.reason.includes('more cells')).map((i) => i.row)).toEqual([5]);
  });
});
