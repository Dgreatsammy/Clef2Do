// Shared-staff voice separation (D-042, resolves U-009). Pure: no DOM.
//
// The parser reads a part in document order, moving a cursor with every note, <backup> and
// <forward>, and records where each event starts. This module rebuilds each voice's timeline
// from those start positions and, for a part with exactly two voices on its one staff, returns
// one single-voice RawPart per voice. It never merges, drops, moves or invents an event:
// anything that cannot be rebuilt exactly is rejected with UNSUPPORTED_VOICE_STRUCTURE.
//
// It never assigns Soprano, Alto, Tenor or Bass. MusicXML has no per-voice role names, so the
// split parts carry provenance only (RawVoiceSplit) and are left unidentified.
import { ImportError } from './errors.ts';
import type { RawEvent, RawKey, RawMeasure, RawPart, RawTime } from './types.ts';

const MAX_MESSAGE = 200;

function fail(message: string): ImportError {
  return new ImportError(
    'UNSUPPORTED_VOICE_STRUCTURE',
    message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1)}…` : message,
  );
}

/** An event with its start position in ticks from the start of its measure. */
export interface TimedEvent {
  event: RawEvent;
  start: number;
}

/** A parsed measure whose events still carry their start positions (`measure.events` is unused). */
export interface TimedMeasure {
  measure: RawMeasure;
  events: TimedEvent[];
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

/** Voices in document order of first appearance. */
function voicesOf(measures: TimedMeasure[]): string[] {
  const seen: string[] = [];
  for (const m of measures) {
    for (const t of m.events) {
      if (!seen.includes(t.event.voice)) seen.push(t.event.voice);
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

/** Events of one voice in time order; rejects gaps and overlaps. Returns the voice's length. */
function rebuildVoice(timed: TimedEvent[], voice: string, at: string, named: boolean): { events: RawEvent[]; length: number } {
  // Stable sort: events that start together keep document order, and are then rejected as an overlap.
  const sorted = [...timed].sort((a, b) => a.start - b.start);
  const label = named ? `Voice ${shortVoice(voice)} in ${at}` : `${at[0]?.toUpperCase() ?? ''}${at.slice(1)}`;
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
  return { events: sorted.map((t) => t.event), length: expected };
}

/**
 * D-033 positions: a <key> or <time> with eventIndex 0 applies from the start of the measure;
 * one after an event applies from the next measure (a <time>) or is rejected (buildScore). In a
 * split part, "after an event" is kept by placing it after the voice's events.
 */
function remapIndex<T extends RawKey | RawTime>(items: T[], eventCount: number): T[] {
  return items.map((item) => (item.eventIndex === 0 ? { ...item } : { ...item, eventIndex: eventCount }));
}

/**
 * Returns the part unchanged in shape (one RawPart) when it has one voice, or two RawParts when
 * it has exactly two voices on one staff. The parser rejects a third voice and a second staff
 * before this point; both are checked again here as defence in depth.
 */
export function splitVoices(source: SplitSource, measures: TimedMeasure[]): RawPart[] {
  const voices = voicesOf(measures);
  if (voices.length > 2) {
    throw fail(`${source.at(measures[0]?.measure.number ?? '#1')} has ${voices.length} voices. At most two voices per staff are supported.`);
  }

  if (voices.length <= 1) {
    const out = measures.map((m): RawMeasure => {
      const { events } = rebuildVoice(m.events, voices[0] ?? '1', source.at(m.measure.number), false);
      return { ...m.measure, events };
    });
    return [{ id: source.id, name: source.name, abbreviation: source.abbreviation, voiceSplit: null, measures: out }];
  }

  const ordered = orderVoices(voices);
  const perVoice: RawMeasure[][] = [[], []];
  for (const m of measures) {
    const at = source.at(m.measure.number);
    if (m.events.length === 0) {
      // An empty measure stays empty in both voices; buildScore applies its usual rules.
      for (const list of perVoice) list.push({ ...m.measure, keys: remapIndex(m.measure.keys, 0), times: remapIndex(m.measure.times, 0), events: [] });
      continue;
    }
    const rebuilt = ordered.map((voice, i) => {
      const timed = m.events.filter((t) => t.event.voice === voice);
      if (timed.length === 0) {
        const other = ordered[1 - i] ?? '';
        throw fail(`Voice ${shortVoice(voice)} in ${at} has no notes or rests, but voice ${shortVoice(other)} does. Both voices must fill every measure.`);
      }
      return rebuildVoice(timed, voice, at, true);
    });
    const [a, b] = rebuilt;
    if (a !== undefined && b !== undefined && a.length !== b.length) {
      throw fail(`The two voices in ${at} have different lengths (${a.length} and ${b.length} ticks). Both voices must fill the measure.`);
    }
    rebuilt.forEach((r, i) => {
      perVoice[i]?.push({
        ...m.measure,
        keys: remapIndex(m.measure.keys, r.events.length),
        times: remapIndex(m.measure.times, r.events.length),
        events: r.events,
      });
    });
  }

  return ordered.map((voice, i): RawPart => ({
    id: `${source.id}~${i + 1}`,
    name: source.name,
    abbreviation: source.abbreviation,
    voiceSplit: { sourceId: source.id, sourceIndex: source.index, voice, order: i === 0 ? 1 : 2 },
    measures: perVoice[i] ?? [],
  }));
}
