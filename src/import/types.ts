// Raw MusicXML types (task 2.2; design section 7 as amended by D-033).
// All fields are plain JSON-serialisable values: no undefined, no classes, no cycles.

export interface RawLyric {
  syllabic: 'begin' | 'middle' | 'end' | 'single';
  text: string;
  /** Verse number as the file states it (0 or more; 1 when absent) */
  verse: number;
  /** Place among the lyrics that share this verse number (D-103). Absent (never 0) for the first line. */
  line?: number;
  /** The `name` attribute of the lyric, when present (D-103). */
  name?: string;
}

export interface RawPitch {
  step: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  /** Semitone offset: -2 to +2 */
  alter: number;
  /** 0-9 */
  octave: number;
}

/** An extra tone of a chord (D-048): a <note> with <chord/>, kept in file order after the first tone. */
export interface RawChordTone {
  pitch: RawPitch;
  tieStart: boolean;
  tieStop: boolean;
  /**
   * The 1-based staff the file writes this tone on, present only when it differs from the staff of the note that
   * starts the chord (a cross-staff chord). splitVoices replaces it with `writtenStaff`, relative to the voice's staff.
   */
  staff?: number;
  /** The staff the file writes this tone on, set by splitVoices only when it is not the staff of the part the chord ends up in. */
  writtenStaff?: number;
}

/**
 * Fermata marking(s) of a note or rest (D-055). 'upright' is above the staff, 'inverted' below;
 * 'unspecified' is a <fermata> with no type (shown above). Distinct values only, in file order.
 */
export interface RawFermata {
  placements: ('upright' | 'inverted' | 'unspecified')[];
}

/** A <slur> of a note, as written (D-111). Pairing by number is done later, per voice; a slur never changes pitch or duration. */
export interface RawSlur {
  type: 'start' | 'stop' | 'continue';
  /** The slur's number attribute (1 when absent) */
  number: number;
}

/** Articulations read from <notations><articulations> (D-111). Playback-only; never changes a written duration. */
export type RawArticulation = 'staccato' | 'tenuto' | 'accent';

export interface RawNote {
  kind: 'note';
  pitch: RawPitch;
  /** MusicXML <duration> integer. Authoritative timing. */
  duration: number;
  /** <type> text, or null if absent. Written-notation label only. */
  durationType: string | null;
  /** Count of <dot/> elements. Written-notation only. */
  dotCount: number;
  tieStart: boolean;
  tieStop: boolean;
  /** True when the note carries <chord/>. Kept for defence in depth. */
  isChord: boolean;
  /** <voice> text, "1" when absent. */
  voice: string;
  lyrics: RawLyric[];
  /** Further tones of the chord this note starts (D-048), in file order. Absent for a single note. */
  chordTones?: RawChordTone[];
  /** Fermata on the note, or on any tone of its chord (D-055). Annotation only. */
  fermata?: RawFermata;
  /** Slur marks of the note or of any tone of its chord, in file order (D-111). Absent when none. */
  slurs?: RawSlur[];
  /** Staccato, tenuto and accent of the note or of any tone of its chord (D-111). Absent when none. */
  articulations?: RawArticulation[];
  /**
   * The 1-based staff the file writes this note on, set by splitVoices only when it is not the home staff of its voice
   * (the staff with most of its notes; cross-staff notation: a voice that moves between staves). Absent otherwise.
   */
  writtenStaff?: number;
}

export interface RawRest {
  kind: 'rest';
  /** MusicXML <duration> integer. Authoritative timing. */
  duration: number;
  durationType: string | null;
  dotCount: number;
  /** <voice> text, "1" when absent. */
  voice: string;
  /**
   * True for an implied rest (D-044): time a voice of a shared staff does not write (or writes only
   * as a hidden rest) while every other voice that writes anything there writes a visible rest and
   * none sounds a note. The whole staff is silent there, so the voice rests. Absent (never false)
   * on rests written in the file.
   */
  implied?: true;
  /** True when the rest is written `<rest measure="yes"/>` (a whole-measure rest, D-069). Absent (never false) otherwise. */
  measureRest?: true;
  /** As on RawNote: the staff the file writes this rest on, only when it is not the home staff of its voice (see RawNote). */
  writtenStaff?: number;
  /** Fermata on the rest (D-055). Annotation only. */
  fermata?: RawFermata;
}

/**
 * Unresolved time (D-044): time a voice of a shared staff does not write (or writes only as a
 * hidden rest) where the file does not establish what the voice does. The voice may rest, sing
 * in unison with another voice, or follow another notation convention. It is NOT a rest: it is
 * silent in playback only because nothing can be played, and it is always shown as unresolved.
 * durationType and dotCount are ordinary note values that add up to the unwritten span.
 */
export interface RawUnresolved {
  kind: 'unresolved';
  duration: number;
  durationType: string;
  dotCount: number;
  voice: string;
}

export type RawEvent = RawNote | RawRest | RawUnresolved;

export interface RawKey {
  /** Integer -7..+7 (D-033) */
  fifths: number;
  /** 'major' | 'minor' | other raw value | 'unknown' when absent */
  mode: string;
  /** Measure number as a string (D-033) */
  measureNumber: string;
  /** Number of this part's notes and rests that start before this <key>'s cursor position in its measure (D-033, D-042) */
  eventIndex: number;
}

/** A <clef> read from <attributes> (D-070). Never changes durations or events. */
export interface RawClef {
  /** <sign> text verbatim ("G", "F", "C", "percussion", "TAB", "none", or any other value) */
  sign: string;
  /** <line> as a whole number, null when absent or not a whole number */
  line: number | null;
  /** <clef-octave-change> as a whole number, 0 when absent or not a whole number */
  octaveChange: number;
  /** 1-based staff of the part the clef belongs to (the number attribute, 1 when absent) */
  staff: number;
  /** Number of this part's notes and rests that start before this <clef>'s cursor position in its measure */
  eventIndex: number;
}

export interface RawTime {
  /** null when <beats> is absent or not numeric */
  beats: number | null;
  /** null when <beat-type> is absent or not numeric */
  beatType: number | null;
  measureNumber: string;
  /** Number of this part's notes and rests that start before this <time>'s cursor position in its measure (D-033, D-042) */
  eventIndex: number;
  /** True when the <time> is <senza-misura/> (no fixed metre), which is not supported. Absent otherwise. */
  senzaMisura?: true;
  /**
   * Set when <beats> is additive (3+2) or the <time> holds several beats/beat-type pairs and the meter can be read (D5):
   * `beats` and `beatType` are then the whole measure (3+2/8 gives 5 and 8), and `groups` the beat groups in units of
   * 1/beatType. The label is the meter as written.
   */
  additive?: { groups: number[]; label: string };
  /**
   * The meter as written, set when <beats> is additive (3+2) or the <time> holds several beats/beat-type pairs and it
   * cannot be read, for the error message. `reason` says why.
   */
  unsupportedMeter?: { kind: 'additive' | 'mixed'; text: string; reason?: string };
}

/** A <barline> of a measure, recorded verbatim (D-055). Never changes durations or events. */
export interface RawBarline {
  /** Location attribute; 'right' when absent */
  location: 'left' | 'right' | 'middle';
  /** <bar-style> text verbatim, or null when absent */
  style: string | null;
  repeat?: { direction: 'forward' | 'backward'; /** Whole number of <repeat times>, null when absent or invalid */ times: number | null };
  ending?: { number: string; type: 'start' | 'stop' | 'discontinue'; text: string };
  fermata?: RawFermata;
  /** Notes and rests of this part that start before a middle barline (0 for the others) */
  eventIndex: number;
}

/** A navigation marking found in a <direction> (D-055). Not a note and never played. */
export interface RawNavigation {
  kind: 'segno' | 'coda' | 'dalsegno' | 'dacapo' | 'fine' | 'tocoda';
  /** Words verbatim, or the conventional label when the file gives only a <sound> attribute or a symbol */
  text: string;
  /** The segno / coda / dalsegno / tocoda identifier, or null when the file gives none */
  id: string | null;
  /** 'al Fine' / 'al Coda' read from the words of a D.S. or D.C., else absent */
  al?: 'fine' | 'coda';
  /** True for a D.C. whose <sound dacapo="yes"> states that it returns to the start of the score */
  stated?: true;
  /** Number of this part's notes and rests that start before the direction's position in its measure */
  eventIndex: number;
}

/** A tempo given as a number (D-111): `<sound tempo>` or `<metronome>`, converted to quarter notes per minute. */
export interface RawTempo {
  /** Position in the measure in quarter notes from its start (cursor ticks / divisions, plus a sounding `<offset>`) */
  quarters: number;
  /** Quarter notes per minute, a positive number */
  qpm: number;
}

/** A dynamic marking or wedge of a <direction> (D-111), at a position in quarter notes from the start of the measure. */
export type RawDynamic = (
  | { kind: 'level'; mark: string; quarters: number }
  | { kind: 'percent'; value: number; quarters: number }
  | { kind: 'wedge'; wedge: 'crescendo' | 'diminuendo' | 'stop'; number: number; quarters: number }
) & {
  /** The direction's own `<staff>`, when it names one. splitVoices gives the mark to the voices of that staff only; it is not kept afterwards. */
  staff?: number;
};

export interface RawMeasure {
  /** Original number attribute verbatim; "#n" (1-based position) when missing (D-033) */
  number: string;
  /** True for <measure implicit="yes"> */
  implicit: boolean;
  /**
   * True when a <barline> of this measure closes a repeat (<repeat direction="backward">) or an
   * alternate ending (<ending type="stop"> or "discontinue"): the file states that a section ends here (D-045).
   */
  sectionEnd?: boolean;
  /** null if not declared in this measure */
  divisions: number | null;
  keys: RawKey[];
  times: RawTime[];
  /** Clefs of the measure in file order (D-070). Absent when none. After voices are separated, only those of the voice's staff. */
  clefs?: RawClef[];
  events: RawEvent[];
  /** Barlines of the measure in file order (D-055). Absent when none. */
  barlines?: RawBarline[];
  /** Navigation markings of the measure in file order (D-055). Absent when none. */
  directions?: RawNavigation[];
  /** Numeric tempo markings of the measure in file order (D-111). Absent when none. */
  tempos?: RawTempo[];
  /** Dynamics and wedges of the measure in file order (D-111). Absent when none. */
  dynamics?: RawDynamic[];
}

/**
 * Where a part came from when one MusicXML part held two to four voices on one staff (D-042, D-044).
 * Records provenance only; it never names a Soprano, Alto, Tenor or Bass role.
 */
export interface RawVoiceSplit {
  /** id of the MusicXML <part> the voice came from */
  sourceId: string;
  /** 0-based position of that part in the part-list */
  sourceIndex: number;
  /** The MusicXML <voice> value, trimmed ("1" when absent) */
  voice: string;
  /** 1-based position of this voice among its staff's voices (see splitVoices.ts for the order) */
  order: number;
  /** 1-based staff of the MusicXML part this voice is written on (D-049); 1 for a one-staff part */
  staff: number;
  /**
   * Number of staves the source part has (D-049). More than 1 marks a multi-staff (for example
   * keyboard) part: its streams are never matched to a choir role.
   */
  staves: number;
  /**
   * Measures where this voice had no events and takes the other voice's single written whole-measure
   * rest (D-043 item 4). Shown in a notice; nothing else is ever copied between voices.
   */
  restFromOtherVoice: string[];
}

/** The part's <transpose> (D-050). The notes of a transposing part are written pitch; sounding = written + chromatic + 12 * octaveChange. */
export interface RawTranspose {
  /** null when the file gives no <diatonic> */
  diatonic: number | null;
  chromatic: number;
  octaveChange: number;
}

export interface RawPart {
  id: string;
  name: string;
  abbreviation: string;
  /** null for an ordinary part; set when this part is one voice of a shared staff or of one staff of a multi-staff part (D-042, D-049) */
  voiceSplit: RawVoiceSplit | null;
  /** 0-based position of the part's score-part in the part-list, set for an ordinary part even when other parts were left out (D-083). Absent for a split part (its `voiceSplit.sourceIndex` says it). */
  sourceIndex?: number;
  /** Absent for a part that does not transpose (D-050) */
  transpose?: RawTranspose;
  measures: RawMeasure[];
}

export interface RawScore {
  title: string | null;
  parts: RawPart[];
  /**
   * Numbers of the measures that carry a repeat sign or an alternate ending (a <barline> with
   * <repeat> or <ending>), in score order without duplicates. Used only for a notice (D-043 item 3);
   * the play order is built elsewhere (D-062).
   */
  repeatMeasures: string[];
  /** Grace notes left out and cue notes turned into rests (D-046), and the lyrics lost with them; `tuplets` counts notes and rests with a <time-modification> (only the staff view reports them, D-073). Absent means none. */
  skippedNotes?: { graceNotes: number; cueNotes: number; lyrics?: number; fermatas?: number; tuplets?: number };
  /** Names of the parts not read because a choir subset was selected (D-047). Absent means none. */
  omittedParts?: string[];
  /** Names of hidden parts without any note that were left out (D-087). Absent means none. */
  hiddenEmptyParts?: string[];
  /** Counts of markings read but not used (D-111): tempo marks with no usable number, dynamics the importer does not know. Absent when none. */
  ignoredMarks?: { tempos?: number; dynamics?: number };
}
