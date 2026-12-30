import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCatalogueCache } from '../../library/libraryClient.ts';
import { CATALOGUE_INVALID_MESSAGE, CATALOGUE_TOO_NEW_MESSAGE, CATALOGUE_UNAVAILABLE_MESSAGE, DETAIL_INVALID_MESSAGE, DETAIL_STALE_MESSAGE, DETAIL_UNAVAILABLE_MESSAGE, loadCatalogueIndex, loadHymnDetail, parseIndex, syncDetailCache } from '../client.ts';
import { buildCatalogueFiles, detailPath } from '../files.ts';
import type { CatalogueIndex } from '../files.ts';
import { LIBRARY, SHA_A, syntheticCatalogue } from './fixtures.ts';

interface NodeCrypto {
  createHash: (name: string) => { update: (s: string) => { digest: (enc: string) => string } };
}
const cryptoSpec = 'node:crypto';
const nodeCrypto = (await import(/* @vite-ignore */ cryptoSpec)) as NodeCrypto;
const sha256 = (s: string): string => nodeCrypto.createHash('sha256').update(s).digest('hex');

function shippable() {
  const c = syntheticCatalogue();
  for (const r of c.rights) if (r.status === 'unknown') r.status = 'restricted';
  const built = buildCatalogueFiles(c, { library: LIBRARY, sha256 });
  if (!built.ok) throw new Error(built.errors.join());
  return built;
}

function server(files: Record<string, string>, log: string[] = []): (url: string) => Promise<Response> {
  return (url) => {
    log.push(url);
    const path = /catalogue\/(.+)$/.exec(url)?.[1];
    const text = path === undefined ? undefined : files[path];
    return Promise.resolve(text === undefined ? new Response('no', { status: 404 }) : new Response(text, { headers: { 'content-type': 'application/json' } }));
  };
}

const libraryEntries = LIBRARY.map((l) => ({ ...l, format: 'MXL' })) as never[];

beforeEach(() => clearCatalogueCache());

describe('parseIndex (the rights gate at load time)', () => {
  const base = (hymns: unknown[]) => ({ filesVersion: 1, dataVersion: '2026-01-01', editions: [], topics: [], hymns });
  it('drops a hymn whose rights code is missing, unknown or not shippable, and counts it', () => {
    const r = parseIndex(base([
      { id: 'a', t: 'A', r: 'pd', h: 'x' },
      { id: 'b', t: 'B', h: 'x' },
      { id: 'c', t: 'C', r: 'unknown', h: 'x' },
      { id: 'd', t: 'D', r: 'unk', h: 'x' },
      { id: 'e', t: 'E', r: 'unk', h: 'x', s: ['lib-a', 'aaaaaaaaaaaa'] },
      { id: 'f', t: 'F', r: 'rst', h: 'x' },
    ]));
    expect(r.ok && r.index.hymns.map((h) => h.id)).toEqual(['a', 'e', 'f']);
    expect(r.ok && r.dropped).toBe(3);
  });

  it('rejects a malformed or duplicated hymn, a wrong shape, and a newer version', () => {
    expect(parseIndex(base([{ id: 'a', t: 1, r: 'pd', h: 'x' }]))).toMatchObject({ ok: false });
    expect(parseIndex(base([{ id: 'a', t: 'A', r: 'pd', h: 'x' }, { id: 'a', t: 'B', r: 'pd', h: 'x' }]))).toMatchObject({ ok: false });
    expect(parseIndex(base([{ id: 'a', t: 'A', r: 'pd', h: 'x', tu: [{ i: 1 }] }]))).toMatchObject({ ok: false });
    expect(parseIndex([])).toMatchObject({ ok: false, message: CATALOGUE_INVALID_MESSAGE });
    expect(parseIndex({ ...base([]), filesVersion: 2 })).toMatchObject({ ok: false, message: CATALOGUE_TOO_NEW_MESSAGE });
    expect(parseIndex({ ...base([]), filesVersion: 0 })).toMatchObject({ ok: false, message: CATALOGUE_INVALID_MESSAGE });
  });
});

describe('loadCatalogueIndex', () => {
  it('loads the manifest and the index, and checks the index against the manifest hash', async () => {
    const built = shippable();
    const log: string[] = [];
    const r = await loadCatalogueIndex(server(built.files, log));
    expect(r.ok && r.index.hymns).toHaveLength(4);
    expect(log.filter((u) => /hymns\//.test(u))).toEqual([]);
  });

  it('refuses an index that does not match its manifest', async () => {
    const built = shippable();
    const files = { ...built.files, 'index.json': built.files['index.json']!.replace('Synthetic Alpha', 'Synthetic Alpho') };
    expect(await loadCatalogueIndex(server(files))).toEqual({ ok: false, message: CATALOGUE_INVALID_MESSAGE });
  });

  it('gives plain messages when a file is missing, not JSON, or from a newer version, and never throws', async () => {
    const built = shippable();
    expect(await loadCatalogueIndex(server({}))).toEqual({ ok: false, message: CATALOGUE_UNAVAILABLE_MESSAGE });
    expect(await loadCatalogueIndex(() => Promise.reject(new Error('offline')))).toEqual({ ok: false, message: CATALOGUE_UNAVAILABLE_MESSAGE });
    expect(await loadCatalogueIndex(server({ ...built.files, 'manifest.json': '<html>' }))).toEqual({ ok: false, message: CATALOGUE_INVALID_MESSAGE });
    const newer = JSON.stringify({ ...built.manifest, filesVersion: 9 });
    expect(await loadCatalogueIndex(server({ ...built.files, 'manifest.json': newer }))).toEqual({ ok: false, message: CATALOGUE_TOO_NEW_MESSAGE });
  });
});

describe('loadHymnDetail', () => {
  it('fetches only the one hymn file, checks its hash and validates it', async () => {
    const built = shippable();
    const log: string[] = [];
    const r = await loadHymnDetail(built.index, 'syn-alpha', libraryEntries, server(built.files, log));
    expect(r.ok && r.detail.hymns[0]?.lyrics).toContain('zebra');
    expect(log).toHaveLength(1);
    expect(log[0]).toContain('hymns/syn-alpha.');
  });

  it('refuses a detail file that does not match the hash in the index', async () => {
    const built = shippable();
    const entry = built.index.hymns.find((h) => h.id === 'syn-alpha')!;
    const path = detailPath(entry.id, entry.h);
    const files = { ...built.files, [path]: built.files[path]!.replace('zebra', 'zebu') };
    expect(await loadHymnDetail(built.index, 'syn-alpha', libraryEntries, server(files))).toEqual({ ok: false, message: DETAIL_INVALID_MESSAGE });
  });

  it('applies the rights gates again: lyrics the rights do not allow make the file invalid', async () => {
    const built = shippable();
    const entry = built.index.hymns.find((h) => h.id === 'syn-alpha')!;
    const detail = JSON.parse(built.files[detailPath(entry.id, entry.h)]!) as { rights: { subjectType: string; uses: { showFullLyrics: boolean } }[] };
    detail.rights.find((r) => r.subjectType === 'hymn-text')!.uses.showFullLyrics = false;
    const text = JSON.stringify(detail);
    const forged: CatalogueIndex = { ...built.index, hymns: built.index.hymns.map((h) => (h.id === 'syn-alpha' ? { ...h, h: sha256(text).slice(0, 16) } : h)) };
    const files = { [detailPath('syn-alpha', sha256(text).slice(0, 16))]: text };
    expect(await loadHymnDetail(forged, 'syn-alpha', libraryEntries, server(files))).toEqual({ ok: false, message: DETAIL_INVALID_MESSAGE });
  });

  it('says it needs internet when the file cannot be fetched, and rejects an unknown hymn', async () => {
    const built = shippable();
    expect(await loadHymnDetail(built.index, 'syn-alpha', libraryEntries, () => Promise.reject(new TypeError('offline')))).toEqual({ ok: false, message: DETAIL_UNAVAILABLE_MESSAGE });
    expect(await loadHymnDetail(built.index, 'syn-alpha', libraryEntries, () => Promise.resolve(new Response('', { status: 503 })))).toEqual({ ok: false, message: DETAIL_UNAVAILABLE_MESSAGE });
    expect(await loadHymnDetail(built.index, 'nope', libraryEntries, server(built.files))).toEqual({ ok: false, message: DETAIL_INVALID_MESSAGE });
  });

  it('names a removed file (an old page after an update) as outdated, not as offline', async () => {
    const built = shippable();
    expect(await loadHymnDetail(built.index, 'syn-alpha', libraryEntries, server({}))).toEqual({ ok: false, message: DETAIL_STALE_MESSAGE });
  });

  describe('a stored copy that is not what its name says', () => {
    const stored = new Map<string, string>();
    const key = (path: string): string => `${import.meta.env.BASE_URL}catalogue/${path}`;
    const cacheFake = {
      keys: () => Promise.resolve([...stored.keys()].map((url) => ({ url }) as Request)),
      delete: (r: Request) => Promise.resolve(stored.delete(r.url)),
    };
    beforeEach(() => {
      stored.clear();
      vi.stubGlobal('caches', { open: () => Promise.resolve(cacheFake) });
    });
    afterEach(() => vi.unstubAllGlobals());

    /** Behaves like the service worker: a stored copy first, else the network. */
    function cacheFirst(files: Record<string, string>, log: string[]): (url: string) => Promise<Response> {
      const net = server(files, log);
      return (url) => {
        const hit = stored.get(url);
        if (hit !== undefined) {
          log.push(`cache:${url}`);
          return Promise.resolve(new Response(hit));
        }
        return net(url);
      };
    }

    it('heals: a poisoned stored file is deleted and the real one is fetched once', async () => {
      const built = shippable();
      const entry = built.index.hymns.find((h) => h.id === 'syn-alpha')!;
      const path = detailPath('syn-alpha', entry.h);
      const url = key(path);
      for (const poison of ['<html>Sign in to the Wi-Fi</html>', built.files[path]!.slice(0, 40), '{"hymns":[]}']) {
        stored.set(url, poison);
        const log: string[] = [];
        const r = await loadHymnDetail(built.index, 'syn-alpha', libraryEntries, cacheFirst(built.files, log));
        expect(r.ok, poison).toBe(true);
        expect(stored.has(url)).toBe(false);
        expect(log.filter((l) => l.startsWith('cache:'))).toHaveLength(1);
        expect(log.filter((l) => !l.startsWith('cache:'))).toHaveLength(1);
      }
    });

    it('gives up after one retry when the network is also bad, and leaves nothing stored', async () => {
      const built = shippable();
      const entry = built.index.hymns.find((h) => h.id === 'syn-alpha')!;
      const path = detailPath('syn-alpha', entry.h);
      const url = key(path);
      stored.set(url, 'portal');
      const log: string[] = [];
      const r = await loadHymnDetail(built.index, 'syn-alpha', libraryEntries, cacheFirst({ ...built.files, [path]: 'portal too' }, log));
      expect(r).toEqual({ ok: false, message: DETAIL_INVALID_MESSAGE });
      expect(log).toHaveLength(2);
      expect(stored.size).toBe(0);
    });

    it('does not delete a good stored file', async () => {
      const built = shippable();
      const entry = built.index.hymns.find((h) => h.id === 'syn-alpha')!;
      const path = detailPath('syn-alpha', entry.h);
      stored.set(key(path), built.files[path]!);
      const log: string[] = [];
      expect((await loadHymnDetail(built.index, 'syn-alpha', libraryEntries, cacheFirst({}, log))).ok).toBe(true);
      expect(stored.size).toBe(1);
      expect(log).toHaveLength(1);
    });

    it('keeps working offline after a heal fails to reach the network: the message says it needs internet', async () => {
      const built = shippable();
      const entry = built.index.hymns.find((h) => h.id === 'syn-alpha')!;
      stored.set(key(detailPath('syn-alpha', entry.h)), 'portal');
      let calls = 0;
      const fetchFn = (url: string): Promise<Response> => (calls++ === 0 ? Promise.resolve(new Response(stored.get(url))) : Promise.reject(new TypeError('offline')));
      expect(await loadHymnDetail(built.index, 'syn-alpha', libraryEntries, fetchFn)).toEqual({ ok: false, message: DETAIL_UNAVAILABLE_MESSAGE });
    });
  });

  it('keeps the library sha the index points to', () => {
    const built = shippable();
    expect(built.index.hymns.find((h) => h.id === 'syn-alpha')?.tu?.[0]?.s).toEqual(['lib-a', SHA_A.slice(0, 12)]);
  });
});

describe('syncDetailCache (incremental update, offline copies)', () => {
  function fakeCache(names: string[]) {
    const entries = new Map(names.map((n) => [`https://x.test/catalogue/${n}`, 'old']));
    return {
      entries,
      keys: () => Promise.resolve([...entries.keys()].map((url) => ({ url }) as Request)),
      delete: (r: Request | string) => Promise.resolve(entries.delete(typeof r === 'string' ? r : r.url)),
      put: (url: string | Request, res: Response) => {
        entries.set(typeof url === 'string' ? url : url.url, `put:${res.status}`);
        return Promise.resolve();
      },
    };
  }

  it('keeps current files, deletes files of removed hymns and refreshes only changed files that were cached', async () => {
    const built = shippable();
    const alpha = built.index.hymns.find((h) => h.id === 'syn-alpha')!;
    const beta = built.index.hymns.find((h) => h.id === 'syn-beta')!;
    const cache = fakeCache([detailPath('syn-alpha', alpha.h), detailPath('syn-beta', '0123456789abcdef'), detailPath('gone', 'fedcba9876543210'), 'index.json']);
    const log: string[] = [];
    const r = await syncDetailCache(built.index, cache as never, server(built.files, log));
    expect(r).toEqual({ removed: 2, refreshed: 1 });
    expect([...cache.entries.keys()].map((k) => k.replace(/^(https:\/\/x\.test)?\/catalogue\//, '')).sort()).toEqual(
      ['index.json', detailPath('syn-alpha', alpha.h), detailPath('syn-beta', beta.h)].sort(),
    );
    expect(log).toHaveLength(1);
    expect(log[0]).toContain(detailPath('syn-beta', beta.h));
  });

  it('does not store a refreshed file that is not JSON, has the wrong hash or is an error, and keeps what is there', async () => {
    const built = shippable();
    const beta = built.index.hymns.find((h) => h.id === 'syn-beta')!;
    const path = detailPath('syn-beta', beta.h);
    const bad: [string, Response][] = [
      ['html', new Response(built.files[path]!, { headers: { 'content-type': 'text/html' } })],
      ['wrong body', new Response('{"portal":true}', { headers: { 'content-type': 'application/json' } })],
      ['truncated', new Response(built.files[path]!.slice(0, 30), { headers: { 'content-type': 'application/json' } })],
      ['404', new Response('no', { status: 404, headers: { 'content-type': 'application/json' } })],
    ];
    for (const [label, response] of bad) {
      const cache = fakeCache([detailPath('syn-beta', '0123456789abcdef')]);
      const r = await syncDetailCache(built.index, cache as never, () => Promise.resolve(response));
      expect(r, label).toEqual({ removed: 1, refreshed: 0 });
      expect([...cache.entries.keys()], label).toEqual([]);
    }
  });

  it('fetches nothing when no cached file is out of date, and survives being offline', async () => {
    const built = shippable();
    const alpha = built.index.hymns.find((h) => h.id === 'syn-alpha')!;
    const same = fakeCache([detailPath('syn-alpha', alpha.h)]);
    const log: string[] = [];
    expect(await syncDetailCache(built.index, same as never, server(built.files, log))).toEqual({ removed: 0, refreshed: 0 });
    expect(log).toEqual([]);
    const stale = fakeCache([detailPath('syn-alpha', '0123456789abcdef')]);
    expect(await syncDetailCache(built.index, stale as never, () => Promise.reject(new Error('offline')))).toEqual({ removed: 1, refreshed: 0 });
  });
});
