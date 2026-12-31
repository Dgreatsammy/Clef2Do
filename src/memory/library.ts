// Mechanism 2: verified correction library. Local only. Holds human-approved corrections; rejections are kept in a
// separate store so they stay distinguishable. Unverified suggestions have no way in.
import { sha256OfText, canonicalJson } from './canonical.ts'
import { isGenuineApproval } from './review.ts'
import type { PatchSet, StoredPatch } from './patches.ts'
import {
  MEMORY_SCHEMA_VERSION,
  type CorrectionEntry,
  type CorrectionScope,
  type RejectedReview,
  type RejectionEntry,
  type ApprovedReview,
} from './types.ts'
import { STORE_CORRECTIONS, STORE_PATCHSETS, STORE_REJECTIONS, type MemoryBackend } from './backend.ts'

export const EXPORT_FORMAT = 'clef2do-correction-memory'

export interface LibraryExport {
  format: typeof EXPORT_FORMAT
  schemaVersion: number
  exportedAt: number
  corrections: CorrectionEntry[]
  rejections: RejectionEntry[]
}

export interface ImportResult {
  imported: number
  skipped: number
}

export interface CorrectionLibrary {
  /** Throws unless `review` is a genuine human approval produced by `reviewSuggestion`. */
  addApproved(review: ApprovedReview, scope: CorrectionScope, now?: number): Promise<CorrectionEntry>
  recordRejection(review: RejectedReview, now?: number): Promise<RejectionEntry>
  list(): Promise<CorrectionEntry[]>
  listRejections(): Promise<RejectionEntry[]>
  remove(id: string): Promise<void>
  removeRejection(id: string): Promise<void>
  clear(): Promise<void>
  getPatchSet(scoreId: string): Promise<PatchSet>
  exportAll(now?: number): Promise<LibraryExport>
  /** Validates every record; anything that is not a human-approved correction or a rejection is skipped. */
  importAll(data: unknown): Promise<ImportResult>
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

function validCorrection(v: unknown): v is CorrectionEntry {
  return (
    isObj(v) &&
    nonEmpty(v.id) &&
    nonEmpty(v.scoreId) &&
    nonEmpty(v.imageFingerprint) &&
    v.verificationStatus === 'human-approved' &&
    nonEmpty(v.verificationMethod) &&
    nonEmpty(v.humanApprovedInterpretation) &&
    isObj(v.patch) &&
    (v.scope === 'score-specific' || v.scope === 'reusable-principle') &&
    typeof v.createdAt === 'number' &&
    typeof v.schemaVersion === 'number' &&
    v.schemaVersion <= MEMORY_SCHEMA_VERSION
  )
}

function validRejection(v: unknown): v is RejectionEntry {
  return (
    isObj(v) &&
    nonEmpty(v.id) &&
    nonEmpty(v.scoreId) &&
    nonEmpty(v.imageFingerprint) &&
    !('verificationStatus' in v) &&
    !('humanApprovedInterpretation' in v) &&
    typeof v.createdAt === 'number'
  )
}

export function createCorrectionLibrary(backend: MemoryBackend, appVersion: string): CorrectionLibrary {
  const idFor = async (prefix: string, parts: unknown): Promise<string> => `${prefix}-${(await sha256OfText(canonicalJson(parts))).slice(0, 24)}`

  const rebuildPatchSet = async (scoreId: string): Promise<void> => {
    const entries = ((await backend.list(STORE_CORRECTIONS)) as CorrectionEntry[])
      .filter((e) => e.scoreId === scoreId)
      .sort((a, b) => a.createdAt - b.createdAt)
    const patches: StoredPatch[] = entries.map((e) => ({ patch: e.patch, status: 'approved', approvedAt: e.createdAt, correctionId: e.id }))
    const set: PatchSet = { scoreId, patches }
    await backend.put(STORE_PATCHSETS, set)
  }

  const lib: CorrectionLibrary = {
    async addApproved(review, scope, now = Date.now()) {
      if (!isGenuineApproval(review) || review.status !== 'approved') throw new Error('Only a human-approved review can enter the verified library')
      const s = review.suggestion
      const entry: CorrectionEntry = {
        id: await idFor('cor', { s: s.id, to: review.approvedPatch.to }),
        scoreId: s.scoreId,
        imageFingerprint: s.imageFingerprint,
        visualHash: s.visualHash,
        cropRef: s.cropRef,
        context: s.context,
        category: s.category,
        originalInterpretation: s.originalReading,
        proposedInterpretation: s.proposedReading,
        humanApprovedInterpretation: review.approvedReading,
        patch: review.approvedPatch,
        explanation: s.explanation,
        visualEvidence: s.evidence,
        verificationStatus: 'human-approved',
        verificationMethod: review.method,
        reviewer: review.reviewer,
        createdAt: now,
        schemaVersion: MEMORY_SCHEMA_VERSION,
        appVersion,
        scope,
        suggestedBy: s.author,
        edited: review.edited,
      }
      await backend.put(STORE_CORRECTIONS, entry)
      await rebuildPatchSet(entry.scoreId)
      return entry
    },
    async recordRejection(review, now = Date.now()) {
      if (review.status !== 'rejected') throw new Error('Not a rejection')
      const s = review.suggestion
      const entry: RejectionEntry = {
        id: await idFor('rej', { s: s.id }),
        scoreId: s.scoreId,
        imageFingerprint: s.imageFingerprint,
        category: s.category,
        context: s.context,
        originalInterpretation: s.originalReading,
        proposedInterpretation: s.proposedReading,
        reason: review.reason,
        verificationMethod: review.method,
        reviewer: review.reviewer,
        createdAt: now,
        schemaVersion: MEMORY_SCHEMA_VERSION,
        suggestedBy: s.author,
      }
      await backend.put(STORE_REJECTIONS, entry)
      return entry
    },
    async list() {
      return ((await backend.list(STORE_CORRECTIONS)) as CorrectionEntry[]).sort((a, b) => a.createdAt - b.createdAt)
    },
    async listRejections() {
      return ((await backend.list(STORE_REJECTIONS)) as RejectionEntry[]).sort((a, b) => a.createdAt - b.createdAt)
    },
    async remove(id) {
      const existing = (await backend.get(STORE_CORRECTIONS, id)) as CorrectionEntry | undefined
      await backend.remove(STORE_CORRECTIONS, id)
      if (existing !== undefined) await rebuildPatchSet(existing.scoreId)
    },
    removeRejection: (id) => backend.remove(STORE_REJECTIONS, id),
    async clear() {
      await backend.clear(STORE_CORRECTIONS)
      await backend.clear(STORE_REJECTIONS)
      await backend.clear(STORE_PATCHSETS)
    },
    async getPatchSet(scoreId) {
      return ((await backend.get(STORE_PATCHSETS, scoreId)) as PatchSet | undefined) ?? { scoreId, patches: [] }
    },
    async exportAll(now = Date.now()) {
      return { format: EXPORT_FORMAT, schemaVersion: MEMORY_SCHEMA_VERSION, exportedAt: now, corrections: await lib.list(), rejections: await lib.listRejections() }
    },
    async importAll(data) {
      let imported = 0
      let skipped = 0
      if (!isObj(data) || data.format !== EXPORT_FORMAT || !Array.isArray(data.corrections) || !Array.isArray(data.rejections)) {
        return { imported, skipped: 1 }
      }
      const scores = new Set<string>()
      for (const c of data.corrections) {
        if (validCorrection(c)) {
          await backend.put(STORE_CORRECTIONS, c)
          scores.add(c.scoreId)
          imported += 1
        } else skipped += 1
      }
      for (const r of data.rejections) {
        if (validRejection(r)) {
          await backend.put(STORE_REJECTIONS, r)
          imported += 1
        } else skipped += 1
      }
      for (const id of scores) await rebuildPatchSet(id)
      return { imported, skipped }
    },
  }
  return lib
}
