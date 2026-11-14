import { describe, expect, it } from 'vitest';
import { serviceWorkerSource } from '../../../build/serviceWorkerSource.ts';

const FILES = ['index.html', 'assets/index-abc.js', 'assets/parser-def.js', 'manifest.webmanifest', 'icon.svg'];
const SCOPE = 'https://example.test/solfa/';
const PREFIX = 'solfa-studio-';

interface FakeResponse {
  from: string;
}
type Listener = (event: FakeEvent) => void;
interface FakeEvent {
  request?: { url: string; method: string; mode: string };
  data?: { type: string };
  waitUntil?: (promise: Promise<unknown>) => void;
  respondWith?: (promise: Promise<FakeResponse>) => void;
}

function createWorker(version: string, stores: Map<string, Map<string, FakeResponse>>) {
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
      return {
        addAll: async (requests: Request[]) => {
          for (const request of requests) {
            if (request.cache !== 'reload') throw new Error('precache request must use cache: reload');
            target.set(request.url, { from: 'cache:' + request.url });
          }
        },
        match: async (key: string) => target.get(key),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const fetchFake = async (request: { url: string }): Promise<FakeResponse> => {
    fetched.push(request.url);
    if (!state.online) throw new TypeError('offline');
    return { from: 'network:' + request.url };
  };
  const self = {
    registration: { scope: SCOPE },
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
  const source = serviceWorkerSource({ version, files: FILES });
  new Function('self', 'caches', 'fetch', source)(self, caches, fetchFake);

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
    expect(() => new Function('self', 'caches', 'fetch', source)).not.toThrow();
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

  it('precaches every file on install, resolved against the scope', async () => {
    const { stores } = await installed();
    const cache = stores.get(PREFIX + 'v1');
    expect(cache).toBeDefined();
    expect([...(cache ?? new Map()).keys()].sort()).toEqual(FILES.map((file) => SCOPE + file).sort());
  });

  it('serves a precached file from the cache without the network', async () => {
    const { worker } = await installed();
    const answer = await worker.request(SCOPE + 'assets/parser-def.js');
    expect(await answer).toEqual({ from: 'cache:' + SCOPE + 'assets/parser-def.js' });
    expect(worker.fetched).toHaveLength(0);
  });

  it('answers a navigation with the cached index.html while offline', async () => {
    const { worker } = await installed();
    worker.state.online = false;
    const answer = await worker.request(SCOPE + '?x=1', 'navigate');
    expect(await answer).toEqual({ from: 'cache:' + SCOPE + 'index.html' });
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
});
