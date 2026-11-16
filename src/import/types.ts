// Raw MusicXML types (task 2.2; design section 7 as amended by D-033).
// All fields are plain JSON-serialisable values: no undefined, no classes, no cycles.

export interface RawLyric {
  syllabic: 'begin' | 'middle' | 'end' | 'single';
  text: string;
  /** 1-based verse number */
  verse: number;
}

export interface RawPitch {
  step: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  /** Semitone offset: -2 to +2 */
  alter: number;
  /** 0-9 */
  octave: number;
}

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
}

export interface RawRest {
  kind: 'rest';
  /** MusicXML <duration> integer. Authoritative timing. */
  duration: number;
  durationType: string | null;
  dotCount: number;
  /** <voice> text, "1" when absent. */
  voice: string;
}

export type RawEvent = RawNote | RawRest;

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

export interface RawTime {
  /** null when <beats> is absent or not numeric */
  beats: number | null;
  /** null when <beat-type> is absent or not numeric */
  beatType: number | null;
  measureNumber: string;
  /** Number of this part's notes and rests that start before this <time>'s cursor position in its measure (D-033, D-042) */
  eventIndex: number;
}

export interface RawMeasure {
  /** Original number attribute verbatim; "#n" (1-based position) when missing (D-033) */
  number: string;
  /** True for <measure implicit="yes"> */
  implicit: boolean;
  /** null if not declared in this measure */
  divisions: number | null;
  keys: RawKey[];
  times: RawTime[];
  events: RawEvent[];
}

/**
 * Where a part came from when one MusicXML part held two voices on one staff (D-042).
 * Records provenance only; it never names a Soprano, Alto, Tenor or Bass role.
 */
export interface RawVoiceSplit {
  /** id of the MusicXML <part> the voice came from */
  sourceId: string;
  /** 0-based position of that part in the part-list */
  sourceIndex: number;
  /** The MusicXML <voice> value, trimmed ("1" when absent) */
  voice: string;
  /** 1 for the first of the two voices, 2 for the second (see splitVoices.ts for the order) */
  order: 1 | 2;
  /**
   * Measures where this voice had no events and takes the other voice's single written whole-measure
   * rest (D-043 item 4). Shown in a notice; nothing else is ever copied between voices.
   */
  restFromOtherVoice: string[];
}

export interface RawPart {
  id: string;
  name: string;
  abbreviation: string;
  /** null for an ordinary part; set when this part is one voice of a shared staff (D-042) */
  voiceSplit: RawVoiceSplit | null;
  measures: RawMeasure[];
}

export interface RawScore {
  title: string | null;
  parts: RawPart[];
  /**
   * Numbers of the measures that carry a repeat sign or an alternate ending (a <barline> with
   * <repeat> or <ending>), in score order without duplicates. Used only for a notice (D-043 item 3);
   * repeats are never expanded (D-036).
   */
  repeatMeasures: string[];
}
