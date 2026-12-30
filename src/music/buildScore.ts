// Stage 5: musical interpretation (task 6.6; Req 8, 11.4; D-030, D-033). Pure; no DOM.
import { ImportError, InvalidTimeSignatureError } from '../import/errors.ts';
import type { ImportErrorCode } from '../import/errors.ts';
import type { RawClef, RawEvent, RawKey, RawLyric, RawMeasure, RawPart, RawScore, RawTime } from '../import/types.ts';
import { buildBeatGrid } from './rhythm/beatGrid.ts';
import { inferDurationType, interpretDuration } from './rhythm/duration.ts';
import { defaultTimeSignature, parseTimeSignature } from './rhythm/timeSignature.ts';
import { analyseSlurs } from './slurs.ts';
import { identifyParts } from './satb/identifyParts.ts';
import type {
  Clef,
  ClefChange,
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
  return `${staffLabel(part)}${staff}, voice ${String(split.voice).slice(0, 40)}`;
}

function where(part: RawPart, measure: RawMeasure): string {
  return `${partLabel(part)}, measure ${String(measure.number).slice(0, 20)}`;
}

/** "part P1 (Name), measure 3, voice 1": the voice of the measure's first note or rest, when it has one. */
function whereWithVoice(part: RawPart, measure: RawMeasure): string {
  const voice = measure.events[0]?.voice;
  return voice === undefined ? where(part, measure) : `${where(part, measure)}, voice ${String(voice).slice(0, 40)}`;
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

const DEFAULT_CLEF_LINE: Record<string, number> = { G: 2, F: 4, C: 3 };

function toClef(raw: RawClef): Clef {
  const sign = typeof raw.sign === 'string' ? raw.sign : '';
  const line = Number.isInteger(raw.line) ? (raw.line as number) : (DEFAULT_CLEF_LINE[sign.toUpperCase()] ?? null);
  return { sign, line, octaveChange: Number.isInteger(raw.octaveChange) ? raw.octaveChange : 0 };
}

function sortedLyrics(lyrics: RawLyric[]): LyricSyllable[] {
  // Array.prototype.sort is stable, so equal verses keep their source order (Req 8.7).
  return lyrics
    .map((l) => ({
      text: l.text,
      syllabic: l.syllabic,
      verse: l.verse,
      ...(l.line === undefined ? {} : { line: l.line }),
      ...(l.name === undefined ? {} : { name: l.name }),
    }))
    .sort((a, b) => a.verse - b.verse || (a.line ?? 0) - (b.line ?? 0));
}

/** Per-part mutable state; never shared between parts (C1). */
interface PartState {
  activeDivisions: number | null;
  activeKey: KeySignature;
  /** True once this part has stated a key signature; until then `activeKey` is only the C-major default, not the file's key (D-079). */
  keyStated: boolean;
  /** Clef in force (D-070); null until the file gives one */
  activeClef: Clef | null;
  activeTime: TimeSignature;
  /** True once this part has stated a time signature; until then `activeTime` is only the 4/4 default (D-083). */
  timeStated: boolean;
  pendingKey: KeySignature | null;
  firstVoice: string | null;
  /** The latest explicit pickup (a measure marked implicit), recorded for D-045. */
  pickup: { ticks: number; divisions: number; beats: number; beatType: number } | null;
  /** Why the part's unmarked short first measure is read as a pickup (D-045, amended); see `unmarkedPickupBasis`. Null when it is not. */
  inferPickup: 'completes' | 'full-final-bar' | 'completes-meter-change' | null;
  /** D-045 amendment 6: the unmarked first measure that the final bar completes across a meter change. Never `pickup`, so sections are untouched. */
  meterPickup: { ticks: number; divisions: number } | null;
  /** True while the part's latest time statement is `<senza-misura/>` (no fixed metre, D-090). */
  senza: boolean;
  /** The beat grid a senza-misura measure borrows, by measure position: the time signature in force in the first part that states one. */
  gridTimes: (TimeSignature | null)[];
  /** True for the strict reading (before D-090): a bar that does not match its time signature, and `<senza-misura/>`, are errors. */
  strict: boolean;
}

/** Options of `buildScore`. */
export interface BuildScoreOptions {
  /**
   * The reading before D-090: a measure whose notes do not add up to its time signature throws
   * MEASURE_DURATION_MISMATCH, and `<senza-misura/>` throws TIME_SIG_INVALID. The import pipeline tries this first, so a
   * file that imported before D-090 gives exactly the same score; only a file this reading refuses is read as written.
   */
  strict?: boolean;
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

/** What `unmarkedPickupFacts` found out about a part whose conditions (a)-(e) hold. */
interface UnmarkedFirstMeasure {
  /** Length of the first measure, in ticks of `divisions`. */
  first: number;
  /** Length of the last measure, in ticks of `divisions`. */
  last: number;
  divisions: number;
  time: TimeSignature;
  /** The time signature in force at the last measure (equal to `time` when the part never changes meter). */
  finalTime: TimeSignature;
  /** Each real change of time signature after the first measure: the measure's position in the part and the new meter. */
  changes: { index: number; beats: number; beatType: number }[];
}

/**
 * D-045 (amended) conditions (a)-(e) of one part, and the lengths they need:
 * (a) the part has a second measure, and (b) no measure is marked `implicit` (no explicit pickup to compete with);
 * (c) the first measure states the time signature (once, at its start) and the divisions, and both are valid;
 * (d) no later measure states a time signature after its first event or an invalid one, and no later measure
 *     states two different ones; the same signature restated at the start of a later measure is accepted.
 *     A different signature stated at the start of a later measure is a meter change (amendment 6): it is
 *     recorded, and the part qualifies only if it ends in a meter other than its first (see `unmarkedPickupBasis`);
 * (e) the divisions are unchanged to the last measure, and every event of the first and last measure has a
 *     valid duration (see `measureTicks`), both measures non-empty, the first one shorter than one bar.
 * Returns null when any of them fails.
 */
function unmarkedPickupFacts(part: RawPart): UnmarkedFirstMeasure | null {
  const measures = part.measures;
  const first = measures[0];
  const last = measures[measures.length - 1];
  if (measures.length < 2 || first === undefined || last === undefined) return null;
  if (measures.some((m) => m.implicit === true)) return null;
  // Amendment 4: every statement of the time signature in the first measure counts, not only a single one
  // (a two-staff part may state it once per staff with a staff `number`), as long as they are all the
  // same signature at the start of the measure. A later measure that states a different time signature, or
  // states one anywhere but at its start, still refuses the reading (D-045 (d), amendment 5); the same
  // signature restated at the start of a later measure does not.
  const stated = first.times.filter((t) => t.eventIndex === 0);
  const firstStated = stated[0];
  if (firstStated === undefined || stated.length !== first.times.length) return null;
  const sameAsFirst = (t: { beats: number | null; beatType: number | null }): boolean =>
    t.beats === firstStated.beats && t.beatType === firstStated.beatType;
  if (!stated.every(sameAsFirst)) return null;
  let time: TimeSignature;
  try {
    time = timeOf(firstStated);
  } catch {
    return null;
  }
  let finalTime = time;
  const changes: UnmarkedFirstMeasure['changes'] = [];
  for (let i = 1; i < measures.length; i++) {
    const m = measures[i];
    if (m === undefined || m.times.length === 0) continue;
    if (m.times.some((t) => t.eventIndex !== 0 || t.senzaMisura === true)) return null;
    const firstOfMeasure = m.times[0];
    if (firstOfMeasure === undefined) continue;
    if (m.times.some((t) => t.beats !== firstOfMeasure.beats || t.beatType !== firstOfMeasure.beatType)) return null;
    let stated: TimeSignature;
    try {
      stated = timeOf(firstOfMeasure);
    } catch {
      return null;
    }
    if (stated.beats === finalTime.beats && stated.beatType === finalTime.beatType) continue;
    changes.push({ index: i, beats: stated.beats, beatType: stated.beatType });
    finalTime = stated;
  }
  // Returning to the first meter is not supported: the reading stays limited to one change of meter in effect at the end.
  if (changes.length > 0 && finalTime.beats === time.beats && finalTime.beatType === time.beatType) return null;
  if (!isPositiveInteger(first.divisions)) return null;
  let divisionsAtLast: number = first.divisions;
  for (const m of measures.slice(1)) {
    if (m.divisions === null) continue;
    if (!isPositiveInteger(m.divisions)) return null;
    divisionsAtLast = m.divisions;
  }
  if (divisionsAtLast !== first.divisions) return null;
  const a = measureTicks(first);
  const b = measureTicks(last);
  if (a === null || b === null || a === 0 || b === 0) return null;
  if (a * time.beatType >= time.beats * first.divisions * 4) return null;
  return { first: a, last: b, divisions: first.divisions, time, finalTime, changes };
}

/**
 * D-045 (amended): why the first measure of a part, which the file does not mark as a pickup, is read as
 * one, or null when it is not. Conditions (a)-(e) are in `unmarkedPickupFacts`; then one of:
 * - 'completes' (amendment 2): (f) first + last equals exactly one bar in integer arithmetic:
 *   (first + last) * beatType === beats * divisions * 4;
 * - 'completes-meter-change' (amendment 6): the part changes meter at the start of a later measure and
 *   (first + last) * finalBeatType === finalBeats * divisions * 4, one bar of the final meter. Only used when
 *   every part agrees; see `unmarkedPickupPlan`.
 * - 'full-final-bar' (amendment 3): the last measure is exactly one bar, (last) * beatType === beats * divisions * 4.
 *   This one is only used when every part agrees; see `unmarkedPickupPlan`.
 * It never adds a rest and never changes a duration. Every other measure is still checked as before.
 */
function unmarkedPickupBasis(facts: UnmarkedFirstMeasure | null): 'completes' | 'full-final-bar' | 'completes-meter-change' | null {
  if (facts === null) return null;
  if (facts.changes.length > 0) {
    // Amendment 6: the final bar completes the pickup across a meter change, in the meter in force at the final bar.
    // 'full-final-bar' is never read across a meter change.
    return (facts.first + facts.last) * facts.finalTime.beatType === facts.finalTime.beats * facts.divisions * 4 ? 'completes-meter-change' : null;
  }
  const bar = facts.time.beats * facts.divisions * 4;
  if ((facts.first + facts.last) * facts.time.beatType === bar) return 'completes';
  if (facts.last * facts.time.beatType === bar) return 'full-final-bar';
  return null;
}

/**
 * D-045 amendment 3 (owner approval, Option 2): the decision for every part of the score. A part whose
 * final measure completes its first measure keeps amendment 2 on its own. The 'full-final-bar' reading
 * (an unmarked short first measure, a complete final bar) is a score-level decision, because a full
 * final bar says nothing about the first measure by itself: it is made only when every relevant part
 * agrees. The relevant parts are the parts buildScore is given, which is after voices of a shared staff
 * are separated (every voice of a staff has the staff's length, D-044, so a staff counts once in effect),
 * that have events in their first measure. Each of them must satisfy (a)-(e) and end with a complete bar,
 * and all must have the same first-measure length as a fraction of a quarter note (ticks / divisions,
 * compared exactly by cross-multiplication). One disagreeing part means no part is read this way.
 */
function unmarkedPickupPlan(parts: RawPart[]): ('completes' | 'full-final-bar' | 'completes-meter-change' | null)[] {
  const facts = parts.map((p) => unmarkedPickupFacts(p));
  const plan = facts.map((f) => unmarkedPickupBasis(f));
  const relevant = parts.map((p) => (p.measures[0]?.events.length ?? 0) > 0);
  const agree = (): boolean => {
    let ref: UnmarkedFirstMeasure | null = null;
    for (let i = 0; i < parts.length; i++) {
      if (!relevant[i]) continue;
      const f = facts[i] ?? null;
      if (f === null || unmarkedPickupBasis(f) !== 'full-final-bar') return false;
      if (ref === null) ref = f;
      else if (f.first * ref.divisions !== ref.first * f.divisions) return false;
    }
    return ref !== null;
  };
  const everyoneAgrees = agree();
  // Amendment 6: a meter-change reading needs every relevant part to read it the same way: the same first
  // measure (as a fraction of a quarter), the same changes at the same measure positions, the same final meter.
  const sameMeterChange = (a: UnmarkedFirstMeasure, b: UnmarkedFirstMeasure): boolean =>
    a.first * b.divisions === b.first * a.divisions &&
    a.finalTime.beats === b.finalTime.beats &&
    a.finalTime.beatType === b.finalTime.beatType &&
    a.time.beats === b.time.beats &&
    a.time.beatType === b.time.beatType &&
    a.changes.length === b.changes.length &&
    a.changes.every((c, k) => c.index === b.changes[k]?.index && c.beats === b.changes[k]?.beats && c.beatType === b.changes[k]?.beatType);
  const meterAgrees = (): boolean => {
    let ref: UnmarkedFirstMeasure | null = null;
    for (let i = 0; i < parts.length; i++) {
      if (!relevant[i]) continue;
      const f = facts[i] ?? null;
      if (f === null || plan[i] !== 'completes-meter-change') return false;
      if (ref === null) ref = f;
      else if (!sameMeterChange(ref, f)) return false;
    }
    return ref !== null;
  };
  const meterEveryoneAgrees = meterAgrees();
  return plan.map((basis, i) => {
    if (basis === 'completes-meter-change') return meterEveryoneAgrees && relevant[i] ? basis : null;
    if (basis !== 'full-final-bar') return basis;
    return everyoneAgrees && relevant[i] ? basis : null;
  });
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

/** The time signature a <time> states, with its beat groups when it is additive or composite (D5). */
function timeOf(time: RawTime): TimeSignature {
  return parseTimeSignature(time.beats, time.beatType, time.additive);
}

function checkTime(time: RawTime, part: RawPart, measure: RawMeasure): void {
  if (time.eventIndex > 0) {
    throw fail(
      'UNSUPPORTED_NOTATION',
      `A time signature appears after the first note in ${where(part, measure)}. Mid-measure meter changes are not supported.`,
    );
  }
}

/**
 * Validates a <time> where it is visited; the error names the part and measure (D-033 item 7). `<senza-misura/>`
 * (no fixed metre) is read as written (D-090) and returns 'senza'.
 */
function resolveTime(time: RawTime, part: RawPart, measure: RawMeasure, strict: boolean): TimeSignature | 'senza' {
  checkTime(time, part, measure);
  if (time.senzaMisura === true) {
    if (!strict) return 'senza';
    // The strict reading: no fixed metre is not supported; the message names that, not a bad <beats> value.
    throw new InvalidTimeSignatureError(`${where(part, measure)} has no fixed time signature (<senza-misura/>). Music without a fixed metre is not supported.`.slice(0, MAX_MESSAGE));
  }
  if (time.unsupportedMeter !== undefined) {
    const { kind, text } = time.unsupportedMeter;
    const label = kind === 'additive' ? 'Additive' : 'Mixed';
    const why = time.unsupportedMeter.reason === undefined ? '' : `: ${time.unsupportedMeter.reason}`;
    throw new InvalidTimeSignatureError(`${label} time signature ${text} is not supported yet${why} (${where(part, measure)}).`.slice(0, MAX_MESSAGE));
  }
  try {
    return timeOf(time);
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

/** Valid MusicXML note types the importer does not support (the message says so instead of "not recognised"). */
const KNOWN_UNSUPPORTED_TYPES: ReadonlySet<string> = new Set(['maxima', 'long', 'breve', '64th', '128th', '256th', '512th', '1024th']);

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
      KNOWN_UNSUPPORTED_TYPES.has(String(event.durationType))
        ? `The note type "${String(event.durationType)}" in ${where(part, measure)} is not supported yet. The shortest supported note is the 32nd.`
        : `The note type "${String(event.durationType).slice(0, 20)}" in ${where(part, measure)} is not recognised.`,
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
  // D-069: a whole-measure rest with no note type whose length is not one note value (a bar of 9/8, 5/4
  // or 7/8). Its length is checked against its measure in buildMeasure; the type is only nominal.
  const wholeMeasure =
    event.kind === 'rest' && event.measureRest === true && event.durationType === null && inferDurationType(event.duration, divisions) === null;
  const written = wholeMeasure ? { durationType: 'whole' as const, dotCount: 0 as const } : resolveWritten(event, divisions, part, measure);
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
      ...(wholeMeasure ? { wholeMeasure: true as const } : {}),
      ...(event.fermata !== undefined ? { fermata: { placements: [...event.fermata.placements] } } : {}),
      ...(event.writtenStaff !== undefined ? { writtenStaff: event.writtenStaff } : {}),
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
    ...(event.slurs !== undefined && event.slurs.length > 0 ? { slurs: event.slurs.map((x) => ({ type: x.type, number: x.number })) } : {}),
    ...(event.articulations !== undefined && event.articulations.length > 0 ? { articulations: [...event.articulations] } : {}),
    ...(event.writtenStaff !== undefined ? { writtenStaff: event.writtenStaff } : {}),
    ...(event.chordTones !== undefined && event.chordTones.length > 0
      ? {
          chordTones: event.chordTones.map((t) => ({
            pitch: { step: t.pitch.step, alter: t.pitch.alter, octave: t.pitch.octave },
            tieStart: t.tieStart,
            tieStop: t.tieStop,
            ...(t.writtenStaff !== undefined ? { writtenStaff: t.writtenStaff } : {}),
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
  const found: { startKey: RawKey | null; startTime: TimeSignature | 'senza' | null; laterKey: RawKey | null } = {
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
      found.startTime = resolveTime(time, part, measure, state.strict);
    }
  };
  measure.events.forEach((event, i) => {
    visitAttributes(i);
    checkEvent(event, part, measure, state);
    events.push(toDomainEvent(event, divisions, part, measure));
  });
  // Clefs (D-070): one at the measure's start is in force for all of it, one between events is a change,
  // and one after the last event takes effect in the next measure. They never throw.
  let startClef: Clef | null = null;
  const clefChanges: ClefChange[] = [];
  let laterClef: Clef | null = null;
  const rawClefs = Array.isArray(measure.clefs) ? measure.clefs : [];
  for (const raw of rawClefs) {
    if (raw === null || typeof raw !== 'object' || typeof raw.sign !== 'string' || raw.sign === '') continue;
    const clef = toClef(raw);
    if (!Number.isInteger(raw.eventIndex) || raw.eventIndex < 0 || raw.eventIndex >= events.length) {
      if (raw.eventIndex === 0 || events.length === 0) startClef = clef;
      else laterClef = clef;
    } else if (raw.eventIndex === 0) startClef = clef;
    else clefChanges.push({ clef, eventIndex: raw.eventIndex });
  }
  if (startClef !== null) state.activeClef = startClef;
  const clefAtStart = state.activeClef;
  const lastClef = laterClef ?? clefChanges[clefChanges.length - 1]?.clef ?? null;
  if (lastClef !== null) state.activeClef = lastClef;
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
      found.startTime = resolveTime(time, part, measure, state.strict);
    }
  }

  if (found.startKey !== null) {
    state.activeKey = toKeySignature(found.startKey);
    state.keyStated = true;
  }
  if (found.laterKey !== null) state.pendingKey = toKeySignature(found.laterKey);
  if (found.startTime === 'senza') {
    state.senza = true;
  } else if (found.startTime !== null) {
    state.activeTime = found.startTime;
    state.timeStated = true;
    state.senza = false;
  }

  // No fixed metre (D-090): the measure has no expected length. Its cells use the score's beat grid.
  const senza = state.senza;
  const timeSignature = senza ? { ...(state.gridTimes[index] ?? defaultTimeSignature()) } : { ...state.activeTime };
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
  const inferredPickup = index === 0 && !isImplicit && state.inferPickup !== null && total * timeSignature.beatType < timeSignature.beats * divisions * 4;
  // Amendment 6: the final measure of a part whose unmarked first measure it completes across a meter change.
  const meterPickup = state.meterPickup;
  const completesMeterPickup =
    !isImplicit &&
    meterPickup !== null &&
    index > 0 &&
    index === part.measures.length - 1 &&
    meterPickup.divisions === divisions &&
    total > 0 &&
    (meterPickup.ticks + total) * timeSignature.beatType === timeSignature.beats * divisions * 4;
  const shortMeasure = isImplicit || completesPickup || completesMeterPickup || inferredPickup;
  if (
    !isImplicit &&
    index > 0 &&
    found.startTime !== null &&
    found.startTime !== 'senza' &&
    state.pickup !== null &&
    (state.pickup.beats !== timeSignature.beats || state.pickup.beatType !== timeSignature.beatType)
  ) {
    // A new stated time signature starts a new section, so an earlier pickup cannot be completed after it.
    // The same signature restated (D-045 amendment 5) does not: the bar the pickup completes is unchanged.
    state.pickup = null;
  }
  // Only a measure that is really short is a pickup. An implicit measure of full length (MuseScore marks
  // a second ending this way) is not one and must not replace the pickup the final bar completes.
  // An unmarked pickup read because the final bar is complete ('full-final-bar') is not recorded: no later
  // short measure may complete it, so a short middle measure stays rejected.
  if (inferredPickup && state.inferPickup === 'completes-meter-change') {
    // Not state.pickup: the section logic for explicit pickups stays as it is.
    state.meterPickup = { ticks: total, divisions };
  }
  if ((isImplicit || (inferredPickup && state.inferPickup === 'completes')) && total * timeSignature.beatType < timeSignature.beats * divisions * 4) {
    state.pickup = { ticks: total, divisions, beats: timeSignature.beats, beatType: timeSignature.beatType };
  }
  // D-069, relaxed (D-090): a whole-measure rest keeps its written length. When it does not fill the bar,
  // the measure is read as written and listed as not matching its time signature, like any other bar.
  const { cells, warning } = buildBeatGrid(events, timeSignature, divisions, { isImplicit: shortMeasure, asWritten: true, unmetered: senza });
  if (warning !== null && (total === 0 || state.strict)) {
    // A measure with no notes or rests at all is not a bar written short: it stays an error. The strict reading
    // (before D-090) rejects every bar that does not add up.
    throw fail(
      'MEASURE_DURATION_MISMATCH',
      `${part.voiceSplit == null ? whereWithVoice(part, measure) : `${staffLabel(part)}, measure ${String(measure.number).slice(0, 20)}`} has ${warning.actualTicks} ticks but its time signature needs ${warning.expectedTicks}.`,
    );
  }
  return {
    number: measure.number,
    isImplicit: shortMeasure,
    ...(inferredPickup && state.inferPickup !== null ? { inferredPickup: true as const, inferredPickupBasis: state.inferPickup } : {}),
    divisionsPerQuarter: divisions,
    activeKey: { ...state.activeKey },
    ...(state.keyStated ? {} : { keyStated: false as const }),
    ...(state.timeStated && !senza ? {} : { timeStated: false as const }),
    ...(clefAtStart !== null ? { clef: { ...clefAtStart } } : {}),
    ...(clefChanges.length > 0 ? { clefChanges: clefChanges.map((c) => ({ eventIndex: c.eventIndex, clef: { ...c.clef } })) } : {}),
    timeSignature,
    ...(warning !== null ? { irregular: { writtenTicks: warning.actualTicks, expectedTicks: warning.expectedTicks } } : {}),
    ...(senza ? { senzaMisura: true as const } : {}),
    beatCells: cells,
    ...(measure.barlines !== undefined && measure.barlines.length > 0 ? { barlines: measure.barlines.map((b) => ({ ...b })) } : {}),
    ...(measure.directions !== undefined && measure.directions.length > 0 ? { navigation: measure.directions.map((d) => ({ ...d })) } : {}),
    ...(measure.tempos !== undefined && measure.tempos.length > 0 ? { tempos: measure.tempos.map((t) => ({ ...t })) } : {}),
    ...(measure.dynamics !== undefined && measure.dynamics.length > 0 ? { dynamics: measure.dynamics.map((d) => ({ ...d })) } : {}),
  };
}

/**
 * D-083: a part that states no key signature anywhere inherits the score-level key (the key of the first
 * part that states one), measure by measure, so sol-fa, the staff key signature, playback and transposition
 * read one key. A part that states its own key, and a part whose own key appears later, are left alone.
 * Inherited measures keep `keyStated: false` (the part did not state it) and gain `keyInherited: true`.
 */
/**
 * The beat grid a senza-misura measure borrows (D-090), by measure position: the time signature in force in the
 * first part that states one. Only a grid for the cells; it is never shown as the part's time signature.
 */
function gridTimesOf(parts: RawPart[]): (TimeSignature | null)[] {
  for (const part of parts) {
    const out: (TimeSignature | null)[] = [];
    let current: TimeSignature | null = null;
    let any = false;
    for (const m of part.measures) {
      for (const t of m.times) {
        if (t.senzaMisura === true) continue;
        try {
          current = timeOf(t);
          any = true;
        } catch {
          // An invalid time is reported where the part is built.
        }
      }
      out.push(current);
    }
    if (any) return out;
  }
  return [];
}

function inheritScoreKey(parts: Part[]): void {
  const source = parts.find((p) => p.measures[0] !== undefined && p.measures[0].keyStated !== false);
  if (source === undefined) return;
  for (const part of parts) {
    if (part === source || part.measures.length === 0) continue;
    if (!part.measures.every((m) => m.keyStated === false)) continue;
    part.measures.forEach((m, i) => {
      const from = source.measures[Math.min(i, source.measures.length - 1)];
      if (from === undefined) return;
      m.activeKey = { ...from.activeKey };
      m.keyInherited = true;
    });
  }
}

export function buildScore(raw: RawScore, options: BuildScoreOptions = {}): Score {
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
  const pickupPlan = unmarkedPickupPlan(raw.parts);
  const gridTimes = gridTimesOf(raw.parts);
  const parts: Part[] = raw.parts.map((rawPart, index) => {
    if (!Array.isArray(rawPart.measures)) {
      throw fail('SCORE_BUILD_ERROR', `${partLabel(rawPart)} has no "measures" field.`);
    }
    const state: PartState = {
      activeDivisions: null,
      activeKey: { fifths: 0, mode: 'major' },
      keyStated: false,
      activeClef: null,
      activeTime: defaultTimeSignature(),
      timeStated: false,
      pendingKey: null,
      firstVoice: null,
      pickup: null,
      inferPickup: pickupPlan[index] ?? null,
      meterPickup: null,
      senza: false,
      gridTimes,
      strict: options.strict === true,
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
    const base = { id: rawPart.id, name: rawPart.name, voice: split === null ? (voices[index] ?? null) : null, split, ...(split === null && rawPart.sourceIndex !== undefined ? { sourceIndex: rawPart.sourceIndex } : {}), measures };
    return t === undefined ? base : { ...base, transpose: { diatonic: t.diatonic, chromatic: t.chromatic, octaveChange: t.octaveChange } };
  });
  inheritScoreKey(parts);
  const repeatMeasures = Array.isArray(raw.repeatMeasures)
    ? raw.repeatMeasures.filter((n): n is string => typeof n === 'string')
    : [];
  const skippedNotes = {
    graceNotes: raw.skippedNotes?.graceNotes ?? 0,
    cueNotes: raw.skippedNotes?.cueNotes ?? 0,
    lyrics: raw.skippedNotes?.lyrics ?? 0,
    ...(raw.skippedNotes?.fermatas ? { fermatas: raw.skippedNotes.fermatas } : {}),
    ...(raw.skippedNotes?.tuplets ? { tuplets: raw.skippedNotes.tuplets } : {}),
  };
  const omittedParts = Array.isArray(raw.omittedParts) ? raw.omittedParts.filter((n): n is string => typeof n === 'string') : [];
  const hiddenEmptyParts = Array.isArray(raw.hiddenEmptyParts) ? raw.hiddenEmptyParts.filter((n): n is string => typeof n === 'string') : [];
  const slurs = parts.reduce((n, p) => n + analyseSlurs(p).ignored, 0);
  const tempos = raw.ignoredMarks?.tempos ?? 0;
  const dynamics = raw.ignoredMarks?.dynamics ?? 0;
  const ignoredMarks = { ...(tempos > 0 ? { tempos } : {}), ...(dynamics > 0 ? { dynamics } : {}), ...(slurs > 0 ? { slurs } : {}) };
  return {
    title: raw.title, parts, repeatMeasures, skippedNotes, omittedParts,
    ...(hiddenEmptyParts.length > 0 ? { hiddenEmptyParts } : {}),
    ...(Object.keys(ignoredMarks).length > 0 ? { ignoredMarks } : {}),
  };
}
