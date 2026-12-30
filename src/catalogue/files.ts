// The shipped file layout of the hymn catalogue (docs/architecture/CATALOGUE.md): a small search index, one detail
// file per hymn and a manifest with content hashes. `buildCatalogueFiles` turns the authoring file
// (data/catalogue/catalogue.json, the D-104 model) into those files. It is pure: the caller supplies the SHA-256
// function, so the Node import script and the tests use the same code that the app's types describe.
import { CURRENT_SCHEMA_VERSION } from './types.ts';
import type { Hymn, HymnCatalogue, LibraryRef, RightsRecord, RightsStatus } from './types.ts';
import { validateCatalogue } from './validate.ts';

export const FILES_VERSION = 1;
export const INDEX_PATH = 'index.json';
export const MANIFEST_PATH = 'manifest.json';

/**
 * Rights codes of the hymn text. `unk` (text rights not assessed) is shipped only for a hymn that has a playable score
 * whose own rights are known, because then nothing is shown that the unknown rights would govern: the title, the
 * tunes and the score. A hymn with unknown text rights and no such score is refused (see shipErrors).
 */
export type RightsCode = 'pd' | 'lic' | 'perm' | 'rst' | 'unk';
export const RIGHTS_CODES: Record<RightsStatus, RightsCode> = {
  'public-domain-verified': 'pd',
  licensed: 'lic',
  'permission-granted': 'perm',
  restricted: 'rst',
  unknown: 'unk',
};

/** A score the hymn can open: the library entry id and the first 12 hex digits of its SHA-256. */
export type IndexScore = [libraryId: string, sha12: string];

export interface IndexTune {
  /** Tune id. */
  i: string;
  /** Tune name. */
  n: string;
  /** Other names of the tune. */
  an?: string[];
  /** Tune metre, when it differs from or is missing in the hymn's. */
  m?: string;
  /** 1 for the primary tune. */
  p?: 1;
  /** The playable score for this tune. */
  s?: IndexScore;
}

export interface IndexHymn {
  id: string;
  /** Title. */
  t: string;
  /** Alternative titles. */
  a?: string[];
  /** Hymn numbers as [edition id, number]. */
  n?: [string, string][];
  /** Metre of the text. */
  m?: string;
  /** Topic ids. */
  tp?: string[];
  /** Tunes, primary first. */
  tu?: IndexTune[];
  /** A playable score that is not tied to a tune. */
  s?: IndexScore;
  /** Rights code of the hymn text. */
  r: RightsCode;
  /** 1 when the text's rights rest only on the score file's own source statement (RightsRecord.sourceStatedOnly). */
  ss?: 1;
  /** 1 when the metre `m` is not confirmed (the hymn's metadata verification is not a pass). */
  mu?: 1;
  /** The first 16 hex digits of the detail file's SHA-256. It names the file (`hymns/<id>.<h>.json`) and tells what changed. */
  h: string;
}

export interface CatalogueIndex {
  filesVersion: number;
  dataVersion: string;
  editions: { id: string; short: string; title: string }[];
  topics: { id: string; name: string }[];
  hymns: IndexHymn[];
}

export interface ManifestFile {
  path: string;
  sha256: string;
  bytes: number;
}

/**
 * The manifest is the only file whose name never changes besides the index. It names the index by content hash.
 * The index in turn names every detail file by content hash, so a changed hymn is a new file name and nothing
 * else needs fetching. Keeping the per-hymn hashes in the index (not here) means they are stored once.
 */
export interface Manifest {
  filesVersion: number;
  schemaVersion: number;
  dataVersion: string;
  counts: { hymns: number; numbered: number; withScore: number; detailBytes: number };
  index: ManifestFile;
}

/** Where a hymn's detail file is. */
export function detailPath(id: string, h: string): string {
  return `hymns/${id}.${h}.json`;
}

/** What one detail file holds: a complete, self-consistent D-104 catalogue for one hymn. */
export type HymnDetail = HymnCatalogue;

export type BuildResult =
  | { ok: true; manifest: Manifest; index: CatalogueIndex; files: Record<string, string> }
  | { ok: false; errors: string[] };

export interface BuildOptions {
  library: readonly LibraryRef[];
  sha256: (text: string) => string;
}

function rightsOf(source: HymnCatalogue, type: RightsRecord['subjectType'], id: string): RightsRecord | undefined {
  return source.rights.find((r) => r.subjectType === type && r.subjectId === id);
}

/** Every reason this catalogue must not be shipped, beyond what the validator checks. */
export function shipErrors(source: HymnCatalogue): string[] {
  const errors: string[] = [];
  for (const r of source.rights) {
    if (r.status !== 'unknown') continue;
    const hasKnownScore =
      r.subjectType === 'hymn-text' &&
      source.scores.some(
        (s) => s.hymnId === r.subjectId && s.playable && source.rights.some((x) => x.subjectType === 'score' && x.subjectId === s.id && x.status !== 'unknown' && x.uses.publishScore),
      );
    if (!hasKnownScore) errors.push(`rights ${r.id}: rights for ${r.subjectType} ${r.subjectId} are unknown, so it is refused (set a known status or remove the item)`);
  }
  for (const h of source.hymns) {
    if (h.demo === true) errors.push(`hymn ${h.id}: demonstration records are not shipped`);
  }
  for (const key of ['editions', 'editionEntries', 'tunes', 'associations'] as const) {
    for (const item of source[key] as { demo?: boolean; id?: string }[]) {
      if (item.demo === true) errors.push(`${key} ${item.id ?? ''}: demonstration records are not shipped`.replace('  ', ' '));
    }
  }
  return errors;
}

/**
 * The hymn as it may ship. The title always ships (an entry needs a name). Alternative titles, the author and the
 * note are descriptive text the text rights govern. Where those rights are unknown or restricted nothing has been
 * cleared beyond the title, so they are left out of the detail file and the index.
 */
function gatedHymn(source: HymnCatalogue, hymn: Hymn): Hymn {
  const status = rightsOf(source, 'hymn-text', hymn.id)?.status;
  if (status !== 'unknown' && status !== 'restricted') return hymn;
  const gated: Hymn = { ...hymn, altTitles: [], author: null };
  delete gated.notes;
  return gated;
}

function sliceFor(source: HymnCatalogue, hymnId: string): HymnDetail {
  const found = source.hymns.find((h) => h.id === hymnId);
  if (found === undefined) throw new Error(`no hymn ${hymnId}`);
  const hymn = gatedHymn(source, found);
  const entries = source.editionEntries.filter((e) => e.hymnId === hymnId);
  const associations = source.associations.filter((a) => a.hymnId === hymnId);
  const scores = source.scores.filter((s) => s.hymnId === hymnId);
  const tuneIds = new Set([...associations.map((a) => a.tuneId), ...scores.flatMap((s) => (s.tuneId === null ? [] : [s.tuneId]))]);
  const editionIds = new Set([...entries.map((e) => e.editionId), ...associations.flatMap((a) => (a.editionId === null ? [] : [a.editionId]))]);
  const scoreIds = new Set(scores.map((s) => s.id));
  const assocIds = new Set(associations.map((a) => a.id));
  return {
    schemaVersion: source.schemaVersion,
    dataVersion: source.dataVersion,
    editions: source.editions.filter((e) => editionIds.has(e.id)),
    editionEntries: entries,
    hymns: [hymn],
    tunes: source.tunes.filter((t) => tuneIds.has(t.id)),
    associations,
    scores,
    topics: source.topics.filter((t) => hymn.topics.includes(t.id)),
    rights: source.rights.filter(
      (r) =>
        (r.subjectType === 'hymn-text' && r.subjectId === hymnId) ||
        (r.subjectType === 'tune' && tuneIds.has(r.subjectId)) ||
        (r.subjectType === 'score' && scoreIds.has(r.subjectId)) ||
        (r.subjectType === 'edition-listing' && editionIds.has(r.subjectId)),
    ),
    verifications: source.verifications.filter(
      (v) =>
        (v.subjectType === 'hymn' && v.subjectId === hymnId) ||
        (v.subjectType === 'tune' && tuneIds.has(v.subjectId)) ||
        (v.subjectType === 'association' && assocIds.has(v.subjectId)) ||
        (v.subjectType === 'score' && scoreIds.has(v.subjectId)) ||
        (v.subjectType === 'edition' && editionIds.has(v.subjectId)),
    ),
  };
}

/** The first playable score of a hymn (for one tune, or for none), if the catalogue's own rules let it be opened. */
function playable(source: HymnCatalogue, hymnId: string, tuneId: string | null): IndexScore | undefined {
  for (const s of source.scores) {
    if (s.hymnId !== hymnId || s.tuneId !== tuneId || !s.playable || s.libraryEntryId === null) continue;
    if (rightsOf(source, 'score', s.id)?.uses.publishScore !== true) continue;
    return [s.libraryEntryId, s.sha256.slice(0, 12)];
  }
  return undefined;
}

/** True when MusicXML text holds a <lyric> with text in it. A plain scan: it is only used to keep unassessed words out of a score. */
export function hasLyricText(xml: string): boolean {
  for (const m of xml.matchAll(/<lyric\b[\s\S]*?<\/lyric>/g)) {
    if (/<text\b[^>]*>\s*[^<\s]/.test(m[0])) return true;
  }
  return false;
}

/**
 * A hymn whose text rights are unknown or restricted shows no words, but opening its score shows whatever lyrics the
 * score file holds. So such a hymn may not have a playable score with lyric text in it. `lyricIds` is the set of
 * library entry ids whose file holds lyric text; the caller reads the files (`.mxl` included).
 */
export function lyricErrors(source: HymnCatalogue, lyricIds: ReadonlySet<string>): string[] {
  const errors: string[] = [];
  for (const r of source.rights) {
    if (r.subjectType !== 'hymn-text' || (r.status !== 'unknown' && r.status !== 'restricted')) continue;
    for (const s of source.scores) {
      if (s.hymnId === r.subjectId && s.playable && s.libraryEntryId !== null && lyricIds.has(s.libraryEntryId)) {
        errors.push(`hymn ${r.subjectId}: the text rights are ${r.status} but its score file (library entry ${s.libraryEntryId}) contains lyrics, which opening the score would show`);
      }
    }
  }
  return errors;
}

/** Builds the index, the detail files and the manifest. Every detail file is validated on its own, as the app will. */
export function buildCatalogueFiles(source: unknown, options: BuildOptions): BuildResult {
  const checked = validateCatalogue(source, { library: options.library });
  if (!checked.ok) return { ok: false, errors: checked.errors };
  const cat = checked.value;
  const errors = shipErrors(cat);
  if (errors.length > 0) return { ok: false, errors };

  const files: Record<string, string> = {};
  let detailBytes = 0;
  const hymns: IndexHymn[] = [];
  for (const full of cat.hymns) {
    const hymn = gatedHymn(cat, full);
    const detail = sliceFor(cat, hymn.id);
    const again = validateCatalogue(detail, { library: options.library });
    if (!again.ok) return { ok: false, errors: again.errors.map((e) => `detail of ${hymn.id}: ${e}`) };
    const text = `${JSON.stringify(detail)}\n`;
    const sha = options.sha256(text);
    files[detailPath(hymn.id, sha.slice(0, 16))] = text;
    detailBytes += utf8Length(text);

    const rights = rightsOf(cat, 'hymn-text', hymn.id) as RightsRecord;
    const code = RIGHTS_CODES[rights.status];
    const tuneRows = cat.associations
      .filter((a) => a.hymnId === hymn.id)
      .sort((a, b) => Number(b.role === 'primary') - Number(a.role === 'primary'));
    const seen = new Set<string>();
    const tu = [];
    for (const a of tuneRows) {
      if (seen.has(a.tuneId)) continue;
      seen.add(a.tuneId);
      const tune = cat.tunes.find((t) => t.id === a.tuneId);
      if (tune === undefined) continue;
      const s = playable(cat, hymn.id, tune.id);
      tu.push({
        i: tune.id,
        n: tune.name,
        ...(tune.altNames.length > 0 ? { an: tune.altNames } : {}),
        ...(tune.metre !== null ? { m: tune.metre } : {}),
        ...(a.role === 'primary' ? { p: 1 as const } : {}),
        ...(s !== undefined ? { s } : {}),
      });
    }
    const own = playable(cat, hymn.id, null);
    // A score tied to a tune that has no association row is still reachable, through its own tune entry.
    for (const sc of cat.scores) {
      if (sc.hymnId !== hymn.id || sc.tuneId === null || seen.has(sc.tuneId)) continue;
      const tune = cat.tunes.find((t) => t.id === sc.tuneId);
      const s = playable(cat, hymn.id, sc.tuneId);
      if (tune === undefined) continue;
      seen.add(sc.tuneId);
      tu.push({ i: tune.id, n: tune.name, ...(s !== undefined ? { s } : {}) });
    }
    hymns.push({
      id: hymn.id,
      t: hymn.title,
      ...(hymn.altTitles.length > 0 ? { a: hymn.altTitles } : {}),
      ...(cat.editionEntries.some((e) => e.hymnId === hymn.id)
        ? { n: cat.editionEntries.filter((e) => e.hymnId === hymn.id).map((e): [string, string] => [e.editionId, e.number]) }
        : {}),
      ...(hymn.metre !== null ? { m: hymn.metre } : {}),
      ...(hymn.topics.length > 0 ? { tp: hymn.topics } : {}),
      ...(tu.length > 0 ? { tu } : {}),
      ...(own !== undefined ? { s: own } : {}),
      r: code,
      ...(rights.sourceStatedOnly === true ? { ss: 1 as const } : {}),
      ...(hymn.metre !== null && cat.verifications.some((v) => v.subjectType === 'hymn' && v.subjectId === hymn.id && v.field === 'metadata' && v.result !== 'pass')
        ? { mu: 1 as const }
        : {}),
      h: sha.slice(0, 16),
    });
  }

  const index: CatalogueIndex = {
    filesVersion: FILES_VERSION,
    dataVersion: cat.dataVersion,
    editions: cat.editions.map((e) => ({ id: e.id, short: e.shortName, title: e.title })),
    topics: cat.topics.map((t) => ({ id: t.id, name: t.name })),
    hymns,
  };
  const indexText = `${JSON.stringify(index)}\n`;
  files[INDEX_PATH] = indexText;
  const manifest: Manifest = {
    filesVersion: FILES_VERSION,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    dataVersion: cat.dataVersion,
    counts: {
      hymns: hymns.length,
      numbered: hymns.filter((h) => h.n !== undefined).length,
      withScore: hymns.filter((h) => h.s !== undefined || (h.tu ?? []).some((t) => t.s !== undefined)).length,
      detailBytes,
    },
    index: { path: INDEX_PATH, sha256: options.sha256(indexText), bytes: utf8Length(indexText) },
  };
  files[MANIFEST_PATH] = `${JSON.stringify(manifest)}\n`;
  return { ok: true, manifest, index, files };
}

/** UTF-8 length of a string without Buffer, so this module also runs in the browser. */
function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

export interface ManifestDiff {
  added: string[];
  changed: string[];
  removed: string[];
}

/** The content hash of every hymn's detail file, by hymn id. */
export function detailHashes(index: Pick<CatalogueIndex, 'hymns'>): Record<string, string> {
  return Object.fromEntries(index.hymns.map((h) => [h.id, h.h]));
}

/** Which hymn detail files differ between what a device holds (id to hash) and a new index. Nothing else needs fetching. */
export function diffHashes(before: Readonly<Record<string, string>> | null, next: Pick<CatalogueIndex, 'hymns'>): ManifestDiff {
  const old = before ?? {};
  const added: string[] = [];
  const changed: string[] = [];
  for (const h of next.hymns) {
    const was = old[h.id];
    if (was === undefined) added.push(h.id);
    else if (was !== h.h) changed.push(h.id);
  }
  const ids = new Set(next.hymns.map((h) => h.id));
  return { added, changed, removed: Object.keys(old).filter((id) => !ids.has(id)) };
}
