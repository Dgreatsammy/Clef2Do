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
  ariaLabel: string;
  title?: string;
}

export interface ViewCell {
  beatIndex: number;
  kind: 'notes' | 'held' | 'rest' | 'empty';
  items: ViewItem[];
  ariaLabel: string;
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
  kind: 'modeAssumed' | 'minor' | 'keyChange' | 'chromatic' | 'verses';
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
  if (tonic === undefined) return `${key.fifths} sharps or flats`;
  return `${tonic} ${minor ? 'minor' : 'major'}`;
}

/** "G major · Do = G"; minor keys have no "Do =" part (U-003). */
export function keySummaryText(key: KeySignature): string {
  if (key.mode === 'minor') return keyName(key);
  const tonic = MAJOR_TONICS[key.fifths];
  return tonic === undefined ? keyName(key) : `${keyName(key)} · Do = ${tonic}`;
}

function sameKey(a: KeySignature, b: KeySignature): boolean {
  return a.fifths === b.fifths && a.mode === b.mode;
}

function partLabel(part: Part): { label: string; fullName: string; voice: ViewRow['voice'] } {
  if (part.voice === null) return { label: part.name, fullName: part.name, voice: null };
  return { label: VOICE_ABBREVIATION[part.voice], fullName: part.voice, voice: VOICE_ABBREVIATION[part.voice] };
}

function listMeasures(numbers: string[]): string {
  const shown = numbers.slice(0, 8).join(', ');
  const rest = numbers.length - 8;
  return rest > 0 ? `${shown} and ${rest} more` : shown;
}

function describeItems(items: ViewItem[]): string {
  return items.map((i) => i.ariaLabel).join(', then ');
}

function buildCell(
  measure: Measure,
  beatIndexInArray: number,
  solfaEvents: SolfaEvent[],
  conventions: SolfaConventions,
): ViewCell {
  const cell = measure.beatCells[beatIndexInArray];
  if (cell === undefined) throw new RangeError('beat cell index out of range');
  const beatLabel = `Beat ${cell.beatIndex + 1}`;

  if (cell.isContinuation) {
    const origin = measure.beatCells.find((c) => c.beatIndex === cell.originBeatIndex);
    const originIsRest =
      origin !== undefined && origin.events.length > 0 && origin.events.every((e) => e.kind === 'rest');
    return originIsRest
      ? { beatIndex: cell.beatIndex, kind: 'rest', items: [], ariaLabel: `${beatLabel}: rest` }
      : { beatIndex: cell.beatIndex, kind: 'held', items: [], ariaLabel: `${beatLabel}: held` };
  }

  const items: ViewItem[] = [];
  cell.events.forEach((event, index) => {
    if (event.kind === 'rest') {
      items.push({ kind: 'rest', text: '', lyric: '', tied: false, letter: false, ariaLabel: 'rest' });
      return;
    }
    const result = solfaEvents[index];
    if (result === undefined || result.kind === 'rest') {
      throw new RangeError('sol-fa result does not match the score');
    }
    const formatted = formatNote(result, event.pitch, conventions);
    const lyric = extractLyrics(event)
      .filter((l) => l.verse === 1)
      .map((l) => l.text)
      .join(' ');
    const tied = event.tieStop;
    const parts = [formatted.ariaLabel];
    if (tied) parts.push('tied from the previous note');
    if (lyric !== '') parts.push(`lyric ${lyric}`);
    const item: ViewItem = {
      kind: 'note',
      text: formatted.text,
      lyric,
      tied,
      letter: formatted.kind === 'letter',
      ariaLabel: parts.join(', '),
    };
    if (formatted.title !== undefined) item.title = formatted.title;
    items.push(item);
  });

  if (items.length === 0) {
    return { beatIndex: cell.beatIndex, kind: 'empty', items, ariaLabel: `${beatLabel}: no note` };
  }
  const kind = items.some((i) => i.kind === 'note') ? 'notes' : 'rest';
  return { beatIndex: cell.beatIndex, kind, items, ariaLabel: `${beatLabel}: ${describeItems(items)}` };
}

export function buildScoreView(score: Score, solfa: SolfaScore, conventions: SolfaConventions): ScoreView {
  const firstPart = score.parts[0];
  const firstMeasure = firstPart?.measures[0];
  const measureCount = score.parts.reduce((max, p) => Math.max(max, p.measures.length), 0);

  const measures: ViewMeasure[] = [];
  const modeAssumedAt: string[] = [];
  const minorAt: string[] = [];
  const keyChanges: string[] = [];
  let hasChromatic = false;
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
          if (event.kind === 'note' && event.lyrics.some((l) => l.verse > 1)) hasMoreVerses = true;
        }
      }
      for (const c of cells) {
        if (c.items.some((i) => i.letter) && measure.activeKey.mode !== 'minor') hasChromatic = true;
      }
      if (measure.activeKey.mode === 'unknown' && !modeAssumedAt.includes(measure.number)) {
        modeAssumedAt.push(measure.number);
      }
      if (measure.activeKey.mode === 'minor' && !minorAt.includes(measure.number)) minorAt.push(measure.number);
      const { label, fullName, voice } = partLabel(part);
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
      keyChanges.push(`Key changes to ${keyName(current.activeKey)} at measure ${current.number}.`);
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
      text: `Sol-fa for minor keys is not available yet. Letter names are shown for measures ${listMeasures(minorAt)}.`,
    });
  }
  for (const text of keyChanges) notices.push({ kind: 'keyChange', text });
  if (hasChromatic) {
    notices.push({
      kind: 'chromatic',
      text: 'Some notes are shown as letter names, such as F♯, because the sol-fa syllables for chromatic notes are not decided yet.',
    });
  }
  if (hasMoreVerses) {
    notices.push({ kind: 'verses', text: 'This score has more than one verse. Only verse 1 is shown.' });
  }

  return {
    summary: {
      title: score.title !== null && score.title.trim() !== '' ? score.title : 'Untitled score',
      measureCount,
      timeSignature: firstMeasure ? `${firstMeasure.timeSignature.beats}/${firstMeasure.timeSignature.beatType}` : null,
      key: firstMeasure ? keySummaryText(firstMeasure.activeKey) : null,
      parts: score.parts.map((part) => ({
        id: part.id,
        name: partLabel(part).fullName,
        abbreviation: partLabel(part).label,
      })),
    },
    notices,
    measures,
  };
}
