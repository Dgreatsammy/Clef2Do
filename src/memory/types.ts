// Correction Memory: shared types (docs/architecture/CORRECTION-MEMORY.md). Provider-independent and local-first.
// Nothing here reads, parses or changes a score: it only describes suggestions, reviews and stored examples.

/** Bump when the stored record shapes change. Stored in every correction entry and cache key. */
export const MEMORY_SCHEMA_VERSION = 1

export type PatchValue = string | number | boolean | null

export type IssueCategory =
  | 'pitch'
  | 'accidental'
  | 'duration'
  | 'rest'
  | 'tie'
  | 'lyric'
  | 'voice'
  | 'key-signature'
  | 'time-signature'
  | 'clef'
  | 'other'

/** Notation context relevant to an issue. Every field is optional free text such as "treble" or "2/4". */
export interface NotationContext {
  clef?: string
  keySignature?: string
  timeSignature?: string
  partRole?: string
  /** Engraving style or hymn book family, never a private title. */
  engravingStyle?: string
}

/** A typed, narrowly scoped change to one field of one element, with the value it expects to replace. */
export interface ScorePatch {
  id: string
  scoreId: string
  /** Stable element id, e.g. `P1/3/1/1/2` (part / measure / staff / voice / ordinal). Never a position. */
  elementId: string
  field: string
  /** The value the element must still have for this patch to apply. */
  from: PatchValue
  to: PatchValue
}

export interface SuggestionAuthor {
  kind: 'ai' | 'rule' | 'human'
  provider?: string
  model?: string
  modelVersion?: string
}

/** An unverified suggestion. Anything that comes from an analyser starts here and nowhere else. */
export interface Suggestion {
  id: string
  scoreId: string
  category: IssueCategory
  context: NotationContext
  /** SHA-256 of the crop bytes. */
  imageFingerprint: string
  /** Optional perceptual hash (hex) supplied by the caller, for visual similarity. */
  visualHash?: string
  /** Safe local reference to the crop (e.g. a key in the app's own storage), never a remote URL. */
  cropRef?: string
  /** What the engine read originally. */
  originalReading: string
  proposedReading: string
  patch: ScorePatch
  explanation: string
  evidence: string
  author: SuggestionAuthor
  createdAt: number
}

export type ReviewDecision =
  | { kind: 'accept' }
  | { kind: 'reject'; reason?: string }
  | { kind: 'edit'; approvedValue: PatchValue; approvedReading: string }

export type VerificationMethod = 'human-visual-check' | 'human-against-printed-score' | 'human-with-second-reviewer'

export interface Reviewer {
  /** Free text the reviewer chose to give, or a role such as "choir director". Optional. */
  name?: string
  role?: string
}

export interface ApprovedReview {
  status: 'approved'
  suggestion: Suggestion
  /** The patch as approved: equal to the suggestion's patch for Accept, with `to` replaced for Edit. */
  approvedPatch: ScorePatch
  approvedReading: string
  edited: boolean
  method: VerificationMethod
  reviewer?: Reviewer
  reviewedAt: number
}

export interface RejectedReview {
  status: 'rejected'
  suggestion: Suggestion
  reason?: string
  method: VerificationMethod
  reviewer?: Reviewer
  reviewedAt: number
}

export type Review = ApprovedReview | RejectedReview

export type CorrectionScope = 'score-specific' | 'reusable-principle'

/** One entry of the verified correction library. Only human-approved reviews become one. */
export interface CorrectionEntry {
  id: string
  scoreId: string
  imageFingerprint: string
  visualHash?: string
  cropRef?: string
  context: NotationContext
  category: IssueCategory
  originalInterpretation: string
  proposedInterpretation: string
  humanApprovedInterpretation: string
  patch: ScorePatch
  explanation: string
  visualEvidence: string
  verificationStatus: 'human-approved'
  verificationMethod: VerificationMethod
  reviewer?: Reviewer
  createdAt: number
  schemaVersion: number
  appVersion: string
  scope: CorrectionScope
  /** Who made the original suggestion, so provider-specific error rates can be studied later. */
  suggestedBy: SuggestionAuthor
  edited: boolean
}

/** A rejected suggestion, kept so it is not made again. Stored apart from the verified library. */
export interface RejectionEntry {
  id: string
  scoreId: string
  imageFingerprint: string
  category: IssueCategory
  context: NotationContext
  originalInterpretation: string
  proposedInterpretation: string
  reason?: string
  verificationMethod: VerificationMethod
  reviewer?: Reviewer
  createdAt: number
  schemaVersion: number
  suggestedBy: SuggestionAuthor
}
