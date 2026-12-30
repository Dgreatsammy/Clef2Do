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
  /** The file's own <mode> text when it is neither major nor minor (such as "dorian"); kept for display only (D-060). */
  modeName?: string;
}

export interface TimeSignature {
  /**
   * Numerator: positive integer 1-32. For an additive or composite meter (see `additive`) it is the whole measure
   * in units of 1/beatType (3+2/8 gives 5), so `beats / beatType` is always the length of the measure.
   */
  beats: number;
  /** Denominator: one of 1, 2, 4, 8, 16, 32. For a composite meter with several denominators, the shortest note value of them. */
  beatType: number;
  /** Set for an additive or composite meter only (D5). */
  additive?: AdditiveMeter;
}

/**
 * How an additive meter (3+2/8, 3+3+2/8) or a composite one (3/4 + 2/8) divides its measure into beats (D5).
 * Present on a TimeSignature only for such a meter; its absence means the ordinary grouping of the time signature.
 */
export interface AdditiveMeter {
  /** Length of each beat group in units of 1/beatType; they add up to `beats`. 3+2/8 gives [3, 2]; 3/4 + 2/8 gives [2, 2, 2, 1, 1]. */
  groups: number[];
  /** The meter as the file writes it, for display and messages: "3+2/8", "3/4 + 2/8". */
  label: string;
}

export interface LyricSyllable {
  /** Syllable text (hyphen appended by the lyric extractor for begin/middle) */
  text: string;
  syllabic: 'begin' | 'middle' | 'end' | 'single';
  /** Verse number as the file states it (0 or more; 1 when absent) */
  verse: number;
  /** Place among the lyrics that share this verse number (D-103). Absent (never 0) for the first line. */
  line?: number;
  /** The `name` attribute of the lyric, when present (D-103). */
  name?: string;
}

/** A slur mark of a note as the file writes it (D-111). Spans are made by pairing starts and stops of one voice (music/slurs.ts). Never a tie. */
export interface SlurMark {
  type: 'start' | 'stop' | 'continue';
  number: number;
}

/** Playback-only articulations (D-111). They never change a written duration or the sol-fa. */
export type Articulation = 'staccato' | 'tenuto' | 'accent';

export type DurationType = 'whole' | 'half' | 'quarter' | 'eighth' | '16th' | '32nd';

/** One further tone of a chord (D-048). Each tone has its own tie flags. */
export interface ChordTone {
  pitch: Pitch;
  tieStart: boolean;
  tieStop: boolean;
  /** Staff the file writes this tone on, present only when it is not the home staff of its voice (a cross-staff chord). */
  writtenStaff?: number;
}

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
  /**
   * Further tones of a chord on this voice (D-048), in file order after `pitch`. They share the
   * duration and lyrics of the event, never become separate parts, and are absent for a single note.
   */
  chordTones?: ChordTone[];
  /** Fermata (D-055). Absent when none. */
  fermata?: Fermata;
  /** Slur marks of the note (or of any tone of its chord), in file order (D-111). Absent when none. */
  slurs?: SlurMark[];
  /** Staccato, tenuto and accent (D-111). Absent when none. */
  articulations?: Articulation[];
  /**
   * Cross-staff notation (D4): the 1-based staff the file writes this note on, present only when it differs from the
   * home staff of the voice this note belongs to. The home staff is the staff with most of the voice's notes (the lower
   * number on a tie), so it can be staff 2: then a note written on staff 1 carries `writtenStaff: 1`. For a part split
   * from a multi-staff part it is `split.staff`; a single-voice part has no `split`, and its home staff is not recorded
   * anywhere else. A voice that moves between the two staves of a keyboard part stays one voice in one part; pitch,
   * duration, tie and lyric are unchanged and this field records where the file draws the note. Absent otherwise.
   */
  writtenStaff?: number;
}

/**
 * durationTicks is the MusicXML <duration> integer and the authoritative timing.
 * durationType and dotCount are written-notation attributes only.
 */
/** Fermata marking(s) on a note or rest (D-055): annotation only, never changes the duration. */
export interface Fermata {
  placements: ('upright' | 'inverted' | 'unspecified')[];
}

export interface RestEvent {
  kind: 'rest';
  durationTicks: number;
  durationType: DurationType;
  dotCount: 0 | 1 | 2;
  /**
   * True for an implied rest (D-044): the voice writes nothing here, but every other voice on its
   * staff that writes anything writes a rest, so the staff is silent. Shown and played as a rest,
   * and listed in a notice. Absent (never false) on rests written in the file.
   */
  implied?: true;
  /**
   * True for a whole-measure rest (`<rest measure="yes"/>`, no note type) whose length is not one note
   * value, such as a bar of 9/8 (D-069). Its length was checked against its measure; durationType and
   * dotCount are then only a nominal 'whole' and carry no length. Absent (never false) otherwise.
   */
  wholeMeasure?: true;
  /** Fermata (D-055). Absent when none. */
  fermata?: Fermata;
  /** As on NoteEvent: the staff the file writes this rest on, only when it is not the home staff of its voice (see NoteEvent). */
  writtenStaff?: number;
}

/**
 * Unresolved time (D-044): a voice of a shared staff writes nothing here (or only a hidden rest),
 * and the file does not establish whether it rests, sings with another voice, or something else.
 * Never a rest. Nothing is played for it, it is shown as unresolved, and the voice's playback is
 * reported as incomplete. durationType and dotCount are the ordinary note values of the span.
 */
export interface UnresolvedEvent {
  kind: 'unresolved';
  durationTicks: number;
  durationType: DurationType;
  dotCount: 0 | 1 | 2;
}

export type ScoreEvent = NoteEvent | RestEvent | UnresolvedEvent;

/**
 * One beat position within a measure. An event is stored once, in the cell where it starts.
 * `events` is empty only for continuation cells (covered by an event that started in an
 * earlier cell) and for unoccupied trailing cells of an implicit (short) measure.
 */
export interface BeatCell {
  /** Zero-based beat index within the measure */
  beatIndex: number;
  events: ScoreEvent[];
  isContinuation: boolean;
  /** Index of the cell where the covering event started; null unless isContinuation */
  originBeatIndex: number | null;
  /** True when a NoteEvent in this cell has tieStop: true (display deferred to U-005) */
  isTieContinuation: boolean;
  /** True when this cell contains only rest events (display deferred to U-006); unresolved time is not a rest */
  isRest: boolean;
}

/** A barline of a measure as the file writes it (D-055). */
export interface Barline {
  location: 'left' | 'right' | 'middle';
  style: string | null;
  repeat?: { direction: 'forward' | 'backward'; times: number | null };
  ending?: { number: string; type: 'start' | 'stop' | 'discontinue'; text: string };
  fermata?: Fermata;
  eventIndex: number;
}

/** A navigation marking (D-055): segno, coda, D.S., D.C., Fine, To Coda. */
export interface NavigationMark {
  kind: 'segno' | 'coda' | 'dalsegno' | 'dacapo' | 'fine' | 'tocoda';
  text: string;
  id: string | null;
  al?: 'fine' | 'coda';
  stated?: true;
  eventIndex: number;
}

/** A clef (D-070). Absent from a measure when the file gives none. */
export interface Clef {
  /** <sign> verbatim: "G", "F", "C", "percussion", "TAB", "none" or another value, which is kept but not drawn */
  sign: string;
  /** Staff line the clef sits on; for G, F and C a missing line takes the usual one (2, 4, 3). Null for other signs without one */
  line: number | null;
  /** Octave shift of the written pitch, for example -1 for a tenor treble clef; 0 when none */
  octaveChange: number;
}

/** A clef that takes effect partway through a measure (D-070). */
export interface ClefChange {
  clef: Clef;
  /** Number of this part's notes and rests that start before the clef; at least 1 */
  eventIndex: number;
}

/** A tempo the file gives as a number (D-111), at a position in the measure. */
export interface TempoMark {
  /** Quarter notes from the start of the measure */
  quarters: number;
  /** Quarter notes per minute */
  qpm: number;
}

/** A dynamic marking or wedge written in the measure (D-111), at a position in quarter notes from its start. */
export type DynamicMark =
  | { kind: 'level'; mark: string; quarters: number }
  | { kind: 'percent'; value: number; quarters: number }
  | { kind: 'wedge'; wedge: 'crescendo' | 'diminuendo' | 'stop'; number: number; quarters: number };

export interface Measure {
  /** Measure number as declared in MusicXML, verbatim (D-033) */
  number: string;
  /** True for <measure implicit="yes"> */
  isImplicit: boolean;
  /**
   * True when the file does not mark this first measure as a pickup but the importer read it as one,
   * because the part's final measure completes it to exactly one bar (D-045, amended). `isImplicit` is
   * then also true. Absent (never false) otherwise.
   */
  inferredPickup?: true;
  /**
   * Why `inferredPickup` was set: 'completes' (the final measure completes it to one bar) or
   * 'full-final-bar' (every part starts with the same short measure and the final measure is a complete
   * bar; D-045 amendment 3) or 'completes-meter-change' (the final measure completes it to one bar of a
   * different final time signature; amendment 6). Present exactly when `inferredPickup` is.
   */
  inferredPickupBasis?: 'completes' | 'full-final-bar' | 'completes-meter-change';
  /** Divisions per quarter note in force for THIS part at this measure; never shared between parts */
  divisionsPerQuarter: number;
  activeKey: KeySignature;
  /**
   * False when this part has not stated a key signature by this measure, so `activeKey` is only the
   * C-major default and not information from the file (D-079). Absent (never true) once a key is stated.
   */
  keyStated?: false;
  /**
   * True when `activeKey` was copied from the score-level key because this part states none (D-083).
   * Present only together with `keyStated: false`.
   */
  keyInherited?: true;
  /** False when this part has not stated a time signature by this measure, so `timeSignature` is only the 4/4 default (D-083). Absent once stated. */
  timeStated?: false;
  /** Clef in force at the start of the measure, on the staff this part is written on (D-070). Absent when the file gives none yet. */
  clef?: Clef;
  /** Clefs that change partway through the measure (D-070). Absent when none. */
  clefChanges?: ClefChange[];
  timeSignature: TimeSignature;
  /**
   * Set when the notes of this measure do not add up to the length its time signature gives and the file was
   * read as written (D-090): every note keeps its written length, nothing is added, removed or moved.
   * `writtenTicks` is the real length in ticks of `divisionsPerQuarter`; `expectedTicks` is what the time
   * signature gives (it can be fractional). The beat cells cover the written length, so a longer bar has more
   * cells and a shorter one fewer than the time signature's beat count. Absent (never false) otherwise.
   */
  irregular?: { writtenTicks: number; expectedTicks: number };
  /**
   * True when the file writes `<senza-misura/>` (no fixed metre) for this part here (D-090). `timeSignature`
   * is then only the beat grid borrowed from the score (the time signature of a part that states one, else 4/4),
   * the measure has no expected length, and no time signature is drawn for it. Absent (never false) otherwise.
   */
  senzaMisura?: true;
  beatCells: BeatCell[];
  /** Barlines as written (D-055). Absent when the measure has none. */
  barlines?: Barline[];
  /** Navigation markings in this measure (D-055). Absent when none. */
  navigation?: NavigationMark[];
  /** Numeric tempo markings written in this part's measure (D-111). Absent when none. */
  tempos?: TempoMark[];
  /** Dynamics and wedges written in this part's measure (D-111). Absent when none. */
  dynamics?: DynamicMark[];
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
  /** 1-based position among the staff's voices */
  order: number;
  /** 1-based staff of the source part this voice is written on (D-049) */
  staff: number;
  /** Number of staves of the source part; more than 1 for a multi-staff (for example keyboard) part (D-049) */
  staves: number;
  /** Measures where this voice shows the other voice's single written whole-measure rest (D-043 item 4) */
  restFromOtherVoice: string[];
}

export interface Part {
  id: string;
  name: string;
  /** null when voice could not be identified; always null for a split part (D-042) */
  voice: SatbVoice | null;
  /** null for an ordinary part; set when this part is one of the voices of a shared staff (D-042, D-044) */
  split: VoiceSplit | null;
  /** 0-based position in the file's part-list of an ordinary part, so its label stays right when other parts were left out (D-083). Absent for a split part and for scores built by hand. */
  sourceIndex?: number;
  /**
   * The part's transposition (D-050). Pitches stay as written; the sounding pitch is the written
   * pitch plus `chromatic + 12 * octaveChange` semitones (see soundingOffset). Absent when none.
   */
  transpose?: PartTranspose;
  measures: Measure[];
}

export interface PartTranspose {
  /** null when the file gives no diatonic step count */
  diatonic: number | null;
  chromatic: number;
  octaveChange: number;
}

/** Semitones from written to sounding pitch for a part; 0 when it does not transpose. */
export function soundingOffset(part: Part): number {
  return part.transpose === undefined ? 0 : part.transpose.chromatic + 12 * part.transpose.octaveChange;
}

/** Top-level model. There is no score-wide divisions field (Req 7.12). */
export interface Score {
  title: string | null;
  parts: Part[];
  /** Measures with repeat signs or alternate endings (D-043 item 3); playback follows them through `src/audio/playOrder.ts` (D-062). */
  repeatMeasures: string[];
  /** Grace notes left out and cue notes shown as rests (D-046); both zero when none. */
  skippedNotes?: { graceNotes: number; cueNotes: number; lyrics?: number; fermatas?: number; tuplets?: number };
  /** Names of the parts of the file that were not imported because the SATB parts were selected (D-047). */
  omittedParts?: string[];
  /** Names of hidden parts without any note that were not imported (D-087). */
  hiddenEmptyParts?: string[];
  /** Markings read but not used (D-111): tempos with no usable number, dynamics not understood, slur marks with no partner. Absent when none. */
  ignoredMarks?: { tempos?: number; dynamics?: number; slurs?: number };
}
