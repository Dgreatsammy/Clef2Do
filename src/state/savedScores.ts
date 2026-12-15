// Saved scores on this device (D-100). The ORIGINAL bytes of a successfully imported file are kept in this
// browser's IndexedDB so the score can be opened again after a reload. Nothing is sent anywhere, and the
// importer stays the only reader of the bytes: opening a saved score wraps them in a File and runs the
// normal import path. Every IndexedDB call is wrapped: no function here rejects or throws, so a storage
// failure can never break an import.
import { MAX_FILE_SIZE_BYTES } from '../import/readFile.ts'

export const DB_NAME = 'clef2do-scores'
export const DB_VERSION = 1
/** Metadata (name, size, times, sha256). Listed without reading any file bytes. */
export const META_STORE = 'scores'
/** The original file bytes, keyed like the metadata. */
export const BYTES_STORE = 'scoreBytes'
export const MAX_SAVED_SCORES = 20

export const FULL_MESSAGE = "Not saved: this device's storage is full"

export type SavedExtension = 'mxl' | 'musicxml' | 'xml'

export interface SavedScoreMeta {
  /** The sha256 of the file bytes, as 64 lower-case hex digits. Identical files share one record. */
  id: string
  name: string
  extension: SavedExtension
  type: string
  size: number
  addedAt: number
  lastOpenedAt: number
  sha256: string
}

export interface UnreadableEntry {
  id: string
  /** The name when it can still be read. */
  name: string | null
}

export type SaveResult =
  | { status: 'saved'; id: string; name: string }
  | { status: 'unavailable' }
  | { status: 'too-large' }
  | { status: 'full' }
  | { status: 'error' }

export type ListResult =
  | { status: 'unavailable' }
  | { status: 'ok'; entries: SavedScoreMeta[]; unreadable: UnreadableEntry[] }

export type LoadResult =
  | { status: 'ok'; file: File; meta: SavedScoreMeta }
  | { status: 'missing' }
  | { status: 'unreadable'; name: string | null }
  | { status: 'unavailable' }

type Factory = IDBFactory | undefined

/** True when the Web Crypto digest is present. It is missing in non-secure contexts (plain http). */
function subtleAvailable(): boolean {
  try {
    return typeof globalThis.crypto?.subtle?.digest === 'function'
  } catch {
    return false
  }
}

function defaultFactory(): Factory {
  try {
    return typeof indexedDB === 'undefined' ? undefined : indexedDB
  } catch {
    return undefined
  }
}

export function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const e = error as { name?: unknown; code?: unknown }
  return e.name === 'QuotaExceededError' || e.code === 22
}

/** Opens the database; resolves null when IndexedDB is missing, blocked or throws. */
function openDb(factory: Factory): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (factory === undefined) {
      resolve(null)
      return
    }
    // After onblocked resolves null the open can still succeed later; that database must then be closed.
    let settled = false
    const finish = (value: IDBDatabase | null): void => {
      settled = true
      resolve(value)
    }
    try {
      const request = factory.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        // Version 1 creates both stores. Later versions add their changes here, keyed on event.oldVersion,
        // and must keep the stores and records of earlier versions.
        try {
          const db = request.result
          if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'id' })
          if (!db.objectStoreNames.contains(BYTES_STORE)) db.createObjectStore(BYTES_STORE)
        } catch {
          // The open then fails or the stores are missing; later calls report unavailable or an error.
        }
      }
      request.onsuccess = () => {
        const db = request.result
        if (settled) {
          try {
            db.close()
          } catch {
            // ignore
          }
          return
        }
        try {
          db.onversionchange = () => db.close()
          if (!db.objectStoreNames.contains(META_STORE) || !db.objectStoreNames.contains(BYTES_STORE)) {
            db.close()
            finish(null)
            return
          }
        } catch {
          // Treat as usable; the first transaction reports any problem.
        }
        finish(db)
      }
      request.onerror = () => finish(null)
      request.onblocked = () => finish(null)
    } catch {
      finish(null)
    }
  })
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

/** Resolves when the transaction commits, rejects with its error when it aborts or fails. */
function transactionDone(tx: IDBTransaction): Promise<void> {
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    // A failed request aborts the transaction (unless prevented), which reports its error here.
  })
  // The caller may be awaiting a request when the transaction fails; that is reported there, not as an unhandled rejection.
  done.catch(() => undefined)
  return done
}

/** Runs `work` on an open database and always closes it. Returns null in `unavailable` when IndexedDB cannot open. */
async function withDb<T>(factory: Factory, work: (db: IDBDatabase) => Promise<T>): Promise<{ unavailable: true } | { unavailable: false; value: T }> {
  const db = await openDb(factory)
  if (db === null) return { unavailable: true }
  try {
    return { unavailable: false, value: await work(db) }
  } finally {
    try {
      db.close()
    } catch {
      // ignore
    }
  }
}

function isHexSha(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

function validMeta(value: unknown): value is SavedScoreMeta {
  if (typeof value !== 'object' || value === null) return false
  const m = value as Record<string, unknown>
  return (
    isHexSha(m.id) &&
    m.sha256 === m.id &&
    typeof m.name === 'string' &&
    m.name !== '' &&
    (m.extension === 'mxl' || m.extension === 'musicxml' || m.extension === 'xml') &&
    typeof m.type === 'string' &&
    typeof m.size === 'number' &&
    Number.isFinite(m.size) &&
    m.size > 0 &&
    m.size <= MAX_FILE_SIZE_BYTES &&
    typeof m.addedAt === 'number' &&
    typeof m.lastOpenedAt === 'number'
  )
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** True when this browser appears to offer IndexedDB and crypto.subtle (a cheap check; opening may still fail). */
export function savedScoresSupported(factory: Factory = defaultFactory()): boolean {
  return factory !== undefined && subtleAvailable()
}

/**
 * Keeps the original bytes of a file that has just imported successfully. Identical bytes (same sha256) update
 * the existing record. Afterwards the least recently opened records beyond MAX_SAVED_SCORES are deleted.
 */
export async function saveScore(file: File, factory: Factory = defaultFactory(), now: () => number = Date.now): Promise<SaveResult> {
  try {
    if (!savedScoresSupported(factory)) return { status: 'unavailable' }
    const extension = extensionOf(file.name)
    if (extension !== 'mxl' && extension !== 'musicxml' && extension !== 'xml') return { status: 'error' }
    if (file.size > MAX_FILE_SIZE_BYTES || file.size === 0) return { status: 'too-large' }
    const bytes = await file.arrayBuffer()
    if (bytes.byteLength > MAX_FILE_SIZE_BYTES) return { status: 'too-large' }
    const id = await sha256Hex(bytes)
    const time = now()
    const outcome = await withDb(factory, async (db) => {
      const read = db.transaction(META_STORE, 'readonly')
      const done = transactionDone(read)
      const existing: unknown = await requestResult(read.objectStore(META_STORE).get(id))
      await done
      const addedAt = validMeta(existing) ? existing.addedAt : time
      const meta: SavedScoreMeta = {
        id,
        name: file.name,
        extension,
        type: file.type,
        size: bytes.byteLength,
        addedAt,
        lastOpenedAt: time,
        sha256: id,
      }
      const write = db.transaction([META_STORE, BYTES_STORE], 'readwrite')
      const written = transactionDone(write)
      write.objectStore(META_STORE).put(meta)
      write.objectStore(BYTES_STORE).put(bytes, id)
      await written
      return meta
    })
    if (outcome.unavailable) return { status: 'unavailable' }
    await evictOldest(factory, id)
    return { status: 'saved', id, name: file.name }
  } catch (error) {
    return isQuotaError(error) ? { status: 'full' } : { status: 'error' }
  }
}

/** Deletes the least recently opened records beyond the cap, never the one just saved. Never throws. */
async function evictOldest(factory: Factory, keepId: string): Promise<void> {
  try {
    await withDb(factory, async (db) => {
      const read = db.transaction(META_STORE, 'readonly')
      const done = transactionDone(read)
      const all: unknown[] = await requestResult(read.objectStore(META_STORE).getAll())
      await done
      if (all.length <= MAX_SAVED_SCORES) return
      const rows = all
        .map((value) => {
          const v = value as { id?: unknown; lastOpenedAt?: unknown }
          return { id: v.id, at: typeof v.lastOpenedAt === 'number' ? v.lastOpenedAt : 0 }
        })
        .filter((row): row is { id: string; at: number } => typeof row.id === 'string')
        .sort((a, b) => b.at - a.at)
      // Newest first. Keep the cap, but always keep the record just saved.
      const keep = new Set(rows.slice(0, MAX_SAVED_SCORES).map((row) => row.id))
      keep.add(keepId)
      const victims = rows.filter((row) => !keep.has(row.id))
      if (victims.length === 0) return
      const write = db.transaction([META_STORE, BYTES_STORE], 'readwrite')
      const written = transactionDone(write)
      for (const victim of victims) {
        write.objectStore(META_STORE).delete(victim.id)
        write.objectStore(BYTES_STORE).delete(victim.id)
      }
      await written
    })
  } catch {
    // Eviction is housekeeping; the next save tries again.
  }
}

/** Lists saved scores, most recently opened first. Records that cannot be read are returned separately. */
export async function listScores(factory: Factory = defaultFactory()): Promise<ListResult> {
  try {
    if (!savedScoresSupported(factory)) return { status: 'unavailable' }
    const outcome = await withDb(factory, async (db) => {
      const tx = db.transaction([META_STORE, BYTES_STORE], 'readonly')
      const done = transactionDone(tx)
      const rows: unknown[] = await requestResult(tx.objectStore(META_STORE).getAll())
      const byteKeys: IDBValidKey[] = await requestResult(tx.objectStore(BYTES_STORE).getAllKeys())
      await done
      return { rows, byteKeys: new Set(byteKeys.map((k) => String(k))) }
    })
    if (outcome.unavailable) return { status: 'unavailable' }
    const entries: SavedScoreMeta[] = []
    const unreadable: UnreadableEntry[] = []
    for (const row of outcome.value.rows) {
      if (validMeta(row) && outcome.value.byteKeys.has(row.id)) {
        entries.push(row)
        continue
      }
      const r = (typeof row === 'object' && row !== null ? row : {}) as { id?: unknown; name?: unknown }
      if (typeof r.id === 'string' || typeof r.id === 'number') {
        unreadable.push({ id: String(r.id), name: typeof r.name === 'string' && r.name !== '' ? r.name : null })
      }
    }
    entries.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
    return { status: 'ok', entries, unreadable }
  } catch {
    // A read that fails is reported like a missing feature: the list is hidden, imports are unaffected.
    return { status: 'unavailable' }
  }
}

/** Reads one saved score back as a File, after checking its bytes against the stored sha256. */
export async function loadScore(id: string, factory: Factory = defaultFactory()): Promise<LoadResult> {
  try {
    if (!savedScoresSupported(factory)) return { status: 'unavailable' }
    const outcome = await withDb(factory, async (db) => {
      const tx = db.transaction([META_STORE, BYTES_STORE], 'readonly')
      const done = transactionDone(tx)
      const meta: unknown = await requestResult(tx.objectStore(META_STORE).get(id))
      const bytes: unknown = await requestResult(tx.objectStore(BYTES_STORE).get(id))
      await done
      return { meta, bytes }
    })
    if (outcome.unavailable) return { status: 'unavailable' }
    const { meta, bytes } = outcome.value
    if (meta === undefined && bytes === undefined) return { status: 'missing' }
    const name = (meta as { name?: unknown } | undefined)?.name
    const shownName = typeof name === 'string' && name !== '' ? name : null
    if (!validMeta(meta) || !(bytes instanceof ArrayBuffer) || bytes.byteLength !== meta.size) {
      return { status: 'unreadable', name: shownName }
    }
    if ((await sha256Hex(bytes)) !== meta.sha256) return { status: 'unreadable', name: shownName }
    return { status: 'ok', file: new File([bytes], meta.name, { type: meta.type }), meta }
  } catch {
    return { status: 'unreadable', name: null }
  }
}

/** Records that a saved score was opened, so it is the last to be evicted. Never throws. */
export async function touchScore(meta: SavedScoreMeta, factory: Factory = defaultFactory(), now: () => number = Date.now): Promise<void> {
  try {
    await withDb(factory, async (db) => {
      const tx = db.transaction(META_STORE, 'readwrite')
      const done = transactionDone(tx)
      tx.objectStore(META_STORE).put({ ...meta, lastOpenedAt: now() })
      await done
    })
  } catch {
    // ignore
  }
}

export async function removeScore(id: string, factory: Factory = defaultFactory()): Promise<boolean> {
  try {
    const outcome = await withDb(factory, async (db) => {
      const tx = db.transaction([META_STORE, BYTES_STORE], 'readwrite')
      const done = transactionDone(tx)
      tx.objectStore(META_STORE).delete(id)
      tx.objectStore(BYTES_STORE).delete(id)
      await done
    })
    return !outcome.unavailable
  } catch {
    return false
  }
}

export async function removeAllScores(factory: Factory = defaultFactory()): Promise<boolean> {
  try {
    const outcome = await withDb(factory, async (db) => {
      const tx = db.transaction([META_STORE, BYTES_STORE], 'readwrite')
      const done = transactionDone(tx)
      tx.objectStore(META_STORE).clear()
      tx.objectStore(BYTES_STORE).clear()
      await done
    })
    return !outcome.unavailable
  } catch {
    return false
  }
}
