// Turns rows of a CSV file into catalogue records (docs/architecture/CATALOGUE.md, "Adding hymns"). Pure: the script
// (scripts/catalogue-import.mjs) reads the files and passes in what it found. Nothing is guessed: a row that lacks
// a source or known rights, or that repeats a number, is an error and nothing from the file is added.
import { normaliseMetre } from './indexSearch.ts';
import type {
  HymnCatalogue,
  Hymn,
  RightsRecord,
  RightsStatus,
  Score,
  Tune,
  HymnTuneAssociation,
  VerificationRecord,
} from './types.ts';

export const CSV_COLUMNS = [
  'edition',
  'number',
  'title',
  'alt_titles',
  'language',
  'author',
  'metre',
  'topics',
  'text_rights',
  'text_licence',
  'text_licence_url',
  'text_evidence_ref',
  'text_source',
  'tune',
  'tune_alt_names',
  'tune_metre',
  'tune_composer',
  'tune_source',
  'tune_source_url',
  'library_id',
  'score_rights',
  'score_licence',
  'score_licence_url',
  'score_evidence_ref',
  'score_source',
] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];
/** `hymnId` is not a CSV column: the staging publisher sets it so two hymns with one title get different ids. */
export type CsvRow = Partial<Record<CsvColumn, string>> & { line: number; hymnId?: string };

/** RFC 4180 style: commas, double-quoted fields, doubled quotes, CR LF or LF. Returns the records as arrays. */
export function parseCsv(text: string): string[][] {
  return parseCsvAll(text).filter((r) => r.some((f) => f.trim() !== ''));
}

/**
 * As parseCsv, but keeps blank records so that the index of a record is its spreadsheet row minus one. A reader that
 * reports row numbers must use this one and skip the blanks itself.
 */
export function parseCsvAll(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i] as string;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * The canonical form of a hymn number: leading zeros removed ("07" is "7", "007a" is "7a", "0" stays "0"), lower case.
 * Two numbers that differ only by leading zeros are the same hymn.
 */
export function canonNumber(n: string): string {
  const t = n.trim().toLowerCase();
  return /^0+(?=[0-9])/.test(t) ? t.replace(/^0+(?=[0-9])/, '') : t;
}

export type RowsResult = { ok: true; rows: CsvRow[] } | { ok: false; errors: string[] };

/** Reads the header and the rows. An unknown column is an error, so a misspelt "text_rights" is never ignored. */
export function csvToRows(text: string): RowsResult {
  const table = parseCsv(text);
  const header = table[0]?.map((h) => h.trim().toLowerCase());
  if (header === undefined) return { ok: false, errors: ['The CSV file is empty'] };
  const errors: string[] = [];
  for (const h of header) if (!(CSV_COLUMNS as readonly string[]).includes(h)) errors.push(`Unknown column "${h}"`);
  for (const required of ['title', 'text_rights', 'text_source']) if (!header.includes(required)) errors.push(`Missing column "${required}"`);
  if (errors.length > 0) return { ok: false, errors };
  const rows = table.slice(1).map((cells, i): CsvRow => {
    const row: CsvRow = { line: i + 2 };
    header.forEach((h, c) => {
      const v = (cells[c] ?? '').trim();
      if (v !== '') (row as Record<string, string | number>)[h] = v;
    });
    return row;
  });
  return { ok: true, rows };
}

export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

const SHIPPABLE_STATUSES: RightsStatus[] = ['public-domain-verified', 'licensed', 'permission-granted', 'restricted'];

/** The library facts a CSV score reference needs. `verified` is true only when the script checked the file itself. */
export interface LibraryFact {
  id: string;
  sha256: string;
  format: 'MXL' | 'MusicXML';
  key: string;
  parts: string;
  file: string;
  verified: boolean;
  /** What the library entry declares about the file, so that staged rights can be checked against it. Absent for entries read without them. */
  declared?: { fileRights: string; licence: string | null; licenceUrl: string | null; sourceName: string };
}

export interface MergeOptions {
  library: readonly LibraryFact[];
  /** Where the rows came from, for example the file name. Recorded as the source of new topics. */
  label: string;
  today: string;
}

export type MergeResult = { ok: true; catalogue: HymnCatalogue; added: string[] } | { ok: false; errors: string[] };

function split(v: string | undefined): string[] {
  return (v ?? '').split(';').map((s) => s.trim()).filter((s) => s !== '');
}

function rightsFrom(
  row: CsvRow,
  prefix: 'text' | 'score',
  subjectType: 'hymn-text' | 'score',
  subjectId: string,
  source: string,
  errors: string[],
): RightsRecord | null {
  const at = `line ${row.line}`;
  const status = row[`${prefix}_rights`] as RightsStatus | undefined;
  if (status === undefined || !SHIPPABLE_STATUSES.includes(status)) {
    errors.push(`${at}: ${prefix}_rights is missing or unknown ("${status ?? ''}"). Allowed: ${SHIPPABLE_STATUSES.join(', ')}. Items with unknown rights are refused.`);
    return null;
  }
  const licence = row[`${prefix}_licence`] ?? null;
  const licenceUrl = row[`${prefix}_licence_url`] ?? null;
  const evidenceRef = row[`${prefix}_evidence_ref`] ?? null;
  if (status === 'licensed' && (licence === null || licenceUrl === null)) errors.push(`${at}: licensed ${prefix} rights need ${prefix}_licence and ${prefix}_licence_url`);
  if (status === 'permission-granted' && evidenceRef === null) errors.push(`${at}: permission-granted ${prefix} rights need ${prefix}_evidence_ref (a reference id, never the evidence itself)`);
  const open = status !== 'restricted';
  return {
    id: `rights-${prefix === 'text' ? 'text' : 'score'}-${subjectId}`,
    subjectType,
    subjectId,
    status,
    licence,
    licenceUrl,
    evidenceRef,
    notice: null,
    source,
    uses: { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: prefix === 'score' && open },
  };
}

/** Adds the hymns of a CSV file to a copy of the catalogue. All or nothing. */
export function mergeRows(existing: HymnCatalogue, rows: readonly CsvRow[], options: MergeOptions): MergeResult {
  const errors: string[] = [];
  const cat: HymnCatalogue = JSON.parse(JSON.stringify(existing)) as HymnCatalogue;
  const groups = new Map<string, CsvRow[]>();
  for (const row of rows) {
    const title = row.title;
    if (title === undefined) {
      errors.push(`line ${row.line}: title is missing`);
      continue;
    }
    if ((row.edition === undefined) !== (row.number === undefined)) errors.push(`line ${row.line}: edition and number go together`);
    const key = row.number !== undefined ? `${row.edition ?? ''}#${canonNumber(row.number)}` : `title#${slugify(title)}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const added: string[] = [];
  for (const [, group] of groups) {
    const first = group[0] as CsvRow;
    const title = first.title as string;
    const at = `line ${first.line}`;
    const id = first.hymnId ?? slugify(title);
    if (id === '' || /^[0-9]+$/.test(id)) {
      errors.push(`${at}: the title "${title}" cannot make an id`);
      continue;
    }
    if (cat.hymns.some((h) => h.id === id)) {
      errors.push(`${at}: hymn "${title}" already exists (id ${id}); edit data/catalogue/catalogue.json to change it`);
      continue;
    }
    if (first.number !== undefined) {
      const clash = cat.editionEntries.find((e) => e.editionId === first.edition && canonNumber(e.number) === canonNumber(first.number as string));
      if (clash !== undefined) errors.push(`${at}: number ${first.number} is already used in edition ${first.edition} (by ${clash.hymnId})`);
      if (!cat.editions.some((e) => e.id === first.edition)) errors.push(`${at}: edition "${first.edition ?? ''}" does not exist; add it to the catalogue file first`);
    }
    for (const row of group) {
      for (const k of ['title', 'metre', 'text_rights', 'text_licence', 'text_source', 'edition', 'number'] as const) {
        if (row[k] !== first[k]) errors.push(`line ${row.line}: ${k} differs from line ${first.line}; rows of one hymn must agree on it`);
      }
    }
    let metre: string | null = null;
    if (first.metre !== undefined) {
      metre = normaliseMetre(first.metre);
      if (metre === null) errors.push(`${at}: malformed metre "${first.metre}" (write 8.6.8.6, 8.7.8.7 D, CM, LM or SM)`);
    }
    const topicIds: string[] = [];
    for (const name of split(first.topics)) {
      const topicId = slugify(name);
      if (topicId === '') continue;
      if (!cat.topics.some((t) => t.id === topicId)) cat.topics.push({ id: topicId, name, source: `Import ${options.label}` });
      topicIds.push(topicId);
    }
    const textRights = rightsFrom(first, 'text', 'hymn-text', id, first.text_source as string, errors);
    const hymn: Hymn = {
      id,
      title,
      altTitles: split(first.alt_titles),
      firstLine: null,
      language: first.language ?? 'en',
      author: first.author ?? null,
      topics: topicIds,
      metre,
    };
    cat.hymns.push(hymn);
    if (textRights !== null) cat.rights.push(textRights);
    if (first.number !== undefined && first.edition !== undefined) {
      cat.editionEntries.push({ editionId: first.edition, number: first.number, hymnId: id, printedTitle: null, printedFirstLine: null, tuneRefs: [] });
    }
    group.forEach((row, i) => {
      const rowAt = `line ${row.line}`;
      let tune: Tune | undefined;
      if (row.tune !== undefined) {
        const tuneId = slugify(row.tune);
        tune = cat.tunes.find((t) => t.id === tuneId);
        const tuneMetre = row.tune_metre === undefined ? null : normaliseMetre(row.tune_metre);
        if (row.tune_metre !== undefined && tuneMetre === null) errors.push(`${rowAt}: malformed tune_metre "${row.tune_metre}"`);
        if (tune === undefined) {
          tune = { id: tuneId, name: row.tune, altNames: split(row.tune_alt_names), composer: row.tune_composer ?? null, metre: tuneMetre };
          cat.tunes.push(tune);
        }
        const assoc: HymnTuneAssociation = {
          id: `${id}-${tuneId}`,
          hymnId: id,
          tuneId,
          role: i === 0 ? 'primary' : 'alternative',
          verses: null,
          editionId: null,
          source: { name: row.tune_source ?? (first.text_source as string), url: row.tune_source_url ?? null, note: `Recorded from ${options.label}.` },
          verification: 'unverified',
          notes: null,
        };
        cat.associations.push(assoc);
      }
      if (row.library_id !== undefined) {
        const lib = options.library.find((l) => l.id === row.library_id);
        if (lib === undefined) {
          errors.push(`${rowAt}: library_id "${row.library_id}" is not in public/library/catalogue.json`);
          return;
        }
        if (!lib.verified) {
          errors.push(`${rowAt}: the score file of "${lib.id}" was not verified (it must exist, match its SHA-256 and import)`);
          return;
        }
        const scoreId = `${id}-${slugify(tune?.name ?? 'score')}-score`;
        const rights = rightsFrom(row, 'score', 'score', scoreId, row.score_source ?? '', errors);
        if (row.score_source === undefined) errors.push(`${rowAt}: score_source is missing for library_id "${lib.id}"`);
        if (rights !== null) cat.rights.push(rights);
        const score: Score = {
          id: scoreId,
          hymnId: id,
          tuneId: tune?.id ?? null,
          arrangement: lib.parts,
          key: lib.key,
          version: `library-${lib.sha256.slice(0, 8)}`,
          format: lib.format,
          libraryEntryId: lib.id,
          file: lib.file,
          sha256: lib.sha256,
          playable: rights?.uses.publishScore === true,
        };
        cat.scores.push(score);
        const check: VerificationRecord = {
          subjectType: 'score',
          subjectId: scoreId,
          field: 'score',
          checker: 'scripts/catalogue-import.mjs: the file exists, matches its SHA-256 and imports with the app importer',
          date: options.today,
          result: 'pass',
          notes: 'Automated check only. No human listening or sol-fa check is recorded here.',
        };
        cat.verifications.push(check);
      }
    });
    added.push(id);
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, catalogue: cat, added };
}

/** A header line and one example row, for the owner to start from. */
export function csvTemplate(): string {
  return `${CSV_COLUMNS.join(',')}\n`;
}
