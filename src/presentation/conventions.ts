// Single record of every sol-fa display convention (Req 5.7). The presentation layer reads
// display choices only from here. Unresolved items carry the neutral fallback in `value`.
// Pure TypeScript: no React or DOM.
//
// Who reads each entry (every reader uses an exhaustive switch on `value`, so adding a new
// value here is a type error until that reader handles it):
//   fifthDegree      formatNote.ts       syllable text for degree 5 (must agree with the engine)
//   chromatic        formatNote.ts       text of a non-enharmonic chromatic note
//   minor            formatNote.ts       text of a note in a minor-key measure
//   tieDisplay       scoreViewModel.ts   ViewItem.tied (tie-end note shows a tied label)
//   restDisplay      scoreViewModel.ts   ViewCell.kind for rest cells
//   subBeatSeparator scoreViewModel.ts   ViewCell.separator between events in one cell
//   melisma          scoreViewModel.ts   ViewCell.kind for a cell held under a lyric syllable
//   continuation     scoreViewModel.ts   ViewCell.kind for a cell held by a long note
//   verses           scoreViewModel.ts   which verses are shown, and the "more verses" notice
//   keyChange        scoreViewModel.ts   key-change notices
//   octave           formatNote.ts, scoreViewModel.ts   register marks after each syllable or letter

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
  /** Register marks written after the syllable or letter: d' one octave up, d, one octave down (D-058). */
  octave: Convention<'curwen-marks'>;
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
  octave: { status: 'decided', ref: 'D-058', value: 'curwen-marks' },
};
