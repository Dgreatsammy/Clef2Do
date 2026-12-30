// DEPRECATED AND UNUSED BY THE APP. Do not call this from new code.
// It loads public/catalogue/cac-catalogue.json, which no longer exists: the catalogue now ships as index.json, manifest.json
// and hymns/*.json, loaded by ./client.ts (docs/architecture/CATALOGUE.md). A call to `loadCatalogue` here ends in the
// "could not be loaded" message because that file gives a 404. The module and its tests are kept for the schema migration steps.
// Loads public/catalogue/cac-catalogue.json, migrates old schema versions, validates it, and fails with a plain
// message. A failure here never affects the rest of the app: the caller shows the message and nothing else changes.
import { loadCatalogue as loadLibrary } from '../library/libraryClient.ts';
import type { FetchFn } from '../library/libraryClient.ts';
import type { LibraryEntry } from '../library/libraryTypes.ts';
import { CURRENT_SCHEMA_VERSION } from './types.ts';
import type { HymnCatalogue } from './types.ts';
import { validateCatalogue } from './validate.ts';

export const CATALOGUE_UNAVAILABLE_MESSAGE =
  'The hymn catalogue could not be loaded. It needs internet the first time. The rest of Clef2Do still works.';
export const CATALOGUE_INVALID_MESSAGE =
  'The hymn catalogue file is not valid, so it was not used. The rest of Clef2Do still works.';
export const CATALOGUE_TOO_NEW_MESSAGE =
  'The hymn catalogue was made for a newer version of Clef2Do. Reload the page to update, then try again.';

/** One step per old version: `MIGRATIONS[n]` turns a version n file into a version n + 1 file. Version 1 is current. */
export const MIGRATIONS: Record<number, (json: Record<string, unknown>) => Record<string, unknown>> = {};

export type MigrateResult = { ok: true; json: unknown } | { ok: false; message: string };

/** Brings a parsed file up to the current schema version. It never throws. */
export function migrate(json: unknown, migrations = MIGRATIONS, current = CURRENT_SCHEMA_VERSION): MigrateResult {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
  let doc = json as Record<string, unknown>;
  let version = doc.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
  if (version > current) return { ok: false, message: CATALOGUE_TOO_NEW_MESSAGE };
  while (version < current) {
    const step = migrations[version];
    if (step === undefined) return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
    try {
      doc = step(doc);
    } catch {
      return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
    }
    version += 1;
    doc.schemaVersion = version;
  }
  return { ok: true, json: doc };
}

export type CatalogueLoad =
  | { ok: true; catalogue: HymnCatalogue; library: LibraryEntry[] }
  | { ok: false; message: string };

function catalogueUrl(): string {
  return `${import.meta.env.BASE_URL}catalogue/cac-catalogue.json`;
}

/** Fetches, migrates and validates the hymn catalogue, and the library entries its scores point to. */
export async function loadHymnCatalogue(fetchFn: FetchFn = (url) => fetch(url)): Promise<CatalogueLoad> {
  let json: unknown;
  try {
    const response = await fetchFn(catalogueUrl());
    if (!response.ok) throw new Error(String(response.status));
    json = await response.json();
  } catch {
    return { ok: false, message: CATALOGUE_UNAVAILABLE_MESSAGE };
  }
  const migrated = migrate(json);
  if (!migrated.ok) return { ok: false, message: migrated.message };
  let library: LibraryEntry[];
  try {
    library = (await loadLibrary(fetchFn)).entries;
  } catch {
    return { ok: false, message: CATALOGUE_UNAVAILABLE_MESSAGE };
  }
  const checked = validateCatalogue(migrated.json, { library });
  if (!checked.ok) return { ok: false, message: CATALOGUE_INVALID_MESSAGE };
  return { ok: true, catalogue: checked.value, library };
}
