// Mechanism 1: exact-result cache. Avoids paying twice for an identical analysis. A hit is NOT evidence that the
// result was right: results from here are always unverified suggestions and must go through review.
import { canonicalJson, sha256OfText } from './canonical.ts'
import { MEMORY_SCHEMA_VERSION, type NotationContext, type Suggestion } from './types.ts'
import { STORE_CACHE, type MemoryBackend } from './backend.ts'

export const DEFAULT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** Every input that can change an analysis. Two requests share a cache entry only if all of these are equal. */
export interface CacheKeyInputs {
  /** SHA-256 of the crop bytes. */
  imageFingerprint: string
  context: NotationContext
  provider: string
  model: string
  /** Where the provider reports one; null when it does not. */
  modelVersion: string | null
  promptVersion: string
  /** Analysis settings that affect output (temperature, schema version, crop margins, question). */
  settings: Record<string, unknown>
}

export async function buildCacheKey(inputs: CacheKeyInputs): Promise<string> {
  return sha256OfText(
    canonicalJson({
      schema: MEMORY_SCHEMA_VERSION,
      image: inputs.imageFingerprint,
      context: inputs.context,
      provider: inputs.provider,
      model: inputs.model,
      modelVersion: inputs.modelVersion,
      prompt: inputs.promptVersion,
      settings: inputs.settings,
    }),
  )
}

export interface CacheEntry {
  key: string
  inputs: CacheKeyInputs
  /** Always unverified. Kept as a literal so it cannot be mistaken for a reviewed result. */
  verified: false
  suggestions: Suggestion[]
  createdAt: number
  expiresAt: number
  schemaVersion: number
}

export interface ExactCache {
  get(inputs: CacheKeyInputs, now?: number): Promise<CacheEntry | null>
  put(inputs: CacheKeyInputs, suggestions: Suggestion[], now?: number, ttlMs?: number): Promise<CacheEntry>
  list(): Promise<CacheEntry[]>
  /** Removes entries for which the predicate is true. Returns how many were removed. */
  invalidate(predicate: (entry: CacheEntry) => boolean): Promise<number>
  /** Removes expired entries. */
  purgeExpired(now?: number): Promise<number>
  clear(): Promise<void>
}

export function createExactCache(backend: MemoryBackend): ExactCache {
  const readAll = async (): Promise<CacheEntry[]> => (await backend.list(STORE_CACHE)) as CacheEntry[]
  const invalidate = async (predicate: (e: CacheEntry) => boolean): Promise<number> => {
    let n = 0
    for (const e of await readAll()) {
      if (predicate(e)) {
        await backend.remove(STORE_CACHE, e.key)
        n += 1
      }
    }
    return n
  }
  return {
    async get(inputs, now = Date.now()) {
      const key = await buildCacheKey(inputs)
      const hit = (await backend.get(STORE_CACHE, key)) as CacheEntry | undefined
      if (hit === undefined) return null
      // Defensive: a record must match the key it was stored under, be current-schema and unexpired.
      if (hit.schemaVersion !== MEMORY_SCHEMA_VERSION || hit.expiresAt <= now || hit.verified !== false) return null
      if (canonicalJson(hit.inputs) !== canonicalJson(inputs)) return null
      return hit
    },
    async put(inputs, suggestions, now = Date.now(), ttlMs = DEFAULT_CACHE_TTL_MS) {
      const entry: CacheEntry = {
        key: await buildCacheKey(inputs),
        inputs,
        verified: false,
        suggestions,
        createdAt: now,
        expiresAt: now + ttlMs,
        schemaVersion: MEMORY_SCHEMA_VERSION,
      }
      await backend.put(STORE_CACHE, entry)
      return entry
    },
    list: readAll,
    invalidate,
    purgeExpired: (now = Date.now()) => invalidate((e) => e.expiresAt <= now),
    clear: () => backend.clear(STORE_CACHE),
  }
}
