// Test-only, minimal in-memory IndexedDB: open (with onupgradeneeded), transaction, objectStore
// get/put/delete/getAll/getAllKeys/clear, request events and transaction oncomplete/onabort.
// Not imported by production code. Requests run on timers in order, and a transaction completes once its
// queue is empty, like the real thing, so code that awaits between requests behaves as it would in a browser.

type Handler = (() => void) | null

interface StoreData {
  keyPath: string | null
  data: Map<string, unknown>
}

export interface FakeFaults {
  /** indexedDB.open throws synchronously. */
  openThrows?: Error
  /** indexedDB.open reports an error event. */
  openFails?: boolean
  /** db.transaction throws. */
  transactionThrows?: Error
  /** objectStore.put throws synchronously with this error (the native way a quota failure can surface). */
  putThrows?: Error
  /** objectStore.put fails asynchronously: the request errors and the transaction aborts with this error. */
  putAborts?: Error
  /** Every get/getAll/getAllKeys request fails with this error. */
  readFails?: Error
}

class FakeRequest<T> {
  result: T | undefined
  error: Error | null = null
  onsuccess: Handler = null
  onerror: Handler = null
}

class FakeStore {
  private readonly tx: FakeTransaction
  private readonly store: StoreData
  private readonly faults: FakeFaults
  constructor(tx: FakeTransaction, store: StoreData, faults: FakeFaults) {
    this.tx = tx
    this.store = store
    this.faults = faults
  }

  private keyOf(value: unknown, key?: unknown): string {
    if (this.store.keyPath !== null) return String((value as Record<string, unknown>)[this.store.keyPath])
    return String(key)
  }

  get(key: string): FakeRequest<unknown> {
    return this.tx.enqueue(() => {
      if (this.faults.readFails) throw this.faults.readFails
      const v = this.store.data.get(String(key))
      return v === undefined ? undefined : structuredClone(v)
    })
  }

  getAll(): FakeRequest<unknown[]> {
    return this.tx.enqueue(() => {
      if (this.faults.readFails) throw this.faults.readFails
      return [...this.store.data.values()].map((v) => structuredClone(v))
    })
  }

  getAllKeys(): FakeRequest<string[]> {
    return this.tx.enqueue(() => {
      if (this.faults.readFails) throw this.faults.readFails
      return [...this.store.data.keys()]
    })
  }

  put(value: unknown, key?: string): FakeRequest<string> {
    if (this.tx.mode !== 'readwrite') throw new DOMException('read-only transaction', 'ReadOnlyError')
    if (this.faults.putThrows) throw this.faults.putThrows
    const k = this.keyOf(value, key)
    return this.tx.enqueue(() => {
      if (this.faults.putAborts) throw this.faults.putAborts
      this.store.data.set(k, structuredClone(value))
      return k
    })
  }

  delete(key: string): FakeRequest<undefined> {
    if (this.tx.mode !== 'readwrite') throw new DOMException('read-only transaction', 'ReadOnlyError')
    return this.tx.enqueue(() => {
      this.store.data.delete(String(key))
      return undefined
    })
  }

  clear(): FakeRequest<undefined> {
    if (this.tx.mode !== 'readwrite') throw new DOMException('read-only transaction', 'ReadOnlyError')
    return this.tx.enqueue(() => {
      this.store.data.clear()
      return undefined
    })
  }
}

class FakeTransaction {
  error: Error | null = null
  oncomplete: Handler = null
  onabort: Handler = null
  onerror: Handler = null
  private pending = 0
  private finished = false

  private readonly db: FakeDb
  private readonly names: string[]
  readonly mode: 'readonly' | 'readwrite'
  constructor(db: FakeDb, names: string[], mode: 'readonly' | 'readwrite') {
    this.db = db
    this.names = names
    this.mode = mode
    // An empty transaction still completes.
    this.settleLater()
  }

  objectStore(name: string): FakeStore {
    if (!this.names.includes(name)) throw new DOMException('not in scope', 'NotFoundError')
    return new FakeStore(this, this.db.store(name), this.db.faults)
  }

  enqueue<T>(run: () => T): FakeRequest<T> {
    if (this.finished) throw new DOMException('transaction finished', 'TransactionInactiveError')
    const request = new FakeRequest<T>()
    this.pending += 1
    setTimeout(() => {
      if (this.finished) return
      try {
        request.result = run()
        request.onsuccess?.()
      } catch (e) {
        request.error = e as Error
        request.onerror?.()
        this.abort(e as Error)
        return
      }
      this.pending -= 1
      this.settleLater()
    }, 0)
    return request
  }

  private settleLater(): void {
    setTimeout(() => {
      if (!this.finished && this.pending === 0) {
        this.finished = true
        this.oncomplete?.()
      }
    }, 0)
  }

  private abort(error: Error): void {
    if (this.finished) return
    this.finished = true
    this.error = error
    this.onerror?.()
    this.onabort?.()
  }
}

class FakeDb {
  onversionchange: Handler = null
  closed = false
  private readonly stores: Map<string, StoreData>
  readonly faults: FakeFaults
  constructor(stores: Map<string, StoreData>, faults: FakeFaults) {
    this.stores = stores
    this.faults = faults
  }
  readonly objectStoreNames = {
    contains: (name: string): boolean => this.stores.has(name),
  }
  createObjectStore(name: string, options?: { keyPath?: string }): void {
    this.stores.set(name, { keyPath: options?.keyPath ?? null, data: new Map() })
  }
  store(name: string): StoreData {
    const s = this.stores.get(name)
    if (s === undefined) throw new DOMException('no such store', 'NotFoundError')
    return s
  }
  transaction(names: string | string[], mode: 'readonly' | 'readwrite' = 'readonly'): FakeTransaction {
    if (this.faults.transactionThrows) throw this.faults.transactionThrows
    if (this.closed) throw new DOMException('closed', 'InvalidStateError')
    return new FakeTransaction(this, Array.isArray(names) ? names : [names], mode)
  }
  close(): void {
    this.closed = true
  }
}

interface DbEntry {
  version: number
  stores: Map<string, StoreData>
}

export class FakeIndexedDb {
  faults: FakeFaults = {}
  private readonly dbs = new Map<string, DbEntry>()
  /** Number of times a database was opened, to check that connections are used and closed. */
  opens = 0
  /** Versions seen by onupgradeneeded: [oldVersion, newVersion]. */
  upgrades: Array<[number, number]> = []

  open(name: string, version = 1) {
    if (this.faults.openThrows) throw this.faults.openThrows
    const request = {
      result: undefined as unknown as FakeDb,
      error: null as Error | null,
      onsuccess: null as Handler,
      onerror: null as Handler,
      onblocked: null as Handler,
      onupgradeneeded: null as Handler,
    }
    setTimeout(() => {
      if (this.faults.openFails) {
        request.error = new Error('open failed')
        request.onerror?.()
        return
      }
      this.opens += 1
      let entry = this.dbs.get(name)
      const oldVersion = entry?.version ?? 0
      if (entry === undefined) {
        entry = { version: 0, stores: new Map() }
        this.dbs.set(name, entry)
      }
      const db = new FakeDb(entry.stores, this.faults)
      request.result = db
      if (oldVersion < version) {
        entry.version = version
        this.upgrades.push([oldVersion, version])
        request.onupgradeneeded?.()
      }
      request.onsuccess?.()
    }, 0)
    return request
  }

  /** Direct access for tests that damage or inspect records. */
  records(dbName: string, storeName: string): Map<string, unknown> {
    const store = this.dbs.get(dbName)?.stores.get(storeName)
    if (store === undefined) throw new Error('no such store')
    return store.data
  }

  /** Seeds an older or other database before the app opens it. */
  seedVersion(name: string, version: number, stores: Record<string, { keyPath: string | null; records: Record<string, unknown> }>): void {
    const map = new Map<string, StoreData>()
    for (const [storeName, s] of Object.entries(stores)) {
      map.set(storeName, { keyPath: s.keyPath, data: new Map(Object.entries(s.records)) })
    }
    this.dbs.set(name, { version, stores: map })
  }

  asFactory(): IDBFactory {
    return this as unknown as IDBFactory
  }
}
