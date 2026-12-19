// Storage for Correction Memory. A separate IndexedDB database (`clef2do-memory`) so the library and saved-score
// database (`clef2do-scores`, which requires its own two stores and version) is never opened, upgraded or touched.
// Backends throw on failure; callers decide whether the failure is fatal (the cache is best-effort).

export const MEMORY_DB_NAME = 'clef2do-memory'
export const MEMORY_DB_VERSION = 1
export const STORE_CACHE = 'analysisCache'
export const STORE_CORRECTIONS = 'corrections'
export const STORE_REJECTIONS = 'rejections'
export const STORE_PATCHSETS = 'patchSets'

export type StoreName = typeof STORE_CACHE | typeof STORE_CORRECTIONS | typeof STORE_REJECTIONS | typeof STORE_PATCHSETS
const KEY_PATH: Record<StoreName, string> = {
  [STORE_CACHE]: 'key',
  [STORE_CORRECTIONS]: 'id',
  [STORE_REJECTIONS]: 'id',
  [STORE_PATCHSETS]: 'scoreId',
}
const ALL_STORES = Object.keys(KEY_PATH) as StoreName[]

/** Records must carry their key under the store's key path (`key`, `id` or `scoreId`). */
export interface MemoryBackend {
  get(store: StoreName, key: string): Promise<unknown | undefined>
  put(store: StoreName, record: unknown): Promise<void>
  remove(store: StoreName, key: string): Promise<void>
  list(store: StoreName): Promise<unknown[]>
  clear(store: StoreName): Promise<void>
}

/** In-memory backend: used when IndexedDB is missing, and in tests. Nothing persists. */
export function createMemoryBackend(): MemoryBackend {
  const data = new Map<StoreName, Map<string, unknown>>(ALL_STORES.map((s) => [s, new Map()]))
  const of = (s: StoreName): Map<string, unknown> => data.get(s)!
  return {
    get: (s, k) => Promise.resolve(structuredClone(of(s).get(k))),
    put: (s, r) => {
      of(s).set(String((r as Record<string, unknown>)[KEY_PATH[s]]), structuredClone(r))
      return Promise.resolve()
    },
    remove: (s, k) => {
      of(s).delete(k)
      return Promise.resolve()
    },
    list: (s) => Promise.resolve([...of(s).values()].map((v) => structuredClone(v))),
    clear: (s) => {
      of(s).clear()
      return Promise.resolve()
    },
  }
}

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(MEMORY_DB_NAME, MEMORY_DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const s of ALL_STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: KEY_PATH[s] })
      }
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error ?? new Error('open failed'))
    request.onblocked = () => reject(new Error('open blocked'))
  })
}

function wrap<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('request failed'))
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'))
  })
}

/** IndexedDB backend. Opens a connection per call and closes it afterwards. */
export function createIdbBackend(factory: IDBFactory): MemoryBackend {
  async function run<T>(store: StoreName, mode: IDBTransactionMode, work: (s: IDBObjectStore) => Promise<T>): Promise<T> {
    const db = await openDb(factory)
    try {
      const tx = db.transaction(store, mode)
      const finished = done(tx)
      const result = await work(tx.objectStore(store))
      await finished
      return result
    } finally {
      db.close()
    }
  }
  return {
    get: (s, k) => run(s, 'readonly', (os) => wrap(os.get(k))),
    put: async (s, r) => {
      await run(s, 'readwrite', (os) => wrap(os.put(r)))
    },
    remove: async (s, k) => {
      await run(s, 'readwrite', (os) => wrap(os.delete(k)))
    },
    list: (s) => run(s, 'readonly', (os) => wrap(os.getAll())),
    clear: async (s) => {
      await run(s, 'readwrite', (os) => wrap(os.clear()))
    },
  }
}

/** IndexedDB when present, otherwise the in-memory backend. Never throws. */
export function createDefaultBackend(): MemoryBackend {
  try {
    if (typeof indexedDB !== 'undefined') return createIdbBackend(indexedDB)
  } catch {
    // fall through
  }
  return createMemoryBackend()
}
