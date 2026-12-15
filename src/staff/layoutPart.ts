// One voice of one staff: from Score measures to positioned notes, rests and beams (FEAT-003).
// Pure TypeScript, no React or DOM. Horizontal positions come from the caller (`xOfOnset`), so the
// same analysis serves measure-width estimation and the final placement.
import type { Clef, DurationType, Fermata, KeySignature, Measure, Part, Pitch, ScoreEvent, TimeSignature } from '../music/types.ts';
import { HEAD_HALF_WIDTH, WHOLE_HEAD_HALF_WIDTH } from './glyphs.ts';
import { AccidentalState, BASS, TREBLE, diatonicNumber, ledgerPositions, positionY, staffClef, staffPosition, stemDirectionFor } from './staffGeometry.ts';
import type { AccidentalKind, StaffClef } from './staffGeometry.ts';

/** Onset times are whole numbers of 1/UNIT of a quarter note, so voices with different divisions line up exactly. */
export const UNIT = 27720;

export const STEM_LENGTH = 3.5;
export const BEAM_THICKNESS = 0.5;
export const BEAM_SPACING = 0.75;
const ACCIDENTAL_COLUMN = 1.15;

const FLAG_COUNT: Readonly<Record<DurationType, number>> = { whole: 0, half: 0, quarter: 0, eighth: 1, '16th': 2, '32nd': 3 };

/** One voice of a staff: a part and its place among the voices that share the staff. */
export interface VoiceSpec {
  part: Part;
  partIndex: number;
  /** 1-based among the voices of the staff. */
  number: number;
  /** How many voices the staff has. */
  count: number;
}

/** Analysis of one event of a voice, before it has a horizontal position. */
export interface EventInfo {
  /** Index among the voice's events in the measure. */
  index: number;
  beatIndex: number;
  /** Beat cells covered after the one the event starts in. */
  heldBeats: number[];
  /** Start, in 1/UNIT quarter notes from the measure start. */
  onset: number;
  end: number;
  event: ScoreEvent;
  clef: StaffClef;
  /** Per head of a note (pitch, then chord tones): the accidental to print. */
  accidentals: (AccidentalKind | null)[];
  /** Per head: staff position. */
  positions: number[];
  stemDir: 'up' | 'down';
  /** Index into `VoiceMeasure.beams` when the note is beamed, else -1. */
  beam: number;
  /** True for a rest that stands for the whole measure. */
  measureRest: boolean;
  lyric: string | null;
}

export interface BeamInfo {
  /** Indices into `VoiceMeasure.events`. */
  members: number[];
  dir: 'up' | 'down';
}

export interface VoiceMeasure {
  measureIndex: number;
  measure: Measure;
  events: EventInfo[];
  /** Length of what is written, in 1/UNIT quarter notes. */
  total: number;
  clef: StaffClef;
  clefChanges: { eventIndex: number; clef: StaffClef }[];
  key: KeySignature;
  time: TimeSignature;
  beams: BeamInfo[];
}

function flagCount(type: DurationType): number {
  return FLAG_COUNT[type];
}

/** Treble or bass for a part whose file gives no clef: by where its pitches mostly lie. */
export function defaultClefFor(part: Part): StaffClef {
  const numbers: number[] = [];
  for (const m of part.measures) {
    for (const c of m.beatCells) {
      for (const e of c.events) {
        if (e.kind !== 'note') continue;
        numbers.push(diatonicNumber(e.pitch));
        for (const t of e.chordTones ?? []) numbers.push(diatonicNumber(t.pitch));
      }
    }
  }
  if (numbers.length === 0) return part.voice === 'Bass' ? BASS : TREBLE;
  numbers.sort((a, b) => a - b);
  const median = numbers[Math.floor(numbers.length / 2)] as number;
  // A tenor line written without a clef reads best in the usual treble clef sounding an octave lower.
  if (part.voice === 'Tenor' && median >= 2 * 7 + 4) return staffClef({ sign: 'G', line: 2, octaveChange: -1 }); // from G2
  return median < 4 * 7 - 1 ? BASS : TREBLE; // below B3
}

function lyricOf(event: ScoreEvent): string | null {
  if (event.kind !== 'note') return null;
  const first = event.lyrics.filter((l) => l.verse === 1 && (l.line ?? 0) === 0).map((l) => l.text).join(' ');
  return first === '' ? null : first;
}

function headPitches(event: ScoreEvent): Pitch[] {
  return event.kind === 'note' ? [event.pitch, ...(event.chordTones ?? []).map((t) => t.pitch)] : [];
}

/** Analyses every measure of one voice. Clefs carry from measure to measure. */
export function analyzeVoice(voice: VoiceSpec, clefSource?: Part): VoiceMeasure[] {
  const { part } = voice;
  // The default clef comes from the part as written (`clefSource`), so a transposed score keeps its clef.
  let current: StaffClef = defaultClefFor(clefSource ?? part);
  const out: VoiceMeasure[] = [];
  part.measures.forEach((measure, measureIndex) => {
    if (measure.clef !== undefined) current = staffClef(measure.clef);
    const startClef = current;
    const changes = (measure.clefChanges ?? []).map((c) => ({ eventIndex: c.eventIndex, clef: staffClef(c.clef as Clef) }));
    const accidentals = new AccidentalState(measure.activeKey);
    const events: EventInfo[] = [];
    let ticks = 0;
    let first = true;
    const perUnit = UNIT / measure.divisionsPerQuarter;
    const tickEnds: number[] = [];
    for (const cell of measure.beatCells) {
      for (const event of cell.events) {
        const index = events.length;
        const clefHere = [...changes].reverse().find((c) => c.eventIndex <= index)?.clef ?? startClef;
        const onset = Math.round(ticks * perUnit);
        ticks += event.durationTicks;
        tickEnds.push(ticks);
        const pitches = headPitches(event);
        const printed = pitches.map((p, h) => {
          const kind = accidentals.next(p);
          // A note tied over the barline keeps the accidental it had; it is not printed again (first note of the bar).
          const tiedIn = event.kind === 'note' && first && (h === 0 ? event.tieStop : (event.chordTones?.[h - 1]?.tieStop ?? false));
          return tiedIn ? null : kind;
        });
        const positions = pitches.map((p) => staffPosition(p, clefHere));
        events.push({
          index,
          beatIndex: cell.beatIndex,
          heldBeats: [],
          onset,
          end: Math.round(ticks * perUnit),
          event,
          clef: clefHere,
          accidentals: printed,
          positions,
          stemDir: 'up',
          beam: -1,
          measureRest: false,
          lyric: lyricOf(event),
        });
        first = false;
      }
    }
    // Cells covered by an event that started earlier belong to that event (for the playback highlight).
    for (const cell of measure.beatCells) {
      if (!cell.isContinuation || cell.originBeatIndex === null) continue;
      const origin = events.filter((e) => e.beatIndex === cell.originBeatIndex).pop();
      origin?.heldBeats.push(cell.beatIndex);
    }
    const only = events[0];
    if (events.length === 1 && only !== undefined && only.event.kind === 'rest') {
      const rest = only.event;
      only.measureRest = rest.wholeMeasure === true || (rest.durationType === 'whole' && measure.beatCells.length > 0);
    }
    const beams = groupBeams(events, voice);
    for (const e of events) {
      if (e.beam >= 0) continue;
      e.stemDir = voice.count > 1 ? (voice.number % 2 === 1 ? 'up' : 'down') : stemDirectionFor(e.positions);
    }
    out.push({
      measureIndex,
      measure,
      events,
      total: events.length === 0 ? 0 : (events[events.length - 1] as EventInfo).end,
      clef: startClef,
      clefChanges: changes,
      key: measure.activeKey,
      time: measure.timeSignature,
      beams,
    });
    current = changes.length > 0 ? (changes[changes.length - 1] as { clef: StaffClef }).clef : startClef;
  });
  return out;
}

/**
 * Accidentals apply to a whole staff for the rest of a bar, whichever voice wrote them. Voices of one staff are
 * analysed one by one; this redoes the accidentals of each measure with one state, in onset order (ties by voice number).
 */
export function shareAccidentals(voices: VoiceMeasure[][]): void {
  if (voices.length < 2) return;
  const count = Math.max(0, ...voices.map((v) => v.length));
  for (let m = 0; m < count; m++) {
    const items: { info: EventInfo; voice: number }[] = [];
    voices.forEach((vm, v) => {
      for (const info of vm[m]?.events ?? []) if (info.event.kind === 'note') items.push({ info, voice: v });
    });
    const key = voices.map((vm) => vm[m]?.key).find((k) => k !== undefined);
    if (key === undefined) continue;
    items.sort((a, b) => a.info.onset - b.info.onset || a.voice - b.voice || a.info.index - b.info.index);
    const state = new AccidentalState(key);
    for (const { info } of items) {
      const e = info.event;
      if (e.kind !== 'note') continue;
      info.accidentals = headPitches(e).map((p, h) => {
        const kind = state.next(p);
        const tiedIn = info.index === 0 && (h === 0 ? e.tieStop : (e.chordTones?.[h - 1]?.tieStop ?? false));
        return tiedIn ? null : kind;
      });
    }
  }
}

/** Notes of eighth value or shorter that follow each other inside one beat are beamed together. */
function groupBeams(events: EventInfo[], voice: VoiceSpec): BeamInfo[] {
  const beams: BeamInfo[] = [];
  let run: EventInfo[] = [];
  const flush = (): void => {
    if (run.length >= 2) {
      const positions = run.flatMap((e) => e.positions);
      const dir = voice.count > 1 ? (voice.number % 2 === 1 ? 'up' : 'down') : stemDirectionFor(positions);
      const id = beams.length;
      beams.push({ members: run.map((e) => e.index), dir });
      for (const e of run) {
        e.beam = id;
        e.stemDir = dir;
      }
    }
    run = [];
  };
  for (const e of events) {
    const beamable = e.event.kind === 'note' && flagCount(e.event.durationType) > 0;
    if (!beamable) {
      flush();
      continue;
    }
    const last = run[run.length - 1];
    if (last !== undefined && last.beatIndex !== e.beatIndex) flush();
    run.push(e);
  }
  flush();
  return beams;
}

// ---- horizontal room ---------------------------------------------------------------------------

const LYRIC_CHAR = 0.82;
export const LYRIC_SIZE = 1.5;

/** Width of a lyric syllable, estimated from its length. */
export function lyricWidth(text: string | null): number {
  return text === null ? 0 : text.length * LYRIC_CHAR + 0.3;
}

function accidentalColumns(info: EventInfo): number {
  return assignColumns(info).reduce((max, c) => Math.max(max, c + 1), 0);
}

/** Room an event needs to the left of its notehead centre. */
export function leftRoom(info: EventInfo): number {
  if (info.event.kind !== 'note') return info.event.kind === 'rest' ? 0.9 : 0.3;
  const cols = accidentalColumns(info);
  const hw = info.event.durationType === 'whole' ? WHOLE_HEAD_HALF_WIDTH : HEAD_HALF_WIDTH;
  const displaced = info.stemDir === 'down' && displacements(info).some((d) => d < 0);
  return hw + (displaced ? 2 * HEAD_HALF_WIDTH : 0) + (cols > 0 ? 0.2 + cols * ACCIDENTAL_COLUMN : 0);
}

/** Room an event needs to the right of its notehead centre (head, dots, flag). */
export function rightRoom(info: EventInfo): number {
  const e = info.event;
  if (e.kind === 'unresolved') return 0.3;
  const dots = e.dotCount;
  if (e.kind === 'rest') return 0.9 + dots * 0.8;
  const hw = e.durationType === 'whole' ? WHOLE_HEAD_HALF_WIDTH : HEAD_HALF_WIDTH;
  const displaced = info.stemDir === 'up' && displacements(info).some((d) => d > 0);
  const flag = info.beam < 0 && info.stemDir === 'up' && flagCount(e.durationType) > 0 ? 1.2 : 0;
  return Math.max(hw + (displaced ? 2 * HEAD_HALF_WIDTH : 0) + dots * 0.8 + (dots > 0 ? 0.3 : 0), flag + HEAD_HALF_WIDTH);
}

/** Per head, how far it moves sideways so seconds in a chord do not overlap: 0, or +-2 head half widths. */
function displacements(info: EventInfo): number[] {
  const n = info.positions.length;
  const out = new Array<number>(n).fill(0);
  if (n < 2) return out;
  const order = info.positions.map((p, i) => ({ p, i })).sort((a, b) => (info.stemDir === 'up' ? a.p - b.p : b.p - a.p));
  let previous: { p: number; shifted: boolean } | null = null as { p: number; shifted: boolean } | null;
  for (const { p, i } of order) {
    const shifted: boolean = previous !== null && Math.abs(previous.p - p) === 1 && !previous.shifted;
    if (shifted) out[i] = (info.stemDir === 'up' ? 1 : -1) * 2 * HEAD_HALF_WIDTH;
    previous = { p, shifted };
  }
  return out;
}

/** Column of each head's accidental (0 is nearest the head); -1 for a head without one. */
function assignColumns(info: EventInfo): number[] {
  const cols = new Array<number>(info.accidentals.length).fill(-1);
  const lastPosition: number[] = [];
  const order = info.accidentals.map((a, i) => ({ a, i })).filter((x) => x.a !== null).sort((x, y) => (info.positions[y.i] as number) - (info.positions[x.i] as number));
  for (const { i } of order) {
    const p = info.positions[i] as number;
    let c = lastPosition.findIndex((last) => last - p >= 6);
    if (c < 0) {
      c = lastPosition.length;
      lastPosition.push(p);
    } else lastPosition[c] = p;
    cols[i] = c;
  }
  return cols;
}

// ---- placement ---------------------------------------------------------------------------------

export interface PlacedHead {
  id: string;
  pitch: Pitch;
  position: number;
  y: number;
  /** Sideways shift from the note x. */
  dx: number;
  accidental: { kind: AccidentalKind; x: number; microtone: boolean } | null;
  /** Ledger lines, as y with the half width around the note x. */
  ledgers: { y: number; x1: number; x2: number }[];
  tieStart: boolean;
  tieStop: boolean;
  dot: { x: number; y: number } | null;
}

interface PlacedBase {
  measureIndex: number;
  beatIndex: number;
  heldBeats: number[];
  /** Voice number within the staff. */
  voice: number;
  /** Index into score.parts of the voice's part (exposed as a data attribute for verification). */
  partIndex: number;
  /** Absolute x of the note centre (rest or placeholder start). */
  x: number;
  onset: number;
  durationType: DurationType;
  dotCount: number;
  /** Highest and lowest y the drawing reaches, in staff spaces from the top line. */
  top: number;
  bottom: number;
  fermata?: 'above' | 'below';
  /** y of the fermata, set once the extent of the stave is known. */
  fermataY?: number;
  lyric: string | null;
}

export interface PlacedNote extends PlacedBase {
  kind: 'note';
  heads: PlacedHead[];
  stem: { x: number; y1: number; y2: number; dir: 'up' | 'down' } | null;
  /** Flags drawn on the stem (0 when beamed). */
  flags: number;
  beamed: boolean;
}

export interface PlacedRest extends PlacedBase {
  kind: 'rest';
  /** y of the middle line of the glyph. */
  y: number;
  measureRest: boolean;
  implied: boolean;
  dot: { x: number; y: number } | null;
}

export interface PlacedUnresolved extends PlacedBase {
  kind: 'unresolved';
  x2: number;
}

export type PlacedEvent = PlacedNote | PlacedRest | PlacedUnresolved;

export interface PlacedBeam {
  dir: 'up' | 'down';
  /** Absolute x of the first and last stem. */
  x1: number;
  x2: number;
  /** y of the outer edge of the first (primary) beam. */
  y: number;
  /** Per level (1 = primary): segments from x1 to x2, with stubs for single notes. */
  segments: { level: number; x1: number; x2: number }[];
}

export interface PlacedVoiceMeasure {
  events: PlacedEvent[];
  beams: PlacedBeam[];
}

function fermataSide(f: Fermata | undefined): 'above' | 'below' | undefined {
  const p = f?.placements[0];
  if (p === undefined) return undefined;
  return p === 'inverted' ? 'below' : 'above';
}

export interface PlaceContext {
  voice: VoiceSpec;
  staveIndex: number;
  /** Absolute x of an onset. */
  xOfOnset: (onset: number) => number;
  /** x the next onset after `onset` has, or the measure end. */
  xAfter: (onset: number) => number;
  /** Absolute x at which a whole-measure rest is centred. */
  centerX: number;
}

/** Positions the notes, rests and beams of one voice in one measure. */
export function placeVoiceMeasure(vm: VoiceMeasure, ctx: PlaceContext): PlacedVoiceMeasure {
  const placed: PlacedEvent[] = [];
  const { voice } = ctx;
  for (const info of vm.events) {
    const e = info.event;
    const base = {
      measureIndex: vm.measureIndex,
      beatIndex: info.beatIndex,
      heldBeats: info.heldBeats,
      voice: voice.number,
      partIndex: voice.partIndex,
      onset: info.onset,
      durationType: e.durationType,
      dotCount: e.dotCount,
      lyric: info.lyric,
    };
    const x = info.measureRest ? ctx.centerX : ctx.xOfOnset(info.onset);
    const fermata = fermataSide(e.kind === 'unresolved' ? undefined : e.fermata);
    const withFermata = fermata === undefined ? {} : { fermata };
    if (e.kind === 'unresolved') {
      placed.push({ ...base, kind: 'unresolved', x: x - 0.6, x2: Math.max(x + 1, ctx.xAfter(info.onset) - 1), top: 1, bottom: 3 });
      continue;
    }
    if (e.kind === 'rest') {
      // Voices 3 and 4 stand a further two spaces out so that their rests do not land on voices 1 and 2.
      const shift = voice.count > 1 ? (voice.number % 2 === 1 ? -2 : 2) * (voice.number > 2 ? 2 : 1) : 0;
      const y = 2 + shift;
      const high = e.durationType === 'whole' || e.durationType === 'half' ? 0.5 : 2.2;
      placed.push({
        ...base,
        ...withFermata,
        kind: 'rest',
        x,
        y,
        measureRest: info.measureRest,
        implied: e.implied === true,
        dot: e.dotCount > 0 && !info.measureRest ? { x: x + 0.95, y: y - 0.5 } : null,
        top: y - (e.durationType === 'whole' || e.durationType === 'half' ? 1 : 1.6),
        bottom: y + high,
      });
      continue;
    }
    placed.push(placeNote(info, vm, ctx, base, x, withFermata));
  }
  const beams = vm.beams.map((b) => placeBeam(b, placed));
  return { events: placed, beams };
}

function placeNote(
  info: EventInfo,
  vm: VoiceMeasure,
  ctx: PlaceContext,
  base: Omit<PlacedBase, 'x' | 'top' | 'bottom'>,
  x: number,
  extra: { fermata?: 'above' | 'below' },
): PlacedNote {
  const e = info.event;
  if (e.kind !== 'note') throw new Error('placeNote needs a note');
  const pitches = headPitches(e);
  const whole = e.durationType === 'whole';
  const hw = whole ? WHOLE_HEAD_HALF_WIDTH : HEAD_HALF_WIDTH;
  const shifts = displacements(info);
  const columns = assignColumns(info);
  const ties = [
    { start: e.tieStart, stop: e.tieStop },
    ...(e.chordTones ?? []).map((t) => ({ start: t.tieStart, stop: t.tieStop })),
  ];
  const rightEdge = Math.max(...shifts.map((d) => d + hw), hw);
  const leftEdge = Math.min(...shifts.map((d) => d - hw), -hw);
  const dotX = rightEdge + 0.55;
  let top = Infinity;
  let bottom = -Infinity;
  const heads: PlacedHead[] = pitches.map((pitch, h) => {
    const position = info.positions[h] as number;
    const y = positionY(position);
    const dx = shifts[h] as number;
    const kind = info.accidentals[h] ?? null;
    const ledgers = ledgerPositions(position).map((p) => ({ y: positionY(p), x1: dx - hw - 0.4, x2: dx + hw + 0.4 }));
    top = Math.min(top, y - 0.5, ...ledgers.map((l) => l.y));
    bottom = Math.max(bottom, y + 0.5, ...ledgers.map((l) => l.y));
    const dotPosition = position % 2 === 0 ? position + 1 : position;
    return {
      id: `${ctx.staveIndex}.${ctx.voice.number}.${vm.measureIndex}.${info.index}.${h}`,
      pitch,
      position,
      y,
      dx,
      accidental: kind === null ? null : { kind, x: leftEdge - 0.2 - 0.55 - (columns[h] as number) * ACCIDENTAL_COLUMN, microtone: !Number.isInteger(pitch.alter) },
      ledgers,
      tieStart: (ties[h] as { start: boolean }).start,
      tieStop: (ties[h] as { stop: boolean }).stop,
      dot: e.dotCount > 0 ? { x: dotX, y: positionY(dotPosition) } : null,
    };
  });
  const flags = flagCount(e.durationType);
  let stem: PlacedNote['stem'] = null;
  if (e.durationType !== 'whole') {
    const ys = heads.map((hd) => hd.y);
    const highest = Math.min(...ys);
    const lowest = Math.max(...ys);
    const length = STEM_LENGTH + Math.max(0, flags - 2) * BEAM_SPACING;
    if (info.stemDir === 'up') {
      stem = { x: HEAD_HALF_WIDTH - 0.04, y1: lowest, y2: Math.min(highest - length, 2), dir: 'up' };
    } else {
      stem = { x: -HEAD_HALF_WIDTH + 0.04, y1: highest, y2: Math.max(lowest + length, 2), dir: 'down' };
    }
    top = Math.min(top, stem.y2);
    bottom = Math.max(bottom, stem.y2);
  }
  return {
    ...base,
    ...extra,
    kind: 'note',
    x,
    heads,
    stem,
    flags: info.beam < 0 ? flags : 0,
    beamed: info.beam >= 0,
    top,
    bottom,
  };
}

/** Flat beams: every stem of the group reaches the beam nearest its tips. */
function placeBeam(beam: BeamInfo, placed: PlacedEvent[]): PlacedBeam {
  const notes = beam.members.map((i) => placed[i] as PlacedNote);
  const tips = notes.map((n) => (n.stem as NonNullable<PlacedNote['stem']>).y2);
  const y = beam.dir === 'up' ? Math.min(...tips) : Math.max(...tips);
  for (const n of notes) {
    const s = n.stem as NonNullable<PlacedNote['stem']>;
    s.y2 = y;
    n.top = Math.min(n.top, y);
    n.bottom = Math.max(n.bottom, y);
  }
  const levels = notes.map((n) => flagCount(n.durationType));
  const stemX = notes.map((n) => n.x + (n.stem as NonNullable<PlacedNote['stem']>).x);
  const first = stemX[0] as number;
  const last = stemX[stemX.length - 1] as number;
  const segments: PlacedBeam['segments'] = [{ level: 1, x1: first, x2: last }];
  const maxLevel = Math.max(...levels);
  for (let level = 2; level <= maxLevel; level++) {
    let i = 0;
    while (i < notes.length) {
      if ((levels[i] as number) < level) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < notes.length && (levels[j + 1] as number) >= level) j++;
      if (j > i) segments.push({ level, x1: stemX[i] as number, x2: stemX[j] as number });
      else {
        // A single short note: a stub towards its neighbour (left for the last note of the group).
        const sx = stemX[i] as number;
        const towardsLeft = i === notes.length - 1;
        segments.push({ level, x1: towardsLeft ? sx - 1.1 : sx, x2: towardsLeft ? sx : sx + 1.1 });
      }
      i = j + 1;
    }
  }
  return { dir: beam.dir, x1: first, x2: last, y, segments };
}
