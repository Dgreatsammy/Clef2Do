// Voice timing and shared-staff voice separation (D-042, D-044). Pure: no DOM.
//
// The parser reads a part in document order, moving a cursor with every note, <backup> and
// <forward>, and records where each event and each key or time signature starts. This module
// checks the part's voice structure as a whole and returns RawParts:
//   - one voice: the part unchanged, and <backup> / <forward> are still rejected (D-022);
//   - two to four voices on the one staff: one single-voice RawPart per voice, each voice rebuilt
//     in time order from its start positions.
// Notes and rests are never merged, moved, copied or invented. Time a voice does not write (a gap
// left by <forward>, a hidden rest, a measure or part of a measure where the voice has no events)
// is classified tick by tick against the other voices of the staff (D-044):
//   - implied rest: every other voice that writes anything there writes a visible rest, and none
//     sounds a note, so the whole staff is silent and the voice rests;
//   - unresolved: anything else. The file does not say whether the voice rests, sings in unison
//     with another voice, or follows another convention. It is never turned into a rest.
// Overlapping events in one voice and hidden notes are rejected, because their timing or sound is
// unknown.
//
// Multi-staff parts (D-049): a part may have several staves (a keyboard part has two). Streams are
// keyed by (staff, voice): at most MAX_VOICES_PER_STAFF per staff and MAX_STAVES staves. The cursor
// and the measure length are shared by the whole part; unwritten time is classified only against
// the other voices of the same staff, so a voice never takes its silence from another staff.
//
// Cross-staff writing (D4). A voice id that appears on both staves is read in one of two ways:
//   - its two staff streams sound at the same time somewhere: they are provably two voices that share an
//     id (ordinary keyboard writing), and are kept apart by staff, as before;
//   - they never sound at the same time: together they are one line that moves between the staves, because
//     a monophonic voice cannot be in two places at once and the streams never collide. The voice stays ONE
//     stream, in the part of the staff where most of its notes are written (its home staff, the lower number on a
//     tie). Each note, rest and chord tone keeps the staff it is written on in `writtenStaff` when that is not
//     the home staff. Nothing is moved, merged between voices or invented.
// A chord tone written on the other staff than the first tone of its chord is read the same way: the
// chord stays one chord of one voice, and the tone records its staff.
//
// It never assigns Soprano, Alto, Tenor or Bass. MusicXML has no per-voice role names, so the
// split parts carry provenance only (RawVoiceSplit) and are left unidentified.
//
// These checks run after the whole part has been read, so an error found while reading a later
// measure of the same part (for example a chord) is reported before them.
import { ImportError } from './errors.ts';
import type { ImportErrorCode } from './errors.ts';
import type { RawEvent, RawMeasure, RawPart } from './types.ts';

const MAX_MESSAGE = 200;

/** Most voices one staff may hold (MusicXML notation programs use voices 1-4 per staff). */
export const MAX_VOICES_PER_STAFF = 4;

/** Most staves one part may have (a keyboard part has two; D-049). */
export const MAX_STAVES = 2;

function fail(message: string, code: ImportErrorCode = 'UNSUPPORTED_VOICE_STRUCTURE'): ImportError {
  return new ImportError(code, message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1)}…` : message);
}

/** An event with its start position in ticks from the start of its measure. */
export interface TimedEvent {
  event: RawEvent;
  start: number;
  /** 1-based staff the event is written on (1 when the file names none; D-049) */
  staff: number;
  /** True for a <note print-object="no"> (a hidden note or rest) */
  hidden: boolean;
}

/**
 * A parsed measure whose events still carry their start positions. `measure.events` is unused,
 * and the `eventIndex` of its keys and times is replaced here from `keyTicks` / `timeTicks`.
 */
export interface TimedMeasure {
  measure: RawMeasure;
  /** Events in document order */
  events: TimedEvent[];
  /** Cursor tick of each entry of `measure.keys` */
  keyTicks: number[];
  /** Cursor tick of each entry of `measure.times` */
  timeTicks: number[];
  /** Cursor tick of each entry of `measure.clefs` (D-070); absent means none */
  clefTicks?: number[];
  /** The first <backup> or <forward> in the measure, or null */
  firstMove: 'backup' | 'forward' | null;
  /** Divisions per quarter in force for this measure (declared here or earlier), or null when none yet */
  divisionsInForce: number | null;
  /**
   * Furthest cursor position reached in the measure, in ticks: the end of the last note or of a
   * trailing <forward>, whichever is later. A trailing <backup> does not reduce it.
   */
  extent: number;
  /** Cursor tick of each entry of `measure.directions` and `measure.barlines` (D-055); absent means none */
  directionTicks?: number[];
  barlineTicks?: number[];
}

export interface SplitSource {
  id: string;
  name: string;
  abbreviation: string;
  /** 0-based position of the part in the part-list */
  index: number;
  /** Number of staves the part declares (1 when it declares none; D-049) */
  staves: number;
  /** "part P1 (Name), measure 3" for a measure number */
  at: (measureNumber: string) => string;
}

function shortVoice(voice: string): string {
  return voice.slice(0, 10);
}

/** A voice of one staff: the unit that becomes one split part (D-049). */
interface Stream {
  staff: number;
  voice: string;
}

/** The staff of the stream an event belongs to: its own staff, or the home staff of a voice that moves between staves (D4). */
type StreamStaff = (t: TimedEvent) => number;

/** Streams in document order of first appearance, and the measure where each first appears. */
function streamsOf(measures: TimedMeasure[], streamStaff: StreamStaff = (t) => t.staff): (Stream & { measure: string })[] {
  const seen: (Stream & { measure: string })[] = [];
  for (const m of measures) {
    for (const t of m.events) {
      const staff = streamStaff(t);
      if (!seen.some((s) => s.voice === t.event.voice && s.staff === staff)) {
        seen.push({ staff, voice: t.event.voice, measure: m.measure.number });
      }
    }
  }
  return seen;
}

const isOf = (stream: Stream, streamStaff: StreamStaff) => (t: TimedEvent): boolean =>
  t.event.voice === stream.voice && streamStaff(t) === stream.staff;

/**
 * The order of the split parts: by staff, then numeric voice order when every voice value is a
 * whole number (MusicXML voices are usually "1" to "4"), otherwise first appearance. The order only keeps the
 * output stable; it is never used as evidence of a vocal role.
 */
function orderVoices(streams: Stream[]): Stream[] {
  const byVoice = streams.every((s) => /^\d+$/.test(s.voice))
    ? (a: Stream, b: Stream): number => Number(a.voice) - Number(b.voice)
    : (): number => 0;
  // Staff first, then voice; the sort is stable, so equal keys keep first appearance.
  return [...streams].sort((a, b) => a.staff - b.staff || byVoice(a, b));
}

/** Events of one voice in time order; rejects gaps and overlaps. Returns their starts and length. */
function rebuildVoice(timed: TimedEvent[], label: string): { events: RawEvent[]; starts: number[]; length: number } {
  // Stable sort: events that start together keep document order, and are then rejected as an overlap.
  const sorted = [...timed].sort((a, b) => a.start - b.start);
  let expected = 0;
  for (const t of sorted) {
    if (t.start > expected) {
      throw fail(`${label} has a ${t.start - expected}-tick gap with no note or rest, so its timing cannot be rebuilt.`);
    }
    if (t.start < expected) {
      throw fail(`${label} has notes or rests that overlap in time, so its timing cannot be rebuilt.`);
    }
    expected = t.start + t.event.duration;
  }
  return { events: sorted.map((t) => t.event), starts: sorted.map((t) => t.start), length: expected };
}

const WRITTEN_TYPES: readonly { type: string; quarters: number }[] = [
  { type: 'whole', quarters: 4 },
  { type: 'half', quarters: 2 },
  { type: 'quarter', quarters: 1 },
  { type: 'eighth', quarters: 1 / 2 },
  { type: '16th', quarters: 1 / 4 },
  { type: '32nd', quarters: 1 / 8 },
];

/** Note values (type and dots) whose length in ticks is a whole number at these divisions, longest first. */
function restValues(divisions: number): { type: string; dots: number; ticks: number }[] {
  const out: { type: string; dots: number; ticks: number }[] = [];
  for (const { type, quarters } of WRITTEN_TYPES) {
    for (const [dots, factor] of [[0, 1], [1, 1.5], [2, 1.75]] as const) {
      const ticks = divisions * quarters * factor;
      if (Number.isInteger(ticks) && ticks > 0) out.push({ type, dots, ticks });
    }
  }
  return out.sort((a, b) => b.ticks - a.ticks);
}

/**
 * Ordinary note values (longest first, greedy) that add up to `length` ticks, so unwritten time can
 * be held by the score model. Returns null when the length cannot be made of such values (for
 * example inside a tuplet) or the divisions are unknown, so the caller rejects instead of
 * misplacing time.
 */
function spanValues(length: number, divisions: number | null): { type: string; dots: number; ticks: number }[] | null {
  if (divisions === null) return null;
  const values = restValues(divisions);
  const out: { type: string; dots: number; ticks: number }[] = [];
  let left = length;
  while (left > 0) {
    const v = values.find((x) => x.ticks <= left);
    if (v === undefined) return null;
    out.push(v);
    left -= v.ticks;
  }
  return out;
}

/** A stretch of a voice's unwritten time and what the rest of the staff does there (D-044). */
interface UnwrittenSpan {
  start: number;
  end: number;
  /** True when the whole staff is silent there: an implied rest. False: unresolved. */
  silent: boolean;
}

/**
 * Classifies the unwritten time [from, to) of one voice against the visible events of the other
 * voices of the staff. The span is cut at every start and end of those events, so each piece is
 * either wholly covered by an event or not. A piece is silent when some other voice writes a
 * visible rest over it and no other voice sounds a note there; any other piece (another voice
 * sings, or no voice writes anything) is unresolved. Adjacent pieces of the same kind are joined.
 */
function classifyUnwritten(from: number, to: number, others: TimedEvent[]): UnwrittenSpan[] {
  const visible = others.filter((t) => !t.hidden);
  const cuts = new Set<number>([from, to]);
  for (const t of visible) {
    const end = t.start + t.event.duration;
    if (t.start > from && t.start < to) cuts.add(t.start);
    if (end > from && end < to) cuts.add(end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: UnwrittenSpan[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const start = points[i] ?? 0;
    const end = points[i + 1] ?? start;
    const over = visible.filter((t) => t.start < end && t.start + t.event.duration > start);
    const silent = !over.some((t) => t.event.kind !== 'rest') && over.some((t) => t.event.kind === 'rest');
    const last = out[out.length - 1];
    if (last !== undefined && last.silent === silent && last.end === start) last.end = end;
    else out.push({ start, end, silent });
  }
  return out;
}

/**
 * One voice of a shared staff in time order, completed up to `target` ticks. Time the voice does
 * not write (gaps, a hidden rest, the end of a short voice) becomes implied rests where the staff
 * is silent and unresolved time elsewhere (D-044). Overlaps are rejected.
 */
function rebuildSharedVoice(
  timed: TimedEvent[],
  others: TimedEvent[],
  voice: string,
  target: number,
  divisions: number | null,
  label: string,
): { events: RawEvent[]; starts: number[] } {
  const sorted = [...timed].sort((a, b) => a.start - b.start);
  // Overlaps are checked on everything the voice writes, hidden rests included.
  let end = 0;
  for (const t of sorted) {
    if (t.start < end) {
      throw fail(`${label} has notes or rests that overlap in time, so its timing cannot be rebuilt.`);
    }
    end = t.start + t.event.duration;
  }
  const events: RawEvent[] = [];
  const starts: number[] = [];
  let at = 0;
  const fill = (until: number): void => {
    if (until <= at) return;
    let plan = classifyUnwritten(at, until, others).map((span) => ({ span, values: spanValues(span.end - span.start, divisions) }));
    if (plan.some((p) => p.values === null)) {
      // A piece cut at another voice's boundary (for example inside a triplet) has no ordinary note
      // value. Then the whole span is kept as unresolved, which never claims silence; only a span
      // that cannot be held even as a whole is rejected.
      plan = [{ span: { start: at, end: until, silent: false }, values: spanValues(until - at, divisions) }];
    }
    for (const { span, values } of plan) {
      if (values === null) {
        const n = span.end - span.start;
        throw fail(
          `${label} leaves ${n} ${n === 1 ? 'tick' : 'ticks'} unwritten that cannot be shown as ordinary note values (for example, part of a tuplet).`,
        );
      }
      for (const v of values) {
        events.push(
          span.silent
            ? { kind: 'rest', duration: v.ticks, durationType: v.type, dotCount: v.dots, voice, implied: true }
            : { kind: 'unresolved', duration: v.ticks, durationType: v.type, dotCount: v.dots, voice },
        );
        starts.push(at);
        at += v.ticks;
      }
    }
  };
  for (const t of sorted) {
    // A hidden rest (hidden notes are rejected before this point) does not establish that the voice
    // rests: notation programs hide rests where a voice joins another. Its time is unwritten.
    if (t.hidden) continue;
    fill(t.start);
    events.push(t.event);
    starts.push(at);
    at += t.event.duration;
  }
  fill(target);
  return { events, starts };
}

/**
 * D-033 item 1 with positions from the cursor: the eventIndex of a key or time signature is the
 * number of the voice's events that start before its tick. Tick 0 gives 0 (applies from the
 * start of the measure); a later tick gives at least 1 (a key then applies from the next measure).
 * For a voice written in order, this equals the number of notes and rests before it in the file.
 */
function positioned<T extends { eventIndex: number }>(items: T[], ticks: number[], starts: number[]): T[] {
  return items.map((item, i) => {
    const tick = ticks[i] ?? 0;
    return { ...item, eventIndex: starts.filter((s) => s < tick).length };
  });
}

/**
 * Dynamics reach only the voices they are written for (D-111): a direction that names a staff applies to the voices of that staff
 * alone; one that names none applies to every voice of its part. A direction's own <voice> is not used: notation programs attach a
 * mark to one voice while meaning the whole staff. `split` is false for a part with a single voice, which every direction reaches.
 */
function dynamicsFor(m: RawMeasure, staff: number, split: boolean): RawMeasure['dynamics'] {
  if (m.dynamics === undefined) return undefined;
  const kept = m.dynamics
    .filter((d) => !split || d.staff === undefined || d.staff === staff)
    .map(({ staff: _s, ...rest }) => {
      void _s;
      return rest as NonNullable<RawMeasure['dynamics']>[number];
    });
  return kept.length > 0 ? kept : undefined;
}

function withVoice(m: TimedMeasure, events: RawEvent[], starts: number[], staff: number, split = false): RawMeasure {
  // A voice keeps the clefs of the staff it is written on (D-070).
  const clefs = (m.measure.clefs ?? []).flatMap((clef, i) =>
    clef.staff === staff ? [{ ...clef, eventIndex: starts.filter((s) => s < (m.clefTicks?.[i] ?? 0)).length }] : [],
  );
  const { clefs: _all, dynamics: _dyn, ...rest } = m.measure;
  void _all;
  void _dyn;
  const dynamics = dynamicsFor(m.measure, staff, split);
  return {
    ...rest,
    ...(dynamics !== undefined ? { dynamics } : {}),
    ...(clefs.length > 0 ? { clefs } : {}),
    keys: positioned(m.measure.keys, m.keyTicks, starts),
    times: positioned(m.measure.times, m.timeTicks, starts),
    events,
    ...(m.measure.directions !== undefined ? { directions: positioned(m.measure.directions, m.directionTicks ?? [], starts) } : {}),
    ...(m.measure.barlines !== undefined
      ? { barlines: m.measure.barlines.map((b, i) => (b.location === 'middle' ? { ...b, eventIndex: starts.filter((x) => x < (m.barlineTicks?.[i] ?? 0)).length } : b)) }
      : {}),
  };
}

/**
 * The single rest that may stand for the absent voices (D-043 item 4): when every voice that writes
 * anything in the measure writes exactly one rest at tick 0, not hidden, in a measure that is not a
 * pickup, that written rest is shown for the absent voices too (as a written rest, with a notice).
 * Returns the longest such rest, or null.
 */
function sharedMeasureRest(present: TimedEvent[][], implicit: boolean): TimedEvent | null {
  if (implicit || present.length === 0) return null;
  let best: TimedEvent | null = null;
  for (const timed of present) {
    const only = timed.length === 1 ? timed[0] : undefined;
    if (only === undefined || only.event.kind !== 'rest' || only.start !== 0 || only.hidden) return null;
    if (best === null || only.event.duration > best.event.duration) best = only;
  }
  return best;
}

function capitalised(text: string): string {
  return `${text[0]?.toUpperCase() ?? ''}${text.slice(1)}`;
}

/**
 * Voice ids written on both staves whose two staff streams never sound at the same time (D4): each is one voice
 * that moves between the staves. Returns the home staff of each, the staff with most of its notes (the lower staff on a tie). A voice id whose staff streams do overlap somewhere stays two voices.
 */
function movingVoices(measures: TimedMeasure[], found: (Stream & { measure: string })[]): Map<string, number> {
  const moving = new Map<string, number>();
  for (const f of found) {
    const other = found.find((o) => o.voice === f.voice && o.staff > f.staff);
    if (other === undefined) continue;
    const overlaps = measures.some((m) =>
      m.events.some(
        (a) =>
          a.event.voice === f.voice &&
          a.staff === f.staff &&
          m.events.some(
            (b) =>
              b.event.voice === f.voice &&
              b.staff === other.staff &&
              a.start < b.start + b.event.duration &&
              b.start < a.start + a.event.duration,
          ),
      ),
    );
    if (overlaps) continue;
    const notesOn = (staff: number): number =>
      measures.reduce((n, m) => n + m.events.filter((t) => t.event.voice === f.voice && t.staff === staff && t.event.kind === 'note').length, 0);
    moving.set(f.voice, notesOn(f.staff) >= notesOn(other.staff) ? f.staff : other.staff);
  }
  return moving;
}

/**
 * Records, on each event written on another staff than its stream's, the staff the file writes it on (`writtenStaff`),
 * and on each chord tone the same (D4). Events and tones on the stream's own staff are left exactly as they are, and
 * unchanged events are returned as the same objects.
 */
function annotateStaves(events: TimedEvent[], streamStaff: StreamStaff): TimedEvent[] {
  return events.map((t) => {
    const home = streamStaff(t);
    const ev = t.event;
    if (ev.kind === 'unresolved') return t;
    const tones = ev.kind === 'note' ? ev.chordTones : undefined;
    const crossTones = tones?.some((tone) => tone.staff !== undefined) === true;
    if (t.staff === home && !crossTones) return t;
    const next: RawEvent = { ...ev };
    if (t.staff !== home) next.writtenStaff = t.staff;
    if (next.kind === 'note' && tones !== undefined && tones.length > 0) {
      // A tone is written on its own staff when the file says so, else on the staff of the note that starts the chord.
      next.chordTones = tones.map(({ staff, ...tone }) => {
        const written = staff ?? t.staff;
        return written === home ? tone : { ...tone, writtenStaff: written };
      });
    }
    return { ...t, event: next };
  });
}

/**
 * Returns one RawPart for a one-voice part, or one RawPart per voice for a part with two to four
 * voices on its one staff. The parser rejects a fifth voice and a second staff before this point;
 * the voice count is checked again here as defence in depth.
 */
export function splitVoices(source: SplitSource, written: TimedMeasure[]): RawPart[] {
  const writtenFound = streamsOf(written);
  // D4: a voice that moves between the two staves is one stream on its home staff; each of its events keeps the staff it is written on.
  const moving = movingVoices(written, writtenFound);
  const streamStaff: StreamStaff = (t) => moving.get(t.event.voice) ?? t.staff;
  const measures: TimedMeasure[] = written.map((m) => ({ ...m, events: annotateStaves(m.events, streamStaff) }));
  const found = streamsOf(measures, streamStaff);
  const staffs = [...new Set(found.map((f) => f.staff))];
  for (const staff of staffs) {
    const extra = found.filter((f) => f.staff === staff)[MAX_VOICES_PER_STAFF];
    if (extra !== undefined) {
      throw fail(
        `A fifth voice ("${shortVoice(extra.voice)}") was found in ${source.at(extra.measure)}. At most ${MAX_VOICES_PER_STAFF} voices per staff are supported.`,
      );
    }
  }
  const lastStaff = Math.max(0, ...writtenFound.map((f) => f.staff));
  if (lastStaff > MAX_STAVES || source.staves > MAX_STAVES) {
    throw fail(
      `${capitalised(source.at(found[0]?.measure ?? ''))} uses ${Math.max(lastStaff, source.staves)} staves. At most ${MAX_STAVES} staves per part are supported.`,
      'UNSUPPORTED_NOTATION',
    );
  }
  const multiStaff = new Set(writtenFound.map((f) => f.staff)).size > 1;

  if (found.length <= 1) {
    // D-022: a one-voice part has no reason to move the cursor, so <backup> and <forward> stay rejected.
    // A part that declares more staves than it writes on (an unused staff) is still an ordinary part.
    const moved = measures.find((m) => m.firstMove !== null);
    if (moved !== undefined) {
      throw fail(`A <${moved.firstMove ?? 'backup'}> in ${source.at(moved.measure.number)} is not allowed because the part has only one voice.`);
    }
    const out = measures.map((m) => {
      const r = rebuildVoice(m.events, capitalised(source.at(m.measure.number)));
      return withVoice(m, r.events, r.starts, found[0]?.staff ?? 1);
    });
    return [{ id: source.id, name: source.name, abbreviation: source.abbreviation, voiceSplit: null, measures: out }];
  }

  const ordered = orderVoices(found);
  // Hidden notes on a shared staff: whether they sound is unknown. The first in document order is reported.
  for (const m of measures) {
    const hidden = m.events.find((t) => t.hidden && t.event.kind === 'note');
    if (hidden !== undefined) {
      throw fail(
        `${capitalised(source.at(m.measure.number))}: a hidden note in voice ${shortVoice(hidden.event.voice)}. Hidden notes are not supported on a shared staff.`,
        'UNSUPPORTED_NOTATION',
      );
    }
  }

  const perVoice: RawMeasure[][] = ordered.map(() => []);
  const restFromOther: string[][] = ordered.map(() => []);
  for (const m of measures) {
    const at = source.at(m.measure.number);
    // The measure's length is the furthest point the cursor reaches over every staff: the end of the
    // latest event or of a trailing <forward>, whichever is later (a trailing <backup> does not
    // shorten it). Every stream is completed to that length; buildScore then checks it against the
    // time signature, so an overfull measure is still rejected and a pickup keeps its written length.
    const target = Math.max(m.extent, ...m.events.map((t) => t.start + t.event.duration));
    if (target === 0) {
      // A measure no voice writes and the cursor never moves through stays empty in every voice;
      // buildScore applies its usual rules.
      for (const list of perVoice) list.push(withVoice(m, [], [], ordered[perVoice.indexOf(list)]?.staff ?? 1, true));
      continue;
    }
    const byStream = ordered.map((stream) => m.events.filter(isOf(stream, streamStaff)));
    ordered.forEach((stream, i) => {
      // The D-043 item 4 shared rest is looked for among the voices of the same staff only.
      const sameStaff = ordered.map((o, k) => (o.staff === stream.staff ? (byStream[k] ?? []) : null)).filter((t): t is TimedEvent[] => t !== null);
      const present = sameStaff.filter((t) => t.length > 0);
      const shared = sameStaff.some((t) => t.length === 0) ? sharedMeasureRest(present, m.measure.implicit) : null;
      let timed = byStream[i] ?? [];
      if (timed.length === 0 && shared !== null) {
        // D-043 item 4: one written whole-measure rest stands for the voices that write nothing here.
        restFromOther[i]?.push(m.measure.number);
        // The copy is a stand-in for the shared rest, so it does not repeat that rest's fermata.
        const { fermata: _shared, ...sharedEvent } = shared.event as RawEvent & { fermata?: unknown };
        void _shared;
        timed = [{ ...shared, event: { ...sharedEvent, voice: stream.voice } as RawEvent }];
      }
      const others = m.events.filter((t) => t.staff === stream.staff && t.event.voice !== stream.voice);
      const label = multiStaff ? `Voice ${shortVoice(stream.voice)} (staff ${stream.staff}) in ${at}` : `Voice ${shortVoice(stream.voice)} in ${at}`;
      const r = rebuildSharedVoice(timed, others, stream.voice, target, m.divisionsInForce, label);
      perVoice[i]?.push(withVoice(m, r.events, r.starts, stream.staff, true));
    });
  }

  return ordered.map((stream, i): RawPart => ({
    id: `${source.id}~${i + 1}`,
    name: source.name,
    abbreviation: source.abbreviation,
    voiceSplit: {
      sourceId: source.id,
      sourceIndex: source.index,
      voice: stream.voice,
      order: i + 1,
      staff: stream.staff,
      staves: Math.max(source.staves, lastStaff),
      restFromOtherVoice: restFromOther[i] ?? [],
    },
    measures: perVoice[i] ?? [],
  }));
}
