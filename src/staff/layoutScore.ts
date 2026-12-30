// Staff layout of a whole Score: staves, measure widths, system wrapping and vertical placement (FEAT-003).
// Pure TypeScript, no React or DOM. Units are staff spaces (the distance between two staff lines).
import type { Measure, Part, Pitch, Score, TimeSignature } from '../music/types.ts';
import { UNIT, analyzeVoice, leftRoom, lyricWidth, placeVoiceMeasure, rightRoom, shareAccidentals } from './layoutPart.ts';
import { sourceVoiceLabel } from '../music/satb/sourceVoiceLabel.ts';
import { expectedLengthText, shortLengthLabel, writtenLengthText } from '../music/rhythm/irregular.ts';
import { formatTimeSignature } from '../music/rhythm/timeSignature.ts';
import type { EventInfo, PlacedBeam, PlacedEvent, PlacedNote, VoiceMeasure, VoiceSpec } from './layoutPart.ts';
import { HEAD_HALF_WIDTH } from './glyphs.ts';
import { barRoom, boundaryKind, edgeKind, endingSpans, lineEndKind, lineStartKind, measureBars } from './barlines.ts';
import type { BarKind, EndingSpan } from './barlines.ts';
import { TREBLE, cancellationMarks, keySignatureMarks } from './staffGeometry.ts';
import type { SignatureMark, StaffClef } from './staffGeometry.ts';

// ---- staves ------------------------------------------------------------------------------------

export interface StaveSpec {
  voices: VoiceSpec[];
  /** Short name drawn at the left of each system when there are several staves. */
  label: string;
  /** Source part id when the staff belongs to a multi-staff part (a keyboard), else null. */
  keyboardOf: string | null;
}

const VOICE_LETTER = { Soprano: 'S', Alto: 'A', Tenor: 'T', Bass: 'B' } as const;

function partLabel(part: Part, parts: readonly Part[]): string {
  const fromSource = sourceVoiceLabel(part, parts);
  if (fromSource !== null) return fromSource;
  if (part.voice !== null) return VOICE_LETTER[part.voice];
  const name = part.name.trim();
  return name === '' ? '' : name.length <= 4 ? name : `${name.slice(0, 3)}.`;
}

/**
 * One staff per part, except that voices written on one staff of the source (D-042) share a staff. The selected
 * parts keep the order of the score.
 */
export function groupStaves(score: Score, partIndices?: number[]): StaveSpec[] {
  const chosen = (partIndices ?? score.parts.map((_, i) => i)).filter((i) => score.parts[i] !== undefined).sort((a, b) => a - b);
  const staves: StaveSpec[] = [];
  const byKey = new Map<string, StaveSpec>();
  for (const partIndex of chosen) {
    const part = score.parts[partIndex] as Part;
    const key = part.split === null ? `part:${partIndex}` : `split:${part.split.sourceId}|${part.split.staff}`;
    let stave = byKey.get(key);
    if (stave === undefined) {
      stave = { voices: [], label: '', keyboardOf: part.split !== null && part.split.staves > 1 ? part.split.sourceId : null };
      byKey.set(key, stave);
      staves.push(stave);
    }
    stave.voices.push({ part, partIndex, number: stave.voices.length + 1, count: 0 });
  }
  for (const stave of staves) {
    for (const v of stave.voices) v.count = stave.voices.length;
    // A label shared by several voices (the same part name for each) is drawn once, not "Mus./Mus./Mus." (D-085).
    stave.label = [...new Set(stave.voices.map((v) => partLabel(v.part, score.parts)).filter((l) => l !== ''))].join('/');
  }
  return staves;
}

// ---- layout types ------------------------------------------------------------------------------

/** One beats / beat-type pair of a composite meter such as 3/4 + 2/8, drawn stacked at `x`; a plus sign is drawn between neighbours (at `pluses`). */
export interface TimePair {
  x: number;
  numerator: string;
  beatType: number;
}

/** The pairs of a composite meter as written ("3/4 + 2/8", "3+2/8 + 3/4"), or undefined for a meter that is one pair. */
function compositePairs(label: string): { numerator: string; beatType: number }[] | undefined {
  if (!label.includes(' + ')) return undefined;
  const pairs: { numerator: string; beatType: number }[] = [];
  for (const text of label.split(' + ')) {
    const m = /^([\d+]+)\/(\d+)$/.exec(text);
    if (m === null) return undefined;
    pairs.push({ numerator: m[1] as string, beatType: Number(m[2]) });
  }
  return pairs;
}

export interface PrefixLayout {
  clef: { x: number; clef: StaffClef; small: boolean } | null;
  key: { x: number; marks: (SignatureMark & { x: number })[] } | null;
  /** `numerator` is set for an additive meter written over one beat type, such as "3+2" over 8 (D5); `beats` is then the whole measure. */
  time: { x: number; beats: number; beatType: number; numerator?: string; pairs?: TimePair[]; pluses?: number[] } | null;
}

export interface MeasureStaveLayout {
  events: PlacedEvent[];
  beams: PlacedBeam[];
  clefChanges: { x: number; clef: StaffClef }[];
  lyrics: { x: number; text: string }[];
  prefix: PrefixLayout;
  /** Highest and lowest y reached, from the top line of the staff. */
  top: number;
  bottom: number;
}

export interface NavLabel {
  text: string;
  x: number;
  anchor: 'start' | 'end';
}

export interface MeasureLayout {
  index: number;
  number: string;
  /** x of the left edge (the previous barline), of the first note area and of the right barline. */
  x: number;
  contentX: number;
  right: number;
  staves: MeasureStaveLayout[];
  /** Barline at the right edge as drawn in this system. */
  endBar: BarKind;
  ending?: EndingSpan;
  /** Whether this measure's number is written above it (the first measure of each system after the very first). */
  showNumber: boolean;
  nav: NavLabel[];
  /** Beat cells of the first stave's first voice: used only to answer the playback highlight. */
  beatCount: number;
  /** Set when a part's bar here was read as written and does not match its time signature (D-090): a short label and the full sentence. */
  length?: { text: string; title: string };
}

export interface TieArc {
  x1: number;
  x2: number;
  /** y of the end points, from the top line of the stave. */
  y: number;
  side: 'above' | 'below';
  /** True when the arc starts or ends outside the system (a tie over a system break). */
  open: 'start' | 'end' | null;
}

export interface SystemStaveLayout {
  /** y of the top line, from the top of the system. */
  y: number;
  /** y of the lyric baseline, or null when the stave has no lyric here. */
  lyricY: number | null;
  ties: TieArc[];
}

export interface SystemLayout {
  index: number;
  y: number;
  height: number;
  x: number;
  width: number;
  staves: SystemStaveLayout[];
  measures: MeasureLayout[];
  /** Repeat start drawn at the left edge of the system, else null. */
  startBar: BarKind | null;
  /** x of the system's first barline (after any repeat sign). */
  barX: number;
  /** y above the top stave where endings and numbers are placed. */
  endingY: number;
  numberY: number;
}

export interface StaffLayout {
  staves: StaveSpec[];
  /** Brace for a multi-staff part, bracket for other groups of staves, none for one staff. */
  group: 'none' | 'bracket' | 'brace';
  /** Width reserved at the left for labels and the bracket. */
  gutter: number;
  systems: SystemLayout[];
  width: number;
  height: number;
}

// ---- measure analysis --------------------------------------------------------------------------

interface StaveMeasure {
  clef: StaffClef;
  key: number;
  time: TimeSignature;
  /** True when the file gives this part no fixed metre here (senza misura, D-090): no time signature is drawn. */
  noTime: boolean;
  voices: (VoiceMeasure | undefined)[];
  clefChanges: { onset: number; clef: StaffClef }[];
}

interface MeasureData {
  index: number;
  number: string;
  staves: StaveMeasure[];
  /** Onsets in order with their x relative to the start of the note area. */
  onsetX: Map<number, number>;
  natural: number;
  endUnits: number;
  /** Width, in staff spaces, of the barline room on each side is added by the caller. */
  right: BarKind;
  left: BarKind | undefined;
  sourceMeasures: Measure[];
}

const gap = (quarters: number): number => 2.6 + 3.6 * Math.sqrt(Math.max(0, quarters));

const CLEF_WIDTH = { G: 3.6, F: 4.0, C: 3.6, percussion: 2.4, none: 0 } as const;
const SMALL_CLEF = 3.0;
const TIME_WIDTH = 3.0;
const KEY_STEP = 1.0;

function expectedUnits(time: TimeSignature): number {
  return Math.round((time.beats * 4 * UNIT) / time.beatType);
}

function spaceOnsets(stavesData: StaveMeasure[], endUnits: number): { onsetX: Map<number, number>; natural: number; centered: boolean } {
  interface Room {
    left: number;
    right: number;
    half: number;
  }
  const rooms = new Map<number, Room>();
  const touch = (onset: number): Room => {
    let r = rooms.get(onset);
    if (r === undefined) {
      r = { left: 0.9, right: 0.9, half: 0 };
      rooms.set(onset, r);
    }
    return r;
  };
  let anyMeasureRest = false;
  for (const sm of stavesData) {
    for (const vm of sm.voices) {
      for (const info of vm?.events ?? []) {
        if (info.measureRest) {
          anyMeasureRest = true;
          continue;
        }
        const r = touch(info.onset);
        r.left = Math.max(r.left, leftRoom(info));
        r.right = Math.max(r.right, rightRoom(info));
        r.half = Math.max(r.half, lyricWidth(info.lyric) / 2);
      }
    }
    for (const c of sm.clefChanges) {
      const r = touch(c.onset);
      r.left = Math.max(r.left, SMALL_CLEF);
    }
  }
  const onsets = [...rooms.keys()].sort((a, b) => a - b);
  const onsetX = new Map<number, number>();
  if (onsets.length === 0) return { onsetX, natural: anyMeasureRest ? 10 : 8, centered: true };
  let x = Math.max(1.3, (rooms.get(onsets[0] as number) as Room).left + 1.0);
  onsetX.set(onsets[0] as number, x);
  for (let i = 0; i + 1 < onsets.length; i++) {
    const a = rooms.get(onsets[i] as number) as Room;
    const b = rooms.get(onsets[i + 1] as number) as Room;
    const quarters = ((onsets[i + 1] as number) - (onsets[i] as number)) / UNIT;
    x += Math.max(gap(quarters), a.right + b.left + 0.5, a.half + b.half + 0.7);
    onsetX.set(onsets[i + 1] as number, x);
  }
  const last = onsets[onsets.length - 1] as number;
  const lastRoom = rooms.get(last) as Room;
  const tail = Math.max(gap(Math.max(0, endUnits - last) / UNIT), lastRoom.right + 1.0, lastRoom.half + 0.6);
  return { onsetX, natural: Math.max(6, x + tail), centered: false };
}

function analyzeMeasures(staves: StaveSpec[], measureCount: number, voiceMeasures: VoiceMeasure[][][]): MeasureData[] {
  const out: MeasureData[] = [];
  for (let m = 0; m < measureCount; m++) {
    const stavesData: StaveMeasure[] = staves.map((_, k) => {
      const vms = (voiceMeasures[k] as VoiceMeasure[][]).map((v) => v[m]);
      const first = vms[0] ?? vms.find((v) => v !== undefined);
      if (first === undefined) {
        // This staff has no measure here (a shorter part): keep the last clef, key and time and draw nothing.
        const before = out[m - 1]?.staves[k];
        return before === undefined ? { clef: TREBLE, key: 0, time: { beats: 4, beatType: 4 }, noTime: false, voices: vms, clefChanges: [] } : { ...before, voices: vms, clefChanges: [] };
      }
      const changes = first.clefChanges
        .map((c) => ({ onset: first.events[c.eventIndex]?.onset ?? -1, clef: c.clef }))
        .filter((c) => c.onset >= 0);
      return { clef: first.clef, key: first.key.fifths, time: first.time, noTime: first.measure.senzaMisura === true, voices: vms, clefChanges: changes };
    });
    const present = stavesData.flatMap((s) => s.voices).filter((v): v is VoiceMeasure => v !== undefined);
    const firstPresent = present[0];
    const written = Math.max(0, ...present.map((v) => v.total));
    const endUnits = written > 0 ? written : firstPresent === undefined ? 0 : expectedUnits(firstPresent.time);
    const spacing = spaceOnsets(stavesData, endUnits);
    const sourceMeasures = present.map((v) => v.measure);
    out.push({
      index: m,
      number: firstPresent?.measure.number ?? String(m + 1),
      staves: stavesData,
      onsetX: spacing.onsetX,
      natural: spacing.natural,
      endUnits,
      right: 'single',
      left: undefined,
      sourceMeasures,
    });
  }
  return out;
}

/** The label of a measure where a part's bar was read as written and does not match its time signature (D-090). */
function irregularLength(data: MeasureData): { text: string; title: string } | undefined {
  const m = data.sourceMeasures.find((x) => x.irregular !== undefined);
  if (m === undefined) return undefined;
  const same = data.sourceMeasures.every((x) => x.irregular?.writtenTicks === m.irregular?.writtenTicks && x.divisionsPerQuarter === m.divisionsPerQuarter);
  return same
    ? { text: shortLengthLabel(m), title: `This bar adds up to ${writtenLengthText(m)}, but ${formatTimeSignature(m.timeSignature)} has ${expectedLengthText(m)}. It is shown and played as written.` }
    : { text: 'lengths differ', title: 'The parts write this bar at different lengths. Each is shown as written and nothing was added.' };
}

// ---- prefixes (clef, key, time) ------------------------------------------------------------------

const PLUS_WIDTH = 1.3;

function keyWidth(count: number): number {
  return count === 0 ? 0 : count * KEY_STEP + 0.7;
}

/** What is drawn at the start of a measure on one stave, and how wide it is. */
function prefixFor(data: MeasureData, previous: MeasureData | undefined, k: number, firstInSystem: boolean): { layout: PrefixLayout; width: number } {
  const sm = data.staves[k] as StaveMeasure;
  const prev = previous?.staves[k];
  const layout: PrefixLayout = { clef: null, key: null, time: null };
  let x = 0.4;
  const prevClefEnd = prev === undefined ? undefined : (prev.clefChanges[prev.clefChanges.length - 1]?.clef ?? prev.clef);
  const clefChanged = prevClefEnd === undefined || prevClefEnd.glyph !== sm.clef.glyph || prevClefEnd.bottom !== sm.clef.bottom;
  if ((firstInSystem || clefChanged) && sm.clef.glyph !== 'none') {
    const small = !firstInSystem;
    const w = small ? SMALL_CLEF : CLEF_WIDTH[sm.clef.glyph];
    layout.clef = { x: x + (small ? 1.2 : 1.5), clef: sm.clef, small };
    x += w;
  }
  const marks = keySignatureMarks(sm.key, sm.clef);
  const showKey = firstInSystem ? marks.length > 0 : prev !== undefined && prev.key !== sm.key;
  if (showKey) {
    x += 0.3;
    const naturals = firstInSystem || prev === undefined ? [] : cancellationMarks(prev.key, sm.key, sm.clef);
    const all = [...naturals, ...marks];
    layout.key = { x, marks: all.map((mk, i) => ({ ...mk, x: x + 0.5 + i * KEY_STEP })) };
    x += keyWidth(all.length) + 0.1;
  }
  const timeChanged = prev === undefined || prev.time.beats !== sm.time.beats || prev.time.beatType !== sm.time.beatType || formatTimeSignature(prev.time) !== formatTimeSignature(sm.time);
  if (timeChanged && !sm.noTime) {
    x += 0.5;
    // An additive meter over one beat type is drawn as "3+2" over 8; a composite one (3/4 + 2/8) as its pairs, each stacked,
    // with a plus between them, as written.
    const composite = sm.time.additive === undefined ? undefined : compositePairs(sm.time.additive.label);
    if (composite !== undefined) {
      const widths = composite.map((p) => Math.max(TIME_WIDTH, 1.5 * p.numerator.length));
      const pairs: TimePair[] = [];
      const pluses: number[] = [];
      let at = x;
      composite.forEach((p, i) => {
        pairs.push({ x: at + (widths[i] as number) * 0.4, numerator: p.numerator, beatType: p.beatType });
        at += widths[i] as number;
        if (i < composite.length - 1) {
          pluses.push(at + PLUS_WIDTH * 0.4);
          at += PLUS_WIDTH;
        }
      });
      layout.time = { x: x + (at - x) * 0.4, beats: sm.time.beats, beatType: sm.time.beatType, pairs, pluses };
      x = at;
      return { layout, width: x + 0.3 };
    }
    const numerator = sm.time.additive !== undefined && !sm.time.additive.label.includes(' ') ? sm.time.additive.groups.join('+') : undefined;
    const width = numerator === undefined ? TIME_WIDTH : Math.max(TIME_WIDTH, 1.5 * numerator.length);
    layout.time = { x: x + width * 0.4, beats: sm.time.beats, beatType: sm.time.beatType, ...(numerator === undefined ? {} : { numerator }) };
    x += width;
  }
  return { layout, width: x > 0.4 ? x + 0.3 : 0 };
}

// ---- layout --------------------------------------------------------------------------------------

export interface LayoutOptions {
  /** Available width in staff spaces. */
  width: number;
  /** Indices into Score.parts to draw; all parts when omitted. */
  partIndices?: number[];
  /** The score before transposition. Parts without a clef take their default clef from it, so a key shift does not change the clef. */
  clefScore?: Score;
}

/** Staff size in pixels per staff space: smaller on narrow screens so more of a bar fits. */
export function spacePixels(width: number): number {
  return width < 520 ? 7.5 : 9;
}

/** Smallest staff size (pixels per staff space) the fit below shrinks to. */
const MIN_SPACE_PIXELS = 5.5;

/**
 * Lays out for a container width in pixels. When one measure is wider than a line (a dense bar on a phone), the staff
 * is drawn a little smaller, down to MIN_SPACE_PIXELS, so that the line fits without sideways scrolling; below that
 * size the line may still be wider than the container and the view scrolls.
 */
export function layoutForPixels(score: Score, pixels: number, partIndices?: number[], clefScore?: Score): { layout: StaffLayout; sp: number } {
  let sp = spacePixels(pixels);
  for (;;) {
    const layout = layoutScore(score, { width: pixels / sp, ...(partIndices === undefined ? {} : { partIndices }), ...(clefScore === undefined ? {} : { clefScore }) });
    if (layout.width <= pixels / sp + 1e-6 || sp <= MIN_SPACE_PIXELS) return { layout, sp };
    sp = Math.max(MIN_SPACE_PIXELS, sp * 0.92);
  }
}

const SYSTEM_GAP = 3.0;
const MARGIN_RIGHT = 0.6;

function groupKind(staves: StaveSpec[]): StaffLayout['group'] {
  if (staves.length < 2) return 'none';
  const id = staves[0]?.keyboardOf;
  return id !== null && id !== undefined && staves.every((s) => s.keyboardOf === id) ? 'brace' : 'bracket';
}

interface Slot {
  data: MeasureData;
  fixedFirst: number;
  fixedMid: number;
  startRoomMid: number;
  endRoom: number;
}

/** Lays out the whole score for an available width (in staff spaces). */
export function layoutScore(score: Score, options: LayoutOptions): StaffLayout {
  const staves = groupStaves(score, options.partIndices);
  const group = groupKind(staves);
  const gutter = staves.length < 2 ? 0.4 : Math.max(0, ...staves.map((s) => s.label.length)) * 0.95 + (group === 'none' ? 0.6 : 2.6);
  const voiceMeasures = staves.map((s) => s.voices.map((v) => analyzeVoice(v, options.clefScore?.parts[v.partIndex])));
  for (const s of voiceMeasures) shareAccidentals(s);
  const measureCount = Math.max(0, ...voiceMeasures.flatMap((s) => s.map((v) => v.length)));
  if (staves.length === 0 || measureCount === 0) return { staves, group, gutter, systems: [], width: options.width, height: 0 };

  const datas = analyzeMeasures(staves, measureCount, voiceMeasures);
  // One barline between each pair of measures; a final barline closes the score.
  const edges = datas.map((d) => ({ left: edgeKind(d.sourceMeasures, 'left'), right: edgeKind(d.sourceMeasures, 'right') }));
  const boundaries: BarKind[] = datas.map((_, i) => {
    const kind = boundaryKind(edges[i]?.right, edges[i + 1]?.left);
    return i === datas.length - 1 && (kind === 'single' || edges[i]?.right === undefined) ? 'final' : kind;
  });
  const startKind = edges[0]?.left;
  datas.forEach((d, i) => {
    d.right = boundaries[i] as BarKind;
    d.left = i === 0 ? startKind : boundaries[i - 1];
  });
  const spans = endingSpans(datas.map((d) => measureBars(d.sourceMeasures)));

  const avail = Math.max(10, options.width - gutter - MARGIN_RIGHT);
  const slots: Slot[] = datas.map((data, i) => {
    const previous = datas[i - 1];
    const firstFixed = Math.max(...staves.map((_, k) => prefixFor(data, previous, k, true).width));
    const midFixed = Math.max(...staves.map((_, k) => prefixFor(data, previous, k, false).width));
    const before = i === 0 ? (startKind === undefined ? 'single' : startKind) : (boundaries[i - 1] as BarKind);
    const startRoomFirst = lineStartKind(before) === null ? 0.3 : barRoom('repeat-start').right + 0.4;
    return {
      data,
      fixedFirst: startRoomFirst + firstFixed,
      fixedMid: barRoom(before).right + midFixed,
      startRoomMid: barRoom(before).right,
      endRoom: barRoom(lineEndKind(boundaries[i] as BarKind)).left + 0.2,
    };
  });

  // Greedy wrapping: as many measures as fit.
  const ranges: { from: number; to: number }[] = [];
  let from = 0;
  while (from < slots.length) {
    let to = from;
    let used = (slots[from] as Slot).fixedFirst + (slots[from] as Slot).endRoom + (slots[from] as Slot).data.natural;
    while (to + 1 < slots.length) {
      const next = slots[to + 1] as Slot;
      const add = next.fixedMid + next.endRoom + next.data.natural;
      if (used + add > avail) break;
      used += add;
      to++;
    }
    ranges.push({ from, to });
    from = to + 1;
  }

  const systems: SystemLayout[] = [];
  let y = 0;
  ranges.forEach((range, systemIndex) => {
    const isLast = systemIndex === ranges.length - 1;
    const system = buildSystem(staves, voiceMeasures, slots, datas, spans, range, { index: systemIndex, y, avail, gutter, isLast, startBar: lineStartKind(range.from === 0 ? (startKind ?? 'single') : (boundaries[range.from - 1] as BarKind)) });
    systems.push(system);
    y += system.height + SYSTEM_GAP;
  });
  resolveTies(systems, staves);
  const width = Math.max(options.width, ...systems.map((s) => s.x + s.width + MARGIN_RIGHT));
  return { staves, group, gutter, systems, width, height: Math.max(0, y - SYSTEM_GAP) };
}

interface SystemRequest {
  index: number;
  y: number;
  avail: number;
  gutter: number;
  isLast: boolean;
  startBar: BarKind | null;
}

function buildSystem(
  staves: StaveSpec[],
  voiceMeasures: VoiceMeasure[][][],
  slots: Slot[],
  datas: MeasureData[],
  spans: (EndingSpan | undefined)[],
  range: { from: number; to: number },
  req: SystemRequest,
): SystemLayout {
  const first = slots[range.from] as Slot;
  let fixed = first.fixedFirst;
  let natural = 0;
  for (let i = range.from; i <= range.to; i++) {
    const s = slots[i] as Slot;
    if (i > range.from) fixed += s.fixedMid;
    fixed += s.endRoom;
    natural += s.data.natural;
  }
  const rawStretch = (req.avail - fixed) / natural;
  const stretch = Math.max(1, req.isLast ? Math.min(rawStretch, 1.25) : rawStretch);
  const measures: MeasureLayout[] = [];
  const systemX = req.gutter;
  const barX = systemX + (req.startBar === null ? 0 : barRoom('repeat-start').right + 0.4);
  let x = barX;
  for (let i = range.from; i <= range.to; i++) {
    const slot = slots[i] as Slot;
    const data = slot.data;
    const firstInSystem = i === range.from;
    const previous = datas[i - 1];
    const prefixes = staves.map((_, k) => prefixFor(data, previous, k, firstInSystem));
    const prefixWidth = Math.max(...prefixes.map((p) => p.width));
    const left = x;
    const contentX = firstInSystem ? left + prefixWidth + 0.3 : left + slot.startRoomMid + prefixWidth;
    const width = data.natural * stretch;
    const right = contentX + width + slot.endRoom;
    const xOf = (rel: number): number => contentX + rel * stretch;
    const measureStaves = staves.map((stave, k): MeasureStaveLayout => {
      const sm = data.staves[k] as StaveMeasure;
      const events: PlacedEvent[] = [];
      const beams: PlacedBeam[] = [];
      const lyrics: MeasureStaveLayout['lyrics'] = [];
      const seenLyric = new Set<number>();
      sm.voices.forEach((vm, v) => {
        if (vm === undefined) return;
        const spec = stave.voices[v] as VoiceSpec;
        const sortedOnsets = [...data.onsetX.keys()].sort((a, b) => a - b);
        const placed = placeVoiceMeasure(vm, {
          voice: spec,
          staveIndex: k,
          xOfOnset: (onset) => xOf(data.onsetX.get(onset) ?? 0),
          xAfter: (onset) => {
            const nextOnset = sortedOnsets.find((o) => o > onset);
            return nextOnset === undefined ? contentX + width : xOf(data.onsetX.get(nextOnset) ?? 0);
          },
          centerX: contentX + width / 2,
        });
        events.push(...placed.events);
        beams.push(...placed.beams);
        for (const ev of placed.events) {
          if (ev.lyric !== null && !seenLyric.has(ev.onset) && ev.kind === 'note') {
            seenLyric.add(ev.onset);
            lyrics.push({ x: ev.x, text: ev.lyric });
          }
        }
      });
      let top = 0;
      let bottom = 4;
      for (const ev of events) {
        placeFermata(ev);
        top = Math.min(top, ev.top);
        bottom = Math.max(bottom, ev.bottom);
      }
      const prefix = (prefixes[k] as { layout: PrefixLayout }).layout;
      const shift = (p: PrefixLayout): PrefixLayout => ({
        clef: p.clef === null ? null : { ...p.clef, x: left + (firstInSystem ? 0 : slot.startRoomMid) + p.clef.x },
        key: p.key === null ? null : { x: left + (firstInSystem ? 0 : slot.startRoomMid) + p.key.x, marks: p.key.marks.map((m) => ({ ...m, x: left + (firstInSystem ? 0 : slot.startRoomMid) + m.x })) },
        time: p.time === null ? null : { ...p.time, x: left + (firstInSystem ? 0 : slot.startRoomMid) + p.time.x },
      });
      return {
        events,
        beams,
        clefChanges: sm.clefChanges.map((c) => ({ x: xOf(data.onsetX.get(c.onset) ?? 0) - 1.7, clef: c.clef })),
        lyrics,
        prefix: shift(prefix),
        top,
        bottom,
      };
    });
    const ending = spans[i];
    const nav = navLabels(voiceMeasures, i, contentX, width);
    measures.push({
      index: i,
      number: data.number,
      x: left,
      contentX,
      right,
      staves: measureStaves,
      endBar: i === range.to ? lineEndKind(data.right) : data.right,
      ...(ending === undefined ? {} : { ending }),
      showNumber: !(i === 0 && data.number === '1') || irregularLength(data) !== undefined,
      ...(irregularLength(data) === undefined ? {} : { length: irregularLength(data) }),
      nav,
      beatCount: (voiceMeasures[0]?.[0]?.[i]?.measure.beatCells.length ?? 0),
    });
    x = right;
  }
  // Vertical placement.
  const above = staves.map((_, k) => Math.max(0, ...measures.map((m) => -(m.staves[k] as MeasureStaveLayout).top)));
  const below = staves.map((_, k) => Math.max(0, ...measures.map((m) => (m.staves[k] as MeasureStaveLayout).bottom - 4)));
  const hasLyric = staves.map((_, k) => measures.some((m) => (m.staves[k] as MeasureStaveLayout).lyrics.length > 0));
  const stavesOut: SystemStaveLayout[] = [];
  const topReserve = 5.4;
  let cursor = topReserve + (above[0] as number);
  staves.forEach((_, k) => {
    if (k > 0) {
      const previousBottom = (stavesOut[k - 1] as SystemStaveLayout).y + 4 + (below[k - 1] as number) + ((hasLyric[k - 1] as boolean) ? 2.4 : 0);
      cursor = Math.max(previousBottom + (above[k] as number) + 1.2, (stavesOut[k - 1] as SystemStaveLayout).y + 4 + 4.2);
    }
    stavesOut.push({ y: cursor, lyricY: hasLyric[k] === true ? cursor + 4 + (below[k] as number) + 1.9 : null, ties: [] });
  });
  const lastIndex = staves.length - 1;
  const height = (stavesOut[lastIndex] as SystemStaveLayout).y + 4 + (below[lastIndex] as number) + (hasLyric[lastIndex] === true ? 2.4 : 0) + 1.2;
  const lastMeasure = measures[measures.length - 1] as MeasureLayout;
  return {
    index: req.index,
    y: req.y,
    height,
    x: systemX,
    width: lastMeasure.right - systemX,
    staves: stavesOut,
    measures,
    startBar: req.startBar,
    barX,
    endingY: topReserve + (above[0] as number) - 2.6,
    numberY: topReserve + (above[0] as number) - 2.9 - 0.3,
  };
}

/** Gives a fermata its own y, above the top or below the bottom of what is drawn. */
function placeFermata(ev: PlacedEvent): void {
  if (ev.fermata === undefined) return;
  if (ev.fermata === 'above') {
    ev.fermataY = Math.min(ev.top - 1.0, -0.8);
    ev.top = ev.fermataY - 0.9;
  } else {
    ev.fermataY = Math.max(ev.bottom + 1.0, 4.8);
    ev.bottom = ev.fermataY + 0.9;
  }
}

function navLabels(voiceMeasures: VoiceMeasure[][][], m: number, contentX: number, width: number): NavLabel[] {
  const measure = voiceMeasures[0]?.[0]?.[m]?.measure;
  const out: NavLabel[] = [];
  for (const mark of measure?.navigation ?? []) {
    const text = mark.text !== '' ? mark.text : { segno: 'Segno', coda: 'Coda', dalsegno: 'D.S.', dacapo: 'D.C.', fine: 'Fine', tocoda: 'To Coda' }[mark.kind];
    const atStart = mark.kind === 'segno' || mark.kind === 'coda';
    out.push({ text, x: atStart ? contentX : contentX + width, anchor: atStart ? 'start' : 'end' });
  }
  return out;
}

// ---- ties ----------------------------------------------------------------------------------------

function samePitch(a: Pitch, b: Pitch): boolean {
  return a.step === b.step && a.octave === b.octave;
}

/** Draws a tie from each head with tieStart to the same pitch of the next note of its voice. */
function resolveTies(systems: SystemLayout[], staves: StaveSpec[]): void {
  interface Where {
    system: number;
    note: PlacedNote;
  }
  staves.forEach((stave, k) => {
    stave.voices.forEach((voice) => {
      const sequence: Where[] = [];
      systems.forEach((system, s) => {
        for (const m of system.measures) {
          const ms = m.staves[k] as MeasureStaveLayout;
          for (const ev of ms.events) if (ev.voice === voice.number) sequence.push({ system: s, note: ev as PlacedNote });
        }
      });
      sequence.forEach((from, i) => {
        if (from.note.kind !== 'note') return;
        const next = sequence[i + 1];
        for (const head of from.note.heads) {
          if (!head.tieStart) continue;
          const target = next !== undefined && next.note.kind === 'note' ? next : undefined;
          const targetHead = target?.note.heads.find((h) => samePitch(h.pitch, head.pitch) && h.tieStop);
          const stemDir = from.note.stem?.dir ?? (head.position >= 4 ? 'down' : 'up');
          const side: TieArc['side'] = stemDir === 'up' ? 'below' : 'above';
          const y = head.y + (side === 'below' ? 0.6 : -0.6);
          const x1 = from.note.x + head.dx + HEAD_HALF_WIDTH + 0.2;
          const system = systems[from.system] as SystemLayout;
          const stave0 = system.staves[k] as SystemStaveLayout;
          if (target === undefined || targetHead === undefined) {
            // A tie to nothing the file names: leave a short open tie rather than inventing a target.
            stave0.ties.push({ x1, x2: x1 + 2.2, y, side, open: 'end' });
            continue;
          }
          const x2 = target.note.x + targetHead.dx - HEAD_HALF_WIDTH - 0.2;
          if (target.system === from.system) {
            stave0.ties.push({ x1, x2, y, side, open: null });
          } else {
            const end = (systems[from.system] as SystemLayout).measures.at(-1)?.right ?? x1 + 2;
            stave0.ties.push({ x1, x2: Math.max(x1 + 1.5, end - 0.4), y, side, open: 'end' });
            const targetSystem = systems[target.system] as SystemLayout;
            const startMeasure = targetSystem.measures[0] as MeasureLayout;
            (targetSystem.staves[k] as SystemStaveLayout).ties.push({ x1: Math.min(x2 - 1.5, startMeasure.contentX - 0.6), x2, y: targetHead.y + (side === 'below' ? 0.6 : -0.6), side, open: 'start' });
          }
        }
      });
    });
  });
}

/** Counted by tests: highlight lookups for a beat cell. */
export function eventsAtBeat(layout: StaffLayout, measureIndex: number, beatIndex: number): PlacedEvent[] {
  const out: PlacedEvent[] = [];
  for (const system of layout.systems) {
    for (const m of system.measures) {
      if (m.index !== measureIndex) continue;
      for (const s of m.staves) {
        for (const e of s.events) if (e.beatIndex === beatIndex || e.heldBeats.includes(beatIndex)) out.push(e);
      }
    }
  }
  return out;
}

export type { EventInfo };
