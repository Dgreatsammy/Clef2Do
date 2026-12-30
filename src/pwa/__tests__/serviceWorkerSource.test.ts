import { describe, expect, it } from 'vitest';
import { CATALOGUE_CACHE as SW_CATALOGUE_CACHE, serviceWorkerSource } from '../../../build/serviceWorkerSource.ts';

const FILES = ['index.html', 'assets/index-abc.js', 'assets/parser-def.js', 'manifest.webmanifest', 'icon.svg'];
const SCOPE = 'https://example.test/solfa/';
const PREFIX = 'solfa-studio-';
const LIBRARY_CACHE = 'solfa-library-v1';
const SCORE = SCOPE + 'library/abendbild-12e2b96f.mxl';

interface FakeResponse {
  from: string;
  ok?: boolean;
  status?: number;
  redirected?: boolean;
  rewrapped?: boolean;
  clone?: () => FakeResponse;
  headers?: { get: (name: string) => string | null };
  arrayBuffer?: () => Promise<ArrayBuffer>;
}
type Listener = (event: FakeEvent) => void;
interface FakeEvent {
  request?: { url: string; method: string; mode: string };
  data?: { type: string };
  waitUntil?: (promise: Promise<unknown>) => void;
  respondWith?: (promise: Promise<FakeResponse>) => void;
}

interface WorkerOptions {
  redirect?: string;
  failing?: string;
  /** Network responses (non-install) for this URL are 404s. */
  missing?: string;
  /** What the network answers for a hymn detail file (default: JSON whose bytes are `detailBody`). */
  detail?: { body: string; type?: string | null };
}

/** The 16 hex digits of the SHA-256 of a text, as a detail file's name carries them. */
async function hash16(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

class FakeResponseClass {
  from: string;
  ok = true;
  status: number;
  rewrapped = true;
  constructor(body: { from: string }, init: { status: number }) {
    this.from = body.from;
    this.status = init.status;
  }
}

function createWorker(version: string, stores: Map<string, Map<string, FakeResponse>>, options: WorkerOptions = {}, files: readonly string[] = FILES) {
  const listeners = new Map<string, Listener>();
  const fetched: string[] = [];
  const state = { online: true, skipWaiting: 0, claimed: 0 };
  const caches = {
    open: async (name: string) => {
      let store = stores.get(name);
      if (store === undefined) {
        store = new Map();
        stores.set(name, store);
      }
      const target = store;
      const keyOf = (key: string | { url: string }) => (typeof key === 'string' ? key : key.url);
      return {
        addAll: async (requests: { url: string; cache?: string }[]) => {
          const responses = await Promise.all(requests.map((request) => fetchFake(request)));
          const bad = responses.findIndex((response) => response.ok === false);
          if (bad !== -1) throw new TypeError('addAll failed for ' + requests[bad]?.url);
          requests.forEach((request, index) => {
            const response = responses[index];
            if (response !== undefined) target.set(request.url, response);
          });
        },
        keys: async () => [...target.keys()].map((url) => ({ url })),
        put: async (key: string | { url: string }, response: FakeResponse) => {
          target.set(keyOf(key), response);
        },
        match: async (key: string | { url: string }) => target.get(keyOf(key)),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const fetchFake = async (request: { url: string; cache?: string }): Promise<FakeResponse> => {
    fetched.push(request.url);
    if (!state.online) throw new TypeError('offline');
    if (request.cache === 'reload') {
      if (request.url === options.failing) return { from: 'error', ok: false, status: 404 };
      if (request.url === options.redirect) {
        return { from: 'cache:' + request.url, ok: true, status: 200, redirected: true, blob: async () => ({ from: 'cache:' + request.url }) } as FakeResponse;
      }
      return { from: 'cache:' + request.url, ok: true, redirected: false };
    }
    const ok = request.url !== options.missing;
    const response: FakeResponse = { from: 'network:' + request.url, ok, status: ok ? 200 : 404 };
    response.clone = () => ({ ...response });
    if (options.detail !== undefined && request.url.includes('/catalogue/hymns/')) {
      const { body, type } = options.detail;
      response.headers = { get: (name) => (name.toLowerCase() === 'content-type' ? (type === undefined ? 'application/json' : type) : null) };
      response.arrayBuffer = async () => new TextEncoder().encode(body).buffer as ArrayBuffer;
    }
    return response;
  };
  const requestFake = function (url: string, init: { cache: string }) {
    return { url, cache: init.cache };
  };
  const self = {
    registration: { scope: SCOPE },
    crypto: globalThis.crypto,
    clients: {
      claim: async () => {
        state.claimed += 1;
      },
    },
    skipWaiting: () => {
      state.skipWaiting += 1;
    },
    addEventListener: (type: string, listener: Listener) => {
      listeners.set(type, listener);
    },
  };
  const source = serviceWorkerSource({ version, files });
  new Function('self', 'caches', 'fetch', 'Request', 'Response', source)(self, caches, fetchFake, requestFake, FakeResponseClass);

  async function dispatch(type: string, event: FakeEvent): Promise<void> {
    const listener = listeners.get(type);
    if (listener === undefined) throw new Error('no listener for ' + type);
    const waits: Promise<unknown>[] = [];
    listener({ ...event, waitUntil: (promise) => void waits.push(promise) });
    await Promise.all(waits);
  }
  async function request(url: string, mode = 'cors', method = 'GET'): Promise<FakeResponse | null> {
    const listener = listeners.get('fetch');
    if (listener === undefined) throw new Error('no fetch listener');
    let answer: Promise<FakeResponse> | null = null;
    listener({
      request: { url, method, mode },
      respondWith: (promise) => {
        answer = promise;
      },
    });
    return answer;
  }
  return { state, fetched, dispatch, request, listeners };
}

describe('serviceWorkerSource', () => {
  const source = serviceWorkerSource({ version: 'v123', files: FILES });

  it('names every file and the version', () => {
    for (const file of FILES) expect(source).toContain(JSON.stringify(file));
    expect(source).toContain('"v123"');
    expect(source).toContain(PREFIX);
  });

  it('is valid JavaScript', () => {
    expect(() => new Function('self', 'caches', 'fetch', 'Request', 'Response', source)).not.toThrow();
  });

  it('calls skipWaiting only from the SKIP_WAITING message handler', () => {
    const first = source.indexOf('skipWaiting');
    expect(first).toBeGreaterThan(source.indexOf("addEventListener('message'"));
    expect(source.indexOf('skipWaiting', first + 1)).toBe(-1);
    expect(source.indexOf("'SKIP_WAITING'")).toBeLessThan(first);
  });

  it('is deterministic', () => {
    expect(serviceWorkerSource({ version: 'v123', files: FILES })).toBe(source);
  });
});

describe('generated worker behaviour', () => {
  async function installed(version = 'v1') {
    const stores = new Map<string, Map<string, FakeResponse>>();
    const worker = createWorker(version, stores);
    await worker.dispatch('install', {});
    return { stores, worker };
  }

  it('precaches every file on install with addAll, resolved against the scope', async () => {
    const { stores } = await installed();
    const cache = stores.get(PREFIX + 'v1');
    expect(cache).toBeDefined();
    expect([...(cache ?? new Map()).keys()].sort()).toEqual(FILES.map((file) => SCOPE + file).sort());
  });

  it('stores a redirected response as a fresh, non-redirected one', async () => {
    const stores = new Map<string, Map<string, FakeResponse>>();
    const worker = createWorker('v1', stores, { redirect: SCOPE + 'index.html' });
    await worker.dispatch('install', {});
    const cache = stores.get(PREFIX + 'v1') ?? new Map<string, FakeResponse>();
    expect(cache.get(SCOPE + 'index.html')?.rewrapped).toBe(true);
    expect(cache.get(SCOPE + 'icon.svg')?.rewrapped).toBeUndefined();
  });

  it('aborts the install and stores nothing when any file fails', async () => {
    const stores = new Map<string, Map<string, FakeResponse>>();
    const worker = createWorker('v1', stores, { failing: SCOPE + 'icon.svg' });
    let message = '';
    try {
      await worker.dispatch('install', {});
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('icon.svg');
    expect(stores.get(PREFIX + 'v1')?.size ?? 0).toBe(0);
    expect([...(stores.get(PREFIX + 'v1') ?? new Map()).keys()]).toEqual([]);
  });

  it('serves a precached file from the cache without the network', async () => {
    const { worker } = await installed();
    const afterInstall = worker.fetched.length;
    const answer = await worker.request(SCOPE + 'assets/parser-def.js');
    expect((await answer)?.from).toBe('cache:' + SCOPE + 'assets/parser-def.js');
    expect(worker.fetched).toHaveLength(afterInstall);
  });

  it('answers a navigation with the cached index.html while offline', async () => {
    const { worker } = await installed();
    worker.state.online = false;
    const answer = await worker.request(SCOPE + '?x=1', 'navigate');
    expect((await answer)?.from).toBe('cache:' + SCOPE + 'index.html');
  });

  it('leaves other requests to the network and does not cache them', async () => {
    const { stores, worker } = await installed();
    const before = [...(stores.get(PREFIX + 'v1') ?? new Map()).keys()];
    expect(await worker.request(SCOPE + 'other.json')).toBeNull();
    expect(await worker.request('https://elsewhere.test/assets/index-abc.js')).toBeNull();
    expect(await worker.request(SCOPE + 'index.html', 'cors', 'POST')).toBeNull();
    expect([...(stores.get(PREFIX + 'v1') ?? new Map()).keys()]).toEqual(before);
  });

  it('on activate deletes only older versions of its own caches and claims clients', async () => {
    const stores = new Map<string, Map<string, FakeResponse>>();
    stores.set(PREFIX + 'old', new Map());
    stores.set('unrelated-cache', new Map());
    const worker = createWorker('new', stores);
    await worker.dispatch('install', {});
    await worker.dispatch('activate', {});
    expect([...stores.keys()].sort()).toEqual([PREFIX + 'new', 'unrelated-cache']);
    expect(worker.state.claimed).toBe(1);
  });

  it('does not skip waiting on install or activate, only on the message', async () => {
    const { worker } = await installed();
    await worker.dispatch('activate', {});
    expect(worker.state.skipWaiting).toBe(0);
    await worker.dispatch('message', { data: { type: 'OTHER' } });
    expect(worker.state.skipWaiting).toBe(0);
    await worker.dispatch('message', { data: { type: 'SKIP_WAITING' } });
    expect(worker.state.skipWaiting).toBe(1);
  });
  describe('library scores', () => {
    it('are not precached on install', async () => {
      const { stores } = await installed();
      expect([...(stores.get(PREFIX + 'v1') ?? new Map()).keys()].some((k) => k.includes('/library/'))).toBe(false);
    });

    it('are stored on the first fetch, in their own cache', async () => {
      const { stores, worker } = await installed();
      const answer = await worker.request(SCORE);
      expect((await answer)?.from).toBe('network:' + SCORE);
      expect(stores.get(LIBRARY_CACHE)?.has(SCORE)).toBe(true);
      expect(stores.get(PREFIX + 'v1')?.has(SCORE)).toBe(false);
    });

    it('are served from the cache offline on the second fetch', async () => {
      const { worker } = await installed();
      await worker.request(SCORE);
      worker.state.online = false;
      const answer = await worker.request(SCORE);
      expect((await answer)?.from).toBe('network:' + SCORE);
    });

    it('fail when offline and never fetched', async () => {
      const { worker } = await installed();
      worker.state.online = false;
      await expect(worker.request(SCORE)).rejects.toThrow('offline');
    });

    it('are not stored when the response is not ok', async () => {
      const stores = new Map<string, Map<string, FakeResponse>>();
      const worker = createWorker('v1', stores, { missing: SCORE });
      await worker.dispatch('install', {});
      const answer = await worker.request(SCORE);
      expect((await answer)?.ok).toBe(false);
      expect(stores.get(LIBRARY_CACHE)?.has(SCORE) ?? false).toBe(false);
    });

    it('keep their cache when the app updates', async () => {
      const stores = new Map<string, Map<string, FakeResponse>>();
      stores.set(PREFIX + 'old', new Map());
      stores.set(LIBRARY_CACHE, new Map([[SCORE, { from: 'kept' }]]));
      const worker = createWorker('new', stores);
      await worker.dispatch('install', {});
      await worker.dispatch('activate', {});
      expect([...stores.keys()].sort()).toEqual([LIBRARY_CACHE, PREFIX + 'new']);
    });

    it('also store plain .musicxml scores', async () => {
      const { stores, worker } = await installed();
      const plain = SCOPE + 'library/amazing-grace-0a1b2c3d.musicxml';
      await worker.request(plain);
      expect(stores.get(LIBRARY_CACHE)?.has(plain)).toBe(true);
    });

    it('only apply to .mxl and .musicxml files inside library/', async () => {
      const { stores, worker } = await installed();
      expect(await worker.request(SCOPE + 'library/catalogue.json')).toBeNull();
      expect(await worker.request(SCOPE + 'elsewhere/a.mxl')).toBeNull();
      expect(await worker.request('https://elsewhere.test/solfa/library/a.mxl')).toBeNull();
      expect(stores.has(LIBRARY_CACHE)).toBe(false);
    });
  });

  describe('hymn catalogue files', () => {
    const CATALOGUE_CACHE = 'solfa-catalogue-v1';
    const DETAIL = SCOPE + 'catalogue/hymns/amazing-grace.0123456789abcdef.json';

    it('uses the cache name that the page client prunes', async () => {
      const client = await import('../../catalogue/client.ts');
      expect(client.CATALOGUE_CACHE).toBe(CATALOGUE_CACHE);
      expect(SW_CATALOGUE_CACHE).toBe(CATALOGUE_CACHE);
    });

    const BODY = '{"hymns":[]}\n';
    const named = async (body = BODY): Promise<string> => `${SCOPE}catalogue/hymns/amazing-grace.${await hash16(body)}.json`;

    it('stores a verified detail file when it is first fetched, in its own cache, and serves it offline', async () => {
      const url = await named();
      const stores = new Map<string, Map<string, FakeResponse>>();
      const worker = createWorker('v1', stores, { detail: { body: BODY } });
      await worker.dispatch('install', {});
      expect((await worker.request(url))?.from).toBe('network:' + url);
      expect(stores.get(CATALOGUE_CACHE)?.has(url)).toBe(true);
      expect(stores.get(PREFIX + 'v1')?.has(url)).toBe(false);
      worker.state.online = false;
      expect((await worker.request(url))?.from).toBe('network:' + url);
    });

    it('does not store a response that is not what the file name says: a page that is not JSON, a body with another hash, an error', async () => {
      const url = await named();
      for (const [label, options] of [
        ['html page', { detail: { body: BODY, type: 'text/html' } }],
        ['no content type', { detail: { body: BODY, type: null } }],
        ['truncated body', { detail: { body: BODY.slice(0, 5) } }],
        ['portal page served as JSON', { detail: { body: '{"portal":true}' } }],
        ['not found', { missing: url, detail: { body: BODY } }],
      ] as const) {
        const stores = new Map<string, Map<string, FakeResponse>>();
        const worker = createWorker('v1', stores, options);
        await worker.dispatch('install', {});
        const answer = await worker.request(url);
        expect(answer, label).not.toBeNull();
        expect(stores.get(CATALOGUE_CACHE)?.has(url) ?? false, label).toBe(false);
      }
    });

    it('stores only files whose name carries a 16-digit hash: no hash, a short hash or a dot-less name is not kept', async () => {
      for (const name of ['amazing-grace.json', 'amazing-grace.0123456789abcde.json', `amazing-grace-${await hash16(BODY)}.json`]) {
        const url = `${SCOPE}catalogue/hymns/${name}`;
        const stores = new Map<string, Map<string, FakeResponse>>();
        const worker = createWorker('v1', stores, { detail: { body: BODY } });
        await worker.dispatch('install', {});
        await worker.request(url);
        expect(stores.get(CATALOGUE_CACHE)?.has(url) ?? false, name).toBe(false);
      }
    });

    it('does not replace a stored detail file when a later fetch is bad', async () => {
      const url = await named();
      const stores = new Map<string, Map<string, FakeResponse>>();
      stores.set(CATALOGUE_CACHE, new Map([[url, { from: 'kept' }]]));
      const worker = createWorker('v1', stores, { detail: { body: 'portal', type: 'text/html' } });
      await worker.dispatch('install', {});
      expect((await worker.request(url))?.from).toBe('kept');
      expect(stores.get(CATALOGUE_CACHE)?.get(url)?.from).toBe('kept');
    });

    it('keeps the detail cache when the app updates', async () => {
      const stores = new Map<string, Map<string, FakeResponse>>();
      stores.set(PREFIX + 'old', new Map());
      stores.set(CATALOGUE_CACHE, new Map([[DETAIL, { from: 'kept' }]]));
      const worker = createWorker('new', stores);
      await worker.dispatch('install', {});
      await worker.dispatch('activate', {});
      expect([...stores.keys()].sort()).toEqual([CATALOGUE_CACHE, PREFIX + 'new']);
    });

    it('leaves the precached index and manifest to the app cache', async () => {
      const files = [...FILES, 'catalogue/index.json', 'catalogue/manifest.json'];
      const stores = new Map<string, Map<string, FakeResponse>>();
      const worker = createWorker('v1', stores, {}, files);
      await worker.dispatch('install', {});
      expect(stores.get(PREFIX + 'v1')?.has(SCOPE + 'catalogue/index.json')).toBe(true);
      expect(stores.has(CATALOGUE_CACHE)).toBe(false);
    });
  });
});
