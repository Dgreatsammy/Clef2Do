// Typed patches applied to a working copy. The original is never modified: `applyApprovedPatches` returns a copy.
// A patch applies only if it is approved, belongs to this score and its expected previous value still matches.
import type { PatchValue, ScorePatch } from './types.ts'

/** A score reduced to editable fields: element id -> field -> value. Supplied by the (future) canonical layer. */
export type ScoreFields = Readonly<Record<string, Readonly<Record<string, PatchValue>>>>

/** An approved patch as stored per score. */
export interface StoredPatch {
  patch: ScorePatch
  status: 'approved'
  approvedAt: number
  correctionId: string
}

export interface PatchSet {
  /** Key of the `patchSets` store. */
  scoreId: string
  patches: StoredPatch[]
}

export type PatchRejection = 'wrong-score' | 'unknown-element' | 'stale' | 'not-approved'

export interface PatchApplyResult {
  working: ScoreFields
  applied: ScorePatch[]
  /** Patches not applied, with the reason. `stale` means the score no longer matches `from`: fresh review needed. */
  rejected: Array<{ patch: ScorePatch; reason: PatchRejection; actual?: PatchValue | undefined }>
}

export function applyApprovedPatches(original: ScoreFields, scoreId: string, patches: readonly StoredPatch[]): PatchApplyResult {
  const working = structuredClone(original) as Record<string, Record<string, PatchValue>>
  const applied: ScorePatch[] = []
  const rejected: PatchApplyResult['rejected'] = []
  for (const stored of patches) {
    const p = stored.patch
    if (stored.status !== 'approved') {
      rejected.push({ patch: p, reason: 'not-approved' })
    } else if (p.scoreId !== scoreId) {
      rejected.push({ patch: p, reason: 'wrong-score' })
    } else if (!Object.hasOwn(working, p.elementId) || !Object.hasOwn(working[p.elementId], p.field)) {
      rejected.push({ patch: p, reason: 'unknown-element' })
    } else if (working[p.elementId][p.field] !== p.from) {
      rejected.push({ patch: p, reason: 'stale', actual: working[p.elementId][p.field] })
    } else {
      working[p.elementId][p.field] = p.to
      applied.push(p)
    }
  }
  return { working, applied, rejected }
}
