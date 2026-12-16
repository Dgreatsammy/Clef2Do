// Types and a runtime validator for public/library/catalogue.json, the curated list of scores that ship with Clef2Do.
// Every entry names where the file came from, who made it, and the licence that lets Clef2Do share it.

export const LIBRARY_CATALOGUE_VERSION = 1;

export interface LibrarySource {
  name: string;
  repoUrl: string;
  /** Full commit SHA the file was copied from. */
  commit: string;
  /** Path inside the repository at that commit. */
  path: string;
  /** A link to the file at that commit. */
  permalink: string;
  licence: string;
  licenceUrl: string;
  attribution: string;
}

export interface LibraryEntry {
  id: string;
  title: string;
  altTitles: string[];
  composer: string;
  /** The text author, as the file credits them. Null when the file names none. */
  lyricist: string | null;
  /** The person who transcribed or arranged the file, as the file credits them. Null when none. */
  arranger: string | null;
  /** The translator named in the file. Null when none. */
  translator: string | null;
  /** The tune name, for hymn tunes. Null when the piece has none. */
  tune: string | null;
  category: string[];
  /** The key signature of the first measure as Clef2Do reads it, for example "D major" or "1 sharp". */
  key: string;
  /** True when the first part's key signature changes later in the piece. */
  keyChanges: boolean;
  /** MXL is the compressed form; MusicXML is the plain .musicxml or .xml form. */
  format: 'MXL' | 'MusicXML';
  /** What Clef2Do reads from the file, for example "Gesang, Pianoforte x4". */
  parts: string;
  partCount: number;
  /** True only when the importer identifies exactly one Soprano, Alto, Tenor and Bass part (four parts in all). Computed from the file by the generator; the drift test enforces it. */
  satb: boolean;
  /** File name inside public/library, ending in .mxl or .musicxml. It contains the first 8 hex digits of the SHA-256. */
  file: string;
  bytes: number;
  sha256: string;
  /** The rights text inside the file itself. */
  fileRights: string;
  source: LibrarySource;
}

export interface LibraryCatalogue {
  version: number;
  generatedBy: string;
  count: number;
  totalBytes: number;
  entries: LibraryEntry[];
}

export type CatalogueResult = { ok: true; value: LibraryCatalogue } | { ok: false; error: string };

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hasText(o: Obj, k: string): boolean {
  return typeof o[k] === 'string' && (o[k] as string).trim() !== '';
}

function strOrNull(o: Obj, k: string): boolean {
  return o[k] === null || (typeof o[k] === 'string' && (o[k] as string).trim() !== '');
}

function strArray(o: Obj, k: string): boolean {
  return Array.isArray(o[k]) && (o[k] as unknown[]).every((s) => typeof s === 'string' && s.trim() !== '');
}

const REQUIRED_SOURCE = ['name', 'repoUrl', 'commit', 'path', 'permalink', 'licence', 'licenceUrl', 'attribution'] as const;
const REQUIRED_TEXT = ['id', 'title', 'composer', 'key', 'parts', 'file', 'fileRights'] as const;

function entryError(e: unknown, index: number): string | null {
  const at = `entries[${index}]`;
  if (!isObj(e)) return `${at} is not an object`;
  for (const k of REQUIRED_TEXT) if (!hasText(e, k)) return `${at}.${k} is missing`;
  for (const k of ['lyricist', 'arranger', 'translator', 'tune'] as const) {
    if (!strOrNull(e, k)) return `${at}.${k} must be text or null`;
  }
  if (!strArray(e, 'altTitles')) return `${at}.altTitles must be a list of text`;
  if (!strArray(e, 'category') || (e.category as unknown[]).length === 0) return `${at}.category must be a non-empty list`;
  if (e.format !== 'MXL' && e.format !== 'MusicXML') return `${at}.format must be MXL or MusicXML`;
  if (typeof e.keyChanges !== 'boolean') return `${at}.keyChanges must be true or false`;
  if (typeof e.satb !== 'boolean') return `${at}.satb must be true or false`;
  if (e.satb === true && e.partCount !== 4) return `${at}.satb needs exactly four parts`;
  if (!Number.isInteger(e.partCount) || (e.partCount as number) < 1) return `${at}.partCount is invalid`;
  if (!Number.isInteger(e.bytes) || (e.bytes as number) < 1) return `${at}.bytes is invalid`;
  if (typeof e.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(e.sha256)) return `${at}.sha256 is invalid`;
  if (!isObj(e.source)) return `${at}.source is missing`;
  for (const k of REQUIRED_SOURCE) if (!hasText(e.source, k)) return `${at}.source.${k} is missing`;
  if (!/^[0-9a-f]{40}$/.test(e.source.commit as string)) return `${at}.source.commit is not a full commit SHA`;
  return null;
}

/** Checks the shape of a parsed catalogue. It never throws; the caller shows or logs `error`. */
export function parseCatalogue(json: unknown): CatalogueResult {
  if (!isObj(json)) return { ok: false, error: 'The catalogue is not an object' };
  if (json.version !== LIBRARY_CATALOGUE_VERSION) return { ok: false, error: 'Unsupported catalogue version' };
  if (!Array.isArray(json.entries)) return { ok: false, error: 'The catalogue has no entries list' };
  const ids = new Set<string>();
  for (let i = 0; i < json.entries.length; i++) {
    const problem = entryError(json.entries[i], i);
    if (problem !== null) return { ok: false, error: problem };
    const id = (json.entries[i] as LibraryEntry).id;
    if (ids.has(id)) return { ok: false, error: `Duplicate id ${id}` };
    ids.add(id);
  }
  if (json.count !== json.entries.length) return { ok: false, error: 'count does not match the entries' };
  if (typeof json.generatedBy !== 'string' || typeof json.totalBytes !== 'number') {
    return { ok: false, error: 'generatedBy or totalBytes is missing' };
  }
  return { ok: true, value: json as unknown as LibraryCatalogue };
}
