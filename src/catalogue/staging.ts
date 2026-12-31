// The CAC staging area: the authoring side of batch hymn imports (docs/architecture/CAC-DATA-GUIDE.md and
// CATALOGUE.md section 9). Records here are NOT the shipped catalogue. They live in data/catalogue/staging/, are never
// read by `build`, and reach data/catalogue/catalogue.json (and so public/catalogue) only through `publishStaged`,
// which accepts a record only when it is verified, its rights are known and (for a score) the file is in the
// Music Practice Library with the recorded checksum. Pure: the script supplies file facts and the clock.
import { parseCsvAll, mergeRows, slugify, canonNumber, parseCsv } from './importCsv.ts';
import type { CsvRow, LibraryFact } from './importCsv.ts';
import { normaliseMetre } from './indexSearch.ts';
import type { HymnCatalogue, RightsRecord, RightsStatus } from './types.ts';

export { canonNumber };
export const STAGING_VERSION = 1;
export const TEMPLATE_FORMAT = 'clef2do-cac-staging-rows';

export const STAGING_COLUMNS = [
  'edition',
  'number',
  'title',
  'alt_titles',
  'language',
  'author',
  'metre',
  'topics',
  'tune',
  'tune_alt_names',
  'tune_metre',
  'tune_composer',
  'score_file',
  'lyrics',
  'lyrics_authorised',
  'words_rights',
  'words_owner',
  'music_rights',
  'music_owner',
  'arrangement_rights',
  'arrangement_owner',
  'compilation_owner',
  'licence',
  'licence_url',
  'permission_granted_by',
  'permission_date',
  'evidence_ref',
  'source_name',
  'source_url',
  'source_reference',
  'status',
  'verified_by',
  'verified_on',
  'notes',
] as const;
export type StagingColumn = (typeof STAGING_COLUMNS)[number];
export type RawRow = Partial<Record<StagingColumn, string>>;

/** The four content states. Only `verified` can be published. */
export type ContentStatus = 'verified' | 'unverified' | 'awaiting-rights' | 'missing-material';
export const CONTENT_STATUSES: readonly ContentStatus[] = ['verified', 'unverified', 'awaiting-rights', 'missing-material'];

export const RIGHTS_VALUES = ['public-domain-verified', 'licensed', 'permission-granted', 'restricted', 'unknown', 'pending'] as const;
export type StagedRightsStatus = (typeof RIGHTS_VALUES)[number];
/** The statuses that allow publication. `restricted`, `pending` and `unknown` do not. */
export const CLEARED: readonly StagedRightsStatus[] = ['public-domain-verified', 'licensed', 'permission-granted'];

export interface StagedTune {
  name: string;
  altNames: string[];
  metre: string | null;
  composer: string | null;
  scoreFile: string | null;
  scoreSha256: string | null;
}
export interface StagedRights {
  status: StagedRightsStatus;
  owner: string | null;
}
export interface StagedHymn {
  edition: string;
  number: string;
  title: string;
  altTitles: string[];
  language: string;
  author: string | null;
  metre: string;
  topics: string[];
  tunes: StagedTune[];
  lyrics: { verses: { n: number; text: string }[]; refrain: string | null } | null;
  rights: { words: StagedRights; music: StagedRights; arrangement: StagedRights; lyricsAuthorised: boolean; compilationOwner: string | null };
  permission: { grantedBy: string | null; grantedOn: string | null; licence: string | null; licenceUrl: string | null; evidenceRef: string | null };
  source: { name: string; url: string | null; reference: string | null };
  verification: { declared: 'verified' | 'unverified'; verifiedBy: string | null; verifiedOn: string | null };
  notes: string | null;
  /** The file the record last came from. Not part of its identity: it is ignored when comparing records. */
  importedFrom: string;
}
export interface StagingStore {
  stagingVersion: number;
  records: StagedHymn[];
}

export interface Issue {
  severity: 'error' | 'warning';
  file: string;
  /** Spreadsheet row (the header is row 1) or the 1-based position in a JSON "rows" list; null for a whole-file problem. */
  row: number | null;
  field: string | null;
  reason: string;
  fix: string;
  /** The hymn the issue belongs to (`edition#number`), so that one bad hymn does not stop the rest with --skip-invalid. */
  key?: string;
}

export interface ScoreFact {
  exists: boolean;
  sha256?: string;
  importOk?: boolean;
  importError?: string;
  /** Why a file that may exist cannot be used (outside the scores folder, too large, not a plain file). Shown instead of "does not exist". */
  reason?: string;
}

/** A hymn already in the shipped catalogue, as far as duplicate checks need it. `edition` is '' for a hymn with no edition number. */
export interface PublishedHymn {
  edition: string;
  number: string;
  title: string;
  tunes: string[];
}

export interface BatchContext {
  file: string;
  /** YYYY-MM-DD. */
  today: string;
  /** Allowed topics: lower-case id or name to topic id. */
  topics: ReadonlyMap<string, string>;
  allowNewTopics?: boolean;
  scoreFacts?: ReadonlyMap<string, ScoreFact>;
  /** Hymns already in the shipped catalogue: `edition#number` to normalised title. Used for clash checks. */
  published?: ReadonlyMap<string, string>;
  /** Editions defined in the shipped catalogue. An unknown edition is a warning here and an error at publish. */
  editions?: ReadonlySet<string>;
  /** Records already staged. Title-and-tune clashes and look-alike titles are checked against them as well as within the batch. */
  existing?: readonly StagedHymn[];
  /** Published hymns with their tunes, for the same two checks. */
  publishedHymns?: readonly PublishedHymn[];
}

const MAX_SHORT = 200;
const MAX_TITLE = 120;
const MAX_LYRICS = 20000;
/** The shipped validator's limits (src/catalogue/validate.ts), so that a record accepted here cannot make `publish` fail later. */
const MAX_ALT_TITLE = 80;
const MAX_NOTES = 500;
/** A reference id, never the evidence: no spaces, no e-mail address, short. It ships in the public rights record. */
const EVIDENCE_REF = /^[A-Za-z0-9][A-Za-z0-9._/#-]{0,39}$/;
/** Upper-case EXAMPLE as a word or word-start ("EXAMPLE-TUNE-A", "EXAMPLE source"): text copied from the template. */
const EXAMPLE_MARKER = /(^|[^A-Za-z])EXAMPLE(?![a-z])/;
/** The role published in place of the verifier's name. The name stays in the owner's private staging store. */
export const VERIFIER_ROLE = 'Hymnbook verifier (name held privately by the owner)';
const NUMBER = /^[0-9]{1,4}[a-z]?$/;
const EDITION = /^[a-z0-9][a-z0-9-]{0,30}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SCORE_EXT = /\.(mxl|musicxml|xml)$/i;
const SHA256 = /^[0-9a-f]{64}$/;
const UNSAFE_PATH = /^[a-z]:|^[\\/]|\.\.|\\|\0/i;

/** A real calendar date written YYYY-MM-DD. */
export function validDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}
const isHttps = (v: string): boolean => /^https:\/\/[^\s]+$/.test(v);
/** True when a score path is relative, has no "..", no backslash and no drive letter, and ends in a score extension. */
export const isSafeScorePath = (f: string): boolean => !UNSAFE_PATH.test(f) && SCORE_EXT.test(f);
/** The `edition#number` key a raw row would have, or null when it has no usable edition and number. */
export function keyOfRow(data: RawRow): string | null {
  const edition = clean(data.edition)?.toLowerCase();
  const number = clean(data.number)?.toLowerCase();
  return edition === undefined || number === undefined ? null : `${edition}#${canonNumber(number)}`;
}
/** The score file names a cell lists, cleaned exactly as parseBatch cleans them. The script keys its file facts by these. */
export function scoreNames(cell: string | undefined): string[] {
  return list(cell);
}

/** Letters, digits and spaces only, accents kept, case folded: the exact-duplicate key. */
export function titleKey(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}
/** As titleKey with accents and a leading article removed: the near-duplicate key. */
export function nearKey(s: string): string {
  return titleKey(s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).replace(/^(the|a|an) /, '');
}
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length] as number;
}
const digitsOf = (s: string): string => s.replace(/\D+/g, ' ').trim();

/** Natural order of hymn numbers: 2 before 10, 12 before 12a. */
export function compareNumbers(a: string, b: string): number {
  const na = parseInt(a, 10);
  const nb = parseInt(b, 10);
  return na !== nb ? na - nb : a.localeCompare(b);
}
export const recordKey = (r: Pick<StagedHymn, 'edition' | 'number'>): string => `${r.edition}#${r.number}`;

/** Reads a CSV or JSON batch into raw rows. Whole-file problems come back as issues with `row: null`. */
export function readBatch(text: string, file: string): { rows: { row: number; data: RawRow }[]; issues: Issue[] } {
  const issues: Issue[] = [];
  const fileIssue = (reason: string, fix: string): void => void issues.push({ severity: 'error', file, row: null, field: null, reason, fix });
  const known = STAGING_COLUMNS as readonly string[];
  const nearest = (h: string): string => STAGING_COLUMNS.find((c) => editDistance(c, h, 2) <= 2) ?? '';
  if (file.toLowerCase().endsWith('.json')) {
    let json: unknown;
    try {
      json = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (error) {
      fileIssue(`not valid JSON (${error instanceof Error ? error.message : 'parse error'})`, 'Check the file in a JSON validator, or use the CSV template.');
      return { rows: [], issues };
    }
    const list = typeof json === 'object' && json !== null && Array.isArray((json as { rows?: unknown }).rows) ? ((json as { rows: unknown[] }).rows) : null;
    if (list === null) {
      fileIssue('the JSON file must be an object with a "rows" list', 'Start from data/catalogue/templates/cac-hymns-template.json.');
      return { rows: [], issues };
    }
    const rows: { row: number; data: RawRow }[] = [];
    list.forEach((item, i) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        issues.push({ severity: 'error', file, row: i + 1, field: null, reason: 'a row must be an object', fix: 'Use one object per hymn and tune.' });
        return;
      }
      const data: RawRow = {};
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        if (!known.includes(k)) {
          issues.push({ severity: 'error', file, row: i + 1, field: k, reason: `unknown field "${k}"`, fix: nearest(k) === '' ? 'Remove it.' : `Did you mean "${nearest(k)}"?` });
        } else if (v === null || v === undefined || v === '') continue;
        else if (typeof v === 'string') data[k as StagingColumn] = v;
        else if (typeof v === 'boolean' && k === 'lyrics_authorised') data[k as StagingColumn] = v ? 'yes' : 'no';
        else issues.push({ severity: 'error', file, row: i + 1, field: k, reason: 'values must be text', fix: 'Write the value as a string.' });
      }
      rows.push({ row: i + 1, data });
    });
    return { rows, issues };
  }
  // Blank lines are dropped but counted, so that a reported row is the row the owner sees in the spreadsheet.
  const all = parseCsvAll(text);
  const numbered = all.map((cells, i) => ({ cells, row: i + 1 })).filter((r) => r.cells.some((f) => f.trim() !== ''));
  const table = numbered.map((r) => r.cells);
  const header = table[0]?.map((h) => h.trim().toLowerCase());
  if (header === undefined) {
    fileIssue('the file is empty', 'Start from data/catalogue/templates/cac-hymns-template.csv.');
    return { rows: [], issues };
  }
  const seen = new Set<string>();
  header.forEach((h) => {
    if (!known.includes(h)) issues.push({ severity: 'error', file, row: 1, field: h, reason: `unknown column "${h}"`, fix: nearest(h) === '' ? 'Remove the column.' : `Did you mean "${nearest(h)}"?` });
    else if (seen.has(h)) issues.push({ severity: 'error', file, row: 1, field: h, reason: `column "${h}" appears twice`, fix: 'Remove one of them.' });
    seen.add(h);
  });
  for (const required of ['edition', 'number', 'title', 'tune']) {
    if (!header.includes(required)) fileIssue(`the column "${required}" is missing`, `Add a "${required}" column (see the template).`);
  }
  const rows: { row: number; data: RawRow }[] = [];
  numbered.slice(1).forEach(({ cells, row: sheetRow }) => {
    const data: RawRow = {};
    header.forEach((h, c) => {
      const v = cells[c] ?? '';
      if (known.includes(h) && v.trim() !== '') data[h as StagingColumn] = v;
    });
    // Any extra cell, even an empty one, means a comma inside an unquoted cell has shifted the columns to its right.
    if (cells.length > header.length) {
      issues.push({ severity: 'error', file, row: sheetRow, field: null, reason: 'the row has more cells than the header', fix: 'Quote any cell that contains a comma ("like, this"), and remove extra commas at the end of the row.' });
    }
    rows.push({ row: sheetRow, data });
  });
  return { rows, issues };
}

const clean = (v: string | undefined): string | undefined => {
  if (v === undefined) return undefined;
  const t = v.normalize('NFC').replace(/[ \t\r\n]+/g, ' ').trim();
  return t === '' ? undefined : t;
};
const list = (v: string | undefined): string[] => (clean(v) ?? '').split(';').map((s) => s.trim()).filter((s) => s !== '');

/** Parses the verses of a `lyrics` cell. Blocks are separated by a blank line; `Refrain:` marks the refrain; `2.` or `Verse 2:` numbers a verse. */
export function parseLyrics(raw: string): { ok: true; value: NonNullable<StagedHymn['lyrics']> } | { ok: false; reason: string } {
  const blocks = raw.normalize('NFC').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map((b) => b.trim()).filter((b) => b !== '');
  const verses: { n: number; text: string }[] = [];
  let refrain: string | null = null;
  for (const block of blocks) {
    const ref = /^(refrain|chorus)\s*:\s*/i.exec(block);
    if (ref !== null) {
      if (refrain !== null) return { ok: false, reason: 'more than one refrain' };
      refrain = block.slice(ref[0].length).trim();
      if (refrain === '') return { ok: false, reason: 'the refrain is empty' };
      continue;
    }
    const num = /^(?:verse\s+)?(\d{1,2})\s*[.):]\s*/i.exec(block);
    const n = num === null ? verses.length + 1 : parseInt(num[1] as string, 10);
    const text = (num === null ? block : block.slice(num[0].length)).trim();
    if (text === '') return { ok: false, reason: `verse ${n} is empty` };
    if (n !== verses.length + 1) return { ok: false, reason: `verse numbers must run 1, 2, 3 in order (found ${n} after ${verses.length})` };
    verses.push({ n, text });
  }
  if (verses.length === 0) return { ok: false, reason: 'no verses found' };
  return { ok: true, value: { verses, refrain } };
}

/** The text a hymn detail file would carry: numbered verses, the refrain after the first verse's blank line. */
export function lyricsText(l: NonNullable<StagedHymn['lyrics']>): string {
  return l.verses.map((v) => `${v.n}. ${v.text}`).join('\n\n') + (l.refrain === null ? '' : `\n\nRefrain: ${l.refrain}`);
}

const HYMN_FIELDS: StagingColumn[] = [
  'title', 'alt_titles', 'language', 'author', 'metre', 'topics', 'lyrics', 'lyrics_authorised', 'words_rights', 'words_owner', 'music_rights', 'music_owner',
  'arrangement_rights', 'arrangement_owner', 'compilation_owner', 'licence', 'licence_url', 'permission_granted_by', 'permission_date', 'evidence_ref',
  'source_name', 'source_url', 'source_reference', 'status', 'verified_by', 'verified_on', 'notes',
];

/** Validates the rows of one batch and builds the staged records. Records with an error are not returned. */
export function parseBatch(rows: readonly { row: number; data: RawRow }[], ctx: BatchContext): { records: StagedHymn[]; issues: Issue[]; rejected: string[]; newTopics: { id: string; name: string }[] } {
  const issues: Issue[] = [];
  const add = (severity: Issue['severity'], row: number | null, field: string | null, reason: string, fix: string, key?: string): void => {
    issues.push({ severity, file: ctx.file, row, field, reason, fix, ...(key === undefined ? {} : { key }) });
  };
  const groups = new Map<string, { row: number; data: RawRow }[]>();
  const order: string[] = [];
  const badRows: { row: number; key: string }[] = [];
  for (const r of rows) {
    const edition = clean(r.data.edition)?.toLowerCase();
    const rawNumber = clean(r.data.number)?.toLowerCase();
    const number = rawNumber === undefined ? undefined : canonNumber(rawNumber);
    const key = edition !== undefined && number !== undefined ? `${edition}#${number}` : `row ${r.row}`;
    if (edition === undefined) add('error', r.row, 'edition', 'the edition is missing', 'Give the edition code, for example the short code of the hymnbook edition.', key);
    else if (!EDITION.test(edition)) add('error', r.row, 'edition', `"${edition}" is not a valid edition code`, 'Use lower-case letters, digits and hyphens.', key);
    else if (/^example/i.test(edition)) add('error', r.row, 'edition', `"${edition}" is a placeholder edition from the template`, 'Replace it with the real edition code. Placeholder rows are never imported.', key);
    if (number === undefined) add('error', r.row, 'number', 'the hymn number is missing', 'Give the number as printed in the edition, such as 12 or 123a.', key);
    else if (!NUMBER.test(number)) add('error', r.row, 'number', `"${number}" is not a valid hymn number`, 'Use 1 to 4 digits and an optional letter, for example 12 or 123a.', key);
    if (edition === undefined || number === undefined || !EDITION.test(edition) || /^example/i.test(edition) || !NUMBER.test(number)) {
      badRows.push({ row: r.row, key });
      continue;
    }
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key)?.push({ row: r.row, data: r.data });
  }
  const records: StagedHymn[] = [];
  const rejected = new Set<string>(badRows.map((b) => b.key));
  const newTopicsOf = new Map<string, { id: string; name: string }[]>();

  for (const key of order) {
    const group = groups.get(key) as { row: number; data: RawRow }[];
    const first = group[0] as { row: number; data: RawRow };
    const before = issues.filter((i) => i.severity === 'error').length;
    const err = (row: number, field: string, reason: string, fix: string): void => add('error', row, field, reason, fix, key);
    const [edition, number] = key.split('#') as [string, string];

    // Hymn-level fields: later rows may repeat or leave blank, never contradict.
    const merged: RawRow = {};
    for (const f of HYMN_FIELDS) {
      for (const r of group) {
        const v = f === 'lyrics' ? r.data[f]?.trim() : clean(r.data[f]);
        if (v === undefined || v === '') continue;
        const have = merged[f];
        if (have === undefined) merged[f] = v;
        else if (have !== v) err(r.row, f, `"${f}" differs from row ${first.row} for hymn ${key}`, 'Rows of one hymn must agree; leave the cell blank on later tune rows.');
      }
    }
    for (const [f, v] of Object.entries(merged)) {
      const max = f === 'title' ? MAX_TITLE : f === 'notes' ? MAX_NOTES : MAX_SHORT;
      if (f !== 'lyrics' && v.length > max) err(first.row, f, `"${f}" is longer than ${max} characters`, 'Shorten it, or put long text in the lyrics field only if it is authorised.');
      if (f === 'alt_titles') for (const t of list(v)) if (t.length > MAX_ALT_TITLE) err(first.row, f, `the alternative title "${t.slice(0, 30)}..." is longer than ${MAX_ALT_TITLE} characters`, 'Alternative titles are short names, not hymn text.');
      if (f !== 'lyrics' && !(f === 'title' && /^example-only/i.test(v)) && EXAMPLE_MARKER.test(v)) err(first.row, f, 'contains the EXAMPLE marker of the template', 'This is placeholder text copied from the template. Replace it with the real value, or delete the row.');
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)) err(first.row, f, 'contains a control character', 'Remove it (re-save the file as UTF-8 text).');
      if (f !== 'lyrics' && /<\/?[a-z!]/i.test(v)) err(first.row, f, 'contains HTML-like markup', 'Remove the < > markup; only plain text is accepted.');
    }

    const title = merged.title;
    if (title === undefined) err(first.row, 'title', 'the title is missing', 'Give the official hymn title.');
    else if (/^example-only/i.test(title)) err(first.row, 'title', 'this is the placeholder row from the template', 'Delete the EXAMPLE-ONLY row. Placeholder rows are never imported.');
    let metre: string | null = null;
    if (merged.metre === undefined) err(first.row, 'metre', 'the metre is missing', 'Write it as 8.6.8.6, 8.7.8.7 D, or CM, LM, SM.');
    else {
      metre = normaliseMetre(merged.metre);
      if (metre === null) err(first.row, 'metre', `"${merged.metre}" is not a recognised metre`, 'Write it as 8.6.8.6, 8.7.8.7 D, or CM, LM, SM.');
    }
    const topics: string[] = [];
    const found: { id: string; name: string }[] = [];
    const wanted = list(merged.topics);
    if (wanted.length === 0) err(first.row, 'topics', 'no topic is given', 'Give at least one topic from data/catalogue/topics.json (separate several with ;).');
    for (const t of wanted) {
      const id = ctx.topics.get(t.toLowerCase()) ?? ctx.topics.get(slugify(t));
      if (EXAMPLE_MARKER.test(t) || /^example/i.test(t)) err(first.row, 'topics', `topic "${t}" is a placeholder from the template`, 'Give a real topic. Example topics are never created.');
      else if (id !== undefined) topics.push(id);
      else if (ctx.allowNewTopics === true && slugify(t) !== '') {
        topics.push(slugify(t));
        found.push({ id: slugify(t), name: t });
      } else {
        const near = [...ctx.topics.keys()].find((k) => editDistance(k, t.toLowerCase(), 2) <= 2);
        err(first.row, 'topics', `topic "${t}" is not in the controlled list`, near === undefined ? 'Add it to data/catalogue/topics.json, or re-run with --add-topics to accept the new topics from this file.' : `Did you mean "${near}"? Otherwise add it to data/catalogue/topics.json or re-run with --add-topics.`);
      }
    }

    if (found.length > 0) newTopicsOf.set(key, found);

    // Tunes: one hymn, many tunes. A tune never makes a new hymn number.
    const tunes: StagedTune[] = [];
    const tuneNames = new Set<string>();
    for (const r of group) {
      const names = list(r.data.tune);
      if (names.length === 0) {
        err(r.row, 'tune', 'the tune name is missing', 'Give the tune name. A hymn with several tunes uses one row per tune under the same number, or several names separated by ;.');
        continue;
      }
      const aligned = (col: StagingColumn): (string | undefined)[] => {
        const vals = list(r.data[col]);
        if (vals.length === 0) return names.map(() => undefined);
        if (vals.length === 1 && names.length === 1) return vals;
        if (vals.length !== names.length) {
          err(r.row, col, `"${col}" has ${vals.length} value(s) for ${names.length} tune(s)`, 'Give one value per tune, in the same order, or use one row per tune.');
          return names.map(() => undefined);
        }
        return vals;
      };
      const alts = names.length === 1 ? [list(r.data.tune_alt_names)] : names.map(() => [] as string[]);
      if (names.length > 1 && clean(r.data.tune_alt_names) !== undefined) err(r.row, 'tune_alt_names', 'other tune names need their own row when a row lists several tunes', 'Use one row per tune.');
      const metres = aligned('tune_metre');
      const composers = aligned('tune_composer');
      const files = aligned('score_file');
      names.forEach((name, i) => {
        const tk = titleKey(name);
        if (tk === '') return void err(r.row, 'tune', `"${name}" is not a usable tune name`, 'Use letters.');
        for (const [col, v] of [['tune', name], ['tune_alt_names', (alts[i] ?? []).join(';')], ['tune_composer', composers[i] ?? '']] as const) {
          if (EXAMPLE_MARKER.test(v)) err(r.row, col, 'contains the EXAMPLE marker of the template', 'This is placeholder text copied from the template. Replace it with the real value, or delete the row.');
        }
        if (tuneNames.has(tk)) return void err(r.row, 'tune', `tune "${name}" is listed twice for hymn ${key}`, 'List each tune once.');
        tuneNames.add(tk);
        let tuneMetre: string | null = null;
        const m = metres[i];
        if (m !== undefined) {
          tuneMetre = normaliseMetre(m);
          if (tuneMetre === null) err(r.row, 'tune_metre', `"${m}" is not a recognised metre`, 'Write it as 8.6.8.6, 8.7.8.7 D, or CM, LM, SM.');
        }
        let scoreFile: string | null = null;
        let scoreSha256: string | null = null;
        const f = files[i];
        if (f !== undefined) {
          if (UNSAFE_PATH.test(f) || !SCORE_EXT.test(f)) err(r.row, 'score_file', `"${f}" is not an allowed score path`, 'Use a path inside data/catalogue/staging/scores/ ending .mxl, .musicxml or .xml. No "..", no absolute path.');
          else {
            const fact = ctx.scoreFacts?.get(f);
            if (fact?.reason !== undefined) err(r.row, 'score_file', `score file "${f}" cannot be used: ${fact.reason}`, 'Put a normal file of reasonable size directly in data/catalogue/staging/scores/.');
            else if (fact === undefined || !fact.exists) err(r.row, 'score_file', `score file "${f}" does not exist`, 'Put the file in data/catalogue/staging/scores/ or leave the cell blank (the tune then stays "missing score").');
            else if (fact.importOk !== true) err(r.row, 'score_file', `score file "${f}" does not import with the app importer (${fact.importError ?? 'unknown error'})`, 'Open it in the app to see the message, or export it again from the notation program.');
            else {
              scoreFile = f;
              scoreSha256 = fact.sha256 ?? null;
            }
          }
        }
        tunes.push({ name, altNames: alts[i] ?? [], metre: tuneMetre, composer: composers[i] ?? null, scoreFile, scoreSha256 });
      });
    }

    // Provenance, rights, verification.
    const url = (f: StagingColumn, v: string | undefined): string | null => {
      if (v === undefined) return null;
      if (!isHttps(v)) err(first.row, f, `"${v}" is not an https link`, 'Use a full https:// address, or leave the cell blank.');
      return v;
    };
    const sourceName = merged.source_name;
    if (sourceName === undefined) err(first.row, 'source_name', 'the source is missing', 'Say where this entry comes from (the hymnbook, edition and page, or the list it was typed from).');
    const sourceUrl = url('source_url', merged.source_url);
    if (sourceName !== undefined && sourceUrl === null && merged.source_reference === undefined) err(first.row, 'source_reference', 'give a source_url or a source_reference', 'For example the page or list reference.');
    const right = (f: 'words' | 'music' | 'arrangement'): StagedRights => {
      const raw = merged[`${f}_rights` as StagingColumn]?.toLowerCase();
      let status: StagedRightsStatus = 'unknown';
      if (raw !== undefined) {
        if ((RIGHTS_VALUES as readonly string[]).includes(raw)) status = raw as StagedRightsStatus;
        else err(first.row, `${f}_rights`, `"${raw}" is not a rights status`, `Use one of: ${RIGHTS_VALUES.join(', ')}. Leave blank when unknown.`);
      }
      return { status, owner: merged[`${f}_owner` as StagingColumn] ?? null };
    };
    const rights = { words: right('words'), music: right('music'), arrangement: right('arrangement') };
    const used = Object.values(rights).map((r) => r.status);
    const permissionDate = merged.permission_date;
    if (permissionDate !== undefined && !validDate(permissionDate)) err(first.row, 'permission_date', `"${permissionDate}" is not a date`, 'Write it as YYYY-MM-DD.');
    const licenceUrl = url('licence_url', merged.licence_url);
    if (used.includes('licensed') && (merged.licence === undefined || licenceUrl === null)) err(first.row, 'licence', 'licensed rights need licence and licence_url', 'Name the licence and give its https link.');
    if (used.includes('permission-granted')) {
      if (merged.evidence_ref === undefined) err(first.row, 'evidence_ref', 'permission-granted rights need an evidence_ref', 'Give a reference id for the letter or email (never paste the evidence).');
      if (merged.permission_granted_by === undefined || permissionDate === undefined) err(first.row, 'permission_granted_by', 'permission-granted rights need permission_granted_by and permission_date', 'Say who granted it and when.');
    }
    if (merged.evidence_ref !== undefined && !EVIDENCE_REF.test(merged.evidence_ref)) err(first.row, 'evidence_ref', 'the evidence reference must be a short id (letters, digits and . _ / # - only, no spaces)', 'Give a reference id such as PERM-2024-03. It is published, so it must not hold a name, an address or the text of the permission.');
    const declaredRaw = merged.status?.toLowerCase();
    if (declaredRaw !== undefined && declaredRaw !== 'verified' && declaredRaw !== 'unverified') err(first.row, 'status', `"${declaredRaw}" is not a status you can set`, 'Leave blank or write "unverified" or "verified". The other states are worked out from the data.');
    const declared = declaredRaw === 'verified' ? 'verified' : 'unverified';
    const verifiedOn = merged.verified_on;
    if (declared === 'verified') {
      if (merged.verified_by === undefined) err(first.row, 'verified_by', 'a verified record needs verified_by', 'Give the name or role of the person who checked it against the source.');
      if (verifiedOn === undefined || !validDate(verifiedOn)) err(first.row, 'verified_on', 'a verified record needs a verified_on date', 'Write it as YYYY-MM-DD.');
      else if (verifiedOn > ctx.today) err(first.row, 'verified_on', `${verifiedOn} is in the future`, 'Use the date the check was done.');
    }

    // Lyrics only where authorised.
    let lyrics: StagedHymn['lyrics'] = null;
    const authorisedRaw = merged.lyrics_authorised?.toLowerCase();
    if (authorisedRaw !== undefined && !['yes', 'no', 'true', 'false'].includes(authorisedRaw)) err(first.row, 'lyrics_authorised', `"${authorisedRaw}" is not yes or no`, 'Write yes or no.');
    const lyricsAuthorised = authorisedRaw === 'yes' || authorisedRaw === 'true';
    if (merged.lyrics !== undefined) {
      if (!lyricsAuthorised || !CLEARED.includes(rights.words.status)) err(first.row, 'lyrics', 'lyrics were supplied but are not authorised', 'Lyrics are accepted only with lyrics_authorised=yes and words_rights public-domain-verified, licensed or permission-granted. Remove the lyrics and send them once the rights are confirmed.');
      else if (merged.lyrics.length > MAX_LYRICS) err(first.row, 'lyrics', `the lyrics are longer than ${MAX_LYRICS} characters`, 'Check that one hymn is in the cell.');
      else {
        const parsed = parseLyrics(merged.lyrics);
        if (parsed.ok) lyrics = parsed.value;
        else err(first.row, 'lyrics', parsed.reason, 'Separate verses with a blank line, start each with 1. 2. 3., and mark a refrain with "Refrain:".');
      }
    }

    // Clashes with what is already published.
    const publishedTitle = ctx.published?.get(key);
    if (title !== undefined && publishedTitle !== undefined && publishedTitle !== titleKey(title)) err(first.row, 'number', `number ${number} is already published in edition ${edition} under a different title`, 'Check the number. Published hymns are changed in data/catalogue/catalogue.json, not here.');
    else if (publishedTitle !== undefined) add('warning', first.row, 'number', `hymn ${key} is already published; changes here do not alter the published hymn`, 'Edit data/catalogue/catalogue.json to change a published hymn.', key);
    if (ctx.editions !== undefined && !ctx.editions.has(edition)) add('warning', first.row, 'edition', `edition "${edition}" is not defined in data/catalogue/catalogue.json yet`, 'It must be added there from a verified source before anything can be published.', key);

    if (issues.filter((i) => i.severity === 'error').length > before || title === undefined || metre === null || sourceName === undefined) {
      rejected.add(key);
      continue;
    }
    records.push({
      edition,
      number,
      title,
      altTitles: list(merged.alt_titles),
      language: merged.language ?? 'en',
      author: merged.author ?? null,
      metre,
      topics,
      tunes,
      lyrics,
      rights: { ...rights, lyricsAuthorised, compilationOwner: merged.compilation_owner ?? null },
      permission: { grantedBy: merged.permission_granted_by ?? null, grantedOn: permissionDate ?? null, licence: merged.licence ?? null, licenceUrl, evidenceRef: merged.evidence_ref ?? null },
      source: { name: sourceName, url: sourceUrl, reference: merged.source_reference ?? null },
      verification: { declared, verifiedBy: merged.verified_by ?? null, verifiedOn: verifiedOn ?? null },
      notes: merged.notes ?? null,
      importedFrom: ctx.file,
    });
  }

  // Duplicates inside the batch, against records already staged and against the published catalogue.
  const seenTitles = new Map<string, { number: string; title: string; where: string }>();
  const seed = (edition: string, number: string, title: string, tuneNames: readonly string[], where: string): void => {
    for (const t of tuneNames) seenTitles.set(`${edition}|${titleKey(title)}|${titleKey(t)}`, { number, title, where });
  };
  for (const e of ctx.existing ?? []) seed(e.edition, e.number, e.title, e.tunes.map((t) => t.name), 'is already staged');
  for (const h of ctx.publishedHymns ?? []) if (h.edition !== '') seed(h.edition, h.number, h.title, h.tunes, 'is already published');
  const kept: StagedHymn[] = [];
  for (const r of records) {
    const groupRow = (groups.get(recordKey(r)) as { row: number }[])[0]?.row ?? null;
    let clash = false;
    for (const t of r.tunes) {
      const k = `${r.edition}|${titleKey(r.title)}|${titleKey(t.name)}`;
      const other = seenTitles.get(k);
      if (other !== undefined && other.number !== r.number) {
        add('error', groupRow, 'title', `the same title and tune as hymn ${other.number} ("${r.title}", tune ${t.name}), which ${other.where}`, 'If it is the same hymn with another tune, add the tune as a row under the same number. Hymn numbers are never created by a tune. If the other entry was a typing mistake, remove it from your local staging.json (or from catalogue.json if published) first.', recordKey(r));
        clash = true;
      } else if (other === undefined) seenTitles.set(k, { number: r.number, title: r.title, where: 'is in this file' });
    }
    if (clash) rejected.add(recordKey(r));
    else kept.push(r);
  }
  const against: NearItem[] = [
    ...(ctx.existing ?? []).filter((e) => !kept.some((k) => recordKey(k) === recordKey(e))),
    ...(ctx.publishedHymns ?? []),
  ];
  const keptKeys = new Set(kept.map(recordKey));
  return {
    records: kept,
    issues: [...issues, ...nearDuplicateWarnings(kept, ctx.file, 50, against)],
    rejected: [...rejected],
    newTopics: [...newTopicsOf].filter(([k]) => keptKeys.has(k)).flatMap(([, v]) => v),
  };
}

type NearItem = Pick<StagedHymn, 'edition' | 'number' | 'title'>;

/** Warnings for titles that look the same but are not exact duplicates: same words without accents or a leading article, or one or two letters apart. */
export function nearDuplicateWarnings(records: readonly NearItem[], file: string, limit = 50, against: readonly NearItem[] = []): Issue[] {
  const out: Issue[] = [];
  // A pair within two edits has letter counts that differ by at most four, so the dynamic programme runs on few pairs.
  const profile = (k: string): Int8Array => {
    const v = new Int8Array(64);
    for (let i = 0; i < k.length; i++) v[k.charCodeAt(i) % 64] = (v[k.charCodeAt(i) % 64] as number) + 1;
    return v;
  };
  // Pairs are reported only when at least one side is in `records`; `against` (already staged or published) is compared with them.
  const focus = new Set(records.map(recordKey));
  const keyed = [...against, ...records].map((r) => {
    const k = nearKey(r.title);
    return { r, k, p: profile(k), d: digitsOf(k) };
  });
  const close = (a: Int8Array, b: Int8Array): boolean => {
    let diff = 0;
    for (let i = 0; i < 64; i++) {
      diff += Math.abs((a[i] as number) - (b[i] as number));
      if (diff > 4) return false;
    }
    return true;
  };
  const byLen = new Map<number, typeof keyed>();
  let more = 0;
  const warn = (a: NearItem, b: NearItem): void => {
    // A published hymn without an edition number (edition '') is compared with every edition.
    if ((a.edition !== b.edition && a.edition !== '' && b.edition !== '') || recordKey(a) === recordKey(b)) return;
    if (!focus.has(recordKey(a)) && !focus.has(recordKey(b))) return;
    if (out.length >= limit) {
      more = 1;
      return;
    }
    out.push({ severity: 'warning', file, row: null, field: 'title', reason: `titles "${a.title}" (${a.number}) and "${b.title}" (${b.number}) look alike`, fix: 'Check they are different hymns, not one hymn entered twice.', key: recordKey(a) });
  };
  for (const item of keyed) {
    if (more > 0) break; // enough to act on; further pairs are found on the next run
    for (let len = item.k.length - 2; len <= item.k.length + 2; len++) {
      for (const other of byLen.get(len) ?? []) {
        if (other.d !== item.d || !close(other.p, item.p)) continue;
        if (other.k === item.k || titleKey(other.r.title) === titleKey(item.r.title)) warn(other.r, item.r);
        else if (item.k.length > 10 && editDistance(other.k, item.k, 2) <= 2) warn(other.r, item.r);
      }
    }
    const bucket = byLen.get(item.k.length);
    if (bucket === undefined) byLen.set(item.k.length, [item]);
    else bucket.push(item);
  }
  if (more > 0) out.push({ severity: 'warning', file, row: null, field: 'title', reason: 'more near-duplicate title pairs exist and are not listed', fix: 'Fix the ones above first and run again.' });
  return out;
}

// ---- status -------------------------------------------------------------------------------------------------------

/** What is missing from a record, in plain words. Informational: lyrics are never required. */
export function missingFields(r: StagedHymn): string[] {
  const out: string[] = [];
  if (r.verification.declared !== 'verified') out.push('verification against the source');
  if (!CLEARED.includes(r.rights.words.status)) out.push('rights for the words');
  if (!CLEARED.includes(r.rights.music.status)) out.push('rights for the tune');
  const scored = r.tunes.filter((t) => t.scoreFile !== null);
  if (scored.length > 0 && !CLEARED.includes(r.rights.arrangement.status)) out.push('rights for the arrangement (score)');
  const unscored = r.tunes.filter((t) => t.scoreFile === null).map((t) => t.name);
  if (unscored.length > 0) out.push(`score for ${unscored.join(', ')}`);
  if (r.lyrics === null) out.push('authorised lyrics');
  return out;
}

/** The content state. `verified` needs a human check, known rights and at least one score file; it is the only state that can be published. */
export function contentStatus(r: StagedHymn): ContentStatus {
  if (r.verification.declared !== 'verified') return 'unverified';
  const scored = r.tunes.some((t) => t.scoreFile !== null);
  if (!CLEARED.includes(r.rights.words.status) || !CLEARED.includes(r.rights.music.status) || (scored && !CLEARED.includes(r.rights.arrangement.status))) return 'awaiting-rights';
  if (!scored) return 'missing-material';
  return 'verified';
}

/** True for editions or numbers used only as placeholders. */
export const isPlaceholder = (r: StagedHymn): boolean => /^example/i.test(r.edition) || /^example-only/i.test(r.title);

export const isPublishable = (r: StagedHymn): boolean => contentStatus(r) === 'verified' && !isPlaceholder(r);

// ---- merging into the store ---------------------------------------------------------------------------------------

function flatten(value: unknown, path: string, out: Map<string, string>): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => flatten(v, `${path}[${typeof v === 'object' && v !== null && 'name' in v ? String((v as { name: unknown }).name) : i}]`, out));
    if (value.length === 0) out.set(path, '[]');
  } else if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) if (!(path === '' && k === 'importedFrom')) flatten(v, path === '' ? k : `${path}.${k}`, out);
  } else out.set(path, JSON.stringify(value));
}
/** Field-level differences between two records, one line each. */
export function diffRecords(before: StagedHymn, after: StagedHymn): string[] {
  const a = new Map<string, string>();
  const b = new Map<string, string>();
  flatten(before, '', a);
  flatten(after, '', b);
  const lines: string[] = [];
  for (const [k, v] of b) {
    const old = a.get(k);
    if (old === undefined) lines.push(`+ ${k}: ${v}`);
    else if (old !== v) lines.push(`~ ${k}: ${old} -> ${v}`);
  }
  for (const [k, v] of a) if (!b.has(k)) lines.push(`- ${k}: ${v}`);
  return lines;
}

export interface MergeSummary {
  added: string[];
  updated: { key: string; changes: string[] }[];
  unchanged: string[];
}

/** Merges parsed records into a copy of the store. Never replaces a verified record with an unverified one or with an unstamped change. */
export function mergeIntoStore(store: StagingStore, incoming: readonly StagedHymn[], file: string): { store: StagingStore; summary: MergeSummary; issues: Issue[]; rejected: string[] } {
  const map = new Map(store.records.map((r) => [recordKey(r), r]));
  const summary: MergeSummary = { added: [], updated: [], unchanged: [] };
  const issues: Issue[] = [];
  const rejected: string[] = [];
  for (const r of incoming) {
    const key = recordKey(r);
    const have = map.get(key);
    if (have === undefined) {
      map.set(key, r);
      summary.added.push(key);
      continue;
    }
    const changes = diffRecords(have, r);
    if (changes.length === 0) {
      summary.unchanged.push(key);
      continue;
    }
    if (have.verification.declared === 'verified') {
      const reason =
        r.verification.declared !== 'verified'
          ? 'this would replace a verified record with unverified data'
          : (r.verification.verifiedOn ?? '') <= (have.verification.verifiedOn ?? '')
            ? 'this changes a verified record without a newer verified_on date'
            : null;
      if (reason !== null) {
        issues.push({ severity: 'error', file, row: null, field: 'status', reason: `hymn ${key}: ${reason}`, fix: 'Re-check the record against its source and set status=verified with your name and a newer verified_on date, or leave the verified record as it is.', key });
        rejected.push(key);
        continue;
      }
    }
    map.set(key, r);
    summary.updated.push({ key, changes });
  }
  const records = [...map.values()].sort((x, y) => x.edition.localeCompare(y.edition) || compareNumbers(x.number, y.number));
  return { store: { stagingVersion: STAGING_VERSION, records }, summary, issues, rejected };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/**
 * Checks one record of the store with the rules parseBatch applies to a batch, plus the shape of every field (a record
 * may have been edited by hand or damaged by a merge). Returns one message per problem, each starting with the hymn key.
 * Strict: this is the gate between the local staging file and the public catalogue.
 */
export function validateRecord(raw: unknown, today: string): string[] {
  const errors: string[] = [];
  if (!isObj(raw)) return ['a record in the staging file is not an object'];
  const id = isStr(raw.edition) && isStr(raw.number) ? `${raw.edition}#${raw.number}` : `a record with edition ${JSON.stringify(raw.edition)} and number ${JSON.stringify(raw.number)}`;
  const e = (m: string): void => void errors.push(`${id}: ${m}`);
  const text = (v: unknown, name: string, max: number): v is string => {
    if (!isStr(v) || v.trim() === '') {
      e(`${name} is missing or empty`);
      return false;
    }
    if (v.length > max) {
      e(`${name} is longer than ${max} characters`);
      return false;
    }
    return true;
  };

  if (!isStr(raw.edition) || !EDITION.test(raw.edition)) e('edition is missing or not a valid edition code');
  else if (/^example/i.test(raw.edition)) e('edition is a placeholder from the template');
  if (!isStr(raw.number) || !NUMBER.test(raw.number) || canonNumber(raw.number) !== raw.number) e('number is missing or not in canonical form (digits without leading zeros, optional lower-case letter)');
  if (text(raw.title, 'title', MAX_TITLE) && /^example-only/i.test(raw.title)) e('title is the placeholder from the template');
  if (!Array.isArray(raw.altTitles) || raw.altTitles.some((t) => !isStr(t) || t.trim() === '' || t.length > MAX_ALT_TITLE)) e(`altTitles must be a list of texts of at most ${MAX_ALT_TITLE} characters`);
  if (!text(raw.language, 'language', MAX_SHORT)) e('language is required');
  if (!strOrNull(raw.author) || (isStr(raw.author) && raw.author.length > MAX_SHORT)) e('author must be text or null');
  if (!isStr(raw.metre) || normaliseMetre(raw.metre) === null) e('metre is missing or not a recognised metre');
  if (!Array.isArray(raw.topics) || raw.topics.length === 0 || raw.topics.some((t) => !isStr(t) || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(t))) e('topics must be a non-empty list of topic ids');
  if (!strOrNull(raw.notes) || (isStr(raw.notes) && raw.notes.length > MAX_NOTES)) e(`notes must be text of at most ${MAX_NOTES} characters, or null`);
  if (!isStr(raw.importedFrom)) e('importedFrom must be text');

  // Rights first: other checks depend on them.
  let words = '';
  let anyLicensed = false;
  let anyPermission = false;
  let lyricsAuthorised = false;
  if (!isObj(raw.rights)) e('rights is missing');
  else {
    for (const part of ['words', 'music', 'arrangement'] as const) {
      const r = raw.rights[part];
      if (!isObj(r) || !isStr(r.status) || !(RIGHTS_VALUES as readonly string[]).includes(r.status)) e(`rights.${part}.status must be one of ${RIGHTS_VALUES.join(', ')}`);
      else {
        if (!strOrNull(r.owner)) e(`rights.${part}.owner must be text or null`);
        if (part === 'words') words = r.status;
        if (r.status === 'licensed') anyLicensed = true;
        if (r.status === 'permission-granted') anyPermission = true;
      }
    }
    if (typeof raw.rights.lyricsAuthorised !== 'boolean') e('rights.lyricsAuthorised must be true or false');
    else lyricsAuthorised = raw.rights.lyricsAuthorised;
    if (!strOrNull(raw.rights.compilationOwner)) e('rights.compilationOwner must be text or null');
  }

  if (!isObj(raw.permission)) e('permission is missing');
  else {
    const p = raw.permission;
    for (const k of ['grantedBy', 'grantedOn', 'licence', 'licenceUrl', 'evidenceRef']) if (!strOrNull(p[k])) e(`permission.${k} must be text or null`);
    if (isStr(p.grantedOn) && !validDate(p.grantedOn)) e('permission.grantedOn is not a date (YYYY-MM-DD)');
    if (isStr(p.licenceUrl) && !isHttps(p.licenceUrl)) e('permission.licenceUrl must be an https link');
    if (isStr(p.evidenceRef) && !EVIDENCE_REF.test(p.evidenceRef)) e('permission.evidenceRef must be a short reference id (no spaces or personal details)');
    if (anyLicensed && (!isStr(p.licence) || !isStr(p.licenceUrl))) e('licensed rights need permission.licence and permission.licenceUrl');
    if (anyPermission && (!isStr(p.evidenceRef) || !isStr(p.grantedBy) || !isStr(p.grantedOn))) e('permission-granted rights need evidenceRef, grantedBy and grantedOn');
  }

  if (!isObj(raw.source)) e('source is missing');
  else {
    text(raw.source.name, 'source.name', MAX_SHORT);
    if (!strOrNull(raw.source.url) || !strOrNull(raw.source.reference)) e('source.url and source.reference must be text or null');
    else {
      if (raw.source.url !== null && !isHttps(raw.source.url)) e('source.url must be an https link');
      if (raw.source.url === null && raw.source.reference === null) e('source needs a url or a reference');
    }
  }

  if (!isObj(raw.verification)) e('verification is missing');
  else {
    const v = raw.verification;
    if (v.declared !== 'verified' && v.declared !== 'unverified') e(`verification.declared must be exactly "verified" or "unverified" (found ${JSON.stringify(v.declared)})`);
    if (!strOrNull(v.verifiedBy) || !strOrNull(v.verifiedOn)) e('verification.verifiedBy and verifiedOn must be text or null');
    else {
      if (v.verifiedOn !== null && !validDate(v.verifiedOn)) e('verification.verifiedOn is not a date (YYYY-MM-DD)');
      if (v.declared === 'verified') {
        if (v.verifiedBy === null || v.verifiedBy.trim() === '') e('a verified record needs verification.verifiedBy (who checked it)');
        if (v.verifiedOn === null) e('a verified record needs verification.verifiedOn');
        else if (validDate(v.verifiedOn) && v.verifiedOn > today) e(`verification.verifiedOn ${v.verifiedOn} is in the future`);
      }
    }
  }

  if (!Array.isArray(raw.tunes) || raw.tunes.length === 0) e('tunes must be a non-empty list');
  else {
    const names = new Set<string>();
    raw.tunes.forEach((t: unknown, i) => {
      const at = `tunes[${i}]`;
      if (!isObj(t)) return void e(`${at} is not an object`);
      if (text(t.name, `${at}.name`, MAX_SHORT)) {
        const k = titleKey(t.name);
        if (k === '') e(`${at}.name is not a usable tune name`);
        else if (names.has(k)) e(`tune "${t.name}" is listed twice`);
        names.add(k);
      }
      if (!Array.isArray(t.altNames) || t.altNames.some((n) => !isStr(n) || n.trim() === '' || n.length > MAX_SHORT)) e(`${at}.altNames must be a list of texts`);
      if (!strOrNull(t.composer)) e(`${at}.composer must be text or null`);
      if (t.metre !== null && (!isStr(t.metre) || normaliseMetre(t.metre) === null)) e(`${at}.metre must be a recognised metre or null`);
      if (!strOrNull(t.scoreFile) || !strOrNull(t.scoreSha256)) e(`${at}.scoreFile and scoreSha256 must be text or null`);
      else {
        if ((t.scoreFile === null) !== (t.scoreSha256 === null)) e(`${at}: scoreFile and scoreSha256 must both be present or both be null`);
        if (t.scoreFile !== null && (UNSAFE_PATH.test(t.scoreFile) || !SCORE_EXT.test(t.scoreFile))) e(`${at}.scoreFile is not an allowed score path`);
        if (t.scoreSha256 !== null && !SHA256.test(t.scoreSha256)) e(`${at}.scoreSha256 must be 64 lower-case hex digits`);
      }
    });
  }

  if (raw.lyrics !== null) {
    const l = raw.lyrics;
    if (!isObj(l) || !Array.isArray(l.verses) || l.verses.length === 0 || !strOrNull(l.refrain)) e('lyrics must be null or hold verses and a refrain');
    else {
      let total = isStr(l.refrain) ? l.refrain.length : 0;
      l.verses.forEach((v: unknown, i) => {
        if (!isObj(v) || v.n !== i + 1 || !isStr(v.text) || v.text.trim() === '') e(`lyrics verse ${i + 1} is malformed (verses run 1, 2, 3 in order, with text)`);
        else total += v.text.length;
      });
      if (total > MAX_LYRICS) e(`the lyrics are longer than ${MAX_LYRICS} characters`);
      if (!lyricsAuthorised || !CLEARED.includes(words as StagedRightsStatus)) e('lyrics are present but are not authorised (lyricsAuthorised must be true and the words rights cleared)');
    }
  }

  // Every other text: no control characters, no markup, no template placeholder.
  const walk = (v: unknown, path: string): void => {
    if (isStr(v)) {
      if (CONTROL.test(v)) e(`${path} contains a control character`);
      if (/<\/?[a-z!]/i.test(v)) e(`${path} contains HTML-like markup`);
      if (EXAMPLE_MARKER.test(v)) e(`${path} contains the EXAMPLE marker of the template`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, path === '' ? k : `${path}.${k}`);
  };
  for (const [k, v] of Object.entries(raw)) if (k !== 'lyrics') walk(v, k);
  return errors;
}

/** Validates every record and the set (no two records with one key). */
export function validateStore(records: readonly unknown[], today: string): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const r of records) {
    errors.push(...validateRecord(r, today));
    if (isObj(r) && isStr(r.edition) && isStr(r.number)) {
      const k = `${r.edition}#${r.number}`;
      if (seen.has(k)) errors.push(`${k}: appears more than once in the staging file`);
      seen.add(k);
    }
  }
  return errors;
}

export type ReadStoreResult = { ok: true; store: StagingStore } | { ok: false; message: string; errors: string[] };

/**
 * Reads the store file: version check, hymn numbers brought to the canonical form (an older file may hold "07"), and
 * every record validated. One malformed record refuses the whole file, so nothing built from it can be partly wrong.
 */
export function readStore(json: unknown, today: string): ReadStoreResult {
  const bad = (message: string): ReadStoreResult => ({ ok: false, message, errors: [message] });
  if (!isObj(json)) return bad('the staging file is not an object');
  if (json.stagingVersion !== STAGING_VERSION) return bad(`staging file version ${String(json.stagingVersion)} is not supported (this script reads version ${STAGING_VERSION}). Update the script or migrate the file.`);
  if (!Array.isArray(json.records)) return bad('the staging file has no "records" list');
  const records = json.records.map((r: unknown) => (isObj(r) && isStr(r.number) ? { ...r, number: canonNumber(r.number) } : r));
  const errors = validateStore(records, today);
  if (errors.length > 0) return { ok: false, message: `the staging file has ${errors.length} problem(s): ${errors.join('; ')}`, errors };
  return { ok: true, store: { stagingVersion: STAGING_VERSION, records: records as unknown as StagedHymn[] } };
}

// ---- publishing ---------------------------------------------------------------------------------------------------

export interface PublishResult {
  catalogue: HymnCatalogue;
  published: string[];
  blocked: { key: string; reason: string }[];
  /** Set when the store itself is malformed. Nothing is published then and `catalogue` is the input, unchanged. */
  errors: string[];
}

export interface PublishOptions {
  /** Display names of the topics (id to name), so a topic created at publish keeps its diacritics. */
  topicNames?: ReadonlyMap<string, string>;
}

/** What the library entry declares about its file, as a rights status. Null when it declares nothing usable. */
export function declaredScoreRights(d: NonNullable<LibraryFact['declared']>): { status: 'public-domain-verified' | 'licensed'; licence: string | null; licenceUrl: string | null } | null {
  const licence = d.licence?.trim() ?? '';
  if (licence === '') return null;
  if (/^public domain/i.test(licence)) return { status: 'public-domain-verified', licence: null, licenceUrl: null };
  if (d.licenceUrl !== null && isHttps(d.licenceUrl)) return { status: 'licensed', licence, licenceUrl: d.licenceUrl };
  return null;
}
const same = (a: string | null, b: string | null): boolean => (a ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase() === (b ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

/** The records that `publishStaged` would try to publish. The script uses it to check library files for those only. */
export function publishCandidates(catalogue: HymnCatalogue, store: StagingStore): StagedHymn[] {
  return store.records.filter((r) => isPublishable(r) && !catalogue.editionEntries.some((e) => e.editionId === r.edition && canonNumber(e.number) === r.number));
}

/**
 * Moves verified, authorised records into a copy of the shipped catalogue. Everything else is left alone and listed.
 * `library` is public/library's facts: a score is attached only when a library entry has the recorded checksum.
 * The whole store is validated first; one malformed record stops everything (fail closed).
 */
export function publishStaged(catalogue: HymnCatalogue, store: StagingStore, library: readonly LibraryFact[], today: string, options: PublishOptions = {}): PublishResult {
  const errors = validateStore(store.records, today);
  if (errors.length > 0) return { catalogue, published: [], blocked: [], errors };
  let cat = JSON.parse(JSON.stringify(catalogue)) as HymnCatalogue;
  const published: string[] = [];
  const blocked: { key: string; reason: string }[] = [];
  const taken = new Set(cat.hymns.map((h) => h.id));
  // A plain title id only when no other record shares the title slug, so ids do not depend on publish order.
  const slugUse = new Map<string, number>();
  for (const r of store.records) slugUse.set(slugify(r.title), (slugUse.get(slugify(r.title)) ?? 0) + 1);
  const topicsBefore = new Set(cat.topics.map((t) => t.id));
  for (const r of store.records) {
    const key = recordKey(r);
    if (!isPublishable(r)) continue;
    if (cat.editionEntries.some((e) => e.editionId === r.edition && canonNumber(e.number) === r.number)) continue; // already published
    if (!cat.editions.some((e) => e.id === r.edition)) {
      blocked.push({ key, reason: `edition "${r.edition}" is not defined in data/catalogue/catalogue.json` });
      continue;
    }
    let id = slugify(r.title);
    if (id === '' || /^[0-9]+$/.test(id) || taken.has(id) || (slugUse.get(id) ?? 0) > 1) id = slugify(`${r.title} ${r.edition} ${r.number}`);
    // Words and tune rights each carry the licence or evidence their own status needs; arrangement rights must agree with the library entry.
    const component = (status: StagedRightsStatus): { licence?: string; licenceUrl?: string; evidenceRef?: string } => ({
      ...(status === 'licensed' && r.permission.licence !== null && r.permission.licenceUrl !== null ? { licence: r.permission.licence, licenceUrl: r.permission.licenceUrl } : {}),
      ...(status === 'permission-granted' && r.permission.evidenceRef !== null ? { evidenceRef: r.permission.evidenceRef } : {}),
    });
    const words = component(r.rights.words.status);
    let refusal: string | null = null;
    const rows: CsvRow[] = [];
    for (const [i, t] of r.tunes.entries()) {
      const lib = t.scoreSha256 === null ? undefined : library.find((l) => l.sha256 === t.scoreSha256 && l.verified);
      const row: CsvRow = {
        line: i + 1,
        hymnId: id,
        edition: r.edition,
        number: r.number,
        title: r.title,
        language: r.language,
        metre: r.metre,
        topics: r.topics.join(';'),
        text_rights: r.rights.words.status,
        text_source: r.source.name,
        tune: t.name,
        ...(r.altTitles.length > 0 ? { alt_titles: r.altTitles.join(';') } : {}),
        ...(r.author === null ? {} : { author: r.author }),
        ...(words.licence === undefined ? {} : { text_licence: words.licence, text_licence_url: words.licenceUrl as string }),
        ...(words.evidenceRef === undefined ? {} : { text_evidence_ref: words.evidenceRef }),
        ...(t.altNames.length > 0 ? { tune_alt_names: t.altNames.join(';') } : {}),
        ...(t.metre === null ? {} : { tune_metre: t.metre }),
        ...(t.composer === null ? {} : { tune_composer: t.composer }),
        ...(r.source.url === null ? {} : { tune_source_url: r.source.url }),
        tune_source: r.source.name,
      };
      if (lib !== undefined) {
        const declared = lib.declared === undefined ? null : declaredScoreRights(lib.declared);
        if (declared === null) refusal ??= `library entry "${lib.id}" declares no usable licence for its file, so the staged arrangement rights cannot be checked against it`;
        else if (declared.status !== r.rights.arrangement.status) refusal ??= `the staged arrangement rights (${r.rights.arrangement.status}) disagree with the licence the library entry "${lib.id}" declares (${declared.status === 'licensed' ? `licensed, ${declared.licence ?? ''}` : 'public domain'})`;
        else if (declared.status === 'licensed' && (!same(declared.licence, r.permission.licence) || !same(declared.licenceUrl, r.permission.licenceUrl))) refusal ??= `the staged licence (${r.permission.licence ?? 'none'}) is not the licence the library entry "${lib.id}" declares (${declared.licence ?? ''})`;
        else {
          const d = lib.declared as NonNullable<LibraryFact['declared']>;
          Object.assign(row, {
            library_id: lib.id,
            score_rights: declared.status,
            score_source: `Music Practice Library entry "${lib.id}" (${d.sourceName}): file rights text "${d.fileRights}"; recorded licence "${d.licence ?? ''}" (public/library/catalogue.json).`,
            ...(declared.licence === null ? {} : { score_licence: declared.licence, score_licence_url: declared.licenceUrl as string }),
          });
        }
      }
      rows.push(row);
    }
    if (refusal !== null) {
      blocked.push({ key, reason: refusal });
      continue;
    }
    if (!rows.some((row) => row.library_id !== undefined)) {
      blocked.push({ key, reason: 'no score file with the recorded checksum is in public/library yet; add it with the Music Practice Library workflow first' });
      continue;
    }
    const merged = mergeRows(cat, rows, { library, label: r.importedFrom, today });
    if (!merged.ok) {
      blocked.push({ key, reason: merged.errors.join('; ') });
      continue;
    }
    const next = merged.catalogue;
    // Tune rights: one record per tune. A tune already carrying different rights is not overwritten.
    const music = component(r.rights.music.status);
    const tuneRights: RightsRecord[] = [];
    for (const t of r.tunes) {
      const tuneId = slugify(t.name);
      const have = next.rights.find((x) => x.subjectType === 'tune' && x.subjectId === tuneId);
      const mine = { status: r.rights.music.status as RightsStatus, licence: music.licence ?? null, licenceUrl: music.licenceUrl ?? null, evidenceRef: music.evidenceRef ?? null };
      if (have !== undefined) {
        if (have.status !== mine.status || have.licence !== mine.licence || have.licenceUrl !== mine.licenceUrl || have.evidenceRef !== mine.evidenceRef) refusal ??= `tune "${t.name}" already has different rights in the catalogue (${have.status}); resolve the difference in catalogue.json first`;
      } else if (!tuneRights.some((x) => x.subjectId === tuneId)) {
        tuneRights.push({ id: `rights-tune-${tuneId}`, subjectType: 'tune', subjectId: tuneId, ...mine, notice: null, source: `${r.source.name}${r.source.reference === null ? '' : ` (${r.source.reference})`}`, uses: { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: false } });
      }
    }
    if (refusal !== null) {
      blocked.push({ key, reason: refusal });
      continue;
    }
    next.rights.push(...tuneRights);
    cat = next;
    taken.add(id);
    // Record that a named person checked it, without the name: the name stays in the owner's private staging file.
    cat.verifications.push({ subjectType: 'hymn', subjectId: id, field: 'metadata', checker: VERIFIER_ROLE, date: r.verification.verifiedOn as string, result: 'pass', notes: `Checked against: ${r.source.name}${r.source.reference === null ? '' : ` (${r.source.reference})`}` });
    for (const a of cat.associations.filter((x) => x.hymnId === id)) {
      a.verification = 'source-stated';
      a.source = { name: r.source.name, kind: 'primary', url: r.source.url, note: r.source.reference ?? `Recorded from ${r.importedFrom}.` };
    }
    for (const t of cat.topics) {
      const name = options.topicNames?.get(t.id);
      if (!topicsBefore.has(t.id) && name !== undefined && t.name === t.id) t.name = name;
    }
    const textRights = cat.rights.find((x) => x.subjectType === 'hymn-text' && x.subjectId === id);
    if (textRights !== undefined) {
      // The source and reference of the book only. Who granted a permission, and when, is never written here.
      textRights.source = `${r.source.name}${r.source.reference === null ? '' : ` (${r.source.reference})`}.`.trim();
      if (r.lyrics !== null && r.rights.lyricsAuthorised) {
        const hymn = cat.hymns.find((h) => h.id === id);
        if (hymn !== undefined) {
          hymn.lyrics = lyricsText(r.lyrics);
          hymn.firstLine = (r.lyrics.verses[0]?.text.split('\n')[0] ?? '').slice(0, 200);
          textRights.uses = { ...textRights.uses, showFirstLine: true, showFullLyrics: true };
        }
      }
    }
    published.push(key);
  }
  return { catalogue: cat, published, blocked, errors: [] };
}

// ---- report -------------------------------------------------------------------------------------------------------

export interface ReportInput {
  catalogue: HymnCatalogue;
  store: StagingStore;
  /** Names of the topics in the controlled list. */
  topics: readonly string[];
}

/** A plain markdown summary of the library by status and exactly what the owner must provide next. Deterministic: no clock. */
export function buildReport(input: ReportInput): string {
  const { catalogue, store } = input;
  const numbered = new Set(catalogue.editionEntries.map((e) => recordKey({ edition: e.editionId, number: e.number.toLowerCase() })));
  const staged = store.records.filter((r) => !isPlaceholder(r));
  const count = (s: ContentStatus): number => staged.filter((r) => contentStatus(r) === s && !numbered.has(recordKey(r))).length;
  const live = catalogue.hymns.filter((h) => h.demo !== true).length;
  const lines: string[] = [];
  lines.push('# CAC data report', '', 'Generated by `node scripts/catalogue-import.mjs report --write docs/architecture/CAC-DATA-REPORT.md`. Do not edit by hand; a test checks that it is current. The guide for the owner is `CAC-DATA-GUIDE.md`.', '');
  lines.push('## Where the library stands', '');
  lines.push('| State | Hymns |', '|---|---|');
  const unassessed = catalogue.rights.filter((r) => r.subjectType === 'hymn-text' && r.status === 'unknown').length;
  lines.push(`| Published${unassessed > 0 ? `; ${unassessed} with word rights not yet assessed (no words shown)` : ''} | ${live} |`);
  lines.push(`| Published with a CAC or other hymnbook number | ${numbered.size} |`);
  lines.push(`| Staged: verified, ready to publish | ${count('verified')} |`);
  lines.push(`| Staged: awaiting rights confirmation | ${count('awaiting-rights')} |`);
  lines.push(`| Staged: missing score material | ${count('missing-material')} |`);
  lines.push(`| Staged: imported but unverified | ${count('unverified')} |`);
  lines.push('', `Only published hymns appear in the app. Staged hymns live in \`data/catalogue/staging/staging.json\` on the owner's machine only: that folder is ignored by git, so staged hymns are never committed or shipped.`, '');
  const gaps = new Map<string, number>();
  for (const r of staged) if (!numbered.has(recordKey(r))) for (const m of missingFields(r)) gaps.set(m.replace(/^score for .*/, 'score file for at least one tune'), (gaps.get(m.replace(/^score for .*/, 'score file for at least one tune')) ?? 0) + 1);
  if (staged.length > 0) {
    lines.push('## What staged hymns still lack', '', '| Missing | Hymns |', '|---|---|');
    for (const [k, v] of [...gaps].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) lines.push(`| ${k} | ${v} |`);
    lines.push('');
  }
  lines.push('## What the owner must provide next', '');
  lines.push(
    '1. **The hymn list.** For each CAC hymn: the edition it comes from, the printed hymn number, the official title, the tune name(s), the metre and a topic, with where the list came from (a book and edition, or a file). Use `data/catalogue/templates/cac-hymns-template.csv`. This can start the library on its own; the hymns stay "unverified" and are not shown in the app.',
    '2. **The edition.** Its title, publisher, year, and whether the church or denomination owns the compilation rights, so that the edition can be added to the catalogue.',
    '3. **Rights, for every hymn:** who owns the words, who owns the tune, and who owns the arrangement of each score; whether each is public domain (with the source of that claim), under a licence, or used by written permission (who granted it, when, and a reference to the letter or email).',
    '4. **A named person to verify** each batch against the printed book, with the date.',
    '5. **Scores.** MusicXML or MXL files, where they exist, with the licence of each file. Scanned pages can be sent for later conversion; they cannot be used directly.',
    '6. **Topics.** The list of topics or categories the church uses, so that the controlled list in `data/catalogue/topics.json` matches the book.',
    '7. **Lyrics**, only where the rights above allow showing them.',
    '',
  );
  lines.push('## What can come from a hymn list and what cannot', '');
  lines.push('| From the hymn list alone | Needs separate information |', '|---|---|', '| Edition, hymn number, official title, tune name(s), metre, topic | Rights for words, tune and arrangement |', '| Alternative titles, author, language | Permission statements and evidence references |', '| Source of the list | Score files (MusicXML or MXL) |', '| | Lyrics, and permission to show them |', '| | Verification by a named person |', '');
  if (staged.length === 0) lines.push('No hymns are staged yet. Nothing has been supplied by the owner, so no CAC numbered hymn exists in the library.', '');
  if (input.topics.length > 0) lines.push(`Controlled topics today: ${input.topics.join(', ')}.`, '');
  return lines.join('\n');
}

/** The CSV header and one placeholder row that can never be imported or published. */
export function stagingTemplateCsv(): string {
  const cell = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const row: RawRow = {
    edition: 'example-only',
    number: '0',
    title: 'EXAMPLE-ONLY, DO NOT PUBLISH',
    metre: '8.6.8.6',
    topics: 'EXAMPLE-TOPIC',
    tune: 'EXAMPLE-TUNE-A; EXAMPLE-TUNE-B',
    words_rights: 'unknown',
    music_rights: 'unknown',
    source_name: 'EXAMPLE source: replace with the hymnbook, edition and page',
    source_reference: 'EXAMPLE reference',
    status: 'unverified',
    notes: 'Placeholder row showing the format. Delete it. One hymn can list several tunes in one row (separated by ;) or in several rows with the same number.',
  };
  return `${STAGING_COLUMNS.join(',')}\n${STAGING_COLUMNS.map((c) => cell(row[c] ?? '')).join(',')}\n`;
}
export function stagingTemplateJson(): string {
  const csvRow = parseCsv(stagingTemplateCsv());
  const header = csvRow[0] as string[];
  const data = csvRow[1] as string[];
  const row: Record<string, string> = {};
  header.forEach((h, i) => {
    if ((data[i] ?? '') !== '') row[h] = data[i] as string;
  });
  return `${JSON.stringify({ format: TEMPLATE_FORMAT, readme: 'One object per hymn and tune. Same field names as the CSV columns; see docs/architecture/CAC-DATA-GUIDE.md. The EXAMPLE-ONLY row is a placeholder and is refused by the importer: delete it.', rows: [row] }, null, 2)}\n`;
}
