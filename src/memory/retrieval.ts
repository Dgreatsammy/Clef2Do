// Mechanism 3: similar-case retrieval. Returns verified examples as supporting evidence only. Results carry no patch
// to apply and `autoApply: false`; the caller must still inspect the new image and run a fresh review.
import type { CorrectionEntry, IssueCategory, NotationContext } from './types.ts'

export interface SimilarityQuery {
  category: IssueCategory
  context: NotationContext
  /** The score being analysed. Score-specific examples are only offered for the same score. */
  scoreId: string
  visualHash?: string
}

export interface RetrievedExample {
  /** Descriptive fields only: no patch, so there is nothing to apply. */
  example: Omit<CorrectionEntry, 'patch'>
  similarity: number
  reasons: string[]
  usage: 'supporting-evidence-only'
  autoApply: false
}

const CONTEXT_FIELDS = ['clef', 'keySignature', 'timeSignature', 'partRole', 'engravingStyle'] as const

/** Hamming similarity of two equal-length hex hashes, 0..1; null when not comparable. */
export function visualSimilarity(a: string | undefined, b: string | undefined): number | null {
  if (a === undefined || b === undefined || a.length !== b.length || !/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return null
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16)
    while (x) {
      diff += x & 1
      x >>= 1
    }
  }
  return 1 - diff / (a.length * 4)
}

export function findSimilar(library: readonly CorrectionEntry[], query: SimilarityQuery, limit = 5): RetrievedExample[] {
  const out: RetrievedExample[] = []
  for (const entry of library) {
    if (entry.verificationStatus !== 'human-approved') continue
    if (entry.category !== query.category) continue
    if (entry.scope === 'score-specific' && entry.scoreId !== query.scoreId) continue
    const reasons = [`same category: ${entry.category}`]
    let score = 0.4
    const present = CONTEXT_FIELDS.filter((f) => query.context[f] !== undefined)
    if (present.length > 0) {
      const matched = present.filter((f) => entry.context[f] === query.context[f])
      score += 0.3 * (matched.length / present.length)
      if (matched.length > 0) reasons.push(`matching context: ${matched.join(', ')}`)
    }
    const visual = visualSimilarity(query.visualHash, entry.visualHash)
    if (visual !== null) {
      score += 0.3 * visual
      reasons.push(`visual similarity ${visual.toFixed(2)}`)
    }
    const { patch: _patch, ...example } = entry
    void _patch
    out.push({ example, similarity: score, reasons, usage: 'supporting-evidence-only', autoApply: false })
  }
  return out.sort((a, b) => b.similarity - a.similarity).slice(0, limit)
}
