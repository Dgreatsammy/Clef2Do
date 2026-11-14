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
  /** Number of notes and rests before this <key> in its measure (D-033) */
  eventIndex: number;
}

export interface RawTime {
  /** null when <beats> is absent or not numeric */
  beats: number | null;
  /** null when <beat-type> is absent or not numeric */
  beatType: number | null;
  measureNumber: string;
  /** Number of notes and rests before this <time> in its measure (D-033) */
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

export interface RawPart {
  id: string;
  name: string;
  abbreviation: string;
  measures: RawMeasure[];
}

export interface RawScore {
  title: string | null;
  parts: RawPart[];
}
