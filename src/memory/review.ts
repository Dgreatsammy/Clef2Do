// Correction approval lifecycle: AI suggestion -> human review -> accept / reject / edit -> verified library.
// `reviewSuggestion` is the only producer of an ApprovedReview, and the library only accepts those.
import type { ApprovedReview, PatchValue, Review, Reviewer, Suggestion, VerificationMethod, ReviewDecision } from './types.ts'

const approvedReviews = new WeakSet<object>()

/** True only for objects created by `reviewSuggestion` in this session. Cloned or hand-built objects fail. */
export function isGenuineApproval(review: unknown): review is ApprovedReview {
  return typeof review === 'object' && review !== null && approvedReviews.has(review)
}

export interface ReviewOptions {
  method: VerificationMethod
  reviewer?: Reviewer
  now?: number
}

function validPatchValue(v: unknown): v is PatchValue {
  return v === null || ['string', 'number', 'boolean'].includes(typeof v)
}

/** A human decision on a suggestion. The suggestion itself is never mutated. */
export function reviewSuggestion(suggestion: Suggestion, decision: ReviewDecision, options: ReviewOptions): Review {
  const reviewedAt = options.now ?? Date.now()
  const base = { suggestion, method: options.method, reviewer: options.reviewer, reviewedAt }
  if (decision.kind === 'reject') return { status: 'rejected', reason: decision.reason, ...base }
  if (decision.kind === 'accept') {
    const approved: ApprovedReview = {
      status: 'approved',
      ...base,
      approvedPatch: { ...suggestion.patch },
      approvedReading: suggestion.proposedReading,
      edited: false,
    }
    approvedReviews.add(approved)
    return approved
  }
  if (!validPatchValue(decision.approvedValue) || decision.approvedReading.trim() === '') {
    throw new Error('An edit needs an approved value and reading')
  }
  const approved: ApprovedReview = {
    status: 'approved',
    ...base,
    approvedPatch: { ...suggestion.patch, to: decision.approvedValue },
    approvedReading: decision.approvedReading,
    edited: true,
  }
  approvedReviews.add(approved)
  return approved
}
