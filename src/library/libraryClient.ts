// Fetches the library catalogue and single score files from this site. Nothing here runs until the guide is opened.
import { parseCatalogue } from './libraryTypes.ts';
import type { LibraryCatalogue, LibraryEntry } from './libraryTypes.ts';

export type FetchFn = (input: string) => Promise<Response>;

export const LOAD_FAILED_MESSAGE =
  'Could not load this score. It needs internet the first time. Check your connection and try again.';
export const CATALOGUE_FAILED_MESSAGE =
  'Could not load the music library. It needs internet the first time. Check your connection and try again.';
export const CHECKSUM_FAILED_MESSAGE = 'This score file was not what Clef2Do expected, so it was not loaded.';

export class LibraryError extends Error {}

/** Resolves against the app's base path, so it works wherever the app is hosted. */
function libraryUrl(name: string): string {
  return `${import.meta.env.BASE_URL}library/${name}`;
}

const defaultFetch: FetchFn = (input) => fetch(input);
let cached: { fetchFn: FetchFn; promise: Promise<LibraryCatalogue> } | null = null;

/** Forgets the catalogue, so the next load fetches again. Tests use it; the app never needs to. */
export function clearCatalogueCache(): void {
  cached = null;
}

async function fetchCatalogue(fetchFn: FetchFn): Promise<LibraryCatalogue> {
  let json: unknown;
  try {
    const response = await fetchFn(libraryUrl('catalogue.json'));
    if (!response.ok) throw new Error(String(response.status));
    json = await response.json();
  } catch {
    throw new LibraryError(CATALOGUE_FAILED_MESSAGE);
  }
  const parsed = parseCatalogue(json);
  if (!parsed.ok) throw new LibraryError(CATALOGUE_FAILED_MESSAGE);
  return parsed.value;
}

/** Fetches and validates the catalogue once. A failure is not kept, so a retry can succeed. */
export function loadCatalogue(fetchFn: FetchFn = defaultFetch): Promise<LibraryCatalogue> {
  if (cached !== null && cached.fetchFn === fetchFn) return cached.promise;
  const promise = fetchCatalogue(fetchFn);
  const entry = { fetchFn, promise };
  cached = entry;
  promise.catch(() => {
    if (cached === entry) cached = null;
  });
  return promise;
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string | null> {
  const subtle = typeof crypto === 'undefined' ? undefined : crypto.subtle;
  if (subtle === undefined) return null;
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The name the score gets when imported: the title plus the extension the importer needs. */
export function scoreFileName(entry: LibraryEntry): string {
  const safe = Array.from(entry.title)
    .filter((c) => c.charCodeAt(0) >= 32 && !'\\/:*?"<>|'.includes(c))
    .join('')
    .trim();
  return `${safe === '' ? entry.id : safe}${entry.file.toLowerCase().endsWith('.mxl') ? '.mxl' : '.musicxml'}`;
}

/** Fetches one score file, checks its SHA-256 when the browser can, and returns it as a File. */
export async function fetchScoreFile(entry: LibraryEntry, fetchFn: FetchFn = defaultFetch): Promise<File> {
  let bytes: ArrayBuffer;
  try {
    const response = await fetchFn(libraryUrl(entry.file));
    if (!response.ok) throw new Error(String(response.status));
    bytes = await response.arrayBuffer();
  } catch {
    throw new LibraryError(LOAD_FAILED_MESSAGE);
  }
  const actual = await sha256Hex(bytes);
  if (actual !== null && actual !== entry.sha256) throw new LibraryError(CHECKSUM_FAILED_MESSAGE);
  return new File([bytes], scoreFileName(entry), { type: entry.file.toLowerCase().endsWith('.mxl') ? 'application/vnd.recordare.musicxml' : 'application/vnd.recordare.musicxml+xml' });
}
