// Stage 5: musical interpretation (task 6.6; Req 8, 11.4; D-030, D-033). Pure; no DOM.
import { ImportError, InvalidTimeSignatureError } from '../import/errors.ts';
import type { ImportErrorCode } from '../import/errors.ts';
import type { RawEvent, RawKey, RawLyric, RawMeasure, RawPart, RawScore, RawTime } from '../import/types.ts';
import { buildBeatGrid } from './rhythm/beatGrid.ts';
import { inferDurationType, interpretDuration } from './rhythm/duration.ts';
import { defaultTimeSignature, parseTimeSignature } from './rhythm/timeSignature.ts';
import { identifyParts } from './satb/identifyParts.ts';
import type {
  DurationType,
  KeySignature,
  LyricSyllable,
  Measure,
  NoteEvent,
  Part,
  RestEvent,
  Score,
  TimeSignature,
} from './types.ts';

const MAX_MESSAGE = 200;

function fail(code: ImportErrorCode, message: string): ImportError {
  return new ImportError(code, message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1)}…` : message);
}

function partLabel(part: RawPart): string {
  const id = String(part.id).slice(0, 30);
  const name = String(part.name).slice(0, 30);
  return name === '' ? `part ${id}` : `part ${id} (${name})`;
}

function where(part: RawPart, measure: RawMeasure): string {
  return `${partLabel(part)}, measure ${String(measure.number).slice(0, 20)}`;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function toKeySignature(key: RawKey): KeySignature {
  const m = typeof key.mode === 'string' ? key.mode.trim().toLowerCase() : '';
  const mode = m === 'major' || m === 'minor' ? m : 'unknown';
  return { fifths: key.fifths, mode };
}

function sortedLyrics(lyrics: RawLyric[]): LyricSyllable[] {
  // Array.prototype.sort is stable, so equal verses keep their source order (Req 8.7).
  return lyrics
    .map((l) => ({ text: l.text, syllabic: l.syllabic, verse: l.verse }))
    .sort((a, b) => a.verse - b.verse);
}

/** Per-part mutable state; never shared between parts (C1). */
interface PartState {
  activeDivisions: number | null;
  activeKey: KeySignature;
  activeTime: TimeSignature;
  pendingKey: KeySignature | null;
  firstVoice: string | null;
}

function sameKey(a: KeySignature, b: KeySignature): boolean {
  return a.fifths === b.fifths && a.mode === b.mode;
}

function checkKey(key: RawKey, part: RawPart, measure: RawMeasure): void {
  if (!Number.isInteger(key.fifths) || key.fifths < -7 || key.fifths > 7) {
    throw fail(
      'UNSUPPORTED_NOTATION',
      `Key signature in ${where(part, measure)} is not supported. Only keys from 7 flats to 7 sharps are allowed.`,
    );
  }
}

function checkTime(time: RawTime, part: RawPart, measure: RawMeasure): void {
  if (time.eventIndex > 0) {
    throw fail(
      'UNSUPPORTED_NOTATION',
      `A time signature appears after the first note in ${where(part, measure)}. Mid-measure meter changes are not supported.`,
    );
  }
}

/** Validates a <time> where it is visited; the error names the part and measure (D-033 item 7). */
function resolveTime(time: RawTime, part: RawPart, measure: RawMeasure): TimeSignature {
  checkTime(time, part, measure);
  try {
    return parseTimeSignature(time.beats, time.beatType);
  } catch (e) {
    if (!(e instanceof InvalidTimeSignatureError)) throw e;
    const suffix = ` (${where(part, measure)})`;
    const room = MAX_MESSAGE - suffix.length;
    const detail = e.message.length > room ? `${e.message.slice(0, Math.max(0, room - 1))}…` : e.message;
    throw new InvalidTimeSignatureError(`${detail}${suffix}`.slice(0, MAX_MESSAGE));
  }
}

function checkEvent(event: RawEvent, part: RawPart, measure: RawMeasure, state: PartState): void {
  if (event.kind === 'note' && event.isChord) {
    throw fail('UNSUPPORTED_CHORD', `Chords are not supported. A chord note was found in ${where(part, measure)}.`);
  }
  if (state.firstVoice === null) {
    state.firstVoice = event.voice;
  } else if (event.voice !== state.firstVoice) {
    throw fail(
      'UNSUPPORTED_VOICE_STRUCTURE',
      `More than one voice was found in ${where(part, measure)}. Only one voice per part is supported.`,
    );
  }
  if (!isPositiveInteger(event.duration)) {
    throw fail(
      'UNSUPPORTED_NOTE_DURATION',
      `A ${event.kind} in ${where(part, measure)} has a missing or invalid duration, which is not supported.`,
    );
  }
}

function resolveWritten(
  event: RawEvent,
  divisions: number,
  part: RawPart,
  measure: RawMeasure,
): { durationType: DurationType; dotCount: 0 | 1 | 2 } {
  if (event.durationType === null) {
    const inferred = inferDurationType(event.duration, divisions);
    if (inferred === null) {
      throw fail(
        'DURATION_UNKNOWN_TYPE',
        `The ${event.kind} length (${event.duration} ticks) in ${where(part, measure)} has no note type and does not match a supported value.`,
      );
    }
    return inferred;
  }
  const dots = event.dotCount;
  if (!Number.isInteger(dots) || dots < 0 || dots > 2) {
    throw fail(
      'DURATION_INVALID_DOT_COUNT',
      `A ${event.kind} in ${where(part, measure)} has ${String(dots)} dots. Only 0, 1 or 2 dots are supported.`,
    );
  }
  const type = event.durationType as DurationType;
  try {
    interpretDuration(type, 0);
  } catch {
    throw fail(
      'DURATION_UNKNOWN_TYPE',
      `The note type "${String(event.durationType).slice(0, 20)}" in ${where(part, measure)} is not recognised.`,
    );
  }
  return { durationType: type, dotCount: dots as 0 | 1 | 2 };
}

function toDomainEvent(
  event: RawEvent,
  divisions: number,
  part: RawPart,
  measure: RawMeasure,
): NoteEvent | RestEvent {
  const written = resolveWritten(event, divisions, part, measure);
  if (event.kind === 'rest') {
    return { kind: 'rest', durationTicks: event.duration, ...written };
  }
  return {
    kind: 'note',
    pitch: { step: event.pitch.step, alter: event.pitch.alter, octave: event.pitch.octave },
    durationTicks: event.duration,
    ...written,
    tieStart: event.tieStart,
    tieStop: event.tieStop,
    lyrics: sortedLyrics(event.lyrics),
  };
}

function buildMeasure(part: RawPart, measure: RawMeasure, state: PartState, index: number): Measure {
  // Divisions: this part only, effective immediately (Req 8.8).
  if (measure.divisions !== null) {
    if (!isPositiveInteger(measure.divisions)) {
      throw fail('SCORE_BUILD_ERROR', `Divisions in ${where(part, measure)} must be a positive whole number.`);
    }
    state.activeDivisions = measure.divisions;
  }
  // Req 8.8 / D-025: missing divisions is an error only for a measure that contains events.
  // An empty measure before any divisions takes the first positive divisions value declared
  // later in the same part (look-ahead), else 1 (nothing to measure). That value is never
  // stored in `state`, so a measure with events can never inherit an invented value.
  let divisions: number;
  if (state.activeDivisions !== null) {
    divisions = state.activeDivisions;
  } else if (measure.events.length > 0) {
    throw fail('SCORE_BUILD_ERROR', `No divisions value is declared before ${where(part, measure)}, so note lengths cannot be read.`);
  } else {
    divisions = 1;
    for (let i = index + 1; i < part.measures.length; i++) {
      const later = part.measures[i]?.divisions;
      if (later !== null && later !== undefined) {
        if (isPositiveInteger(later)) divisions = later;
        break;
      }
    }
  }

  // A key from the previous measure's mid-measure change takes effect now (D-033 item 1).
  if (state.pendingKey !== null) {
    state.activeKey = state.pendingKey;
    state.pendingKey = null;
  }

  // Single pass in document order: attribute elements sit before the event they precede.
  const events: (NoteEvent | RestEvent)[] = [];
  const found: { startKey: RawKey | null; startTime: TimeSignature | null; laterKey: RawKey | null } = {
    startKey: null,
    startTime: null,
    laterKey: null,
  };
  const visitAttributes = (index: number): void => {
    for (const key of measure.keys) {
      if (key.eventIndex !== index) continue;
      checkKey(key, part, measure);
      if (index === 0) {
        found.startKey = key;
        continue;
      }
      // A key with notes or rests of this part after it, in the same measure (D-043 item 2): a
      // restatement of the key in force is harmless; a real change would give the following
      // notes the wrong sol-fa, so it is rejected. A key after the last event is handled below.
      const inForce = found.startKey !== null ? toKeySignature(found.startKey) : state.activeKey;
      if (!sameKey(toKeySignature(key), inForce)) {
        throw fail(
          'UNSUPPORTED_NOTATION',
          `A key change in the middle of ${where(part, measure)} is not supported. Put the key change at the start of a measure.`,
        );
      }
    }
    for (const time of measure.times) {
      if (time.eventIndex !== index) continue;
      found.startTime = resolveTime(time, part, measure);
    }
  };
  measure.events.forEach((event, i) => {
    visitAttributes(i);
    checkEvent(event, part, measure, state);
    events.push(toDomainEvent(event, divisions, part, measure));
  });
  // Elements positioned after the last event (or with an out-of-range index).
  for (const key of measure.keys) {
    if (key.eventIndex >= measure.events.length || !Number.isInteger(key.eventIndex) || key.eventIndex < 0) {
      checkKey(key, part, measure);
      if (key.eventIndex === 0) found.startKey = key;
      else found.laterKey = key;
    }
  }
  for (const time of measure.times) {
    if (time.eventIndex >= measure.events.length || !Number.isInteger(time.eventIndex) || time.eventIndex < 0) {
      found.startTime = resolveTime(time, part, measure);
    }
  }

  if (found.startKey !== null) state.activeKey = toKeySignature(found.startKey);
  if (found.laterKey !== null) state.pendingKey = toKeySignature(found.laterKey);
  if (found.startTime !== null) state.activeTime = found.startTime;

  const timeSignature = { ...state.activeTime };
  const isImplicit = measure.implicit === true;
  const total = events.reduce((sum, e) => sum + e.durationTicks, 0);
  if (isImplicit && total === 0) {
    throw fail('MEASURE_DURATION_MISMATCH', `${where(part, measure)} is marked implicit but contains no notes or rests.`);
  }
  const { cells, warning } = buildBeatGrid(events, timeSignature, divisions, { isImplicit });
  if (warning !== null) {
    throw fail(
      'MEASURE_DURATION_MISMATCH',
      `${where(part, measure)} has ${warning.actualTicks} ticks but its time signature needs ${warning.expectedTicks}.`,
    );
  }
  return {
    number: measure.number,
    isImplicit,
    divisionsPerQuarter: divisions,
    activeKey: { ...state.activeKey },
    timeSignature,
    beatCells: cells,
  };
}

export function buildScore(raw: RawScore): Score {
  if (raw === null || raw === undefined) {
    throw fail('SCORE_BUILD_ERROR', 'The parsed score is missing.');
  }
  if (!Array.isArray(raw.parts)) {
    throw fail('SCORE_BUILD_ERROR', 'The parsed score has no "parts" field.');
  }
  raw.parts.forEach((p, i) => {
    if (p === null || p === undefined || typeof p !== 'object') {
      throw fail('SCORE_BUILD_ERROR', `Part ${i + 1} of the parsed score is missing.`);
    }
    if (!Array.isArray(p.measures)) {
      throw fail('SCORE_BUILD_ERROR', `${partLabel(p)} has no "measures" field.`);
    }
  });
  const voices = identifyParts(
    raw.parts.map((p) => ({ partName: p.name, partAbbreviation: p.abbreviation, isSplitVoice: p.voiceSplit != null })),
  );
  const parts: Part[] = raw.parts.map((rawPart, index) => {
    if (!Array.isArray(rawPart.measures)) {
      throw fail('SCORE_BUILD_ERROR', `${partLabel(rawPart)} has no "measures" field.`);
    }
    const state: PartState = {
      activeDivisions: null,
      activeKey: { fifths: 0, mode: 'major' },
      activeTime: defaultTimeSignature(),
      pendingKey: null,
      firstVoice: null,
    };
    const measures = rawPart.measures.map((m, i) => buildMeasure(rawPart, m, state, i));
    const s = rawPart.voiceSplit;
    const split =
      s == null
        ? null
        : {
            sourceId: s.sourceId,
            sourceIndex: s.sourceIndex,
            voice: s.voice,
            order: s.order,
            restFromOtherVoice: Array.isArray(s.restFromOtherVoice) ? [...s.restFromOtherVoice] : [],
          };
    return { id: rawPart.id, name: rawPart.name, voice: split === null ? (voices[index] ?? null) : null, split, measures };
  });
  const repeatMeasures = Array.isArray(raw.repeatMeasures)
    ? raw.repeatMeasures.filter((n): n is string => typeof n === 'string')
    : [];
  return { title: raw.title, parts, repeatMeasures };
}
