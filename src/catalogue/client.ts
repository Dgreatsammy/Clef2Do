// Loads the hymn catalogue the way the app uses it (docs/architecture/CATALOGUE.md): the small index and the manifest
// first (both precached by the service worker, so they work offline), then one hymn's detail file when it is opened.
// Every file is checked against the SHA-256 in the manifest when the browser can compute it. Nothing here throws.
import { loadCatalogue as loadLibrary } from '../library/libraryClient.ts';
import type { FetchFn } from '../library/libraryClient.ts';
import type { LibraryEntry } from '../library/libraryTypes.ts';
import { FILES_VERSION, INDEX_PATH, MANIFEST_PATH, RIGHTS_CODES, detailPath } from './files.ts';
import type { CatalogueIndex, HymnDetail, IndexHymn, Manifest, RightsCode } from './files.ts';
import { CURRENT_SCHEMA_VERSION } from './types.ts';
import { validateCatalogue } from './validate.ts';

export const CATALOGUE_UNAVAILABLE_MESSAGE =
  'The hymn catalogue could not be loaded. It needs internet the first time. The rest of Clef2Do still works.';
export const CATALOGUE_INVALID_MESSAGE = 'The hymn catalogue files are not valid, so they were not used. The rest of Clef2Do still works.';
export const CATALOGUE_TOO_NEW_MESSAGE =
  'The hymn catalogue was made for a newer version of Clef2Do. Reload the page to update, then try again.';
export const DETAIL_UNAVAILABLE_MESSAGE = 'The details of this hymn could not be loaded. They need internet the first time they are opened.';
export const DETAIL_STALE_MESSAGE =
  'This hymn was updated after this page was loaded, so its old details are gone. Reload the page to update, then open it again.';
export const DETAIL_INVALID_MESSAGE = 'The details of this hymn are not valid, so they were not shown.';

/** Detail files and scores opened once are kept here by the service worker; updates keep this cache. */
export const CATALOGUE_CACHE = 'solfa-catalogue-v1';

const SHIPPABLE = new Set<string>(Object.values(RIGHTS_CODES));

function hasScore(h: IndexHymn): boolean {
  return h.s !== undefined || (h.tu ?? []).some((t) => t.s !== undefined);
}

function filesUrl(path: string): string {
  return `${import.meta.env.BASE_URL}catalogue/${path}`;
}

async function sha256Hex(text: string): Promise<string | null> {
  const subtle = typeof crypto === 'undefined' ? undefined : crypto.subtle;
  if (subtle === undefined) return null;
  const digest = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isScore(v: unknown): boolean {
  return Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string';
}

function validHymn(h: unknown): h is IndexHymn {
  if (!isObj(h) || typeof h.id !== 'string' || typeof h.t !== 'string' || typeof h.h !== 'string') return false;
  if (h.a !== undefined && !(Array.isArray(h.a) && h.a.every((x) => typeof x === 'string'))) return false;
  if (h.m !== undefined && typeof h.m !== 'string') return false;
  if (h.ss !== undefined && h.ss !== 1) return false;
  if (h.mu !== undefined && h.mu !== 1) return false;
  if (h.tp !== undefined && !(Array.isArray(h.tp) && h.tp.every((x) => typeof x === 'string'))) return false;
  if (h.n !== undefined && !(Array.isArray(h.n) && h.n.every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === 'string' && typeof x[1] === 'string'))) return false;
  if (h.s !== undefined && !isScore(h.s)) return false;
  if (h.tu !== undefined) {
    if (!Array.isArray(h.tu)) return false;
    for (const t of h.tu) {
      if (!isObj(t) || typeof t.i !== 'string' || typeof t.n !== 'string') return false;
      if (t.s !== undefined && !isScore(t.s)) return false;
      if (t.m !== undefined && typeof t.m !== 'string') return false;
    }
  }
  return true;
}

export type ParsedIndex = { ok: true; index: CatalogueIndex; dropped: number } | { ok: false; message: string };

/**
 * Checks a parsed index. The rights gate runs here too: a hymn without a known, shippable rights code is dropped and
 * counted, never shown, even if a bad file got this far. A malformed hymn rejects the whole file.
 */
export function parseIndex(json: unknown): ParsedIndex {
  if (!isObj(json) || typeof json.filesVersion !== 'number') return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
  if (json.filesVersion > FILES_VERSION) return { ok: false, message: CATALOGUE_TOO_NEW_MESSAGE };
  if (json.filesVersion !== FILES_VERSION || typeof json.dataVersion !== 'string') return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
  if (!Array.isArray(json.hymns) || !Array.isArray(json.editions) || !Array.isArray(json.topics)) return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
  const seen = new Set<string>();
  const hymns: IndexHymn[] = [];
  let dropped = 0;
  for (const h of json.hymns) {
    if (!validHymn(h) || seen.has(h.id)) return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
    seen.add(h.id);
    const code = (h as { r?: unknown }).r;
    if (typeof code !== 'string' || !SHIPPABLE.has(code) || (code === 'unk' && !hasScore(h))) {
      dropped += 1;
      continue;
    }
    hymns.push({ ...h, r: code as RightsCode });
  }
  return { ok: true, index: { ...(json as unknown as CatalogueIndex), hymns }, dropped };
}

function parseManifest(json: unknown): Manifest | null {
  if (!isObj(json) || json.filesVersion !== FILES_VERSION || json.schemaVersion !== CURRENT_SCHEMA_VERSION) return null;
  if (!isObj(json.index) || typeof json.dataVersion !== 'string') return null;
  return json as unknown as Manifest;
}

/** A response that may be stored as a detail file: a successful JSON response whose SHA-256 starts with the name's digits. */
async function isGoodDetail(response: Response, hash16: string): Promise<boolean> {
  if (!response.ok || !(response.headers.get('content-type') ?? '').includes('json')) return false;
  const actual = await sha256Hex(await response.clone().text());
  return actual === null || actual.startsWith(hash16);
}

export type CacheLike = Pick<Cache, 'keys' | 'delete'> & Partial<Pick<Cache, 'put'>>;

const CACHED_DETAIL = /\/catalogue\/hymns\/([^/?#]+)\.([0-9a-f]{16})\.json(?:[?#].*)?$/;

/**
 * Brings the cached detail files in line with the index: a file of a removed hymn is deleted; a file whose hash is no
 * longer the index's is deleted and, when a fetch is given, replaced by the new one, so what was opened once stays
 * available offline and fresh. Only the files that changed are fetched.
 */
export async function syncDetailCache(
  index: Pick<CatalogueIndex, 'hymns'>,
  cache: CacheLike,
  fetchFn?: FetchFn,
): Promise<{ removed: number; refreshed: number }> {
  const current = new Map(index.hymns.map((h) => [h.id, h.h]));
  let removed = 0;
  let refreshed = 0;
  for (const request of await cache.keys()) {
    const m = CACHED_DETAIL.exec(request.url);
    if (m === null) continue;
    const id = m[1] as string;
    const want = current.get(id);
    if (want === m[2]) continue;
    if (await cache.delete(request)) removed += 1;
    if (want !== undefined && fetchFn !== undefined && cache.put !== undefined) {
      try {
        const url = filesUrl(detailPath(id, want));
        const response = await fetchFn(url);
        if (await isGoodDetail(response, want)) {
          await cache.put(url, response);
          refreshed += 1;
        }
      } catch {
        // Offline now: the file is fetched when the hymn is opened.
      }
    }
  }
  return { removed, refreshed };
}

export type IndexLoad =
  | { ok: true; index: CatalogueIndex; manifest: Manifest; dropped: number }
  | { ok: false; message: string };

class HttpStatus extends Error {
  status: number;
  constructor(status: number) {
    super(String(status));
    this.status = status;
  }
}

async function fetchText(fetchFn: FetchFn, path: string): Promise<string> {
  const response = await fetchFn(filesUrl(path));
  if (!response.ok) throw new HttpStatus(response.status);
  return response.text();
}

/** Removes a stored detail file (the service worker's cache-first copy) so the next request goes to the network. */
async function evictDetail(path: string): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(CATALOGUE_CACHE);
    for (const request of await cache.keys()) {
      if (new URL(request.url, 'https://x.invalid/').pathname.endsWith(`/catalogue/${path}`)) await cache.delete(request);
    }
  } catch {
    // Without a cache there is nothing to heal.
  }
}

/** Loads the manifest and the index, checks both, records what this device has seen, and tidies the detail cache. */
export async function loadCatalogueIndex(fetchFn: FetchFn = (url) => fetch(url)): Promise<IndexLoad> {
  let manifestText: string;
  let indexText: string;
  try {
    manifestText = await fetchText(fetchFn, MANIFEST_PATH);
    indexText = await fetchText(fetchFn, INDEX_PATH);
  } catch {
    return { ok: false, message: CATALOGUE_UNAVAILABLE_MESSAGE };
  }
  let manifest: Manifest | null;
  let indexJson: unknown;
  try {
    const manifestJson: unknown = JSON.parse(manifestText);
    if (isObj(manifestJson) && typeof manifestJson.filesVersion === 'number' && manifestJson.filesVersion > FILES_VERSION) {
      return { ok: false, message: CATALOGUE_TOO_NEW_MESSAGE };
    }
    manifest = parseManifest(manifestJson);
    indexJson = JSON.parse(indexText);
  } catch {
    return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
  }
  if (manifest === null) return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
  const actual = await sha256Hex(indexText);
  if (actual !== null && actual !== manifest.index.sha256) return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
  const parsed = parseIndex(indexJson);
  if (!parsed.ok) return { ok: false, message: parsed.message };

  void tidyCache(parsed.index, fetchFn);
  return { ok: true, index: parsed.index, manifest, dropped: parsed.dropped };
}

async function tidyCache(index: CatalogueIndex, fetchFn: FetchFn): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(CATALOGUE_CACHE);
    await syncDetailCache(index, cache, fetchFn);
  } catch {
    // The cache is an optimisation; failing to tidy it changes nothing the user sees.
  }
}

export type DetailLoad = { ok: true; detail: HymnDetail } | { ok: false; message: string };

/** Fetches one hymn's detail file, checks its hash and validates it again (rights gates included). */
export async function loadHymnDetail(
  index: Pick<CatalogueIndex, 'hymns'>,
  hymnId: string,
  library: readonly LibraryEntry[],
  fetchFn: FetchFn = (url) => fetch(url),
): Promise<DetailLoad> {
  const entry = index.hymns.find((h) => h.id === hymnId);
  if (entry === undefined) return { ok: false, message: DETAIL_INVALID_MESSAGE };
  const path = detailPath(entry.id, entry.h);
  // A stored copy that is not what its name says (a captive-portal page, a cut-off body) must not stay: the service
  // worker answers from its cache first. Such a copy is deleted and the file is fetched once more.
  let json: unknown;
  for (let attempt = 0; ; attempt++) {
    let text: string;
    try {
      text = await fetchText(fetchFn, path);
    } catch (error) {
      const gone = error instanceof HttpStatus && (error.status === 404 || error.status === 410);
      return { ok: false, message: gone ? DETAIL_STALE_MESSAGE : DETAIL_UNAVAILABLE_MESSAGE };
    }
    const actual = await sha256Hex(text);
    let parsed: unknown = null;
    let good = actual === null || actual.startsWith(entry.h);
    if (good) {
      try {
        parsed = JSON.parse(text);
      } catch {
        good = false;
      }
    }
    if (good) {
      json = parsed;
      break;
    }
    if (attempt === 1) return { ok: false, message: DETAIL_INVALID_MESSAGE };
    await evictDetail(path);
  }
  const checked = validateCatalogue(json, { library });
  if (!checked.ok || checked.value.hymns.length !== 1 || checked.value.hymns[0]?.id !== hymnId) return { ok: false, message: DETAIL_INVALID_MESSAGE };
  return { ok: true, detail: checked.value };
}

/** The library entries the scores point to. Shared with Find a Score, so it is fetched once. */
export async function loadLibraryEntries(fetchFn: FetchFn = (url) => fetch(url)): Promise<LibraryEntry[] | null> {
  try {
    return (await loadLibrary(fetchFn)).entries;
  } catch {
    return null;
  }
}
