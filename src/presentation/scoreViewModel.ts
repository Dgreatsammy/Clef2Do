// Builds the plain, serialisable display structure for a Score (Req 3, Req 4).
// Pure TypeScript: no React or DOM. Components render this and contain no musical logic (D-004).
import { continuesTie } from '../music/ties.ts';
import type { KeySignature, Measure, NoteEvent, Part, Score, ScoreEvent } from '../music/types.ts';
import type { SolfaEvent, SolfaScore } from '../music/solfa/convert.ts';
import { extractLyrics } from '../music/lyrics.ts';
import type { SolfaConventions } from './conventions.ts';
import { formatNote } from './formatNote.ts';

export interface ViewItem {
  /** 'unresolved': time the file does not establish for this voice (D-044); never a rest. */
  kind: 'note' | 'rest' | 'unresolved';
  /** Syllable or letter name; empty for a rest or unresolved item. */
  text: string;
  /** Verse-1 lyric with hyphenation, or '' when none. */
  lyric: string;
  tied: boolean;
  /** True when `text` is a letter name rather than a sol-fa syllable. */
  letter: boolean;
  /** Why a letter name is shown; null for syllables and rests. */
  letterReason: 'minor' | 'microtonal' | 'chromatic' | null;
  /** Chords only (D-048): the letter reason of each tone that is shown as a letter name. */
  letterReasons?: ('minor' | 'microtonal' | 'chromatic')[];
  /** Octave number to display, or null while the octave is hidden (conventions.octave). */
  octave: number | null;
  /** Screen-reader text for the note. Rendered visually hidden by BeatCell. */
  ariaLabel: string;
  title?: string;
}

export interface ViewCell {
  beatIndex: number;
  /** 'unresolved': the whole cell is unresolved time (D-044). Mixed cells are 'notes' and show each item. */
  kind: 'notes' | 'held' | 'rest' | 'empty' | 'unresolved';
  items: ViewItem[];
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
  cells: ViewCell[];
}

export interface ViewMeasure {
  number: string;
  ariaLabel: string;
  rows: ViewRow[];
}

export interface ViewPart {
  id: string;
  name: string;
  abbreviation: string;
  /** True when the part has unresolved time (D-044), so its playback is not the complete part. */
  playbackIncomplete: boolean;
}

export interface ViewNotice {
  kind: 'modeAssumed' | 'minor' | 'keyChange' | 'chromatic' | 'microtonal' | 'verses' | 'sharedStaff' | 'sharedStaffLyrics' | 'sharedStaffRest' | 'repeats' | 'impliedVoiceRest' | 'unresolvedVoiceTime' | 'skippedNotes' | 'partsSelected';
  text: string;
}

export interface ScoreView {
  summary: {
    title: string;
    measureCount: number;
    /** e.g. "4/4"; null when the score has no measures. */
    timeSignature: string | null;
    /** e.g. "G major · Do = G" or "E minor"; null when the score has no measures. */
    key: string | null;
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

/** "G major", "E minor". Unknown mode is shown as major (assumed, see notices). */
export function keyName(key: KeySignature): string {
  const minor = key.mode === 'minor';
  const tonic = (minor ? MINOR_TONICS : MAJOR_TONICS)[key.fifths];
  if (tonic === undefined) {
    const count = Math.abs(key.fifths);
    const word = key.fifths > 0 ? 'sharp' : 'flat';
    return `${count} ${word}${count === 1 ? '' : 's'} (unusual key)`;
  }
  return `${tonic} ${minor ? 'minor' : 'major'}`;
}

/** "G major · Do = G"; minor keys have no "Do =" part (U-003). */
export function keySummaryText(key: KeySignature): string {
  if (key.mode === 'minor') return keyName(key);
  const tonic = MAJOR_TONICS[key.fifths];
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

function summaryKeyText(key: KeySignature, from: TransposedFrom | undefined): string {
  const text = keySummaryText(key);
  return from === undefined || from.semitones === 0 ? text : `${text} (from ${keyName(from.original)})`;
}

function sameKey(a: KeySignature, b: KeySignature): boolean {
  return a.fifths === b.fifths && a.mode === b.mode;
}

/**
 * 1-based position of each part's source in the MusicXML part-list. The two halves of a split
 * staff share their staff's number, so ordinary parts and split staves are numbered alike.
 */
function sourcePositions(parts: Part[]): number[] {
  let n = 0;
  return parts.map((part) => {
    if (part.split === null || part.split.order === 1) n += 1;
    return part.split === null ? n : part.split.sourceIndex + 1;
  });
}

/** "a" for the first voice of a shared staff, "b" for the second, and so on (D-042, D-044). */
function voiceLetter(order: number): string {
  return String.fromCharCode(96 + Math.min(Math.max(order, 1), 26));
}

function capital(text: string): string {
  return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

function partLabel(part: Part, position: number): { label: string; fullName: string; voice: ViewRow['voice'] } {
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
      label: `${staff}${voiceLetter(part.split.order)}`,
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

function hasLyrics(part: Part): boolean {
  return part.measures.some((m) => m.beatCells.some((c) => c.events.some((e) => e.kind === 'note' && e.lyrics.length > 0)));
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

/**
 * Names of the shared staves where one voice has lyrics and the other has none (D-042): the 1-based
 * source position ("1"), or "1, staff 2" for a staff of a multi-staff part (D-049). Voices are
 * compared only with the other voices of their own staff.
 */
function sharedStavesWithLyricsOnOneVoice(score: Score): { staves: string[]; twoVoicesOnly: boolean } {
  const byStaff = new Map<string, { order: number; flags: boolean[] }>();
  for (const part of score.parts) {
    if (part.split === null) continue;
    const key = part.split.staves > 1 ? `${part.split.sourceIndex + 1}, staff ${part.split.staff}` : String(part.split.sourceIndex + 1);
    const entry = byStaff.get(key) ?? { order: part.split.sourceIndex * 8 + part.split.staff, flags: [] };
    entry.flags.push(hasLyrics(part));
    byStaff.set(key, entry);
  }
  const staves: string[] = [];
  let twoVoicesOnly = true;
  for (const [key, { flags }] of [...byStaff.entries()].sort((x, y) => x[1].order - y[1].order)) {
    if (flags.length >= 2 && flags.some((f) => f) && flags.some((f) => !f)) {
      staves.push(key);
      if (flags.length !== 2) twoVoicesOnly = false;
    }
  }
  return { staves, twoVoicesOnly };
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
function tiedNotes(score: Score): Set<NoteEvent> {
  const tied = new Set<NoteEvent>();
  for (const part of score.parts) {
    let previous: ScoreEvent | null = null;
    for (const measure of part.measures) {
      for (const cell of measure.beatCells) {
        for (const event of cell.events) {
          if (event.kind === 'note' && continuesTie(previous, event)) tied.add(event);
          previous = event;
        }
      }
    }
  }
  return tied;
}

function separatorText(value: SolfaConventions['subBeatSeparator']['value']): string {
  switch (value) {
    case 'none':
      return '';
  }
}

/** Returns the function that maps a pitch octave to the octave number to display, or null. */
function octaveDisplay(value: SolfaConventions['octave']['value']): (octave: number) => number | null {
  switch (value) {
    case 'hidden':
      return () => null;
  }
}

function verseShown(value: SolfaConventions['verses']['value'], verse: number): boolean {
  switch (value) {
    case 'verse-1-only':
      return verse === 1;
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

/** Screen-reader text for unresolved time (D-044); also used by BeatCell. */
export const UNRESOLVED_LABEL = 'no note or visible rest written for this voice';
/** Tooltip for unresolved time (D-044); also used by BeatCell for whole unresolved cells. */
export const UNRESOLVED_TITLE = 'No note or visible rest is written here for this voice. It may rest or sing with another voice. Nothing is played.';

function buildCell(
  measure: Measure,
  beatIndexInArray: number,
  solfaEvents: SolfaEvent[],
  conventions: SolfaConventions,
  tied: Set<NoteEvent>,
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
      origin.events.some((e) => e.kind === 'note' && extractLyrics(e).some((l) => l.verse === 1));
    const value = underSyllable ? conventions.melisma.value : conventions.continuation.value;
    return { beatIndex: cell.beatIndex, kind: heldCellKind(value), items: [], separator };
  }

  const showOctave = octaveDisplay(conventions.octave.value);
  const items: ViewItem[] = [];
  cell.events.forEach((event, index) => {
    if (event.kind === 'unresolved') {
      // D-044: shown as unresolved, never as a rest and never as an empty beat. Consecutive pieces
      // (one span split into several note values) are shown as one marker.
      if (items[items.length - 1]?.kind === 'unresolved') return;
      items.push({
        kind: 'unresolved',
        text: '',
        lyric: '',
        tied: false,
        letter: false,
        letterReason: null,
        octave: null,
        ariaLabel: UNRESOLVED_LABEL,
        title: UNRESOLVED_TITLE,
      });
      return;
    }
    // A rest written in the file, or an implied rest where the whole staff is silent (D-044).
    if (event.kind === 'rest') {
      items.push({
        kind: 'rest',
        text: '',
        lyric: '',
        tied: false,
        letter: false,
        letterReason: null,
        octave: null,
        ariaLabel: 'rest',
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
      .filter((l) => verseShown(conventions.verses.value, l.verse))
      .map((l) => l.text)
      .join(' ');
    const isTied = tiedLabelShown(conventions.tieDisplay.value, tied.has(event));
    // The octave is not shown for a chord, whose tones may lie in different octaves (the octave
    // convention is 'hidden' only for now, so nothing is lost today).
    const octave = tones.length > 0 ? null : showOctave(event.pitch.octave);
    const parts = [tones.length > 0 ? `chord of ${shown.map((f) => f.ariaLabel).join(', ')}` : formatted.ariaLabel];
    if (octave !== null) parts.push(`octave ${octave}`);
    if (isTied) parts.push('tied from the previous note');
    if (lyric !== '') parts.push(`lyric ${lyric}`);
    const item: ViewItem = {
      kind: 'note',
      text: shown.map((f) => f.text).join(CHORD_SEPARATOR),
      lyric,
      tied: isTied,
      letter: shown.some((f) => f.kind === 'letter'),
      letterReason: shown.find((f) => f.letterReason !== undefined)?.letterReason ?? null,
      octave,
      ariaLabel: parts.join(', '),
    };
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
  const measureCount = score.parts.reduce((max, p) => Math.max(max, p.measures.length), 0);
  const tied = tiedNotes(score);

  const measures: ViewMeasure[] = [];
  const modeAssumedAt: string[] = [];
  const minorAt: string[] = [];
  const keyChanges: string[] = [];
  let hasChromatic = false;
  let hasMicrotonal = false;
  let hasMoreVerses = false;

  for (let m = 0; m < measureCount; m++) {
    const rows: ViewRow[] = [];
    let number: string | null = null;
    score.parts.forEach((part, p) => {
      const measure = part.measures[m];
      const solfaMeasure = solfa.parts[p]?.measures[m];
      if (measure === undefined || solfaMeasure === undefined) return;
      number ??= measure.number;
      const cells = measure.beatCells.map((_, k) =>
        buildCell(measure, k, solfaMeasure.beatCells[k]?.events ?? [], conventions, tied),
      );
      for (const cell of measure.beatCells) {
        for (const event of cell.events) {
          if (
            event.kind === 'note' &&
            event.lyrics.some((l) => !verseShown(conventions.verses.value, l.verse))
          ) {
            hasMoreVerses = true;
          }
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
      const { label, fullName, voice } = partLabel(part, positions[p] ?? p + 1);
      rows.push({ partId: part.id, label, fullName, voice, cells });
    });
    const shownNumber = number ?? String(m + 1);
    measures.push({ number: shownNumber, ariaLabel: `Measure ${shownNumber}`, rows });
  }

  // Key changes are read from the first part; the parts of a score share one key signature.
  if (firstPart !== undefined) {
    for (let m = 1; m < firstPart.measures.length; m++) {
      const previous = firstPart.measures[m - 1];
      const current = firstPart.measures[m];
      if (previous === undefined || current === undefined || sameKey(previous.activeKey, current.activeKey)) continue;
      keyChanges.push(keyChangeNotice(conventions.keyChange.value, current.activeKey, current.number));
    }
  }

  const notices: ViewNotice[] = [];
  if (modeAssumedAt.length > 0) {
    notices.push({
      kind: 'modeAssumed',
      text: 'This score does not say whether its key is major or minor, so major has been assumed.',
    });
  }
  if (minorAt.length > 0) {
    notices.push({
      kind: 'minor',
      text: `Sol-fa for minor keys is not available yet. Letter names are shown for ${listMeasures(minorAt)}.`,
    });
  }
  for (const text of keyChanges) notices.push({ kind: 'keyChange', text });
  if (hasChromatic) {
    notices.push({
      kind: 'chromatic',
      text: 'Some notes are shown as letter names, such as F♯, because the sol-fa syllables for chromatic notes are not decided yet.',
    });
  }
  if (hasMicrotonal) {
    notices.push({ kind: 'microtonal', text: 'Notes with microtones are shown as letter names.' });
  }
  if (hasMoreVerses) {
    notices.push({ kind: 'verses', text: moreVersesText(conventions.verses.value) });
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
      kind: 'sharedStaff',
      text: severalVoices
        ? 'Some staves hold more than one voice. Each voice is shown as its own part (such as 1a and 1b) without a Soprano, Alto, Tenor or Bass label, because the file does not say which voice is which.'
        : 'Some parts are written on two staves, such as a piano part. Each staff is shown as its own part (such as 1a and 1b) without a Soprano, Alto, Tenor or Bass label, because the file does not say which staff is which.',
    });
  }
  if (score.repeatMeasures.length > 0) {
    notices.push({
      kind: 'repeats',
      text: `This score has repeat signs or alternate endings (${listMeasures(score.repeatMeasures)}). Playback follows the written order: repeated sections are not played again and every ending is played in turn.`,
    });
  }
  const omitted = score.omittedParts ?? [];
  if (omitted.length > 0) {
    notices.push({
      kind: 'partsSelected',
      text: `Only the Soprano, Alto, Tenor and Bass parts were imported. ${omitted.length === 1 ? 'This part was' : 'These parts were'} not read: ${omitted.join(', ')}. The file could not be imported whole, and nothing in those parts is shown or played.`,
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
    notices.push({ kind: 'skippedNotes', text: `${bits.join('. ')}.` });
  }
  const sharedRests = sharedStaffRests(score);
  if (sharedRests.length > 0) {
    notices.push({
      kind: 'sharedStaffRest',
      text: `One written rest is shown and played for every voice of a shared staff in ${sharedRests.join('; ')}, because the file writes a single whole-measure rest there.`,
    });
  }
  const labels = score.parts.map((part, p) => partLabel(part, positions[p] ?? p + 1).label);
  const implied = voiceTimeList(score, labels, (e) => e.kind === 'rest' && e.implied === true);
  if (implied.length > 0) {
    notices.push({
      kind: 'impliedVoiceRest',
      text: `Some voices write nothing where the other voices on their staff that write anything all rest (${implied.join('; ')}). Those beats are shown and played as rests.`,
    });
  }
  const unresolved = voiceTimeList(score, labels, (e) => e.kind === 'unresolved');
  if (unresolved.length > 0) {
    notices.push({
      kind: 'unresolvedVoiceTime',
      text: `Playback is incomplete. The file writes no notes for some voices in places where another voice sings or nothing is written (${unresolved.join('; ')}). The voice may rest there or sing with another voice; the file does not say which. Those beats are marked ? and nothing is played for them. Check the printed score.`,
    });
  }
  const oneSided = sharedStavesWithLyricsOnOneVoice(score);
  if (oneSided.staves.length > 0) {
    const where = `On ${oneSided.staves.length === 1 ? 'staff' : 'staves'} ${oneSided.staves.join(', ')}`;
    notices.push({
      kind: 'sharedStaffLyrics',
      text: oneSided.twoVoicesOnly
        ? `${where}, this file attaches the lyrics to only one of the two voices, so the other voice is shown without words.`
        : `${where}, this file attaches the lyrics to only some of the voices, so the others are shown without words.`,
    });
  }

  return {
    summary: {
      title: score.title !== null && score.title.trim() !== '' ? score.title : 'Untitled score',
      measureCount,
      timeSignature: firstMeasure ? `${firstMeasure.timeSignature.beats}/${firstMeasure.timeSignature.beatType}` : null,
      key: firstMeasure ? summaryKeyText(firstMeasure.activeKey, transposedFrom) : null,
      parts: score.parts.map((part, p) => ({
        id: part.id,
        name: partLabel(part, positions[p] ?? p + 1).fullName,
        abbreviation: partLabel(part, positions[p] ?? p + 1).label,
        playbackIncomplete: hasUnresolved(part),
      })),
    },
    notices,
    measures,
  };
}
