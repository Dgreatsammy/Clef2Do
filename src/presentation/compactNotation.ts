// Compact Tonic Sol-fa (Curwen) rules (D-053, as corrected). Pure; no React or DOM.
// This is the only place that knows the compact symbols. BeatCell and the tests both use it, so the
// text on screen and the text under test cannot drift apart.
//
// A duration symbol belongs to the NOTE BEFORE it. The compact line of a measure is the concatenation,
// in time order, of one token per event: the note letter(s) followed by that event's duration.
//
//   .    half a crotchet (quaver)       :    one crotchet
//   :.   one crotchet + quaver          :-   two crotchets (a minim)
//   :-:  three crotchets (dotted minim) :-:- four crotchets (semibreve)
//
// A crotchet is one quarter note in every time signature (durationTicks / divisionsPerQuarter).
// Any other duration is not defined by these rules. It is never rounded or dropped: it is written
// as the letter plus its exact length in crotchets in brackets, such as s(5) or s(5/2).
// Measure boundaries come from the score, never from the punctuation.
// Fermatas, barlines, repeats, endings and navigation marks (D-055) are annotations drawn beside the tokens;
// they are never part of the compact line, its tokens or the parser grammar.
import { COMPACT_SYLLABLES } from '../music/solfa/syllables.ts';
import type { ViewCell, ViewItem, ScoreView } from './scoreViewModel.ts';

export type NotationStyle = 'standard' | 'compact';
export const NOTATION_STYLES: readonly NotationStyle[] = ['standard', 'compact'];
export const DEFAULT_NOTATION_STYLE: NotationStyle = 'standard';

export function isNotationStyle(value: unknown): value is NotationStyle {
  return value === 'standard' || value === 'compact';
}

export const QUAVER_MARK = '.';
export const CROTCHET_MARK = ':';
export const DOTTED_CROTCHET_MARK = ':.';
export const MINIM_MARK = ':-';
/** Explicitly approved by the owner (D-053 amendment). */
export const DOTTED_MINIM_MARK = ':-:';
export const SEMIBREVE_MARK = ':-:-';
/** Inferred (D-053): classical practice leaves a rest blank; a visible mark keeps the duration attached. */
export const REST_MARK = '_';
export const UNRESOLVED_MARK = '?';
/** Exact status text for a pitch whose chromatic alteration has no approved syllable (D-054). Em dash included. */
export const NOT_YET_SUPPORTED_TEXT = 'Not yet supported — under consideration';

/** A length in crotchets as a reduced fraction. */
export interface Crotchets {
  num: number;
  den: number;
}

export function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) [x, y] = [y, x % y];
  return x === 0 ? 1 : x;
}

export function reduceFraction(num: number, den: number): Crotchets {
  const g = gcd(num, den);
  return { num: num / g, den: den / g };
}

/** The symbols for a length, or the bracket fallback (supported = false) for a length the rules do not define. */
export function durationSymbols(c: Crotchets): { text: string; supported: boolean } {
  const { num, den } = reduceFraction(c.num, c.den);
  if (num === 1 && den === 2) return { text: QUAVER_MARK, supported: true };
  if (num === 1 && den === 1) return { text: CROTCHET_MARK, supported: true };
  if (num === 3 && den === 2) return { text: DOTTED_CROTCHET_MARK, supported: true };
  if (num === 2 && den === 1) return { text: MINIM_MARK, supported: true };
  if (num === 3 && den === 1) return { text: DOTTED_MINIM_MARK, supported: true };
  if (num === 4 && den === 1) return { text: SEMIBREVE_MARK, supported: true };
  return { text: den === 1 ? `(${num})` : `(${num}/${den})`, supported: false };
}

const fractionText = (c: Crotchets): string => (c.den === 1 ? String(c.num) : `${c.num}/${c.den}`);

export const UNSUPPORTED_RULE_TEXT = 'the compact notation rules define only 1/2, 1, 1 1/2, 2, 3 and 4 crotchets';

/** Screen-reader and tooltip text for a duration. */
export function durationSpoken(c: Crotchets): string {
  const { num, den } = reduceFraction(c.num, c.den);
  if (num === 1 && den === 2) return 'half a crotchet';
  if (num === 1 && den === 1) return '1 crotchet';
  if (num === 3 && den === 2) return '1 and a half crotchets';
  if (num === 2 && den === 1) return '2 crotchets';
  if (num === 3 && den === 1) return '3 crotchets';
  if (num === 4 && den === 1) return '4 crotchets';
  return `duration of ${fractionText({ num, den })} crotchets; ${UNSUPPORTED_RULE_TEXT}`;
}

export interface CompactToken {
  kind: 'note' | 'rest' | 'unresolved' | 'held' | 'empty';
  /** Note letter(s) such as 's', 's/m' or 'F♯'; '_' for a rest; '?' for unresolved time. */
  letter: string;
  /** Duration symbols or bracket fallback; '' for unresolved time. */
  duration: string;
  /** False when the duration is one the rules do not define (the fallback is shown). */
  supported: boolean;
  /** Length of the event in crotchets; 0/1 for unresolved time. */
  crotchets: Crotchets;
  /** Index into cell.items; -1 for a token not backed by an item. */
  itemIndex: number;
  /** A tie starts at this note and the next event continues it (drawn as an arc, never as text). */
  tieStart: boolean;
  /** This note continues a tie from the previous event (drawn as an arc, never as text). */
  tieStop: boolean;
  /** The note's pitch has no approved sol-fa syllable (D-054); its letter name is shown. */
  pitchUnsupported: boolean;
}

function itemToken(item: ViewItem, itemIndex: number): CompactToken {
  if (item.kind === 'unresolved') {
    return { kind: 'unresolved', letter: UNRESOLVED_MARK, duration: '', supported: true, crotchets: item.crotchets, itemIndex, tieStart: false, tieStop: false, pitchUnsupported: false };
  }
  const { text, supported } = durationSymbols(item.crotchets);
  return {
    kind: item.kind,
    letter: item.kind === 'rest' ? REST_MARK : item.compact,
    duration: text,
    supported,
    crotchets: item.crotchets,
    itemIndex,
    tieStart: item.kind === 'note' && item.tieNext,
    tieStop: item.kind === 'note' && item.tied,
    pitchUnsupported: item.kind === 'note' && item.compactStatus === 'not-yet-supported',
  };
}

/**
 * The tokens drawn in one beat cell: one per event that STARTS in the cell, in time order.
 * A held cell (a long note that began earlier) and an empty cell have none; the duration is
 * already on the token of the note that began earlier.
 */
export function compactBeatTokens(cell: ViewCell): CompactToken[] {
  if (cell.kind === 'held' || cell.kind === 'empty') return [];
  if (cell.kind === 'unresolved') {
    return [{ kind: 'unresolved', letter: UNRESOLVED_MARK, duration: '', supported: true, crotchets: { num: 0, den: 1 }, itemIndex: -1, tieStart: false, tieStop: false, pitchUnsupported: false }];
  }
  return cell.items.map(itemToken);
}

export function compactBeatText(cell: ViewCell): string {
  return compactBeatTokens(cell)
    .map((t) => t.letter + t.duration)
    .join('');
}

/** One measure of one part: the beats' tokens with nothing between them. */
export function compactRowText(cells: readonly ViewCell[]): string {
  return cells.map(compactBeatText).join('');
}

/** How many notes and rests in the whole view have a duration the compact rules do not define. */
export function countUnsupportedDurations(view: ScoreView): number {
  let count = 0;
  for (const measure of view.measures) {
    for (const row of measure.rows) {
      for (const cell of row.cells) {
        for (const token of compactBeatTokens(cell)) if (!token.supported) count += 1;
      }
    }
  }
  return count;
}

export function unsupportedNotice(count: number): string {
  return `${count} ${count === 1 ? 'note or rest has a duration' : 'notes or rests have a duration'} the compact notation does not define (shown as (5) = 5 crotchets). Switch to Standard notation to see them as beats.`;
}

/** How many notes in the whole view have a chromatic alteration with no approved syllable (D-054). */
export function countUnsupportedPitches(view: ScoreView): number {
  let count = 0;
  for (const measure of view.measures) {
    for (const row of measure.rows) {
      for (const cell of row.cells) {
        for (const token of compactBeatTokens(cell)) if (token.pitchUnsupported) count += 1;
      }
    }
  }
  return count;
}

export function unsupportedPitchNotice(count: number): string {
  return `${count} ${count === 1 ? 'note uses a chromatic alteration that has' : 'notes use a chromatic alteration that has'} no approved sol-fa syllable yet: ${NOT_YET_SUPPORTED_TEXT}. They are shown by pitch name; the pitch, the score data and playback are unchanged.`;
}

/** Compact-only note for a score with minor measures; the shared (standard) minor notice is not shown in compact. */
export const MINOR_COMPACT_NOTICE = 'Minor keys are read Do-based on the minor tonic (natural minor: d r moh f s loh toh d).';

/** Shared notices that describe the STANDARD style's letter names and are not true for the compact style. */
export const STANDARD_ONLY_NOTICE_KINDS: readonly string[] = ['minor', 'chromatic'];

/** Approximate width of a beat in `ch`, so beats with several tokens or long lyrics get room (never clipped). */
function beatWidthCh(cell: ViewCell): number {
  let width = 0;
  for (const t of compactBeatTokens(cell)) {
    const lyric = t.itemIndex >= 0 ? (cell.items[t.itemIndex]?.lyric ?? '') : '';
    // Symbols are bold and up to 1.25rem, so each counts as about 1.3ch of the 1rem row font.
    // Each tie arc is about 0.8ch; a token of up to 3 syllable letters (moh, loh, toh) is covered by the length term.
    const arcs = (t.tieStart ? 0.8 : 0) + (t.tieStop ? 0.8 : 0);
    width += Math.max(Math.ceil((t.letter.length + t.duration.length) * 1.3 + arcs), Math.ceil(lyric.length * 0.8), 1);
  }
  return Math.max(2, width + 0.5);
}

/** Column widths (ch) shared by every part of a measure, so beats stay aligned between rows. */
export function compactColumnWidths(rows: readonly (readonly ViewCell[])[]): number[] {
  const count = rows.reduce((max, cells) => Math.max(max, cells.length), 0);
  const widths: number[] = [];
  for (let k = 0; k < count; k++) {
    let w = 2;
    for (const cells of rows) {
      const cell = cells[k];
      if (cell !== undefined) w = Math.max(w, beatWidthCh(cell));
    }
    widths.push(w);
  }
  return widths;
}

export interface ParsedEvent {
  letter: string;
  /** Octaves from the reference register read from the marks after the syllable (D-058); 0 for none and for a rest. */
  register: number;
  crotchets: Crotchets;
  rest: boolean;
}

export type ParseResult = { ok: true; events: ParsedEvent[] } | { ok: false; at: number; reason: string };


/** Duration groups, longest first, so ':-:-' is never read as ':-:' or ':-' plus something else. */
const DURATION_TABLE: readonly (readonly [string, Crotchets])[] = [
  [SEMIBREVE_MARK, { num: 4, den: 1 }],
  [DOTTED_MINIM_MARK, { num: 3, den: 1 }],
  [MINIM_MARK, { num: 2, den: 1 }],
  [DOTTED_CROTCHET_MARK, { num: 3, den: 2 }],
  [CROTCHET_MARK, { num: 1, den: 1 }],
  [QUAVER_MARK, { num: 1, den: 2 }],
];

/**
 * Reads a note-duration sequence such as `s:.f.m:-` or `d':s,:-`. Each token is a syllable (d r m f s l t, or de ri fi se le moh loh toh)
 * with optional register marks (a run of ' for octaves up or of , for octaves down, never mixed; D-058) or the
 * rest mark '_', then exactly one duration group, matched longest first: ':-:-' (4), ':-:' (3),
 * ':-' (2), ':.' (3/2), ':' (1), '.' (1/2), or a bracket fallback such as (5) or (5/2) for a length
 * the rules do not define. The group is consumed whole, so what follows must start a new token:
 * 's:-:-:' is s(4) then an error at the last ':', and 's:-:.' is s(3) then an error at '.'.
 * Anything else (a duration with no note
 * before it, a note with no duration, an unknown character) is an error at its index. Nothing is
 * skipped or guessed. Chords, letter names and '?' are not read.
 */
export function parseCompactNotation(text: string): ParseResult {
  const events: ParsedEvent[] = [];
  let i = 0;
  while (i < text.length) {
    const isRest = text.charAt(i) === REST_MARK;
    // Longest syllable first (COMPACT_SYLLABLES is ordered): 'moh' is never 'm' + 'oh', 'le' never 'l' + 'e'.
    const syllable = isRest ? REST_MARK : (COMPACT_SYLLABLES.find((x) => text.startsWith(x, i)) ?? '');
    const ch = syllable === '' ? text.charAt(i) : syllable;
    if (syllable === '') {
      const isDuration = ch === ':' || ch === '.' || ch === '(';
      const isMark = ch === "'" || ch === ',';
      const reason = isDuration
        ? `duration symbol "${ch}" has no note before it`
        : isMark
          ? i === 0 || events.length === 0
            ? `register mark "${ch}" has no note before it`
            : `register mark "${ch}" must come right after the note, before its duration`
          : `unknown character "${ch}"`;
      return { ok: false, at: i, reason };
    }
    i += syllable.length;
    // Register marks (D-058): a run of ONE kind straight after the syllable, before the duration. A rest has none.
    let register = 0;
    const markChar = text.charAt(i);
    if (markChar === "'" || markChar === ',') {
      if (isRest) return { ok: false, at: i, reason: `a rest has no register mark "${markChar}"` };
      let count = 0;
      while (text.charAt(i) === markChar) {
        count += 1;
        i += 1;
      }
      const next = text.charAt(i);
      if (next === "'" || next === ',') return { ok: false, at: i, reason: `register marks must not be mixed: "${next}" follows "${markChar}"` };
      register = markChar === "'" ? count : -count;
    }
    const rest = text.slice(i);
    let crotchets: Crotchets | null = null;
    let length = 0;
    const entry = DURATION_TABLE.find(([mark]) => rest.startsWith(mark));
    if (entry !== undefined) [crotchets, length] = [entry[1], entry[0].length];
    else if (rest.startsWith('(')) {
      const match = /^\((\d+)(?:\/(\d+))?\)/.exec(rest);
      if (match === null) return { ok: false, at: i, reason: 'malformed bracket duration' };
      const num = Number(match[1]);
      const den = match[2] === undefined ? 1 : Number(match[2]);
      if (num === 0 || den === 0) return { ok: false, at: i, reason: 'a bracket duration must be positive' };
      const reduced = reduceFraction(num, den);
      if (reduced.num !== num || reduced.den !== den) return { ok: false, at: i, reason: 'a bracket duration must be a reduced fraction' };
      if (durationSymbols(reduced).supported) return { ok: false, at: i, reason: `use the duration symbols, not brackets, for ${fractionText(reduced)} crotchets` };
      crotchets = reduced;
      length = match[0].length;
    }
    if (crotchets === null) return { ok: false, at: i, reason: `note "${ch}" has no duration` };
    events.push({ letter: ch, register, crotchets, rest: isRest });
    i += length;
  }
  return { ok: true, events };
}
