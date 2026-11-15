// Voice timing and shared-staff voice separation (D-042, resolves U-009). Pure: no DOM.
//
// The parser reads a part in document order, moving a cursor with every note, <backup> and
// <forward>, and records where each event and each key or time signature starts. This module
// checks the part's voice structure as a whole and returns RawParts:
//   - one voice: the part unchanged, and <backup> / <forward> are still rejected (D-022);
//   - exactly two voices on the one staff: one single-voice RawPart per voice, each voice
//     rebuilt in time order from its start positions.
// It never merges, drops, moves or invents an event: a timeline that cannot be rebuilt exactly
// is rejected. Hidden notes and rests on a shared staff are rejected, because a hidden rest
// usually stands for notes written in the other voice and its meaning cannot be known.
//
// It never assigns Soprano, Alto, Tenor or Bass. MusicXML has no per-voice role names, so the
// split parts carry provenance only (RawVoiceSplit) and are left unidentified.
//
// These checks run after the whole part has been read, so an error found while reading a later
// measure of the same part (for example a chord) is reported before them.
import { ImportError } from './errors.ts';
import type { ImportErrorCode } from './errors.ts';
import type { RawEvent, RawKey, RawMeasure, RawPart, RawTime } from './types.ts';

const MAX_MESSAGE = 200;

function fail(message: string, code: ImportErrorCode = 'UNSUPPORTED_VOICE_STRUCTURE'): ImportError {
  return new ImportError(code, message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1)}…` : message);
}

/** An event with its start position in ticks from the start of its measure. */
export interface TimedEvent {
  event: RawEvent;
  start: number;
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
  /** The first <backup> or <forward> in the measure, or null */
  firstMove: 'backup' | 'forward' | null;
}

export interface SplitSource {
  id: string;
  name: string;
  abbreviation: string;
  /** 0-based position of the part in the part-list */
  index: number;
  /** "part P1 (Name), measure 3" for a measure number */
  at: (measureNumber: string) => string;
}

function shortVoice(voice: string): string {
  return voice.slice(0, 10);
}

/** Voices in document order of first appearance, and the measure where each first appears. */
function voicesOf(measures: TimedMeasure[]): { voice: string; measure: string }[] {
  const seen: { voice: string; measure: string }[] = [];
  for (const m of measures) {
    for (const t of m.events) {
      if (!seen.some((s) => s.voice === t.event.voice)) seen.push({ voice: t.event.voice, measure: m.measure.number });
    }
  }
  return seen;
}

/**
 * The order of the two split parts: numeric voice order when both voice values are whole
 * numbers (MusicXML voices are usually "1" and "2"), otherwise first appearance. The order
 * only keeps the output stable; it is never used as evidence of a vocal role.
 */
function orderVoices(voices: string[]): string[] {
  if (voices.every((v) => /^\d+$/.test(v))) return [...voices].sort((a, b) => Number(a) - Number(b));
  return voices;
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

/**
 * D-033 item 1 with positions from the cursor: the eventIndex of a key or time signature is the
 * number of the voice's events that start before its tick. Tick 0 gives 0 (applies from the
 * start of the measure); a later tick gives at least 1 (a key then applies from the next measure).
 * For a voice written in order, this equals the number of notes and rests before it in the file.
 */
function positioned<T extends RawKey | RawTime>(items: T[], ticks: number[], starts: number[]): T[] {
  return items.map((item, i) => {
    const tick = ticks[i] ?? 0;
    return { ...item, eventIndex: starts.filter((s) => s < tick).length };
  });
}

function withVoice(m: TimedMeasure, events: RawEvent[], starts: number[]): RawMeasure {
  return {
    ...m.measure,
    keys: positioned(m.measure.keys, m.keyTicks, starts),
    times: positioned(m.measure.times, m.timeTicks, starts),
    events,
  };
}

/**
 * The single rest that may stand for both voices (D-043 item 4): the voice's only event in the
 * measure, a rest, starting at tick 0, not hidden (hidden rests are rejected earlier), in a measure
 * that is not a pickup. Its length is checked against the time signature by buildScore. Returns
 * null in every other case, so notes, several events, partial gaps and pickups stay rejected.
 */
function sharedMeasureRest(timed: TimedEvent[], implicit: boolean): TimedEvent | null {
  const only = timed.length === 1 ? timed[0] : undefined;
  if (implicit || only === undefined) return null;
  if (only.event.kind !== 'rest' || only.start !== 0 || only.hidden) return null;
  return only;
}

function capitalised(text: string): string {
  return `${text[0]?.toUpperCase() ?? ''}${text.slice(1)}`;
}

/**
 * Returns one RawPart for a one-voice part, or two RawParts for a part with exactly two voices on
 * its one staff. The parser rejects a third voice and a second staff before this point; a third
 * voice is checked again here as defence in depth.
 */
export function splitVoices(source: SplitSource, measures: TimedMeasure[]): RawPart[] {
  const found = voicesOf(measures);
  const third = found[2];
  if (third !== undefined) {
    throw fail(`A third voice ("${shortVoice(third.voice)}") was found in ${source.at(third.measure)}. At most two voices per staff are supported.`);
  }

  if (found.length <= 1) {
    // D-022: a one-voice part has no reason to move the cursor, so <backup> and <forward> stay rejected.
    const moved = measures.find((m) => m.firstMove !== null);
    if (moved !== undefined) {
      throw fail(`A <${moved.firstMove ?? 'backup'}> in ${source.at(moved.measure.number)} is not allowed because the part has only one voice.`);
    }
    const out = measures.map((m) => {
      const r = rebuildVoice(m.events, capitalised(source.at(m.measure.number)));
      return withVoice(m, r.events, r.starts);
    });
    return [{ id: source.id, name: source.name, abbreviation: source.abbreviation, voiceSplit: null, measures: out }];
  }

  const ordered = orderVoices(found.map((f) => f.voice));
  // Hidden notes and rests on a shared staff: the first one in document order is reported.
  for (const m of measures) {
    const hidden = m.events.find((t) => t.hidden);
    if (hidden !== undefined) {
      const what = hidden.event.kind === 'rest' ? 'hidden rest' : 'hidden note';
      throw fail(
        `${capitalised(source.at(m.measure.number))}: a ${what} in voice ${shortVoice(hidden.event.voice)}. Hidden notes and rests are not supported on a shared staff.`,
        'UNSUPPORTED_NOTATION',
      );
    }
  }

  const perVoice: RawMeasure[][] = [[], []];
  const restFromOther: string[][] = [[], []];
  for (const m of measures) {
    const at = source.at(m.measure.number);
    if (m.events.length === 0) {
      // An empty measure stays empty in both voices; buildScore applies its usual rules.
      for (const list of perVoice) list.push(withVoice(m, [], []));
      continue;
    }
    const byVoice = ordered.map((voice) => m.events.filter((t) => t.event.voice === voice));
    const rebuilt = ordered.map((voice, i) => {
      const timed = byVoice[i] ?? [];
      if (timed.length === 0) {
        const other = ordered[1 - i] ?? '';
        const shared = sharedMeasureRest(byVoice[1 - i] ?? [], m.measure.implicit);
        if (shared === null) {
          throw fail(`Voice ${shortVoice(voice)} in ${at} has no notes or rests, but voice ${shortVoice(other)} does. Both voices must fill every measure.`);
        }
        // D-043 item 4: one written whole-measure rest stands for both voices. buildScore then checks
        // that it really fills the measure, for each voice.
        restFromOther[i]?.push(m.measure.number);
        return rebuildVoice([{ ...shared, event: { ...shared.event, voice } }], `Voice ${shortVoice(voice)} in ${at}`);
      }
      return rebuildVoice(timed, `Voice ${shortVoice(voice)} in ${at}`);
    });
    const [a, b] = rebuilt;
    if (a !== undefined && b !== undefined && a.length !== b.length) {
      throw fail(`The two voices in ${at} have different lengths (${a.length} and ${b.length} ticks). Both voices must fill the measure.`);
    }
    rebuilt.forEach((r, i) => {
      perVoice[i]?.push(withVoice(m, r.events, r.starts));
    });
  }

  return ordered.map((voice, i): RawPart => ({
    id: `${source.id}~${i + 1}`,
    name: source.name,
    abbreviation: source.abbreviation,
    voiceSplit: { sourceId: source.id, sourceIndex: source.index, voice, order: i === 0 ? 1 : 2, restFromOtherVoice: restFromOther[i] ?? [] },
    measures: perVoice[i] ?? [],
  }));
}
