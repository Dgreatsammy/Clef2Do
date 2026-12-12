// Local import diagnostics (D-097). Anonymous counts kept in this browser only: nothing is sent anywhere.
// Stored: totals by format and by failure code, and the app version. Never stored: file name, size, contents or path.
// Every read and write is wrapped so a storage failure can never affect an import.
import { APP_VERSION } from '../buildInfo.ts'

export const IMPORT_STATS_STORAGE_KEY = 'solfa-studio.import-stats'

export const IMPORT_FORMATS = ['musicxml', 'xml', 'mxl', 'other'] as const
export type ImportFormat = (typeof IMPORT_FORMATS)[number]

export interface Counts {
  attempted: number
  succeeded: number
  failed: number
}

export interface ImportStats {
  version: 1
  appVersion: string
  totals: Counts
  byFormat: Record<ImportFormat, Counts>
  /** Failure counts keyed by the importer's error code, for example MEASURE_DURATION_MISMATCH. */
  byFailure: Record<string, number>
}

const zero = (): Counts => ({ attempted: 0, succeeded: 0, failed: 0 })

export function emptyStats(): ImportStats {
  return {
    version: 1,
    appVersion: APP_VERSION,
    totals: zero(),
    byFormat: { musicxml: zero(), xml: zero(), mxl: zero(), other: zero() },
    byFailure: {},
  }
}

/** Only the extension decides the category; the name itself is discarded. */
export function formatOf(fileName: string): ImportFormat {
  const match = /\.([A-Za-z0-9]+)$/.exec(fileName)
  const ext = match === null ? '' : match[1]!.toLowerCase()
  return ext === 'musicxml' || ext === 'xml' || ext === 'mxl' ? ext : 'other'
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

const count = (value: unknown): number => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0)

function readCounts(value: unknown): Counts {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  return { attempted: count(v.attempted), succeeded: count(v.succeeded), failed: count(v.failed) }
}

/** Reads the saved counts, ignoring anything malformed. Never throws. */
export function readImportStats(): ImportStats {
  const stats = emptyStats()
  try {
    const raw = storage()?.getItem(IMPORT_STATS_STORAGE_KEY)
    if (!raw) return stats
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return stats
    const p = parsed as Record<string, unknown>
    stats.totals = readCounts(p.totals)
    const byFormat = (typeof p.byFormat === 'object' && p.byFormat !== null ? p.byFormat : {}) as Record<string, unknown>
    for (const format of IMPORT_FORMATS) stats.byFormat[format] = readCounts(byFormat[format])
    if (typeof p.byFailure === 'object' && p.byFailure !== null) {
      for (const [code, n] of Object.entries(p.byFailure)) {
        if (/^[A-Z_]{1,48}$/.test(code) && count(n) > 0) stats.byFailure[code] = count(n)
      }
    }
  } catch {
    return emptyStats()
  }
  return stats
}

/**
 * Counts one finished file import. `failureCode` is the importer's error code, or null on success.
 * Returns true when the count was saved. Never throws.
 */
export function recordFileImport(fileName: string, failureCode: string | null): boolean {
  try {
    const store = storage()
    if (store === null) return false
    const stats = readImportStats()
    const format = formatOf(fileName)
    stats.appVersion = APP_VERSION
    for (const c of [stats.totals, stats.byFormat[format]]) {
      c.attempted += 1
      if (failureCode === null) c.succeeded += 1
      else c.failed += 1
    }
    if (failureCode !== null) {
      const code = /^[A-Z_]{1,48}$/.test(failureCode) ? failureCode : 'INTERNAL_ERROR'
      stats.byFailure[code] = (stats.byFailure[code] ?? 0) + 1
    }
    store.setItem(IMPORT_STATS_STORAGE_KEY, JSON.stringify(stats))
    return true
  } catch {
    return false
  }
}

/** Deletes the saved counts. Returns true when nothing is left stored. Never throws. */
export function clearImportStats(): boolean {
  try {
    storage()?.removeItem(IMPORT_STATS_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}
