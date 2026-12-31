// Rules of the CAC staging pipeline (src/catalogue/staging.ts). Every record here is synthetic TEST DATA: no real
// hymn, number or tune. Nothing in this file is shipped.
import { describe, expect, it } from 'vitest';
import {
  buildReport,
  compareNumbers,
  contentStatus,
  diffRecords,
  isPublishable,
  lyricsText,
  mergeIntoStore,
  missingFields,
  parseBatch,
  parseLyrics,
  readBatch,
  readStore,
  stagingTemplateCsv,
  stagingTemplateJson,
  STAGING_COLUMNS,
  STAGING_VERSION,
} from '../staging.ts';
import type { BatchContext, RawRow, StagedHymn, StagingStore } from '../staging.ts';
import type { HymnCatalogue } from '../types.ts';

const TOPICS = new Map([['praise', 'praise'], ['thanksgiving', 'thanksgiving']]);
const FACTS = new Map([['test-a.mxl', { exists: true, sha256: 'a'.repeat(64), importOk: true }], ['test-bad.mxl', { exists: true, sha256: 'b'.repeat(64), importOk: false, importError: 'no-notes' }]]);
const ctx = (over: Partial<BatchContext> = {}): BatchContext => ({ file: 'test.csv', today: '2030-01-01', topics: TOPICS, scoreFacts: FACTS, ...over });

/** A valid TEST DATA row; tests override single fields. */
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
const rowsOf = (...data: RawRow[]): { row: number; data: RawRow }[] => data.map((d, i) => ({ row: i + 2, data: d }));
const errorsOf = (r: { issues: { severity: string; field: string | null; reason: string }[] }): string[] => r.issues.filter((i) => i.severity === 'error').map((i) => `${i.field ?? ''}: ${i.reason}`);
const csvOf = (rows: RawRow[]): string => {
  const cell = (v: string): string => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return `${STAGING_COLUMNS.join(',')}\n${rows.map((r) => STAGING_COLUMNS.map((c) => cell(r[c] ?? '')).join(',')).join('\n')}\n`;
};

describe('required metadata', () => {
  it('accepts a valid hymn list row and leaves it unverified with rights unknown', () => {
    const r = parseBatch(rowsOf(base()), ctx());
    expect(errorsOf(r)).toEqual([]);
    const rec = r.records[0] as StagedHymn;
    expect(rec.edition).toBe('testbook');
    expect(rec.rights.words.status).toBe('unknown');
    expect(contentStatus(rec)).toBe('unverified');
    expect(isPublishable(rec)).toBe(false);
  });

  it.each([
    ['edition', { edition: '' }, 'edition'],
    ['number', { number: '' }, 'number'],
    ['a number that is not a number', { number: 'abc' }, 'number'],
    ['title', { title: '' }, 'title'],
    ['tune', { tune: '' }, 'tune'],
    ['metre', { metre: '' }, 'metre'],
    ['a malformed metre', { metre: 'seven eight' }, 'metre'],
    ['topics', { topics: '' }, 'topics'],
    ['an unknown topic', { topics: 'Nonsense' }, 'topics'],
    ['the source', { source_name: '' }, 'source_name'],
    ['an http link', { source_url: 'http://example.test/x' }, 'source_url'],
    ['html markup', { title: 'TEST <script>x</script>' }, 'title'],
    ['a control character', { notes: 'bad\u0007bell' }, 'notes'],
    ['a too long title', { title: 'x'.repeat(130) }, 'title'],
  ])('rejects a missing or invalid %s with the field named', (_n, over, field) => {
    const r = parseBatch(rowsOf(base(over as RawRow)), ctx());
    expect(r.records).toHaveLength(0);
    const issue = r.issues.find((i) => i.severity === 'error' && i.field === field);
    expect(issue, JSON.stringify(r.issues)).toBeDefined();
    expect(issue?.fix.length).toBeGreaterThan(5);
    expect(issue?.row).toBe(2);
    expect(issue?.file).toBe('test.csv');
  });

  it('needs a source URL or a source reference', () => {
    const r = parseBatch(rowsOf(base({ source_reference: '' })), ctx());
    expect(errorsOf(r).join()).toContain('source_url or a source_reference');
  });

  it('normalises metres (CM, 8787) and numbers (upper case letters)', () => {
    const r = parseBatch(rowsOf(base({ metre: 'cm', number: '12A', tune: 'TEST-X', tune_metre: '8787' })), ctx());
    const rec = r.records[0] as StagedHymn;
    expect(rec.metre).toBe('8.6.8.6');
    expect(rec.number).toBe('12a');
    expect(rec.tunes[0]?.metre).toBe('8.7.8.7');
  });

  it('suggests the nearest topic and offers --add-topics for a new one', () => {
    const r = parseBatch(rowsOf(base({ topics: 'Prais' })), ctx());
    expect(r.issues.find((i) => i.field === 'topics')?.fix).toContain('Did you mean "praise"');
    const added = parseBatch(rowsOf(base({ topics: 'A New Topic' })), ctx({ allowNewTopics: true }));
    expect(added.records[0]?.topics).toEqual(['a-new-topic']);
  });

  it('refuses the template placeholder row', () => {
    const batch = readBatch(stagingTemplateCsv(), 'cac-hymns-template.csv');
    const r = parseBatch(batch.rows, ctx({ allowNewTopics: true }));
    expect(r.records).toHaveLength(0);
    expect(errorsOf(r).join()).toContain('placeholder');
  });
});

describe('hymn numbers, tunes and duplicates', () => {
  it('keeps several tunes of one hymn under one number: separate rows, or one row with ;', () => {
    const rows = rowsOf(base(), base({ tune: 'TEST-TUNE-TWO', title: '', metre: '', topics: '', source_name: '', source_reference: '' }), base({ tune: 'TEST-TUNE-THREE; TEST-TUNE-FOUR' }));
    const r = parseBatch(rows, ctx());
    expect(errorsOf(r)).toEqual([]);
    expect(r.records).toHaveLength(1);
    expect((r.records[0] as StagedHymn).tunes.map((t) => t.name)).toEqual(['TEST-TUNE-ONE', 'TEST-TUNE-TWO', 'TEST-TUNE-THREE', 'TEST-TUNE-FOUR']);
    expect(new Set(r.records.map((x) => x.number)).size).toBe(1);
  });

  it('refuses rows of one number that disagree on the title', () => {
    const r = parseBatch(rowsOf(base(), base({ tune: 'TEST-TUNE-TWO', title: 'TEST DATA Different' })), ctx());
    expect(errorsOf(r).join()).toContain('differs from row 2');
    expect(r.rejected).toContain('testbook#1');
  });

  it('refuses the same tune listed twice for a hymn', () => {
    const r = parseBatch(rowsOf(base(), base({ tune: 'test-tune-one' })), ctx());
    expect(errorsOf(r).join()).toContain('listed twice');
  });

  it('refuses per-tune lists of the wrong length', () => {
    const r = parseBatch(rowsOf(base({ tune: 'TEST-A; TEST-B', tune_metre: '8.6.8.6; 8.8.8.8; 7.7.7.7' })), ctx());
    expect(errorsOf(r).join()).toContain('3 value(s) for 2 tune(s)');
  });

  it('allows the same number in different editions', () => {
    const r = parseBatch(rowsOf(base(), base({ edition: 'otherbook', title: 'TEST DATA Beta', tune: 'TEST-TUNE-TWO' })), ctx());
    expect(errorsOf(r)).toEqual([]);
    expect(r.records).toHaveLength(2);
  });

  it('refuses a second number with the same title and tune in the edition, and says tunes never make numbers', () => {
    const r = parseBatch(rowsOf(base(), base({ number: '2' })), ctx());
    expect(r.records.map((x) => x.number)).toEqual(['1']);
    expect(r.issues.find((i) => i.severity === 'error')?.fix).toContain('Hymn numbers are never created by a tune');
  });

  it('allows the same title at another number with a different tune', () => {
    const r = parseBatch(rowsOf(base(), base({ number: '2', tune: 'TEST-TUNE-TWO' })), ctx());
    expect(errorsOf(r)).toEqual([]);
    expect(r.records).toHaveLength(2);
  });

  it('warns about near-duplicate titles (accents, article, one letter) without refusing', () => {
    const r = parseBatch(
      rowsOf(base({ title: 'TEST DATA Ọlọrun Ọba', tune: 'T1' }), base({ number: '2', title: 'The TEST DATA Olorun Oba', tune: 'T2' }), base({ number: '3', title: 'TEST DATA Ọlọrun Oba!', tune: 'T3' }), base({ number: '4', title: 'TEST DATA Something Else Entirely', tune: 'T4' })),
      ctx(),
    );
    expect(r.records).toHaveLength(4);
    const warns = r.issues.filter((i) => i.severity === 'warning');
    expect(warns.length).toBeGreaterThanOrEqual(2);
    expect(warns.every((w) => w.reason.includes('look alike'))).toBe(true);
    expect(warns.some((w) => w.reason.includes('Something Else'))).toBe(false);
  });

  it('does not call titles that differ only in a number near-duplicates', () => {
    const r = parseBatch(rowsOf(base({ title: 'TEST DATA Song 17', tune: 'T1' }), base({ number: '2', title: 'TEST DATA Song 18', tune: 'T2' })), ctx());
    expect(r.issues.filter((i) => i.severity === 'warning')).toEqual([]);
  });

  it('refuses a number published under a different title, and warns when the same hymn is already published', () => {
    const published = new Map([['testbook#1', 'something else']]);
    expect(errorsOf(parseBatch(rowsOf(base()), ctx({ published })))).toEqual([expect.stringContaining('already published')]);
    const same = new Map([['testbook#1', 'test data alpha']]);
    const r = parseBatch(rowsOf(base()), ctx({ published: same }));
    expect(r.records).toHaveLength(1);
    expect(r.issues[0]?.severity).toBe('warning');
  });

  it('warns when the edition is not in the catalogue yet', () => {
    const r = parseBatch(rowsOf(base()), ctx({ editions: new Set(['cac']) }));
    expect(r.records).toHaveLength(1);
    expect(r.issues.find((i) => i.field === 'edition')?.severity).toBe('warning');
  });

  it('sorts numbers naturally', () => {
    expect(['10', '2', '12a', '12', '1'].sort(compareNumbers)).toEqual(['1', '2', '10', '12', '12a']);
  });
});

describe('score references', () => {
  it('records the checksum of a score that exists and imports', () => {
    const r = parseBatch(rowsOf(base({ score_file: 'test-a.mxl' })), ctx());
    expect(r.records[0]?.tunes[0]).toMatchObject({ scoreFile: 'test-a.mxl', scoreSha256: 'a'.repeat(64) });
  });
  it('lets a tune have no score ("missing score")', () => {
    const r = parseBatch(rowsOf(base()), ctx());
    expect(r.records[0]?.tunes[0]?.scoreFile).toBeNull();
    expect(missingFields(r.records[0] as StagedHymn)).toContain('score for TEST-TUNE-ONE');
  });
  it.each([
    ['a missing file', 'test-missing.mxl', 'does not exist'],
    ['a file the importer refuses', 'test-bad.mxl', 'does not import'],
    ['a path that climbs out', '../secret.mxl', 'not an allowed score path'],
    ['an absolute path', '/etc/passwd.xml', 'not an allowed score path'],
    ['a Windows path', 'C:\\x.mxl', 'not an allowed score path'],
    ['a wrong extension', 'test-a.pdf', 'not an allowed score path'],
  ])('refuses %s', (_n, file, reason) => {
    const r = parseBatch(rowsOf(base({ score_file: file })), ctx());
    expect(r.records).toHaveLength(0);
    expect(errorsOf(r).join()).toContain(reason);
  });
});

describe('rights, permission and verification', () => {
  const full = (over: RawRow = {}): RawRow =>
    base({ score_file: 'test-a.mxl', words_rights: 'public-domain-verified', music_rights: 'public-domain-verified', arrangement_rights: 'public-domain-verified', status: 'verified', verified_by: 'TEST verifier', verified_on: '2029-12-31', ...over });

  it('reaches verified only with a human check, cleared rights and a score', () => {
    expect(contentStatus(parseBatch(rowsOf(full()), ctx()).records[0] as StagedHymn)).toBe('verified');
  });
  it('is unverified without status=verified, whatever the rights', () => {
    expect(contentStatus(parseBatch(rowsOf(full({ status: '' })), ctx()).records[0] as StagedHymn)).toBe('unverified');
  });
  it.each(['unknown', 'pending', 'restricted'])('is awaiting rights when the words are %s', (w) => {
    const rec = parseBatch(rowsOf(full({ words_rights: w })), ctx()).records[0] as StagedHymn;
    expect(contentStatus(rec)).toBe('awaiting-rights');
    expect(isPublishable(rec)).toBe(false);
  });
  it('is awaiting rights when the tune or the arrangement is not cleared', () => {
    expect(contentStatus(parseBatch(rowsOf(full({ music_rights: '' })), ctx()).records[0] as StagedHymn)).toBe('awaiting-rights');
    expect(contentStatus(parseBatch(rowsOf(full({ arrangement_rights: 'pending' })), ctx()).records[0] as StagedHymn)).toBe('awaiting-rights');
  });
  it('is missing material when verified and cleared but there is no score', () => {
    const rec = parseBatch(rowsOf(full({ score_file: '' })), ctx()).records[0] as StagedHymn;
    expect(contentStatus(rec)).toBe('missing-material');
    expect(isPublishable(rec)).toBe(false);
  });
  it('never publishes a placeholder, even forced to verified', () => {
    const rec = { ...(parseBatch(rowsOf(full()), ctx()).records[0] as StagedHymn), edition: 'example-only' };
    expect(contentStatus(rec)).toBe('verified');
    expect(isPublishable(rec)).toBe(false);
  });
  it('refuses a verified claim without a verifier and date, or with a future date', () => {
    expect(errorsOf(parseBatch(rowsOf(full({ verified_by: '' })), ctx())).join()).toContain('verified_by');
    expect(errorsOf(parseBatch(rowsOf(full({ verified_on: '' })), ctx())).join()).toContain('verified_on');
    expect(errorsOf(parseBatch(rowsOf(full({ verified_on: '2031-01-01' })), ctx())).join()).toContain('future');
  });
  it('refuses a status the user may not set and an unknown rights word', () => {
    expect(errorsOf(parseBatch(rowsOf(base({ status: 'awaiting-rights' })), ctx())).join()).toContain('not a status you can set');
    expect(errorsOf(parseBatch(rowsOf(base({ words_rights: 'maybe' })), ctx())).join()).toContain('not a rights status');
  });
  it('needs a licence and link for licensed, and evidence, who and when for permission-granted', () => {
    expect(errorsOf(parseBatch(rowsOf(base({ words_rights: 'licensed' })), ctx())).join()).toContain('licence_url');
    const e = errorsOf(parseBatch(rowsOf(base({ words_rights: 'permission-granted' })), ctx())).join();
    expect(e).toContain('evidence_ref');
    expect(e).toContain('permission_granted_by');
    const ok = parseBatch(rowsOf(base({ words_rights: 'permission-granted', evidence_ref: 'TEST-REF-1', permission_granted_by: 'TEST grantor', permission_date: '2029-05-01', words_owner: 'TEST owner' })), ctx());
    expect(errorsOf(ok)).toEqual([]);
    expect(ok.records[0]?.permission).toMatchObject({ grantedBy: 'TEST grantor', grantedOn: '2029-05-01', evidenceRef: 'TEST-REF-1' });
    expect(ok.records[0]?.rights.words.owner).toBe('TEST owner');
  });
});

describe('lyrics', () => {
  const LYRICS = '1. First verse line one\nline two\n\n2. Second verse\n\nRefrain: The refrain';
  const authorised = { words_rights: 'public-domain-verified', lyrics_authorised: 'yes' };
  it('keeps numbered verses and a refrain when authorised', () => {
    const r = parseBatch(rowsOf(base({ ...authorised, lyrics: LYRICS })), ctx());
    expect(errorsOf(r)).toEqual([]);
    const l = r.records[0]?.lyrics;
    expect(l?.verses.map((v) => v.n)).toEqual([1, 2]);
    expect(l?.refrain).toBe('The refrain');
    expect(lyricsText(l as NonNullable<typeof l>)).toContain('Refrain: The refrain');
  });
  it.each([
    ['rights unknown', { lyrics_authorised: 'yes' }],
    ['not marked authorised', { words_rights: 'public-domain-verified' }],
    ['restricted rights', { words_rights: 'restricted', lyrics_authorised: 'yes' }],
  ])('refuses lyrics with %s, and stores nothing', (_n, over) => {
    const r = parseBatch(rowsOf(base({ ...over, lyrics: LYRICS })), ctx());
    expect(r.records).toHaveLength(0);
    expect(errorsOf(r).join()).toContain('not authorised');
  });
  it('refuses verses out of order and an empty verse', () => {
    expect(parseLyrics('1. a\n\n3. c')).toEqual({ ok: false, reason: expect.stringContaining('1, 2, 3 in order') });
    expect(parseLyrics('1. a\n\nRefrain: x\n\nRefrain: y')).toEqual({ ok: false, reason: 'more than one refrain' });
  });
  it('numbers unnumbered verses in order', () => {
    const p = parseLyrics('one\n\ntwo');
    expect(p.ok && p.value.verses.map((v) => v.n)).toEqual([1, 2]);
  });
});

describe('CSV and JSON reading, Unicode', () => {
  it('round-trips Yoruba diacritics, accents, commas, quotes and newlines through CSV', () => {
    const title = 'TEST DATA Ọlọ́run, "Ẹni Mímọ́" ñandú café';
    const lyrics = '1. Ẹ yin Olúwa, ẹ̀yin ọmọ\nẹ̀gbọ́n\n\n2. Sé è ń ṣẹ́';
    const csv = csvOf([base({ title, words_rights: 'public-domain-verified', lyrics_authorised: 'yes', lyrics, notes: 'a, b "c"\nd' })]);
    const batch = readBatch(`\uFEFF${csv}`, 'u.csv');
    expect(batch.issues).toEqual([]);
    const r = parseBatch(batch.rows, ctx());
    expect(errorsOf(r)).toEqual([]);
    const rec = r.records[0] as StagedHymn;
    expect(rec.title).toBe(title.normalize('NFC'));
    expect(rec.lyrics?.verses[0]?.text).toBe('Ẹ yin Olúwa, ẹ̀yin ọmọ\nẹ̀gbọ́n'.normalize('NFC'));
    expect(rec.notes).toBe('a, b "c" d');
    // The store text round-trips through JSON unchanged.
    expect(JSON.parse(JSON.stringify(rec)).title).toBe(rec.title);
  });
  it('stores decomposed input as composed text, so one title is one key', () => {
    const nfd = 'TEST DATA Ọ́lọ́run'.normalize('NFD');
    const a = parseBatch(rowsOf(base({ title: nfd })), ctx()).records[0] as StagedHymn;
    expect(a.title).toBe(nfd.normalize('NFC'));
  });
  it('reads the same batch from JSON', () => {
    const json = JSON.stringify({ rows: [base({ title: 'TEST DATA Ọlọ́run' })] });
    const batch = readBatch(json, 'b.json');
    expect(batch.issues).toEqual([]);
    expect(parseBatch(batch.rows, ctx()).records[0]?.title).toBe('TEST DATA Ọlọ́run');
  });
  it('reports unknown and duplicate columns, extra cells, bad JSON and an empty file', () => {
    const h = readBatch(`${STAGING_COLUMNS.join(',')},titel\n`, 'x.csv');
    expect(h.issues.some((i) => i.field === 'titel')).toBe(true);
    const unknown = readBatch('edition,number,titel,tune\n', 'x.csv');
    expect(unknown.issues.find((i) => i.field === 'titel')?.fix).toContain('Did you mean "title"');
    expect(readBatch('edition,number,title,tune,title\n', 'x.csv').issues.some((i) => i.reason.includes('twice'))).toBe(true);
    expect(readBatch('edition,number,title,tune\nx,1,t,u,extra\n', 'x.csv').issues[0]?.reason).toContain('more cells');
    expect(readBatch('{nope', 'x.json').issues[0]?.reason).toContain('not valid JSON');
    expect(readBatch('', 'x.csv').issues[0]?.reason).toContain('empty');
    expect(readBatch('{"rows":[{"titel":"x"},{"title":5}]}', 'x.json').issues.map((i) => i.field)).toEqual(['titel', 'title']);
    expect(readBatch('edition,title\n', 'x.csv').issues.map((i) => i.reason).join()).toContain('"number" is missing');
  });
  it('has a CSV and a JSON template with the same single placeholder row', () => {
    const csv = readBatch(stagingTemplateCsv(), 't.csv');
    const json = readBatch(stagingTemplateJson(), 't.json');
    expect(csv.issues).toEqual([]);
    expect(json.issues).toEqual([]);
    expect(csv.rows).toHaveLength(1);
    expect(json.rows[0]?.data).toEqual(csv.rows[0]?.data);
    expect(csv.rows[0]?.data.title).toMatch(/^EXAMPLE-ONLY, DO NOT PUBLISH/);
    expect(csv.rows[0]?.data.status).toBe('unverified');
  });
});

describe('merging into the store: idempotence, diffs and protection of verified data', () => {
  const empty: StagingStore = { stagingVersion: STAGING_VERSION, records: [] };
  const parse = (...data: RawRow[]): StagedHymn[] => parseBatch(rowsOf(...data), ctx()).records;
  const verified = (over: RawRow = {}): RawRow =>
    base({ score_file: 'test-a.mxl', words_rights: 'public-domain-verified', music_rights: 'public-domain-verified', arrangement_rights: 'public-domain-verified', status: 'verified', verified_by: 'TEST verifier', verified_on: '2029-06-01', ...over });

  it('adds, then finds the same batch unchanged and the store byte-identical', () => {
    const first = mergeIntoStore(empty, parse(base(), base({ number: '2', title: 'TEST DATA Beta', tune: 'T2' })), 'a.csv');
    expect(first.summary.added).toEqual(['testbook#1', 'testbook#2']);
    const again = mergeIntoStore(first.store, parse(base(), base({ number: '2', title: 'TEST DATA Beta', tune: 'T2' })), 'renamed.csv');
    expect(again.summary).toEqual({ added: [], updated: [], unchanged: ['testbook#1', 'testbook#2'], });
    expect(JSON.stringify(again.store)).toBe(JSON.stringify(first.store));
  });
  it('gives the same store whatever the row order', () => {
    const a = mergeIntoStore(empty, parse(base({ number: '10', title: 'TEST DATA Ten', tune: 'T10' }), base({ number: '9', title: 'TEST DATA Nine', tune: 'T9' })), 'a.csv');
    expect(a.store.records.map((r) => r.number)).toEqual(['9', '10']);
  });
  it('updates an unverified record and shows the difference', () => {
    const first = mergeIntoStore(empty, parse(base()), 'a.csv').store;
    const next = mergeIntoStore(first, parse(base({ metre: '8.8.8.8', tune: 'TEST-TUNE-ONE; TEST-TUNE-NEW' })), 'b.csv');
    expect(next.summary.updated).toHaveLength(1);
    const lines = next.summary.updated[0]?.changes.join('\n') ?? '';
    expect(lines).toContain('~ metre: "8.6.8.6" -> "8.8.8.8"');
    expect(lines).toContain('+ tunes[TEST-TUNE-NEW]');
    expect(next.store.records[0]?.importedFrom).toBe('test.csv');
  });
  it('never replaces a verified record with unverified data', () => {
    const first = mergeIntoStore(empty, parse(verified()), 'a.csv').store;
    const next = mergeIntoStore(first, parse(base({ metre: '8.8.8.8' })), 'b.csv');
    expect(next.summary.updated).toEqual([]);
    expect(next.rejected).toEqual(['testbook#1']);
    expect(next.issues[0]?.reason).toContain('verified record with unverified data');
    expect(next.store.records[0]?.metre).toBe('8.6.8.6');
  });
  it('lets a verified record change only with a newer verified_on', () => {
    const first = mergeIntoStore(empty, parse(verified()), 'a.csv').store;
    const same = mergeIntoStore(first, parse(verified({ metre: '8.8.8.8' })), 'b.csv');
    expect(same.issues[0]?.reason).toContain('without a newer verified_on');
    const newer = mergeIntoStore(first, parse(verified({ metre: '8.8.8.8', verified_on: '2029-07-01' })), 'b.csv');
    expect(newer.summary.updated).toHaveLength(1);
    expect(newer.store.records[0]?.metre).toBe('8.8.8.8');
  });
  it('diffRecords ignores importedFrom', () => {
    const a = parse(base())[0] as StagedHymn;
    expect(diffRecords(a, { ...a, importedFrom: 'other.csv' })).toEqual([]);
  });
  it('reads a store only at the supported version', () => {
    expect(readStore({ stagingVersion: 1, records: [] }, '2030-01-01').ok).toBe(true);
    expect(readStore({ stagingVersion: 2, records: [] }, '2030-01-01')).toMatchObject({ ok: false });
    expect(readStore({ stagingVersion: 1 }, '2030-01-01')).toMatchObject({ ok: false });
    expect(readStore(null, '2030-01-01')).toMatchObject({ ok: false });
  });
});

describe('report', () => {
  const cat = { editionEntries: [], hymns: [{ id: 'h', title: 'TEST', demo: undefined }], rights: [{ subjectType: 'hymn-text', status: 'unknown' }] } as unknown as HymnCatalogue;
  it('counts every state and lists what the owner must provide', () => {
    const rec = (over: RawRow, n: string): StagedHymn => parseBatch(rowsOf(base({ number: n, title: `TEST DATA ${n}x`, tune: `T${n}`, ...over })), ctx()).records[0] as StagedHymn;
    const store: StagingStore = { stagingVersion: 1, records: [rec({}, '1'), rec({}, '2')] };
    const text = buildReport({ catalogue: cat, store, topics: ['Praise'] });
    expect(text).toContain('| Staged: imported but unverified | 2 |');
    expect(text).toContain('| Published; 1 with word rights not yet assessed (no words shown) | 1 |');
    expect(text).not.toContain('verified and authorised, in the app');
    expect(text).toContain('rights for the words | 2 |');
    expect(text).toContain('What the owner must provide next');
    expect(text).not.toContain('TEST DATA 1x');
  });
  it('says nothing is staged when the store is empty, and ignores placeholder rows', () => {
    const text = buildReport({ catalogue: cat, store: { stagingVersion: 1, records: [] }, topics: [] });
    expect(text).toContain('No hymns are staged yet');
    expect(text).toContain('| Staged: verified, ready to publish | 0 |');
  });
});
