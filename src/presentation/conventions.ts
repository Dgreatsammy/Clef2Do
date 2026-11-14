// Single record of every sol-fa display convention (Req 5.7). The presentation layer reads
// display choices only from here. Unresolved items carry the neutral fallback in `value`.
// Pure TypeScript: no React or DOM.

export type ConventionStatus = 'decided' | 'proposed' | 'unresolved';

export interface Convention<T extends string> {
  status: ConventionStatus;
  /** Decision or open-question ID in .kiro/steering/decisions.md, e.g. 'D-035' or 'U-002'. */
  ref: string;
  /** The value in force. For status 'unresolved' this is the neutral fallback, not a decision. */
  value: T;
}

export interface SolfaConventions {
  /** Display name of scale degree 5. */
  fifthDegree: Convention<'Sol'>;
  /** Chromatic notes that are not enharmonic with a diatonic degree. */
  chromatic: Convention<'letter-name'>;
  /** Notes in minor-key measures. */
  minor: Convention<'letter-name'>;
  /** Cell that continues a tied note. */
  tieDisplay: Convention<'syllable-with-tied-label'>;
  restDisplay: Convention<'empty-cell'>;
  /** Separator between several events inside one beat cell. */
  subBeatSeparator: Convention<'none'>;
  /** Cell covered by a note that began in an earlier cell (melisma and long notes). */
  melisma: Convention<'held-cell'>;
  continuation: Convention<'held-cell'>;
  verses: Convention<'verse-1-only'>;
  keyChange: Convention<'plain-language-notice'>;
  octave: Convention<'hidden'>;
}

export const DEFAULT_CONVENTIONS: SolfaConventions = {
  fifthDegree: { status: 'decided', ref: 'D-035', value: 'Sol' },
  chromatic: { status: 'unresolved', ref: 'U-002', value: 'letter-name' },
  minor: { status: 'unresolved', ref: 'U-003', value: 'letter-name' },
  tieDisplay: { status: 'unresolved', ref: 'U-005', value: 'syllable-with-tied-label' },
  restDisplay: { status: 'unresolved', ref: 'U-006', value: 'empty-cell' },
  subBeatSeparator: { status: 'unresolved', ref: 'U-008', value: 'none' },
  melisma: { status: 'unresolved', ref: 'U-010', value: 'held-cell' },
  continuation: { status: 'unresolved', ref: 'U-005', value: 'held-cell' },
  verses: { status: 'unresolved', ref: 'U-011', value: 'verse-1-only' },
  keyChange: { status: 'unresolved', ref: 'U-012', value: 'plain-language-notice' },
  octave: { status: 'proposed', ref: 'D-019', value: 'hidden' },
};
