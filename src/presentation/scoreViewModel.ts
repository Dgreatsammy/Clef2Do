// Builds the plain, serialisable display structure for a Score (Req 3, Req 4).
// Pure TypeScript: no React or DOM. Components render this and contain no musical logic (D-004).
import { MAX_PLAY_ORDER, MAX_REPEAT_TIMES, playOrderOf } from '../audio/playOrder.ts';
import type { PlayOrderIssueKind } from '../audio/playOrder.ts';
import { continuesTie } from '../music/ties.ts';
import type { Barline, Fermata, KeySignature, Measure, NavigationMark, NoteEvent, Part, PartTranspose, Score, ScoreEvent } from '../music/types.ts';
import type { SolfaEvent, SolfaScore } from '../music/solfa/convert.ts';
import { extractLyrics } from '../music/lyrics.ts';
import { sourceVoiceLabel } from '../music/satb/sourceVoiceLabel.ts';
import type { SolfaConventions } from './conventions.ts';
import { compactSolfaForPitch } from '../music/solfa/convert.ts';
import { DIATONIC_SHORT_SYLLABLES, DIATONIC_SYLLABLES, COMPACT_SYLLABLE_MEANING } from '../music/solfa/syllables.ts';
import { formatNote, letterName, marksFor, spokenLetterName } from './formatNote.ts';
import { partReferenceMedians, registerSpoken } from '../music/solfa/register.ts';
import { NOT_YET_SUPPORTED_TEXT, reduceFraction } from './compactNotation.ts';
import { expectedLengthText, writtenLengthText } from '../music/rhythm/irregular.ts';
import type { Pitch } from '../music/types.ts';

export interface ViewItem {
  /** 'unresolved': time the file does not establish for this voice (D-044); never a rest. */
  kind: 'note' | 'rest' | 'unresolved';
  /** Syllable or letter name; empty for a rest or unresolved item. */
  text: string;
  /** Compact (Tonic Sol-fa) form of `text`, tones of a chord joined like `text`; empty for a rest or unresolved item. */
  compact: string;
  /** Verse-1 lyric with hyphenation, or '' when none. */
  lyric: string;
  tied: boolean;
  /**
   * True when the NEXT sounding event of the part continues a tie from this note (music/ties.ts, the rule playback
   * uses), also across a barline; for a chord, when any tone is continued. Read by the compact style only.
   */
  tieNext: boolean;
  /** True when `text` is a letter name rather than a sol-fa syllable. */
  letter: boolean;
  /** Why a letter name is shown; null for syllables and rests. */
  letterReason: 'minor' | 'microtonal' | 'chromatic' | null;
  /** Chords only (D-048): the letter reason of each tone that is shown as a letter name. */
  letterReasons?: ('minor' | 'microtonal' | 'chromatic')[];
  /**
   * Octaves from the reference register of each tone (D-058): one entry for a note, one per tone for a chord,
   * none for a rest or unresolved time. 0 = unmarked. `text`, `compact` and the labels already carry the marks.
   */
  registers: number[];
  /** Screen-reader text for the note. Rendered visually hidden by BeatCell. */
  ariaLabel: string;
  title?: string;
  /**
   * Length of the event in crotchets (quarter notes) as a reduced fraction: durationTicks / divisionsPerQuarter.
   * {0, 1} for unresolved time. Read by the compact style only.
   */
  crotchets: { num: number; den: number };
  /** Compact style only: true when `compact` shows a letter name (microtonal, or no approved syllable), so it is not a valid chromatic syllable. */
  compactLetter: boolean;
  /** Compact style only: set when some tone has no approved sol-fa syllable (D-054). Never set for a rest or unresolved time. */
  compactStatus?: 'not-yet-supported';
  /** Compact style, chords only: how each tone (first tone, then the further tones) is shown. */
  compactTones?: ('syllable' | 'microtonal' | 'not-yet-supported')[];
  /** Compact style: screen-reader text, with the compact syllable and the tie wording ("tied to the next note"). */
  compactAriaLabel: string;
  /** Compact style: tooltip for the token (the exact status text for an unsupported pitch). */
  compactTitle?: string;
  /**
   * Fermata on this note or rest (D-055): 'above' for upright or unspecified, 'below' for inverted. An annotation
   * only; the duration is never changed. Drawn by the compact style only. When the file gives both an upright and an
   * inverted fermata, this is the first and `fermataAlso` the other.
   */
  fermata?: 'above' | 'below';
  fermataAlso?: 'above' | 'below';
  /** The file's own word for the placement: 'unspecified' when the <fermata> has no type. */
  fermataSource?: 'upright' | 'inverted' | 'unspecified';
}

export interface ViewCell {
  beatIndex: number;
  /** 'unresolved': the whole cell is unresolved time (D-044). Mixed cells are 'notes' and show each item. */
  kind: 'notes' | 'held' | 'rest' | 'empty' | 'unresolved' | 'gap';
  items: ViewItem[];
  /**
   * True on the last cell of a part whose bar is shorter than another part's here (D-090): what follows this
   * cell, inside the beat or in the next cells, is a marked gap. Nothing was added. Absent (never false) otherwise.
   */
  gapAfter?: true;
  /** Text shown between several items in one cell (conventions.subBeatSeparator); '' for none. */
  separator: string;
}

export interface ViewRow {
  partId: string;
  /** Voice abbreviation (S, A, T, B) or the part name when the voice is unknown. */
  label: string;
  /** Voice name or part name. */
  fullName: string;
  voice: 'S' | 'A' | 'T' | 'B' | null;
  /**
   * Set when this row is one of several voices written on ONE staff of the source (D-060). The row is a line for
   * that voice, not a separate staff: `position` is 1 for the first voice, so only later rows continue the staff.
   */
  sharedStaff?: { name: string; voices: number; position: number };
  cells: ViewCell[];
}

/** One barline of a measure edge, classified (D-055). Never changes the measure boundary. */
export interface ViewBar {
  kind: 'single' | 'double' | 'final' | 'repeat-start' | 'repeat-end' | 'repeat-end-final' | 'other';
  /** The file's <bar-style> verbatim, or null when it gives none. */
  style: string | null;
  repeat?: { direction: 'forward' | 'backward'; times: number | null };
  ending?: { number: string; type: 'start' | 'stop' | 'discontinue'; text: string };
  fermata?: 'above' | 'below';
}

export type NavDestination =
  | { status: 'resolved'; measure: string }
  | { status: 'start-of-score' }
  | { status: 'not-identified' };

/** A segno, coda, D.S., D.C., Fine or To Coda marking (D-055). Not a note and never a sol-fa syllable. */
export interface ViewNavMark {
  kind: 'segno' | 'coda' | 'dalsegno' | 'dacapo' | 'fine' | 'tocoda';
  /** Words verbatim, or the conventional label ("Segno", "Coda", "D.S.") when the file gives a symbol or an attribute only. */
  text: string;
  id: string | null;
  position: 'start' | 'middle' | 'end';
  /** Where a D.S., D.C. or To Coda goes. Absent for a segno, coda or Fine, which are destinations. */
  destination?: NavDestination;
  /** For "al Fine" / "al Coda": the second destination of the instruction. */
  al?: { kind: 'fine' | 'coda'; destination: NavDestination };
}

export interface ViewMeasure {
  number: string;
  ariaLabel: string;
  rows: ViewRow[];
  /**
   * Set when at least one part's bar does not add up to its time signature and was read as written (D-090).
   * `text` is the short label drawn with the measure and `title` the full sentence.
   */
  length?: { text: string; title: string };
  /** Barlines of the measure edges as the file writes them (D-055). Absent when the measure has no <barline>. */
  bars?: { left?: ViewBar; right?: ViewBar; middle?: ViewBar[] };
  /** Navigation markings of the measure, de-duplicated across parts (D-055). Absent when none. */
  marks?: ViewNavMark[];
  /** The alternate ending (volta) this measure belongs to (D-055). Absent outside an ending. */
  endingSpan?: { label: string; position: 'start' | 'middle' | 'end' | 'only' };
  /** True when any row of the measure has a fermata above (below) one of its tokens, so every row reserves the strip. */
  fermataAbove?: true;
  fermataBelow?: true;
}

export interface ViewPart {
  id: string;
  name: string;
  abbreviation: string;
  /**
   * Name on the playback controls (Solo, My part). Soprano, Alto, Tenor or Bass exactly when the row
   * label is S, A, T or B (so the two cannot disagree); otherwise the same as `name`.
   */
  controlName: string;
  /** True when the part has unresolved time (D-044), so its playback is not the complete part. */
  playbackIncomplete: boolean;
}

export interface ViewNotice {
  /** 'warning' is shown by default; 'info' sits under "Read more" in the summary (D-061). */
  level: 'warning' | 'info';
  kind: 'modeAssumed' | 'partKeyMissing' | 'minor' | 'keyChange' | 'chromatic' | 'microtonal' | 'verses' | 'sharedStaff' | 'sharedStaffRest' | 'repeats' | 'impliedVoiceRest' | 'unresolvedVoiceTime' | 'skippedNotes' | 'partsSelected' | 'hiddenEmptyPart' | 'inferredPickup' | 'fermatas' | 'navigation' | 'irregularBars' | 'noFixedMetre' | 'meterChange';
  text: string;
}

export interface ScoreView {
  summary: {
    title: string;
    measureCount: number;
    /** e.g. "4/4"; null when the score has no measures. */
    timeSignature: string | null;
    /** False when no part of the file states a time signature, so `timeSignature` is the 4/4 default and not information from the file (D-083). */
    timeStated: boolean;
    /** e.g. "G major · Do = G" or "E minor"; null when the score has no measures. */
    key: string | null;
    /** Number of measures where some part's bar does not match its time signature and was read as written (D-090). Absent when none. */
    irregularMeasureCount?: number;
    parts: ViewPart[];
  };
  notices: ViewNotice[];
  measures: ViewMeasure[];
}

// Tonic letter by key signature (fifths -7..+7).
const MAJOR_TONICS: Readonly<Record<number, string>> = {
  [-7]: 'C♭', [-6]: 'G♭', [-5]: 'D♭', [-4]: 'A♭', [-3]: 'E♭', [-2]: 'B♭', [-1]: 'F',
  0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F♯', 7: 'C♯',
};
const MINOR_TONICS: Readonly<Record<number, string>> = {
  [-7]: 'A♭', [-6]: 'E♭', [-5]: 'B♭', [-4]: 'F', [-3]: 'C', [-2]: 'G', [-1]: 'D',
  0: 'A', 1: 'E', 2: 'B', 3: 'F♯', 4: 'C♯', 5: 'G♯', 6: 'D♯', 7: 'A♯',
};

const VOICE_ABBREVIATION = { Soprano: 'S', Alto: 'A', Tenor: 'T', Bass: 'B' } as const;

/**
 * "G major", "E minor". When the file gives no mode (or a mode other than major or minor) only the key signature is
 * named, such as "1 sharp": a signature alone does not say whether the key is major or minor (D-060).
 */
export function keyName(key: KeySignature): string {
  if (key.mode === 'unknown') return signatureName(key.fifths);
  const minor = key.mode === 'minor';
  const tonic = (minor ? MINOR_TONICS : MAJOR_TONICS)[key.fifths];
  if (tonic === undefined) return `${signatureName(key.fifths)} (unusual key)`;
  return `${tonic} ${minor ? 'minor' : 'major'}`;
}

function signatureName(fifths: number): string {
  if (fifths === 0) return 'No sharps or flats';
  const count = Math.abs(fifths);
  return `${count} ${fifths > 0 ? 'sharp' : 'flat'}${count === 1 ? '' : 's'}`;
}

/**
 * "G major · Do = G"; minor keys have no "Do =" part (U-003). A key without a mode is "1 sharp · mode not specified ·
 * Do = G": sol-fa needs a Do, so it is placed on the tonic of the major key with that signature (D-034), and the
 * label says so without calling the key major (D-060). A named mode such as dorian is shown by name.
 */
export function keySummaryText(key: KeySignature): string {
  if (key.mode === 'minor') return keyName(key);
  const tonic = MAJOR_TONICS[key.fifths];
  if (key.mode === 'unknown') {
    const mode = key.modeName === undefined ? 'mode not specified' : `${key.modeName} mode`;
    return tonic === undefined ? `${keyName(key)} · ${mode}` : `${keyName(key)} · ${mode} · Do = ${tonic}`;
  }
  return tonic === undefined ? keyName(key) : `${keyName(key)} · Do = ${tonic}`;
}

/** Shift and original key of a transposed score (D-037); shown in the summary key text. */
export interface TransposedFrom {
  semitones: number;
  original: KeySignature;
}

/** "+2: A major", "−6: D♭ major" (true minus sign). */
export function shiftLabel(shift: number, key: KeySignature): string {
  const sign = shift > 0 ? '+' : shift < 0 ? '−' : '';
  return `${sign}${Math.abs(shift)}: ${keyName(key)}`;
}

/** Shown when no part states a key signature: the C-major default is not information from the file (D-079). */
const KEY_NOT_STATED = 'No key signature stated · mode not specified · Do = C';

function summaryKeyText(measure: Measure, from: TransposedFrom | undefined): string {
  const text = measure.keyStated === false ? KEY_NOT_STATED : keySummaryText(measure.activeKey);
  return from === undefined || from.semitones === 0 ? text : `${text} (from ${keyName(from.original)})`;
}

function sameKey(a: KeySignature, b: KeySignature): boolean {
  return a.fifths === b.fifths && a.mode === b.mode && a.modeName === b.modeName;
}

/**
 * 1-based position of each part's source in the MusicXML part-list. The two halves of a split
 * staff share their staff's number, so ordinary parts and split staves are numbered alike.
 */
function sourcePositions(parts: Part[]): number[] {
  let n = 0;
  return parts.map((part) => {
    if (part.split === null || part.split.order === 1) n += 1;
    if (part.split === null) return part.sourceIndex === undefined ? n : part.sourceIndex + 1;
    return part.split.sourceIndex + 1;
  });
}

/** "a" for the first voice of a shared staff, "b" for the second, and so on (D-042, D-044). */
function voiceLetter(order: number): string {
  return String.fromCharCode(96 + Math.min(Math.max(order, 1), 26));
}

function capital(text: string): string {
  return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

const SATB_NAME: Readonly<Record<string, string>> = { S: 'Soprano', A: 'Alto', T: 'Tenor', B: 'Bass' };

/** The playback-control name for a part, from the same label its sol-fa row shows. */
function controlName(part: Part, position: number, parts: readonly Part[]): string {
  const { label, fullName, voice } = partLabel(part, position, parts);
  const established = voice !== null || (part.split !== null && sourceVoiceLabel(part, parts) !== null);
  return (established ? SATB_NAME[label] : undefined) ?? fullName;
}

function partLabel(part: Part, position: number, parts: readonly Part[]): { label: string; fullName: string; voice: ViewRow['voice'] } {
  // A voice split from a shared staff (D-042) has no SATB role. Its label is the staff's position
  // in the score plus a or b ("1a", "1b"), short enough for the row label and unique in the score.
  // The full name includes the staff number so two staves with the same part name stay distinct.
  if (part.split !== null) {
    const staff = part.split.sourceIndex + 1;
    const voice = `voice ${part.split.voice.slice(0, 10)}`;
    const name = part.name.trim();
    // A multi-staff part (D-049) names its own staff as well: "Piano (part 1, staff 2), voice 5".
    const where = part.split.staves > 1 ? `part ${staff}, staff ${part.split.staff}` : `staff ${staff}`;
    return {
      label: sourceVoiceLabel(part, parts) ?? `${staff}${voiceLetter(part.split.order)}`,
      fullName: name === '' ? `${capital(where)}, ${voice}` : `${name} (${where}), ${voice}`,
      voice: null,
    };
  }
  if (part.voice === null) {
    // An unidentified part keeps its own name; one without a name gets a neutral one (D-043 item 1).
    if (part.name.trim() === '') return { label: String(position), fullName: `Part ${position}`, voice: null };
    return { label: part.name, fullName: part.name, voice: null };
  }
  return { label: VOICE_ABBREVIATION[part.voice], fullName: part.voice, voice: VOICE_ABBREVIATION[part.voice] };
}

/** "staff 1, measure 3" or "staff 2, measures 4, 7" for each shared staff with a shared rest (D-043 item 4). */
function sharedStaffRests(score: Score): string[] {
  const out: string[] = [];
  for (const part of score.parts) {
    const s = part.split;
    if (s === null || s.restFromOtherVoice.length === 0) continue;
    out.push(`${s.staves > 1 ? `part ${s.sourceIndex + 1}, staff ${s.staff}` : `staff ${s.sourceIndex + 1}`}, ${listMeasures(s.restFromOtherVoice)}`);
  }
  return out;
}

/** 1-based position of the part among the voices of its own source part and staff. */
function voicesBefore(parts: Part[], index: number): number {
  const split = parts[index]?.split;
  if (split === null || split === undefined) return 1;
  return parts.slice(0, index + 1).filter((q) => q.split?.sourceId === split.sourceId && q.split.staff === split.staff).length;
}

function hasUnresolved(part: Part): boolean {
  return part.measures.some((m) => m.beatCells.some((c) => c.events.some((e) => e.kind === 'unresolved')));
}

/**
 * "1c (staff 1, voice 3): measures 1, 2 …" for each split voice with events matching `test` (D-044).
 * `labels` are the row labels in part order.
 */
function voiceTimeList(score: Score, labels: string[], test: (e: ScoreEvent) => boolean): string[] {
  const out: string[] = [];
  score.parts.forEach((part, p) => {
    if (part.split === null) return;
    const numbers = part.measures.filter((m) => m.beatCells.some((c) => c.events.some(test))).map((m) => m.number);
    if (numbers.length === 0) return;
    const staffText = part.split.staves > 1 ? `part ${part.split.sourceIndex + 1}, staff ${part.split.staff}` : `staff ${part.split.sourceIndex + 1}`;
    const who = `${labels[p] ?? ''} (${staffText}, voice ${part.split.voice.slice(0, 10)})`;
    out.push(`${who}: ${listMeasures(numbers)}`);
  });
  return out;
}

/** "measure 1" or "measures 1, 2 and 3 more". */
/**
 * One sentence per distinct (first, last) measure pair of the parts whose unmarked first measure was read as
 * a pickup (D-045, amended). Voices of one staff share a pair, so they give one sentence.
 */
function inferredPickups(score: Score): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of score.parts) {
    const first = part.measures[0];
    const last = part.measures[part.measures.length - 1];
    if (first?.inferredPickup !== true || last === undefined) continue;
    const fullBar = first.inferredPickupBasis === 'full-final-bar';
    const meterChange = first.inferredPickupBasis === 'completes-meter-change';
    const key = `${meterChange ? `meter\u0000${first.number}\u0000${last.number}` : fullBar ? `full\u0000${first.number}` : `completes\u0000${first.number}\u0000${last.number}`}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const head = `Measure ${first.number.slice(0, 20)} is shorter than a full measure and the file does not mark it as a pickup.`;
    // D-045 amendment 3: every part starts with the same short measure and the final measure is a complete bar.
    if (meterChange) {
      const fmt = (t: { beats: number; beatType: number }): string => `${t.beats}/${t.beatType}`;
      const changed = part.measures.find((m) => fmt(m.timeSignature) !== fmt(first.timeSignature));
      out.push(
        `${head} It was read as a pickup because the final measure (${last.number.slice(0, 20)}) completes it to exactly one measure of the final time signature (${fmt(last.timeSignature)}). The time signature changes from ${fmt(first.timeSignature)} to ${fmt(last.timeSignature)} in measure ${(changed ?? last).number.slice(0, 20)}.`,
      );
      continue;
    }
    out.push(
      fullBar
        ? `${head} It was read as a pickup because every part starts with the same short measure and the final measure is a complete measure.`
        : `${head} It was read as a pickup because the final measure (${last.number.slice(0, 20)}) completes it to exactly one measure.`,
    );
  }
  return out;
}

const PLAY_ORDER_ISSUES: Record<PlayOrderIssueKind, (measure: string) => string> = {
  endingNumber: (n) => `The alternate ending in measure ${n} has a number that cannot be read, so its measures play on every pass.`,
  timesCapped: (n) => `The repeat in measure ${n} asks for more than ${MAX_REPEAT_TIMES} plays and is played ${MAX_REPEAT_TIMES} times.`,
  tooLong: (n) => `Playback order reached its limit of ${MAX_PLAY_ORDER} measures at measure ${n} and stops there.`,
  noSegno: (n) => `The D.S. in measure ${n} has no matching segno, so it is not followed.`,
  noCoda: (n) => `The To Coda in measure ${n} has no matching coda after it, so it is not followed.`,
};

export function listMeasures(numbers: string[]): string {
  const shown = numbers.slice(0, 8).join(', ');
  const rest = numbers.length - 8;
  const list = rest > 0 ? `${shown} and ${rest} more` : shown;
  return `${numbers.length === 1 ? 'measure' : 'measures'} ${list}`;
}

// One reader per convention. Each switch is exhaustive over the convention's values and has a
// declared return type, so a new value is a type error until it is handled here.

function restCellKind(value: SolfaConventions['restDisplay']['value']): ViewCell['kind'] {
  switch (value) {
    case 'empty-cell':
      return 'rest';
  }
}

function heldCellKind(
  value: SolfaConventions['continuation']['value'] | SolfaConventions['melisma']['value'],
): ViewCell['kind'] {
  switch (value) {
    case 'held-cell':
      return 'held';
  }
}

function tiedLabelShown(value: SolfaConventions['tieDisplay']['value'], continuesTie: boolean): boolean {
  switch (value) {
    case 'syllable-with-tied-label':
      return continuesTie;
  }
}

/**
 * Notes that playback holds on from the previous note (music/ties.ts, D-036 item 3). A tie-stop
 * after a rest, unresolved time (D-044), an untied note or a different pitch is sounded again, so
 * it is not shown as tied.
 */
function tiedNotes(score: Score): { tied: Set<NoteEvent>; tieNext: Set<NoteEvent> } {
  const tied = new Set<NoteEvent>();
  const tieNext = new Set<NoteEvent>();
  for (const part of score.parts) {
    let previous: ScoreEvent | null = null;
    for (const measure of part.measures) {
      for (const cell of measure.beatCells) {
        for (const event of cell.events) {
          if (event.kind === 'note' && continuesTie(previous, event)) {
            tied.add(event);
            if (previous?.kind === 'note') tieNext.add(previous);
          }
          previous = event;
        }
      }
    }
  }
  return { tied, tieNext };
}

function separatorText(value: SolfaConventions['subBeatSeparator']['value']): string {
  switch (value) {
    case 'none':
      return '';
  }
}

/** Verse 1 only (U-011): its first line. A further line that the file numbers 1 as well (D-103) is kept but not shown. */
function verseShown(value: SolfaConventions['verses']['value'], lyric: { verse: number; line?: number }): boolean {
  switch (value) {
    case 'verse-1-only':
      return lyric.verse === 1 && (lyric.line ?? 0) === 0;
  }
}

function moreVersesText(value: SolfaConventions['verses']['value']): string {
  switch (value) {
    case 'verse-1-only':
      return 'This score has more than one verse. Only verse 1 is shown.';
  }
}

function keyChangeNotice(
  value: SolfaConventions['keyChange']['value'],
  key: KeySignature,
  measureNumber: string,
): string {
  switch (value) {
    case 'plain-language-notice':
      return `Key changes to ${keyName(key)} at measure ${measureNumber}.`;
  }
}

/** Text between the tones of a chord in one cell item (D-048). */
const CHORD_SEPARATOR = '/';

/**
 * Spoken list of the tones of a chord. Tones are separated by commas, unless a tone's own label has one (a register
 * such as "Do, upper octave", or "written as"): then semicolons keep each tone's words together.
 */
function joinTones(labels: string[]): string {
  return labels.join(labels.some((l) => l.includes(',')) ? '; ' : ', ');
}

/** Screen-reader text for unresolved time (D-044); also used by BeatCell. */
export const UNRESOLVED_LABEL = 'no note or visible rest written for this voice';
/** Tooltip for unresolved time (D-044); also used by BeatCell for whole unresolved cells. */
export const UNRESOLVED_TITLE = 'No note or visible rest is written here for this voice. It may rest or sing with another voice. Nothing is played.';

export interface CompactTone {
  text: string;
  status: 'syllable' | 'microtonal' | 'not-yet-supported';
  /** Screen-reader words for the pitch. */
  label: string;
  title?: string;
}

/**
 * How one pitch is shown in the compact style (D-054). A valid syllable, a letter name for a microtone
 * (as in the standard style), or the letter name plus the exact status text when no syllable is approved.
 */
export function compactTone(
  pitch: Pitch,
  key: KeySignature,
  transpose: PartTranspose | undefined,
  referenceMedian: number | undefined,
  standard: ReturnType<typeof formatNote>,
  conventions: SolfaConventions,
): CompactTone {
  const result = compactSolfaForPitch(pitch, key, { transpose, referenceMedian });
  const marks = marksFor(conventions.octave.value, result.register);
  const spokenRegister = registerSpoken(result.register);
  const at = spokenRegister === '' ? '' : `, ${spokenRegister}`;
  if (result.kind === 'microtonal') {
    // The letter name of a microtone is formatted like the standard style's, with the register of its own letter.
    return { text: standard.short, status: 'microtonal', label: standard.ariaLabel, ...(standard.title === undefined ? {} : { title: standard.title }) };
  }
  if (result.kind === 'not-yet-supported') {
    return {
      text: letterName(pitch) + marks,
      status: 'not-yet-supported',
      label: `${spokenLetterName(pitch)}${at}, ${NOT_YET_SUPPORTED_TEXT}`,
      title: NOT_YET_SUPPORTED_TEXT,
    };
  }
  const index = DIATONIC_SHORT_SYLLABLES.indexOf(result.syllable);
  const full = DIATONIC_SYLLABLES[index];
  if (full === undefined) {
    const meaning = COMPACT_SYLLABLE_MEANING[result.syllable] ?? '';
    return {
      text: result.syllable + marks,
      status: 'syllable',
      label: `${result.syllable}, ${meaning}${at}, written as ${spokenLetterName(pitch)}`,
      title: `${result.syllable}${marks} (${meaning}), written as ${letterName(pitch)}`,
    };
  }
  if (result.alteration === 0) return { text: result.syllable + marks, status: 'syllable', label: full + at };
  return {
    text: result.syllable + marks,
    status: 'syllable',
    label: `${full}${at}, written as ${spokenLetterName(pitch)}`,
    title: `${full}${marks}, written as ${letterName(pitch)}`,
  };
}

/** Fields of a view item for the fermata of its event (D-055). */
function fermataFields(fermata: Fermata | undefined): Pick<ViewItem, 'fermata' | 'fermataAlso' | 'fermataSource'> {
  const first = fermata?.placements[0];
  if (first === undefined) return {};
  const side = (p: 'upright' | 'inverted' | 'unspecified'): 'above' | 'below' => (p === 'inverted' ? 'below' : 'above');
  const other = fermata?.placements.find((p) => side(p) !== side(first));
  return { fermata: side(first), fermataSource: first, ...(other === undefined ? {} : { fermataAlso: side(other) }) };
}

function buildCell(
  measure: Measure,
  transpose: PartTranspose | undefined,
  referenceMedian: number | undefined,
  beatIndexInArray: number,
  solfaEvents: SolfaEvent[],
  conventions: SolfaConventions,
  tied: Set<NoteEvent>,
  tieNext: Set<NoteEvent>,
): ViewCell {
  const cell = measure.beatCells[beatIndexInArray];
  if (cell === undefined) throw new RangeError('beat cell index out of range');
  const separator = separatorText(conventions.subBeatSeparator.value);

  if (cell.isContinuation) {
    const origin = measure.beatCells.find((c) => c.beatIndex === cell.originBeatIndex);
    // The covering event is the last one that starts in the origin cell: it is the one that runs on
    // into this beat, so it alone decides what the beat shows.
    const covering = origin?.events[origin.events.length - 1];
    if (covering?.kind === 'unresolved') {
      return { beatIndex: cell.beatIndex, kind: 'unresolved', items: [], separator };
    }
    if (covering?.kind === 'rest') {
      return { beatIndex: cell.beatIndex, kind: restCellKind(conventions.restDisplay.value), items: [], separator };
    }
    // A cell held under a lyric syllable is a melisma; otherwise it is a long note.
    const underSyllable =
      origin !== undefined &&
      origin.events.some((e) => e.kind === 'note' && extractLyrics(e).some((l) => l.verse === 1 && (l.line ?? 0) === 0));
    const value = underSyllable ? conventions.melisma.value : conventions.continuation.value;
    return { beatIndex: cell.beatIndex, kind: heldCellKind(value), items: [], separator };
  }

  const items: ViewItem[] = [];
  cell.events.forEach((event, index) => {
    if (event.kind === 'unresolved') {
      // D-044: shown as unresolved, never as a rest and never as an empty beat. Consecutive pieces
      // (one span split into several note values) are shown as one marker.
      if (items[items.length - 1]?.kind === 'unresolved') return;
      items.push({
        kind: 'unresolved',
        text: '',
        compact: '',
        lyric: '',
        tied: false,
        letter: false,
        letterReason: null,
        registers: [],
        ariaLabel: UNRESOLVED_LABEL,
        title: UNRESOLVED_TITLE,
        crotchets: { num: 0, den: 1 },
        tieNext: false,
        compactLetter: false,
        compactAriaLabel: UNRESOLVED_LABEL,
      });
      return;
    }
    // A rest written in the file, or an implied rest where the whole staff is silent (D-044).
    if (event.kind === 'rest') {
      items.push({
        kind: 'rest',
        text: '',
        compact: '',
        lyric: '',
        tied: false,
        letter: false,
        letterReason: null,
        registers: [],
        ariaLabel: 'rest',
        crotchets: reduceFraction(event.durationTicks, measure.divisionsPerQuarter),
        tieNext: false,
        compactLetter: false,
        compactAriaLabel: 'rest',
        ...fermataFields(event.fermata),
      });
      return;
    }
    const result = solfaEvents[index];
    if (result === undefined || result.kind === 'rest' || result.kind === 'unresolved') {
      throw new RangeError('sol-fa result does not match the score');
    }
    const formatted = formatNote(result, event.pitch, conventions);
    // D-048: the tones of a chord are shown together in file order, joined by a slash.
    const tones = (event.chordTones ?? []).map((tone, k) => {
      const toneResult = result.chordTones?.[k];
      if (toneResult === undefined) throw new RangeError('sol-fa result does not match the score');
      return formatNote(toneResult, tone.pitch, conventions);
    });
    const shown = [formatted, ...tones];
    const lyric = extractLyrics(event)
      .filter((l) => verseShown(conventions.verses.value, l))
      .map((l) => l.text)
      .join(' ');
    const isTied = tiedLabelShown(conventions.tieDisplay.value, tied.has(event));
    const parts = [tones.length > 0 ? `chord of ${joinTones(shown.map((f) => f.ariaLabel))}` : formatted.ariaLabel];
    if (isTied) parts.push('tied from the previous note');
    if (lyric !== '') parts.push(`lyric ${lyric}`);
    // Compact style (D-054): read from the pitch and the key again with the compact vocabulary. The standard
    // fields above are not touched.
    const compactTones = [event.pitch, ...(event.chordTones ?? []).map((t) => t.pitch)].map((pitch, k) =>
      compactTone(pitch, measure.activeKey, transpose, referenceMedian, shown[k] ?? formatted, conventions),
    );
    const compactParts = [tones.length > 0 ? `chord of ${joinTones(compactTones.map((t) => t.label))}` : (compactTones[0]?.label ?? '')];
    if (isTied) compactParts.push('tied from the previous note');
    if (tieNext.has(event)) compactParts.push('tied to the next note');
    if (lyric !== '') compactParts.push(`lyric ${lyric}`);
    const compactTitles = compactTones.flatMap((t) => (t.title === undefined ? [] : [t.title]));
    const item: ViewItem = {
      kind: 'note',
      text: shown.map((f) => f.text).join(CHORD_SEPARATOR),
      compact: compactTones.map((t) => t.text).join(CHORD_SEPARATOR),
      lyric,
      tied: isTied,
      tieNext: tieNext.has(event),
      compactLetter: compactTones.some((t) => t.status !== 'syllable'),
      compactAriaLabel: compactParts.join(', '),
      letter: shown.some((f) => f.kind === 'letter'),
      letterReason: shown.find((f) => f.letterReason !== undefined)?.letterReason ?? null,
      registers: shown.map((f) => f.register),
      ariaLabel: parts.join(', '),
      crotchets: reduceFraction(event.durationTicks, measure.divisionsPerQuarter),
    };
    Object.assign(item, fermataFields(event.fermata));
    if (compactTones.some((t) => t.status === 'not-yet-supported')) item.compactStatus = 'not-yet-supported';
    if (tones.length > 0) item.compactTones = compactTones.map((t) => t.status);
    if (compactTitles.length > 0) item.compactTitle = compactTitles.join('; ');
    if (tones.length > 0) {
      item.letterReasons = shown.flatMap((f) => (f.letterReason === undefined ? [] : [f.letterReason]));
    }
    const titles = shown.flatMap((f) => (f.title === undefined ? [] : [f.title]));
    if (titles.length > 0) item.title = titles.join('; ');
    items.push(item);
  });

  if (items.length === 0) return { beatIndex: cell.beatIndex, kind: 'empty', items, separator };
  if (items.every((i) => i.kind === 'unresolved')) return { beatIndex: cell.beatIndex, kind: 'unresolved', items: [], separator };
  const kind = items.every((i) => i.kind === 'rest') ? restCellKind(conventions.restDisplay.value) : 'notes';
  return { beatIndex: cell.beatIndex, kind, items, separator };
}

// ---- barlines, endings, navigation, fermatas (D-055) -------------------------------------------

/** Classifies one barline (D-055). A double barline is not a repeat; a final barline is not an ending. */
export function classifyBarline(b: Barline): ViewBar {
  const style = b.style;
  const out: ViewBar = { kind: 'other', style };
  if (b.repeat !== undefined) {
    out.repeat = { direction: b.repeat.direction, times: b.repeat.times };
    out.kind = b.repeat.direction === 'forward' ? 'repeat-start' : style === 'light-heavy' ? 'repeat-end-final' : 'repeat-end';
  } else if (style === null || style === 'regular') out.kind = 'single';
  else if (style === 'light-light' || style === 'heavy-heavy') out.kind = 'double';
  else if (style === 'light-heavy') out.kind = 'final';
  if (b.ending !== undefined) out.ending = { ...b.ending };
  const f = b.fermata?.placements[0];
  if (f !== undefined) out.fermata = f === 'inverted' ? 'below' : 'above';
  return out;
}

function sameBar(a: ViewBar, b: ViewBar): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The bars of one measure across all parts: the first part that writes an edge decides it; middle bars are joined. */
export function measureBars(measures: Measure[]): ViewMeasure['bars'] | undefined {
  const bars: NonNullable<ViewMeasure['bars']> = {};
  for (const measure of measures) {
    for (const b of measure.barlines ?? []) {
      const v = classifyBarline(b);
      if (b.location === 'middle') {
        const list = (bars.middle ??= []);
        if (!list.some((x) => sameBar(x, v))) list.push(v);
      } else if (bars[b.location] === undefined) bars[b.location] = v;
      else if (bars[b.location]?.ending === undefined && v.ending !== undefined) bars[b.location] = { ...(bars[b.location] as ViewBar), ending: v.ending };
    }
  }
  return bars.left === undefined && bars.right === undefined && bars.middle === undefined ? undefined : bars;
}

function endingLabel(e: { number: string; text: string }): string {
  if (e.text !== '') return e.text;
  const numbers = e.number.split(',').map((n) => n.trim()).filter((n) => n !== '');
  return numbers.length === 0 ? '' : `${numbers.join(', ')}.`;
}

/**
 * Spans of alternate endings (D-055): from the measure with <ending type="start"> to the measure with the stop or
 * discontinue. An ending with no stop runs to the repeat sign that closes it, the next ending, or the last measure;
 * no stop is invented in the data (the label and rule simply continue).
 */
export function endingSpans(bars: (ViewMeasure['bars'] | undefined)[]): (ViewMeasure['endingSpan'] | undefined)[] {
  const out: (ViewMeasure['endingSpan'] | undefined)[] = bars.map(() => undefined);
  let open: { label: string; from: number } | null = null;
  const close = (to: number): void => {
    if (open === null) return;
    for (let i = open.from; i <= to; i++) {
      out[i] = { label: open.label, position: open.from === to ? 'only' : i === open.from ? 'start' : i === to ? 'end' : 'middle' };
    }
    open = null;
  };
  bars.forEach((b, i) => {
    const edges = [b?.left, ...(b?.middle ?? []), b?.right].filter((x): x is ViewBar => x !== undefined);
    const start = edges.find((e) => e.ending?.type === 'start');
    if (start?.ending !== undefined) {
      if (open !== null) close(i - 1);
      open = { label: endingLabel(start.ending), from: i };
    }
    const stops = edges.some((e) => e.ending?.type === 'stop' || e.ending?.type === 'discontinue');
    const repeatBack = edges.some((e) => e.repeat?.direction === 'backward');
    if (open !== null && (stops || (repeatBack && start === undefined))) close(i);
  });
  if (open !== null) close(bars.length - 1);
  return out;
}

function eventCount(m: Measure): number {
  let n = 0;
  for (const c of m.beatCells) n += c.events.length;
  return n;
}

const NAV_KEY = (index: number, k: NavigationMark): string => `${index}\u0000${k.kind}\u0000${k.id ?? ''}\u0000${k.text}`;

interface FoundMark {
  /** Position of the measure in the score; measure numbers may repeat (a renumbered section), positions do not. */
  index: number;
  measure: string;
  mark: NavigationMark;
  position: ViewNavMark['position'];
}

/**
 * Marks of the whole score, de-duplicated across parts by (measure, kind, id, text) (D-055). The measure is its
 * position, so two measures that share a number are never merged.
 */
function collectMarks(score: Score): FoundMark[][] {
  const count = score.parts.reduce((max, p) => Math.max(max, p.measures.length), 0);
  const seen = new Set<string>();
  const out: FoundMark[][] = [];
  for (let m = 0; m < count; m++) {
    const list: FoundMark[] = [];
    for (const part of score.parts) {
      const measure = part.measures[m];
      if (measure === undefined) continue;
      const n = eventCount(measure);
      for (const mark of measure.navigation ?? []) {
        const key = NAV_KEY(m, mark);
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ index: m, measure: measure.number, mark, position: mark.eventIndex <= 0 ? 'start' : mark.eventIndex >= n ? 'end' : 'middle' });
      }
    }
    out.push(list);
  }
  return out;
}

/** The one measure where a marking of this kind and id is, or null when there is none or several (never guessed). */
function uniqueMeasure(all: FoundMark[], kind: NavigationMark['kind'], id: string | null): string | null {
  const at = all.filter((f) => f.mark.kind === kind && (id === null || f.mark.id === id));
  const positions = new Set(at.map((f) => f.index));
  return positions.size === 1 ? (at[0]?.measure ?? null) : null;
}

/** Resolves the destination of every D.S., D.C. and To Coda (D-055). Nothing is inferred from position or text. */
function resolveMarks(found: FoundMark[][]): ViewNavMark[][] {
  const all = found.flat();
  const idDest = (kind: 'segno' | 'coda', id: string | null): NavDestination => {
    const at = id === null ? null : uniqueMeasure(all, kind, id);
    return at === null ? { status: 'not-identified' } : { status: 'resolved', measure: at };
  };
  const codaReachable = (): NavDestination => {
    const dests = new Set<string>();
    for (const f of all) {
      if (f.mark.kind !== 'tocoda') continue;
      const d = idDest('coda', f.mark.id);
      if (d.status === 'resolved') dests.add(d.measure);
    }
    return dests.size === 1 ? { status: 'resolved', measure: [...dests][0] as string } : { status: 'not-identified' };
  };
  return found.map((list) =>
    list.map(({ mark, position }): ViewNavMark => {
      const base: ViewNavMark = { kind: mark.kind, text: mark.text, id: mark.id, position };
      if (mark.kind === 'segno' || mark.kind === 'coda' || mark.kind === 'fine') return base;
      if (mark.kind === 'tocoda') return { ...base, destination: idDest('coda', mark.id) };
      let destination: NavDestination =
        mark.kind === 'dacapo' ? (mark.stated === true ? { status: 'start-of-score' } : { status: 'not-identified' }) : idDest('segno', mark.id);
      if (mark.al === undefined) return { ...base, destination };
      const alDest: NavDestination =
        mark.al === 'fine'
          ? ((): NavDestination => {
              const at = uniqueMeasure(all, 'fine', null);
              return at === null ? { status: 'not-identified' } : { status: 'resolved', measure: at };
            })()
          : codaReachable();
      // "al Coda" with no coda that can be reached: the instruction as a whole is not identified.
      if (mark.al === 'coda' && alDest.status === 'not-identified') destination = { status: 'not-identified' };
      return { ...base, destination, al: { kind: mark.al, destination: alDest } };
    }),
  );
}

const NAV_NAMES: Record<NavigationMark['kind'], string> = {
  segno: 'Segno', coda: 'Coda', dalsegno: 'D.S.', dacapo: 'D.C.', fine: 'Fine', tocoda: 'To Coda',
};

/** Fermatas shown on tokens or at barlines, de-duplicated across parts by measure and place in the measure. */
function fermataPlaces(score: Score): string[] {
  const seen = new Map<string, string>();
  for (const part of score.parts) {
    for (const measure of part.measures) {
      let i = 0;
      for (const cell of measure.beatCells) {
        for (const e of cell.events) {
          if ((e.kind === 'note' || e.kind === 'rest') && e.fermata !== undefined) seen.set(`${measure.number}#${i}`, measure.number);
          i += 1;
        }
      }
      for (const b of measure.barlines ?? []) {
        if (b.fermata !== undefined) seen.set(`${measure.number}|${b.location}`, measure.number);
      }
    }
  }
  return [...seen.values()];
}


interface IrregularFact {
  /** Text of the written length, and of what the time signature gives. */
  written: string;
  expected: string;
  /** The count alone, such as "4". */
  expectedCount: string;
  time: string;
  /** Exact written length as a fraction of a whole note, to compare lengths. */
  key: string;
}

function irregularFact(m: Measure): IrregularFact | null {
  if (m.irregular === undefined) return null;
  const { num, den } = reduceFraction(m.irregular.writtenTicks, m.divisionsPerQuarter * 4);
  return {
    written: writtenLengthText(m),
    expected: expectedLengthText(m),
    expectedCount: String(m.timeSignature.beats),
    time: `${m.timeSignature.beats}/${m.timeSignature.beatType}`,
    key: `${num}/${den}`,
  };
}

/** The staff or part a row belongs to, for notices: voices of one shared staff are one entry (they share the staff's length). */
function sourceName(part: Part, label: string): { id: string; name: string } {
  const s = part.split;
  if (s === null) return { id: `part:${part.id}`, name: label };
  const where = s.staves > 1 ? `part ${s.sourceIndex + 1}, staff ${s.staff}` : `staff ${s.sourceIndex + 1}`;
  const name = part.name.trim();
  return { id: `staff:${s.sourceId}|${s.staff}`, name: name === '' ? capital(where) : `${name} (${where})` };
}

/** "measure 23", "measures 10 to 16" for runs of positions that are next to each other. */
function runsText(entries: { index: number; number: string }[]): string {
  const runs: { index: number; number: string }[][] = [];
  for (const e of entries) {
    const run = runs[runs.length - 1];
    if (run !== undefined && (run[run.length - 1] as { index: number }).index + 1 === e.index) run.push(e);
    else runs.push([e]);
  }
  const parts = runs.map((r) => (r.length === 1 ? (r[0] as { number: string }).number.slice(0, 20) : r.length === 2 ? `${(r[0] as { number: string }).number.slice(0, 20)} and ${(r[1] as { number: string }).number.slice(0, 20)}` : `${(r[0] as { number: string }).number.slice(0, 20)} to ${(r[r.length - 1] as { number: string }).number.slice(0, 20)}`));
  const n = entries.length;
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1] as string}` : (parts[0] as string);
  return `${n === 1 ? 'measure' : 'measures'} ${list}`;
}

/**
 * D-090: every bar that does not add up to its time signature, per part, with what it adds up to and what the
 * time signature gives. Voices of one shared staff are one entry. Returns null when every bar matches.
 */
function irregularBarsNotice(score: Score, labels: string[]): ViewNotice | null {
  const byStaff = new Map<string, { name: string; items: { index: number; number: string; fact: IrregularFact }[] }>();
  score.parts.forEach((part, p) => {
    const { id, name } = sourceName(part, labels[p] ?? part.id);
    if (byStaff.has(id)) return;
    const items: { index: number; number: string; fact: IrregularFact }[] = [];
    part.measures.forEach((m, index) => {
      const fact = irregularFact(m);
      if (fact !== null) items.push({ index, number: m.number, fact });
    });
    if (items.length > 0) byStaff.set(id, { name, items });
  });
  if (byStaff.size === 0) return null;
  const sentences: string[] = [];
  const pickupHints: string[] = [];
  for (const { name, items } of byStaff.values()) {
    // Bars with the same written length (against the same time signature) are one phrase; every bar is listed.
    const groups = new Map<string, typeof items>();
    for (const it of items) {
      const key = `${it.fact.key}|${it.fact.time}`;
      const g = groups.get(key);
      if (g === undefined) groups.set(key, [it]);
      else g.push(it);
    }
    const phrases = [...groups.values()].map((g) => {
      const f = (g[0] as (typeof items)[number]).fact;
      return `${f.written} instead of ${f.expected} (${f.time}) in ${runsText(g)}`;
    });
    sentences.push(`${name}: ${phrases.join('; ')}.`);
    // Not a guess made for the user: an unmarked pickup that the final bar completes exactly is pointed out only.
    const part = score.parts.find((p, i) => sourceName(p, labels[i] ?? p.id).name === name);
    const firstIrr = part?.measures[0]?.irregular;
    const lastIrr = part?.measures[part.measures.length - 1]?.irregular;
    const f0 = part?.measures[0];
    const fl = part?.measures[(part?.measures.length ?? 1) - 1];
    if (part !== undefined && f0 !== undefined && fl !== undefined && f0 !== fl && firstIrr !== undefined && lastIrr !== undefined && f0.divisionsPerQuarter === fl.divisionsPerQuarter && f0.timeSignature.beats === fl.timeSignature.beats && f0.timeSignature.beatType === fl.timeSignature.beatType && firstIrr.writtenTicks + lastIrr.writtenTicks === firstIrr.expectedTicks && firstIrr.writtenTicks < firstIrr.expectedTicks) {
      pickupHints.push(`${name}: the first bar (measure ${f0.number.slice(0, 20)}) and the last bar (measure ${fl.number.slice(0, 20)}) add up to exactly one bar, so the first bar may be a pickup that the file does not mark. It is shown as written.`);
    }
  }
  const differ = measuresWhereLengthsDiffer(score);
  const differText = differ.length === 0 ? '' : ` The parts do not write the same length in ${runsText(differ)}: the shorter part shows a marked gap there, and no rest was added to fill it.`;
  const text = `Some bars do not add up to their time signature, so the music was read as written. Each such bar is drawn at the length its notes add up to and every note plays for its written length. Nothing was added, removed or moved, and no time signature was guessed. ${sentences.join(' ')}${differText}${pickupHints.length > 0 ? ` ${pickupHints.join(' ')}` : ''} If the music sounds wrong, check the printed score or ask the publisher for a corrected file.`;
  return { level: 'warning', kind: 'irregularBars', text };
}

/** D-090: parts that write `<senza-misura/>` (no fixed metre), by part and measures. Null when none does. */
function noFixedMetreNotice(score: Score, labels: string[]): ViewNotice | null {
  const seen = new Set<string>();
  const sentences: string[] = [];
  score.parts.forEach((part, p) => {
    const { id, name } = sourceName(part, labels[p] ?? part.id);
    if (seen.has(id)) return;
    seen.add(id);
    const entries = part.measures.map((m, index) => ({ index, number: m.number, senza: m.senzaMisura === true })).filter((e) => e.senza);
    if (entries.length > 0) sentences.push(`${name}: ${runsText(entries)}.`);
  });
  if (sentences.length === 0) return null;
  return {
    level: 'info',
    kind: 'noFixedMetre',
    text: `Some parts have no fixed time signature in the file (senza misura): ${sentences.join(' ')} Their bars are shown at the length their notes add up to, with the beats of the score's time signature to line them up, and no time signature is drawn for them.`,
  };
}

/** Written length of a measure of one part as an exact fraction of a whole note: sum of its events / (4 x divisions). */
function writtenLength(m: Measure): { num: number; den: number } {
  let ticks = 0;
  for (const c of m.beatCells) for (const e of c.events) ticks += e.durationTicks;
  return reduceFraction(ticks, m.divisionsPerQuarter * 4);
}

/** Positions (with the measure number) where some part's bar was read as written and the parts write different lengths. */
function measuresWhereLengthsDiffer(score: Score): { index: number; number: string }[] {
  const count = score.parts.reduce((max, p) => Math.max(max, p.measures.length), 0);
  const out: { index: number; number: string }[] = [];
  for (let m = 0; m < count; m++) {
    const here = score.parts.map((p) => p.measures[m]).filter((x): x is Measure => x !== undefined);
    if (!here.some((x) => x.irregular !== undefined)) continue;
    const keys = new Set(here.map((x) => { const l = writtenLength(x); return `${l.num}/${l.den}`; }));
    if (keys.size > 1) out.push({ index: m, number: (here[0] as Measure).number });
  }
  return out;
}

/** Pads the shorter rows of a measure where some part's bar was read as written, so every part has the same columns (D-090). */
function padGaps(rows: ViewRow[], sourceMeasures: Measure[]): void {
  const most = rows.reduce((max, r) => Math.max(max, r.cells.length), 0);
  // The longest written length of the measure; a part that is shorter has a gap after its last note.
  const lengths = sourceMeasures.map(writtenLength);
  const longest = lengths.reduce<{ num: number; den: number }>((best, l) => (l.num * best.den > best.num * l.den ? l : best), { num: 0, den: 1 });
  rows.forEach((row, r) => {
    const own = lengths[r];
    const shorter = own !== undefined && own.num * longest.den < longest.num * own.den;
    for (let k = row.cells.length; k < most; k++) row.cells.push({ beatIndex: k, kind: 'gap', items: [], separator: '' });
    // Cells that exist but are only partly filled (a bar a fraction of a beat short) are marked too.
    const lastReal = [...row.cells].reverse().find((c) => c.kind !== 'gap');
    if (shorter && lastReal !== undefined) lastReal.gapAfter = true;
  });
}

/** The label drawn with a measure whose bar was read as written (D-090). */
function measureLength(sourceMeasures: Measure[]): ViewMeasure['length'] | undefined {
  const facts = sourceMeasures.map(irregularFact).filter((f): f is IrregularFact => f !== null);
  const first = facts[0];
  if (first === undefined) return undefined;
  // Every part writes this bar at the same irregular length.
  const same = facts.length === sourceMeasures.length && facts.every((f) => f.key === first.key && f.time === first.time);
  if (same) {
    return {
      text: `${first.written}, not ${first.expectedCount}`,
      title: `This bar adds up to ${first.written}, but ${first.time} has ${first.expected}. It is shown and played as written.`,
    };
  }
  return {
    text: 'Parts differ in length here',
    title: `The parts write this bar at different lengths (${[...new Set(facts.map((f) => f.written))].join(' and ')} where ${first.time} has ${first.expected}). A part that is shorter shows a marked gap. Nothing was added.`,
  };
}

export function buildScoreView(
  score: Score,
  solfa: SolfaScore,
  conventions: SolfaConventions,
  /** Pass for a transposed score so the summary names the original key (transpose-print Req 2.2). */
  transposedFrom?: TransposedFrom,
): ScoreView {
  const positions = sourcePositions(score.parts);
  const firstPart = score.parts[0];
  const firstMeasure = firstPart?.measures[0];
  // D-079: the summary key comes from the first part that states a key signature in its first measure, not
  // from a part that only has the default.
  const keyedPart = score.parts.find((p) => p.measures[0] !== undefined && p.measures[0].keyStated !== false);
  const keyMeasure = keyedPart?.measures[0];
  // D-083: the time signature comes from the first part that states one; only when none does is 4/4 the default.
  const timeMeasure = score.parts.map((p) => p.measures[0]).find((m) => m !== undefined && m.timeStated !== false) ?? firstMeasure;
  const measureCount = score.parts.reduce((max, p) => Math.max(max, p.measures.length), 0);
  const { tied, tieNext } = tiedNotes(score);
  // One reference median per part (D-058, Option B): the compact style reads the same reference as solfaForScore.
  const referenceMedians = partReferenceMedians(score.parts);

  // Voices written on one staff of the source (D-060): counted per source part and staff, so a row can say it is a voice.
  const voicesOnStaff = new Map<string, number>();
  for (const part of score.parts) {
    if (part.split === null) continue;
    const id = `${part.split.sourceId}|${part.split.staff}`;
    voicesOnStaff.set(id, (voicesOnStaff.get(id) ?? 0) + 1);
  }

  const measures: ViewMeasure[] = [];
  const modeAssumedAt: string[] = [];
  const minorAt: string[] = [];
  const keyChanges: string[] = [];
  let hasChromatic = false;
  let hasMicrotonal = false;
  let hasMoreVerses = false;
  const sharedNumbers = new Set<number>();
  let irregularMeasures = 0;

  for (let m = 0; m < measureCount; m++) {
    const rows: ViewRow[] = [];
    const sourceMeasures: Measure[] = [];
    let number: string | null = null;
    score.parts.forEach((part, p) => {
      const measure = part.measures[m];
      const solfaMeasure = solfa.parts[p]?.measures[m];
      if (measure === undefined || solfaMeasure === undefined) return;
      number ??= measure.number;
      sourceMeasures.push(measure);
      const cells = measure.beatCells.map((_, k) =>
        buildCell(measure, part.transpose, referenceMedians[p] ?? undefined, k, solfaMeasure.beatCells[k]?.events ?? [], conventions, tied, tieNext),
      );
      for (const cell of measure.beatCells) {
        for (const event of cell.events) {
          if (
            event.kind === 'note' &&
            event.lyrics.some((l) => !verseShown(conventions.verses.value, l))
          ) {
            hasMoreVerses = true;
          }
          if (event.kind === 'note') for (const l of event.lyrics) if (l.line !== undefined) sharedNumbers.add(l.verse);
        }
      }
      for (const c of cells) {
        for (const i of c.items) {
          const reasons = i.letterReasons ?? (i.letterReason === null ? [] : [i.letterReason]);
          if (reasons.includes('chromatic')) hasChromatic = true;
          if (reasons.includes('microtonal')) hasMicrotonal = true;
        }
      }
      if (measure.activeKey.mode === 'unknown' && !modeAssumedAt.includes(measure.number)) {
        modeAssumedAt.push(measure.number);
      }
      if (measure.activeKey.mode === 'minor' && !minorAt.includes(measure.number)) minorAt.push(measure.number);
      const { label, fullName, voice } = partLabel(part, positions[p] ?? p + 1, score.parts);
      const row: ViewRow = { partId: part.id, label, fullName, voice, cells };
      const voices = part.split === null ? 0 : (voicesOnStaff.get(`${part.split.sourceId}|${part.split.staff}`) ?? 0);
      if (part.split !== null && voices > 1) {
        const staff = part.split.sourceIndex + 1;
        row.sharedStaff = {
          name: part.split.staves > 1 ? `Part ${staff}, staff ${part.split.staff}` : `Staff ${staff}`,
          voices,
          position: voicesBefore(score.parts, p),
        };
        row.fullName = `${fullName} (voice ${row.sharedStaff.position} of ${voices} on ${row.sharedStaff.name.toLowerCase()})`;
      }
      rows.push(row);
    });
    // D-090: where a bar was read as written, every part gets the same columns; a shorter part shows a marked gap.
    if (sourceMeasures.some((x) => x.irregular !== undefined || x.senzaMisura === true)) padGaps(rows, sourceMeasures);
    const shownNumber = number ?? String(m + 1);
    const view: ViewMeasure = { number: shownNumber, ariaLabel: `Measure ${shownNumber}`, rows };
    const length = measureLength(sourceMeasures);
    if (length !== undefined) {
      view.length = length;
      irregularMeasures += 1;
    }
    const bars = measureBars(sourceMeasures);
    if (bars !== undefined) view.bars = bars;
    const items = rows.flatMap((r) => r.cells.flatMap((c) => c.items));
    if (items.some((i) => i.fermata === 'above' || i.fermataAlso === 'above')) view.fermataAbove = true;
    if (items.some((i) => i.fermata === 'below' || i.fermataAlso === 'below')) view.fermataBelow = true;
    measures.push(view);
  }
  const spans = endingSpans(measures.map((m) => m.bars));
  const resolved = resolveMarks(collectMarks(score));
  measures.forEach((m, i) => {
    const span = spans[i];
    if (span !== undefined) m.endingSpan = span;
    const marks = resolved[i];
    if (marks !== undefined && marks.length > 0) m.marks = marks;
  });

  // Key changes are read from the part the summary key comes from (the first that states a key; else the first
  // part). A measure before a part has stated any key holds only the C default, so it never counts as a change.
  const changePart = keyedPart ?? firstPart;
  if (changePart !== undefined) {
    for (let m = 1; m < changePart.measures.length; m++) {
      const previous = changePart.measures[m - 1];
      const current = changePart.measures[m];
      if (previous === undefined || current === undefined || previous.keyStated === false || sameKey(previous.activeKey, current.activeKey)) continue;
      keyChanges.push(keyChangeNotice(conventions.keyChange.value, current.activeKey, current.number));
    }
  }

  const notices: ViewNotice[] = [];
  // D-083: a part with notes and no key signature of its own reads the key of the part that states one. It is
  // informational: the key comes from the file's score-level key, not from the part, and is never shown as stated by it.
  if (keyedPart !== undefined) {
    score.parts.forEach((part, p) => {
      const unkeyed = part.measures.some((m) => m.keyStated === false && m.beatCells.some((c) => c.events.some((e) => e.kind === 'note')));
      if (!unkeyed) return;
      const name = partLabel(part, positions[p] ?? p + 1, score.parts).fullName;
      const inherited = part.measures.some((m) => m.keyInherited === true);
      notices.push(
        inherited
          ? {
              level: 'info', kind: 'partKeyMissing',
              text: `${name} states no key signature. It uses the key of the score (${keySummaryText(keyMeasure?.activeKey ?? part.measures[0]?.activeKey ?? { fifths: 0, mode: 'unknown' })}), taken from the part that states one, for its sol-fa, staff and playback.`,
            }
          : {
              level: 'warning', kind: 'partKeyMissing',
              text: `${name} states no key signature for its first measures, so those are read in C (Do = C). The key shown above comes from another part. Check this part before you rely on it.`,
            },
      );
    });
  }
  if (modeAssumedAt.length > 0) {
    notices.push({
      level: 'info', kind: 'modeAssumed',
      text: 'The file does not state a mode for this key signature. Sol-fa puts Do on the tonic that this number of sharps or flats gives in the usual do-based reading, so every note has a syllable. That is a reading convention, not a mode stated in the file. If the tune is in a different mode, the syllables may not match what you expect.',
    });
  }
  if (minorAt.length > 0) {
    notices.push({
      level: 'warning', kind: 'minor',
      text: `Sol-fa for minor keys is not available yet. Letter names are shown for ${listMeasures(minorAt)}.`,
    });
  }
  for (const text of keyChanges) notices.push({ level: 'info', kind: 'keyChange', text });
  // A time signature the file states again later in the score (for example 9/8 to 6/8) is read as stated (D-090); the summary
  // shows only the first, so this says where each change is. Read from the first part that states a time signature.
  const meterPart = score.parts.find((p) => p.measures[0] !== undefined && p.measures[0].timeStated !== false);
  if (meterPart !== undefined) {
    const fmtTime = (t: { beats: number; beatType: number }): string => `${t.beats}/${t.beatType}`;
    const changes: string[] = [];
    for (let m = 1; m < meterPart.measures.length; m++) {
      const a = meterPart.measures[m - 1];
      const b = meterPart.measures[m];
      if (a === undefined || b === undefined || b.senzaMisura === true || a.senzaMisura === true) continue;
      if (fmtTime(a.timeSignature) !== fmtTime(b.timeSignature)) changes.push(`${fmtTime(a.timeSignature)} to ${fmtTime(b.timeSignature)} in measure ${b.number.slice(0, 20)}`);
    }
    if (changes.length > 0) {
      const shown = changes.slice(0, 8).join('; ');
      const rest = changes.length - 8;
      notices.push({ level: 'info', kind: 'meterChange', text: `The time signature changes: ${shown}${rest > 0 ? ` and ${rest} more` : ''}. Each bar is read against the time signature in force there.` });
    }
  }
  if (hasChromatic) {
    notices.push({
      level: 'info', kind: 'chromatic',
      text: 'Some notes are shown as letter names, such as F♯, because the sol-fa syllables for chromatic notes are not decided yet.',
    });
  }
  if (hasMicrotonal) {
    notices.push({ level: 'info', kind: 'microtonal', text: 'Notes with microtones are shown as letter names.' });
  }
  if (hasMoreVerses) {
    // D-103: lyric lines that the file gives the same number are kept as separate lines, never merged.
    const shared =
      sharedNumbers.size === 0
        ? ''
        : ` The file gives more than one lyric line the same number (${[...sharedNumbers].sort((a, b) => a - b).map((v) => `verse ${v}`).join(', ')}); all of them were kept as separate lines, in file order, and none was merged.`;
    notices.push({ level: 'info', kind: 'verses', text: moreVersesText(conventions.verses.value) + shared });
  }
  const splitParts = score.parts.filter((part) => part.split !== null);
  if (splitParts.length > 0) {
    // A keyboard part with one voice on each staff has no staff holding several voices (D-049).
    const severalVoices = splitParts.some((part) =>
      splitParts.some(
        (other) =>
          other !== part &&
          other.split?.sourceIndex === part.split?.sourceIndex &&
          other.split?.staff === part.split?.staff,
      ),
    );
    notices.push({
      level: 'info', kind: 'sharedStaff',
      text: severalVoices
        ? 'Some staves hold more than one voice. Each voice has its own line under its staff (such as 1a and 1b), as in the file. Lines are not given a Soprano, Alto, Tenor or Bass label unless the file says so.'
        : 'Some parts are written on two staves, such as a piano part. Each staff has its own line (such as 1a and 1b), as in the file, and no Soprano, Alto, Tenor or Bass label unless the file says so.',
    });
  }
  const playOrder = playOrderOf(score);
  const issueText = (kinds: PlayOrderIssueKind[]): string =>
    playOrder.issues
      .filter((i) => kinds.includes(i.kind))
      .map((i) => ` ${PLAY_ORDER_ISSUES[i.kind](score.parts[0]?.measures[i.measureIndex]?.number ?? String(i.measureIndex + 1))}`)
      .join('');
  if (score.repeatMeasures.length > 0) {
    const problems = issueText(['endingNumber', 'timesCapped', 'tooLong']);
    notices.push({
      level: 'warning', kind: 'repeats',
      text: `This score has repeat signs or alternate endings (${listMeasures(score.repeatMeasures)}). Playback follows them: repeated sections play again and each alternate ending plays on its own pass.${problems}`,
    });
  }
  const fermataNumbers = fermataPlaces(score);
  const fermataSkipped = score.skippedNotes?.fermatas ?? 0;
  if (fermataNumbers.length > 0 || fermataSkipped > 0) {
    const n = fermataNumbers.length;
    const where = n > 0 ? ` (${listMeasures([...new Set(fermataNumbers)])})` : '';
    const left = fermataSkipped > 0 ? ` ${fermataSkipped} more on grace or cue notes ${fermataSkipped === 1 ? 'is' : 'are'} not shown.` : '';
    notices.push({
      level: 'warning', kind: 'fermatas',
      text: `This score has ${n} ${n === 1 ? 'fermata' : 'fermatas'}${where}. They are shown in the compact notation but playback does not hold them: every note plays at its written length.${left}`,
    });
  }
  const navKinds: NavigationMark['kind'][] = ['segno', 'coda', 'dalsegno', 'dacapo', 'fine', 'tocoda'];
  const navMarks = measures.flatMap((m) => (m.marks ?? []).map((k) => ({ kind: k.kind, measure: m.number })));
  if (navMarks.length > 0) {
    const names = navKinds.filter((k) => navMarks.some((x) => x.kind === k)).map((k) => NAV_NAMES[k]);
    const problems = issueText(['noSegno', 'noCoda']);
    notices.push({
      level: 'warning', kind: 'navigation',
      text: `This score has navigation markings (${names.join(', ')}: ${listMeasures([...new Set(navMarks.map((x) => x.measure))])}). Playback follows the jumps they give, at the end of the measure that holds the D.C., D.S., Fine or To Coda.${problems}`,
    });
  }
  const pickups = inferredPickups(score);
  if (pickups.length > 0) {
    notices.push({
      level: 'info', kind: 'inferredPickup',
      text: `${pickups.join(' ')} Nothing was added or changed. If this is wrong, check the printed score.`,
    });
  }
  const notLabels = score.parts.map((part, p) => partLabel(part, positions[p] ?? p + 1, score.parts).fullName);
  const irregularNotice = irregularBarsNotice(score, notLabels);
  if (irregularNotice !== null) notices.push(irregularNotice);
  const noMetreNotice = noFixedMetreNotice(score, notLabels);
  if (noMetreNotice !== null) notices.push(noMetreNotice);
  const omitted = score.omittedParts ?? [];
  if (omitted.length > 0) {
    notices.push({
      level: 'warning', kind: 'partsSelected',
      text: `Only the Soprano, Alto, Tenor and Bass parts were imported. ${omitted.length === 1 ? 'This part was' : 'These parts were'} not read: ${omitted.join(', ')}. The file could not be imported whole, and nothing in those parts is shown or played.`,
    });
  }
  const hiddenEmpty = score.hiddenEmptyParts ?? [];
  if (hiddenEmpty.length > 0) {
    notices.push({
      level: 'info', kind: 'hiddenEmptyPart',
      text: `${hiddenEmpty.length === 1 ? 'This part is' : 'These parts are'} hidden in the file and ${hiddenEmpty.length === 1 ? 'has' : 'have'} no notes, so ${hiddenEmpty.length === 1 ? 'it was' : 'they were'} left out: ${hiddenEmpty.join(', ')}. Nothing was lost.`,
    });
  }
  const grace = score.skippedNotes?.graceNotes ?? 0;
  const cue = score.skippedNotes?.cueNotes ?? 0;
  if (grace > 0 || cue > 0) {
    const bits: string[] = [];
    if (grace > 0) bits.push(`${grace} grace ${grace === 1 ? 'note was' : 'notes were'} left out (not shown, not played)`);
    if (cue > 0) bits.push(`${cue} cue ${cue === 1 ? 'note is' : 'notes are'} shown and played as ${cue === 1 ? 'a rest' : 'rests'}`);
    const lost = score.skippedNotes?.lyrics ?? 0;
    if (lost > 0) bits.push(`${lost} lyric ${lost === 1 ? 'syllable' : 'syllables'} on ${lost === 1 ? 'it' : 'them'} ${lost === 1 ? 'is' : 'are'} not shown`);
    notices.push({ level: 'warning', kind: 'skippedNotes', text: `${bits.join('. ')}.` });
  }
  const sharedRests = sharedStaffRests(score);
  if (sharedRests.length > 0) {
    notices.push({
      level: 'info', kind: 'sharedStaffRest',
      text: `One written rest is shown and played for every voice of a shared staff in ${sharedRests.join('; ')}, because the file writes a single whole-measure rest there.`,
    });
  }
  const labels = score.parts.map((part, p) => partLabel(part, positions[p] ?? p + 1, score.parts).label);
  const implied = voiceTimeList(score, labels, (e) => e.kind === 'rest' && e.implied === true);
  if (implied.length > 0) {
    notices.push({
      level: 'info', kind: 'impliedVoiceRest',
      text: `Some voices write nothing where the other voices on their staff that write anything all rest (${implied.join('; ')}). Those beats are shown and played as rests.`,
    });
  }
  const unresolved = voiceTimeList(score, labels, (e) => e.kind === 'unresolved');
  if (unresolved.length > 0) {
    notices.push({
      level: 'warning', kind: 'unresolvedVoiceTime',
      text: `Playback is incomplete. The file writes no notes for some voices in places where another voice sings or nothing is written (${unresolved.join('; ')}). The voice may rest there or sing with another voice; the file does not say which. Those beats are marked ? and nothing is played for them. Check the printed score.`,
    });
  }
  return {
    summary: {
      title: score.title !== null && score.title.trim() !== '' ? score.title : 'Untitled score',
      measureCount,
      timeStated: !score.parts.every((p) => p.measures[0]?.timeStated === false),
      timeSignature: timeMeasure ? `${timeMeasure.timeSignature.beats}/${timeMeasure.timeSignature.beatType}` : null,
      key: firstMeasure ? summaryKeyText(keyMeasure ?? firstMeasure, transposedFrom) : null,
      ...(irregularMeasures > 0 ? { irregularMeasureCount: irregularMeasures } : {}),
      parts: score.parts.map((part, p) => ({
        id: part.id,
        name: partLabel(part, positions[p] ?? p + 1, score.parts).fullName,
        abbreviation: partLabel(part, positions[p] ?? p + 1, score.parts).label,
        controlName: controlName(part, positions[p] ?? p + 1, score.parts),
        playbackIncomplete: hasUnresolved(part),
      })),
    },
    notices,
    measures,
  };
}
