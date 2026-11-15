// Score domain model (task 2.3; design "Domain Types", Measure.number is a string per D-033).
// No React, DOM or browser API imports (Req 7.2).

/** String-literal union plus same-named const object (D-028); not an enum (erasableSyntaxOnly). */
export const SatbVoice = {
  Soprano: 'Soprano',
  Alto: 'Alto',
  Tenor: 'Tenor',
  Bass: 'Bass',
} as const;
export type SatbVoice = (typeof SatbVoice)[keyof typeof SatbVoice];

export interface Pitch {
  step: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  /** Semitone offset: -2 (double-flat) to +2 (double-sharp) */
  alter: number;
  /** Scientific octave number (0-9; middle C = C4) */
  octave: number;
}

export interface KeySignature {
  /** Sharps (positive) or flats (negative); -7 to +7 */
  fifths: number;
  mode: 'major' | 'minor' | 'unknown';
}

export interface TimeSignature {
  /** Numerator: positive integer 1-32 */
  beats: number;
  /** Denominator: one of 1, 2, 4, 8, 16, 32 */
  beatType: number;
}

export interface LyricSyllable {
  /** Syllable text (hyphen appended by the lyric extractor for begin/middle) */
  text: string;
  syllabic: 'begin' | 'middle' | 'end' | 'single';
  /** 1-based verse number */
  verse: number;
}

export type DurationType = 'whole' | 'half' | 'quarter' | 'eighth' | '16th' | '32nd';

/**
 * durationTicks is the MusicXML <duration> integer (> 0) and is the AUTHORITATIVE timing
 * of the event, including rests and tuplets (Req 7.14, 8.13). durationType and dotCount
 * are written-notation attributes only and never drive timing.
 */
export interface NoteEvent {
  kind: 'note';
  pitch: Pitch;
  durationTicks: number;
  durationType: DurationType;
  dotCount: 0 | 1 | 2;
  tieStart: boolean;
  tieStop: boolean;
  /** Empty array when no lyric is attached */
  lyrics: LyricSyllable[];
}

/**
 * durationTicks is the MusicXML <duration> integer and the authoritative timing.
 * durationType and dotCount are written-notation attributes only.
 */
export interface RestEvent {
  kind: 'rest';
  durationTicks: number;
  durationType: DurationType;
  dotCount: 0 | 1 | 2;
}

/**
 * One beat position within a measure. An event is stored once, in the cell where it starts.
 * `events` is empty only for continuation cells (covered by an event that started in an
 * earlier cell) and for unoccupied trailing cells of an implicit (short) measure.
 */
export interface BeatCell {
  /** Zero-based beat index within the measure */
  beatIndex: number;
  events: (NoteEvent | RestEvent)[];
  isContinuation: boolean;
  /** Index of the cell where the covering event started; null unless isContinuation */
  originBeatIndex: number | null;
  /** True when a NoteEvent in this cell has tieStop: true (display deferred to U-005) */
  isTieContinuation: boolean;
  /** True when this cell contains only rest events (display deferred to U-006) */
  isRest: boolean;
}

export interface Measure {
  /** Measure number as declared in MusicXML, verbatim (D-033) */
  number: string;
  /** True for <measure implicit="yes"> */
  isImplicit: boolean;
  /** Divisions per quarter note in force for THIS part at this measure; never shared between parts */
  divisionsPerQuarter: number;
  activeKey: KeySignature;
  timeSignature: TimeSignature;
  beatCells: BeatCell[];
}

export interface MeasureWarning {
  kind: 'duration_mismatch';
  actualTicks: number;
  /**
   * Expected measure length in ticks. May be fractional when E = beats * divisions * 4 / beatType
   * is not an integer (e.g. 6/8 with divisions 1 gives 3). It is reported only and never used in
   * comparisons; the mismatch test uses exact integer cross-multiplication.
   */
  expectedTicks: number;
}

/** Provenance of a part split from a shared staff (D-042). Never an SATB role. */
export interface VoiceSplit {
  sourceId: string;
  sourceIndex: number;
  voice: string;
  order: 1 | 2;
  /** Measures where this voice shows the other voice's single written whole-measure rest (D-043 item 4) */
  restFromOtherVoice: string[];
}

export interface Part {
  id: string;
  name: string;
  /** null when voice could not be identified; always null for a split part (D-042) */
  voice: SatbVoice | null;
  /** null for an ordinary part; set when this part is one of two voices from one staff (D-042) */
  split: VoiceSplit | null;
  measures: Measure[];
}

/** Top-level model. There is no score-wide divisions field (Req 7.12). */
export interface Score {
  title: string | null;
  parts: Part[];
  /** Measures with repeat signs or alternate endings (D-043 item 3); playback never expands them (D-036). */
  repeatMeasures: string[];
}
