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
  Part,
  Score,
  ScoreEvent,
  TimeSignature,
} from './types.ts';

const MAX_MESSAGE = 200;

function fail(code: ImportErrorCode, message: string): ImportError {
  return new ImportError(code, message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1)}…` : message);
}

/** "part P1 (Name)": for a voice split from a shared staff, the source part the user knows (D-044). */
function staffLabel(part: RawPart): string {
  const id = String(part.voiceSplit?.sourceId ?? part.id).slice(0, 30);
  const name = String(part.name).slice(0, 30);
  return name === '' ? `part ${id}` : `part ${id} (${name})`;
}

/** "part P1 (Name)", or "part P1 (Name), voice 3" for a voice split from a shared staff (D-044). */
function partLabel(part: RawPart): string {
  const split = part.voiceSplit;
  if (split == null) return staffLabel(part);
  // A multi-staff part names the staff too (D-049), so a voice id reused on two staves stays clear.
  const staff = split.staves > 1 ? `, staff ${split.staff}` : '';
  return `${staffLabel(part)}${staff}, voice ${String(split.voice).slice(0, 10)}`;
}

function where(part: RawPart, measure: RawMeasure): string {
  return `${partLabel(part)}, measure ${String(measure.number).slice(0, 20)}`;
}

/** "part P1 (Name), measure 3, voice 1": the voice of the measure's first note or rest, when it has one. */
function whereWithVoice(part: RawPart, measure: RawMeasure): string {
  const voice = measure.events[0]?.voice;
  return voice === undefined ? where(part, measure) : `${where(part, measure)}, voice ${String(voice).slice(0, 10)}`;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function toKeySignature(key: RawKey): KeySignature {
  const m = typeof key.mode === 'string' ? key.mode.trim().toLowerCase() : '';
  const mode = m === 'major' || m === 'minor' ? m : 'unknown';
  // A named mode other than major or minor is converted as unknown (D-034) but its name is kept for display (D-060).
  if (mode === 'unknown' && m !== '' && m !== 'none' && m !== 'unknown') return { fifths: key.fifths, mode, modeName: m.slice(0, 24) };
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
  /** The latest explicit pickup (a measure marked implicit), recorded for D-045. */
  pickup: { ticks: number; divisions: number; beats: number; beatType: number } | null;
  /** True when the part's unmarked short first measure is read as a pickup (D-045, amended); see `unmarkedPickupCompletedByLastMeasure`. */
  inferPickup: boolean;
}

/**
 * The length of a measure of one part: the sum of its events' durations, or null when one has no valid
 * duration. An unresolved span (D-044) counts by its length only: it is the staff's own measure length,
 * which the importer fills to for a voice that writes nothing there, so it adds no musical content.
 */
function measureTicks(measure: RawMeasure): number | null {
  let total = 0;
  for (const e of measure.events) {
    if (!isPositiveInteger(e.duration)) return null;
    total += e.duration;
  }
  return total;
}

/**
 * D-045 (amended): whether the first measure of a part, which the file does not mark as a pickup, is
 * read as one. Every condition must hold, else the measure is judged like any other:
 * 1. the part has a second measure, and no measure is marked `implicit` (no explicit pickup to compete with);
 * 2. the first measure states the time signature and the divisions, and both are valid;
 * 3. no later measure states a time signature (no new section, so the calculation stays reliable);
 * 4. every event of the first and last measure has a valid duration (see `measureTicks`);
 * 5. the first measure is shorter than one bar, and the last measure is not empty;
 * 6. the first and last measures use the same divisions, and first + last equals exactly one bar in
 *    integer arithmetic: (first + last) * beatType === beats * divisions * 4. Nothing is rounded.
 * It never adds a rest and never changes a duration. Every other measure is still checked as before.
 */
function unmarkedPickupCompletedByLastMeasure(part: RawPart): boolean {
  const measures = part.measures;
  const first = measures[0];
  const last = measures[measures.length - 1];
  if (measures.length < 2 || first === undefined || last === undefined) return false;
  if (measures.some((m) => m.implicit === true)) return false;
  const stated = first.times.filter((t) => t.eventIndex === 0);
  if (stated.length !== 1 || first.times.length !== 1) return false;
  if (measures.slice(1).some((m) => m.times.length > 0)) return false;
  let time: TimeSignature;
  try {
    time = parseTimeSignature(stated[0]?.beats ?? null, stated[0]?.beatType ?? null);
  } catch {
    return false;
  }
  if (!isPositiveInteger(first.divisions)) return false;
  let divisionsAtLast: number = first.divisions;
  for (const m of measures.slice(1)) {
    if (m.divisions === null) continue;
    if (!isPositiveInteger(m.divisions)) return false;
    divisionsAtLast = m.divisions;
  }
  if (divisionsAtLast !== first.divisions) return false;
  const a = measureTicks(first);
  const b = measureTicks(last);
  if (a === null || b === null || a === 0 || b === 0) return false;
  const bar = time.beats * first.divisions * 4;
  return a * time.beatType < bar && (a + b) * time.beatType === bar;
}

function sameKey(a: KeySignature, b: KeySignature): boolean {
  return a.fifths === b.fifths && a.mode === b.mode && a.modeName === b.modeName;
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
): ScoreEvent {
  const written = resolveWritten(event, divisions, part, measure);
  if (event.kind === 'unresolved') {
    // D-044: kept as its own kind so no later stage can mistake it for a rest.
    return { kind: 'unresolved', durationTicks: event.duration, ...written };
  }
  if (event.kind === 'rest') {
    return {
      kind: 'rest',
      durationTicks: event.duration,
      ...written,
      ...(event.implied === true ? { implied: true as const } : {}),
      ...(event.fermata !== undefined ? { fermata: { placements: [...event.fermata.placements] } } : {}),
    };
  }
  return {
    kind: 'note',
    pitch: { step: event.pitch.step, alter: event.pitch.alter, octave: event.pitch.octave },
    durationTicks: event.duration,
    ...written,
    tieStart: event.tieStart,
    tieStop: event.tieStop,
    lyrics: sortedLyrics(event.lyrics),
    ...(event.fermata !== undefined ? { fermata: { placements: [...event.fermata.placements] } } : {}),
    ...(event.chordTones !== undefined && event.chordTones.length > 0
      ? {
          chordTones: event.chordTones.map((t) => ({
            pitch: { step: t.pitch.step, alter: t.pitch.alter, octave: t.pitch.octave },
            tieStart: t.tieStart,
            tieStop: t.tieStop,
          })),
        }
      : {}),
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
  const events: ScoreEvent[] = [];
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
  // D-045: a pickup (a measure marked implicit) and a measure that together fill exactly one bar
  // are one bar split in two. The file states the pickup explicitly, so the short measure that
  // completes it is accepted when it ends the part or the next measure starts a new section: it is
  // another explicit pickup (a repeated section) or it states a time signature (the next
  // movement), or its own barline closes a repeat or an ending (a section ends in the file). Any other short
  // measure is still a mismatch.
  const pickup = state.pickup;
  const next = part.measures[index + 1];
  const completesPickup =
    !isImplicit &&
    pickup !== null &&
    (next === undefined || next.implicit === true || next.times.length > 0 || measure.sectionEnd === true) &&
    index > 0 &&
    pickup.divisions === divisions &&
    pickup.beats === timeSignature.beats &&
    pickup.beatType === timeSignature.beatType &&
    total > 0 &&
    (pickup.ticks + total) * timeSignature.beatType === timeSignature.beats * divisions * 4;
  // D-045 (amended): an unmarked short first measure that the part's last measure completes exactly.
  const inferredPickup = index === 0 && !isImplicit && state.inferPickup && total * timeSignature.beatType < timeSignature.beats * divisions * 4;
  const shortMeasure = isImplicit || completesPickup || inferredPickup;
  if (!isImplicit && index > 0 && found.startTime !== null) {
    // A new stated time signature starts a new section, so an earlier pickup cannot be completed after it.
    state.pickup = null;
  }
  // Only a measure that is really short is a pickup. An implicit measure of full length (MuseScore marks
  // a second ending this way) is not one and must not replace the pickup the final bar completes.
  if ((isImplicit || inferredPickup) && total * timeSignature.beatType < timeSignature.beats * divisions * 4) {
    state.pickup = { ticks: total, divisions, beats: timeSignature.beats, beatType: timeSignature.beatType };
  }
  const { cells, warning } = buildBeatGrid(events, timeSignature, divisions, { isImplicit: shortMeasure });
  if (warning !== null) {
    throw fail(
      'MEASURE_DURATION_MISMATCH',
      // Every voice of a shared staff is completed to the staff's longest voice (D-044), so the
      // length belongs to the staff, not to the voice that happens to be checked first.
      `${part.voiceSplit == null ? whereWithVoice(part, measure) : `${staffLabel(part)}, measure ${String(measure.number).slice(0, 20)}`} has ${warning.actualTicks} ticks but its time signature needs ${warning.expectedTicks}.`,
    );
  }
  return {
    number: measure.number,
    isImplicit: shortMeasure,
    ...(inferredPickup ? { inferredPickup: true as const } : {}),
    divisionsPerQuarter: divisions,
    activeKey: { ...state.activeKey },
    timeSignature,
    beatCells: cells,
    ...(measure.barlines !== undefined && measure.barlines.length > 0 ? { barlines: measure.barlines.map((b) => ({ ...b })) } : {}),
    ...(measure.directions !== undefined && measure.directions.length > 0 ? { navigation: measure.directions.map((d) => ({ ...d })) } : {}),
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
      pickup: null,
      inferPickup: unmarkedPickupCompletedByLastMeasure(rawPart),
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
            staff: s.staff,
            staves: s.staves,
            restFromOtherVoice: Array.isArray(s.restFromOtherVoice) ? [...s.restFromOtherVoice] : [],
          };
    const t = rawPart.transpose;
    const base = { id: rawPart.id, name: rawPart.name, voice: split === null ? (voices[index] ?? null) : null, split, measures };
    return t === undefined ? base : { ...base, transpose: { diatonic: t.diatonic, chromatic: t.chromatic, octaveChange: t.octaveChange } };
  });
  const repeatMeasures = Array.isArray(raw.repeatMeasures)
    ? raw.repeatMeasures.filter((n): n is string => typeof n === 'string')
    : [];
  const skippedNotes = {
    graceNotes: raw.skippedNotes?.graceNotes ?? 0,
    cueNotes: raw.skippedNotes?.cueNotes ?? 0,
    lyrics: raw.skippedNotes?.lyrics ?? 0,
    ...(raw.skippedNotes?.fermatas ? { fermatas: raw.skippedNotes.fermatas } : {}),
  };
  const omittedParts = Array.isArray(raw.omittedParts) ? raw.omittedParts.filter((n): n is string => typeof n === 'string') : [];
  return { title: raw.title, parts, repeatMeasures, skippedNotes, omittedParts };
}
