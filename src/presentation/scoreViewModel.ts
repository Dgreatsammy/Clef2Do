// Builds the plain, serialisable display structure for a Score (Req 3, Req 4).
// Pure TypeScript: no React or DOM. Components render this and contain no musical logic (D-004).
import type { KeySignature, Measure, Part, Score } from '../music/types.ts';
import type { SolfaEvent, SolfaScore } from '../music/solfa/convert.ts';
import { extractLyrics } from '../music/lyrics.ts';
import type { SolfaConventions } from './conventions.ts';
import { formatNote } from './formatNote.ts';

export interface ViewItem {
  kind: 'note' | 'rest';
  /** Syllable or letter name; empty for a rest item. */
  text: string;
  /** Verse-1 lyric with hyphenation, or '' when none. */
  lyric: string;
  tied: boolean;
  /** True when `text` is a letter name rather than a sol-fa syllable. */
  letter: boolean;
  /** Why a letter name is shown; null for syllables and rests. */
  letterReason: 'minor' | 'microtonal' | 'chromatic' | null;
  /** Octave number to display, or null while the octave is hidden (conventions.octave). */
  octave: number | null;
  /** Screen-reader text for the note. Rendered visually hidden by BeatCell. */
  ariaLabel: string;
  title?: string;
}

export interface ViewCell {
  beatIndex: number;
  kind: 'notes' | 'held' | 'rest' | 'empty';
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
}

export interface ViewNotice {
  kind: 'modeAssumed' | 'minor' | 'keyChange' | 'chromatic' | 'microtonal' | 'verses' | 'sharedStaff' | 'sharedStaffLyrics' | 'sharedStaffRest' | 'repeats';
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

function partLabel(part: Part, position: number): { label: string; fullName: string; voice: ViewRow['voice'] } {
  // A voice split from a shared staff (D-042) has no SATB role. Its label is the staff's position
  // in the score plus a or b ("1a", "1b"), short enough for the row label and unique in the score.
  // The full name includes the staff number so two staves with the same part name stay distinct.
  if (part.split !== null) {
    const staff = part.split.sourceIndex + 1;
    const voice = `voice ${part.split.voice.slice(0, 10)}`;
    const name = part.name.trim();
    return {
      label: `${staff}${part.split.order === 1 ? 'a' : 'b'}`,
      fullName: name === '' ? `Staff ${staff}, ${voice}` : `${name} (staff ${staff}), ${voice}`,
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
    out.push(`staff ${s.sourceIndex + 1}, ${listMeasures(s.restFromOtherVoice)}`);
  }
  return out;
}

/** 1-based staff numbers of shared staves where one voice has lyrics and the other has none (D-042). */
function sharedStavesWithLyricsOnOneVoice(score: Score): number[] {
  const byStaff = new Map<number, boolean[]>();
  for (const part of score.parts) {
    if (part.split === null) continue;
    const list = byStaff.get(part.split.sourceIndex) ?? [];
    list.push(hasLyrics(part));
    byStaff.set(part.split.sourceIndex, list);
  }
  const out: number[] = [];
  for (const [index, flags] of [...byStaff.entries()].sort((a, b) => a[0] - b[0])) {
    if (flags.length === 2 && flags.some((f) => f) && flags.some((f) => !f)) out.push(index + 1);
  }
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

function tiedLabelShown(value: SolfaConventions['tieDisplay']['value'], tieStop: boolean): boolean {
  switch (value) {
    case 'syllable-with-tied-label':
      return tieStop;
  }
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

function buildCell(
  measure: Measure,
  beatIndexInArray: number,
  solfaEvents: SolfaEvent[],
  conventions: SolfaConventions,
): ViewCell {
  const cell = measure.beatCells[beatIndexInArray];
  if (cell === undefined) throw new RangeError('beat cell index out of range');
  const separator = separatorText(conventions.subBeatSeparator.value);

  if (cell.isContinuation) {
    const origin = measure.beatCells.find((c) => c.beatIndex === cell.originBeatIndex);
    const originIsRest =
      origin !== undefined && origin.events.length > 0 && origin.events.every((e) => e.kind === 'rest');
    if (originIsRest) {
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
    if (result === undefined || result.kind === 'rest') {
      throw new RangeError('sol-fa result does not match the score');
    }
    const formatted = formatNote(result, event.pitch, conventions);
    const lyric = extractLyrics(event)
      .filter((l) => verseShown(conventions.verses.value, l.verse))
      .map((l) => l.text)
      .join(' ');
    const tied = tiedLabelShown(conventions.tieDisplay.value, event.tieStop);
    const octave = showOctave(event.pitch.octave);
    const parts = [formatted.ariaLabel];
    if (octave !== null) parts.push(`octave ${octave}`);
    if (tied) parts.push('tied from the previous note');
    if (lyric !== '') parts.push(`lyric ${lyric}`);
    const item: ViewItem = {
      kind: 'note',
      text: formatted.text,
      lyric,
      tied,
      letter: formatted.kind === 'letter',
      letterReason: formatted.letterReason ?? null,
      octave,
      ariaLabel: parts.join(', '),
    };
    if (formatted.title !== undefined) item.title = formatted.title;
    items.push(item);
  });

  if (items.length === 0) return { beatIndex: cell.beatIndex, kind: 'empty', items, separator };
  const kind = items.some((i) => i.kind === 'note') ? 'notes' : restCellKind(conventions.restDisplay.value);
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
        buildCell(measure, k, solfaMeasure.beatCells[k]?.events ?? [], conventions),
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
          if (i.letterReason === 'chromatic') hasChromatic = true;
          if (i.letterReason === 'microtonal') hasMicrotonal = true;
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
  if (score.parts.some((part) => part.split !== null)) {
    notices.push({
      kind: 'sharedStaff',
      text: 'Some staves hold two voices. Each voice is shown as its own part (such as 1a and 1b) without a Soprano, Alto, Tenor or Bass label, because the file does not say which voice is which.',
    });
  }
  if (score.repeatMeasures.length > 0) {
    notices.push({
      kind: 'repeats',
      text: `This score has repeat signs or alternate endings (${listMeasures(score.repeatMeasures)}). Playback follows the written order: repeated sections are not played again and every ending is played in turn.`,
    });
  }
  const sharedRests = sharedStaffRests(score);
  if (sharedRests.length > 0) {
    notices.push({
      kind: 'sharedStaffRest',
      text: `One written rest is shown and played for both voices of a shared staff in ${sharedRests.join('; ')}, because the file writes a single whole-measure rest there.`,
    });
  }
  const oneSided = sharedStavesWithLyricsOnOneVoice(score);
  if (oneSided.length > 0) {
    notices.push({
      kind: 'sharedStaffLyrics',
      text: `On ${oneSided.length === 1 ? 'staff' : 'staves'} ${oneSided.join(', ')}, this file attaches the lyrics to only one of the two voices, so the other voice is shown without words.`,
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
      })),
    },
    notices,
    measures,
  };
}
