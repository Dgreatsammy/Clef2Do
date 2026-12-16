import { beforeEach, describe, expect, it } from 'vitest';
import { clearCatalogueCache } from '../../library/libraryClient.ts';
import { CATALOGUE_INVALID_MESSAGE, CATALOGUE_TOO_NEW_MESSAGE, CATALOGUE_UNAVAILABLE_MESSAGE, loadHymnCatalogue, migrate } from '../loader.ts';
import { SHA_A, syntheticCatalogue } from './fixtures.ts';

function libraryJson(): unknown {
  const entry = {
    id: 'lib-a', title: 'A', altTitles: [], composer: 'x', lyricist: null, arranger: null, translator: null, tune: null, category: ['Hymn'],
    key: 'C major', keyChanges: false, format: 'MXL', parts: 'Piano', partCount: 1, satb: false, file: 'a-aaaaaaaa.mxl', bytes: 1, sha256: SHA_A, fileRights: 'CC0',
    source: { name: 'n', repoUrl: 'https://e.test', commit: 'a'.repeat(40), path: 'p', permalink: 'https://e.test/p', licence: 'CC0 1.0', licenceUrl: 'https://e.test/l', attribution: 'a' },
  };
  const lib2 = { ...entry, format: 'MusicXML', id: 'lib-b', sha256: 'b'.repeat(64), file: 'b-bbbbbbbb.mxl' };
  return { version: 1, generatedBy: 't', count: 2, totalBytes: 2, entries: [entry, lib2] };
}

function fetcher(catalogue: unknown | 'missing' | 'text'): (url: string) => Promise<Response> {
  return (url) => {
    if (url.endsWith('library/catalogue.json')) return Promise.resolve(new Response(JSON.stringify(libraryJson())));
    if (url.endsWith('catalogue/cac-catalogue.json')) {
      if (catalogue === 'missing') return Promise.resolve(new Response('no', { status: 404 }));
      if (catalogue === 'text') return Promise.resolve(new Response('<html>not json'));
      return Promise.resolve(new Response(JSON.stringify(catalogue)));
    }
    return Promise.resolve(new Response('', { status: 404 }));
  };
}

describe('hymn catalogue loader', () => {
  beforeEach(() => clearCatalogueCache());

  it('loads and validates a good file', async () => {
    const r = await loadHymnCatalogue(fetcher(syntheticCatalogue()));
    expect(r.ok).toBe(true);
    expect(r.ok && r.catalogue.hymns).toHaveLength(4);
  });

  it('fails with a clear message, without throwing, on a missing file, bad JSON or invalid data', async () => {
    const missing = await loadHymnCatalogue(fetcher('missing'));
    expect(missing).toEqual({ ok: false, message: CATALOGUE_UNAVAILABLE_MESSAGE });
    const text = await loadHymnCatalogue(fetcher('text'));
    expect(text).toEqual({ ok: false, message: CATALOGUE_UNAVAILABLE_MESSAGE });
    const bad = syntheticCatalogue();
    bad.rights = [];
    expect(await loadHymnCatalogue(fetcher(bad))).toEqual({ ok: false, message: CATALOGUE_INVALID_MESSAGE });
    expect(await loadHymnCatalogue(() => Promise.reject(new Error('offline')))).toEqual({ ok: false, message: CATALOGUE_UNAVAILABLE_MESSAGE });
  });

  it('says so when the file is newer than the app, or has no version', async () => {
    expect(await loadHymnCatalogue(fetcher({ ...syntheticCatalogue(), schemaVersion: 2 }))).toEqual({ ok: false, message: CATALOGUE_TOO_NEW_MESSAGE });
    expect(await loadHymnCatalogue(fetcher({ hymns: [] }))).toEqual({ ok: false, message: CATALOGUE_INVALID_MESSAGE });
  });

  it('refuses a file whose playable score does not match the library', async () => {
    const c = syntheticCatalogue();
    c.scores[0]!.sha256 = 'c'.repeat(64);
    expect(await loadHymnCatalogue(fetcher(c))).toEqual({ ok: false, message: CATALOGUE_INVALID_MESSAGE });
  });
});

describe('migrate', () => {
  it('leaves version 1 as it is', () => {
    const c = syntheticCatalogue();
    expect(migrate(c)).toEqual({ ok: true, json: c });
  });
  it('runs one step per old version, in order', () => {
    const steps = {
      1: (j: Record<string, unknown>) => ({ ...j, a: 'one-to-two' }),
      2: (j: Record<string, unknown>) => ({ ...j, b: 'two-to-three' }),
    };
    const r = migrate({ schemaVersion: 1 }, steps, 3);
    expect(r).toEqual({ ok: true, json: { schemaVersion: 3, a: 'one-to-two', b: 'two-to-three' } });
  });
  it('fails cleanly when a step is missing or throws', () => {
    expect(migrate({ schemaVersion: 1 }, {}, 2).ok).toBe(false);
    expect(migrate({ schemaVersion: 1 }, { 1: () => { throw new Error('x'); } }, 2).ok).toBe(false);
    expect(migrate(null).ok).toBe(false);
    expect(migrate({ schemaVersion: 0 }).ok).toBe(false);
  });
});
