import { describe, expect, it } from 'vitest';
import { CSV_COLUMNS, csvToRows, csvTemplate, mergeRows, parseCsv, slugify } from '../importCsv.ts';
import type { CsvRow, LibraryFact } from '../importCsv.ts';
import { validateCatalogue } from '../validate.ts';
import type { HymnCatalogue } from '../types.ts';
import { SHA_A } from './fixtures.ts';

// SYNTHETIC rows: every title, tune and number is invented for these tests.
const empty = (): HymnCatalogue => ({
  schemaVersion: 1,
  dataVersion: '2026-01-01',
  editions: [{ id: 'syn-book', shortName: 'Syn', title: 'Synthetic book', publisher: null, year: null, version: null, language: 'en', sourceEvidence: 'synthetic', rightsStatus: 'licensed' }],
  editionEntries: [],
  hymns: [],
  tunes: [],
  associations: [],
  scores: [],
  topics: [],
  rights: [{ id: 'r-ed', subjectType: 'edition-listing', subjectId: 'syn-book', status: 'licensed', licence: 'MIT', licenceUrl: 'https://example.test/mit', evidenceRef: null, notice: null, source: 'synthetic', uses: { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: false } }],
  verifications: [],
});
const library: LibraryFact[] = [{ id: 'lib-a', sha256: SHA_A, format: 'MXL', key: 'C major', parts: 'SATB', file: 'a-aaaaaaaa.mxl', verified: true }];
const options = { library, label: 'test.csv', today: '2026-02-02' };
let line = 2;
const row = (r: Partial<Record<(typeof CSV_COLUMNS)[number], string>>): CsvRow => ({ line: line++, text_rights: 'public-domain-verified', text_source: 'Synthetic source', ...r });

describe('parseCsv and csvToRows', () => {
  it('reads quoted commas, doubled quotes, CRLF and a byte order mark', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
  });

  it('rejects an unknown column and a missing required column, naming them', () => {
    expect(csvToRows('title,text_rights,text_source,tpyo\nA,x,y,z')).toEqual({ ok: false, errors: ['Unknown column "tpyo"'] });
    const r = csvToRows('title\nA');
    expect(r.ok ? [] : r.errors).toEqual(['Missing column "text_rights"', 'Missing column "text_source"']);
  });

  it('maps cells to columns, drops empty cells and counts lines from 2', () => {
    const r = csvToRows('title,text_rights,text_source,metre\nA,public-domain-verified,src,\n');
    expect(r.ok && r.rows).toEqual([{ line: 2, title: 'A', text_rights: 'public-domain-verified', text_source: 'src' }]);
  });

  it('gives a template that holds every column', () => {
    expect(csvTemplate().trim().split(',')).toEqual([...CSV_COLUMNS]);
  });

  it('slugifies titles without accents or punctuation', () => {
    expect(slugify('Élan de Noël!')).toBe('elan-de-noel');
    expect(slugify('Holy, Holy, Holy & True')).toBe('holy-holy-holy-and-true');
  });
});

describe('mergeRows', () => {
  it('adds a hymn with several tunes (first is primary), a number, topics and a normalised metre, and the result validates', () => {
    const r = mergeRows(
      empty(),
      [
        row({ edition: 'syn-book', number: '14', title: 'Synthetic Hymn', alt_titles: 'Other Name; Third', metre: 'CM', topics: 'Praise; Peace', tune: 'Tune A', tune_metre: '8.6.8.6', tune_composer: 'C. Composer' }),
        row({ edition: 'syn-book', number: '14', title: 'Synthetic Hymn', metre: 'CM', tune: 'Tune B', tune_alt_names: 'Tune Bee' }),
      ],
      options,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = r.catalogue;
    expect(c.hymns[0]).toMatchObject({ id: 'synthetic-hymn', metre: '8.6.8.6', altTitles: ['Other Name', 'Third'], topics: ['praise', 'peace'], firstLine: null });
    expect(c.editionEntries).toEqual([{ editionId: 'syn-book', number: '14', hymnId: 'synthetic-hymn', printedTitle: null, printedFirstLine: null, tuneRefs: [] }]);
    expect(c.associations.map((a) => `${a.tuneId}:${a.role}`)).toEqual(['tune-a:primary', 'tune-b:alternative']);
    expect(c.tunes.map((t) => t.name)).toEqual(['Tune A', 'Tune B']);
    expect(c.rights.find((x) => x.subjectId === 'synthetic-hymn')).toMatchObject({ status: 'public-domain-verified', source: 'Synthetic source' });
    expect(r.added).toEqual(['synthetic-hymn']);
    const checked = validateCatalogue(c, { library: [] });
    expect(checked.ok ? [] : checked.errors).toEqual([]);
  });

  it('adds a score from a verified library entry with its own rights and a passing check, and it validates', () => {
    const r = mergeRows(
      empty(),
      [row({ title: 'Scored Hymn', tune: 'Tune A', library_id: 'lib-a', score_rights: 'licensed', score_licence: 'CC0 1.0', score_licence_url: 'https://creativecommons.org/publicdomain/zero/1.0/', score_source: 'Synthetic score source' })],
      options,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.catalogue.scores[0]).toMatchObject({ libraryEntryId: 'lib-a', tuneId: 'tune-a', playable: true, sha256: SHA_A, file: 'a-aaaaaaaa.mxl' });
    expect(r.catalogue.verifications[0]).toMatchObject({ subjectType: 'score', result: 'pass', date: '2026-02-02' });
    const checked = validateCatalogue(r.catalogue, { library: [{ id: 'lib-a', sha256: SHA_A }] });
    expect(checked.ok ? [] : checked.errors).toEqual([]);
  });

  it('refuses missing or unknown rights, naming the line', () => {
    for (const rights of [undefined, 'unknown', 'probably-fine']) {
      const r = mergeRows(empty(), [{ line: 5, title: 'No Rights', text_source: 'src', ...(rights === undefined ? {} : { text_rights: rights }) }], options);
      expect(r.ok ? [] : r.errors.join('\n')).toContain('line 5: text_rights is missing or unknown');
    }
  });

  it('needs a licence and URL for licensed, and an evidence reference (never the evidence) for permission-granted', () => {
    const a = mergeRows(empty(), [row({ title: 'Lic', text_rights: 'licensed' })], options);
    expect(a.ok ? '' : a.errors.join()).toContain('licensed text rights need text_licence and text_licence_url');
    const b = mergeRows(empty(), [row({ title: 'Perm', text_rights: 'permission-granted' })], options);
    expect(b.ok ? '' : b.errors.join()).toContain('permission-granted text rights need text_evidence_ref');
    const c = mergeRows(empty(), [row({ title: 'Perm', text_rights: 'permission-granted', text_evidence_ref: 'EVID-12' })], options);
    expect(c.ok).toBe(true);
  });

  it('refuses a duplicated number, an existing hymn, a missing edition, and edition without number', () => {
    const first = mergeRows(empty(), [row({ edition: 'syn-book', number: '3', title: 'First' })], options);
    if (!first.ok) throw new Error('first failed');
    const dup = mergeRows(first.catalogue, [row({ edition: 'syn-book', number: '3', title: 'Second' })], options);
    expect(dup.ok ? '' : dup.errors.join()).toContain('number 3 is already used in edition syn-book');
    const again = mergeRows(first.catalogue, [row({ title: 'First' })], options);
    expect(again.ok ? '' : again.errors.join()).toContain('already exists');
    const noEd = mergeRows(empty(), [row({ edition: 'nope', number: '1', title: 'X' })], options);
    expect(noEd.ok ? '' : noEd.errors.join()).toContain('edition "nope" does not exist');
    const half = mergeRows(empty(), [row({ number: '1', title: 'Half' })], options);
    expect(half.ok ? '' : half.errors.join()).toContain('edition and number go together');
  });

  it('refuses one number given to two different hymns in the same file', () => {
    const r = mergeRows(empty(), [row({ edition: 'syn-book', number: '8', title: 'One' }), row({ edition: 'syn-book', number: '8', title: 'Two' })], options);
    expect(r.ok ? '' : r.errors.join()).toContain('title differs from line');
  });

  it('refuses a malformed metre or tune metre', () => {
    const a = mergeRows(empty(), [row({ title: 'Bad', metre: 'eight seven' })], options);
    expect(a.ok ? '' : a.errors.join()).toContain('malformed metre "eight seven"');
    const b = mergeRows(empty(), [row({ title: 'Bad2', tune: 'T', tune_metre: 'x.y' })], options);
    expect(b.ok ? '' : b.errors.join()).toContain('malformed tune_metre');
  });

  it('refuses a library reference that does not exist or that the script did not verify, and a score without rights', () => {
    const a = mergeRows(empty(), [row({ title: 'S', library_id: 'nope', score_rights: 'licensed' })], options);
    expect(a.ok ? '' : a.errors.join()).toContain('library_id "nope" is not in public/library/catalogue.json');
    const b = mergeRows(empty(), [row({ title: 'S2', library_id: 'lib-a', score_rights: 'licensed', score_source: 's' })], { ...options, library: [{ ...library[0]!, verified: false }] });
    expect(b.ok ? '' : b.errors.join()).toContain('was not verified');
    const c = mergeRows(empty(), [row({ title: 'S3', library_id: 'lib-a', score_source: 's' })], options);
    expect(c.ok ? '' : c.errors.join()).toContain('score_rights is missing or unknown');
  });

  it('changes nothing when any row is refused (all or nothing), and never changes the catalogue it was given', () => {
    const cat = empty();
    const before = JSON.stringify(cat);
    const r = mergeRows(cat, [row({ title: 'Good One' }), row({ title: 'Bad One', text_rights: 'unknown' })], options);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(cat)).toBe(before);
  });
});
