// Stage 4: MusicXML parser (task 7.1; D-032, D-033, D-022, D-030, D-042). Reachable only through the
// dynamic import in pipeline.ts. Targeted traversal: direct children only, matched by localName.
// No descendant-search DOM APIs are used to find musical content.
import { ImportError } from './errors.ts';
import type { ImportErrorCode } from './errors.ts';
import { splitVoices } from './splitVoices.ts';
import type { TimedMeasure } from './splitVoices.ts';
import type { RawEvent, RawKey, RawLyric, RawNote, RawPart, RawPitch, RawRest, RawScore, RawTime } from './types.ts';

const MAX_MESSAGE = 200;
const STEPS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
const SYLLABIC = ['begin', 'middle', 'end', 'single'] as const;
const ELISION_DEFAULT = '\u203F';

function fail(code: ImportErrorCode, message: string): ImportError {
  return new ImportError(code, message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1)}…` : message);
}

// ---- direct-child helpers -------------------------------------------------------------------

// Index loops over the live `children` collection: no per-lookup array allocation (M6).
function child(parent: Element, name: string): Element | null {
  const list = parent.children;
  for (let i = 0; i < list.length; i++) {
    const c = list[i] as Element;
    if (c.localName === name) return c;
  }
  return null;
}

function childrenNamed(parent: Element, name: string): Element[] {
  const out: Element[] = [];
  const list = parent.children;
  for (let i = 0; i < list.length; i++) {
    const c = list[i] as Element;
    if (c.localName === name) out.push(c);
  }
  return out;
}

function countChildren(parent: Element, name: string): number {
  let n = 0;
  const list = parent.children;
  for (let i = 0; i < list.length; i++) {
    if ((list[i] as Element).localName === name) n += 1;
  }
  return n;
}

function textOf(el: Element): string {
  return el.textContent ?? '';
}

function childText(parent: Element, name: string): string {
  const c = child(parent, name);
  return c === null ? '' : textOf(c).trim();
}

/** Parses a plain (optionally signed) decimal number; null when the text is not numeric. */
function parseNumber(text: string): number | null {
  const t = text.trim();
  if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(t)) return null;
  return Number(t);
}

function parseInteger(text: string): number | null {
  const t = text.trim();
  return /^[+-]?\d+$/.test(t) ? Number(t) : null;
}

// ---- error context --------------------------------------------------------------------------

interface PartCtx {
  id: string;
  name: string;
}

function partLabel(part: PartCtx): string {
  const id = part.id.slice(0, 30);
  const name = part.name.slice(0, 30);
  return name === '' ? `part ${id}` : `part ${id} (${name})`;
}

function where(part: PartCtx, measureNumber: string): string {
  return `${partLabel(part)}, measure ${measureNumber.slice(0, 20)}`;
}

// ---- note pieces ----------------------------------------------------------------------------

function readPitch(pitch: Element, at: string): RawPitch {
  const step = childText(pitch, 'step');
  if (!(STEPS as readonly string[]).includes(step)) {
    throw fail('UNSUPPORTED_NOTATION', `A pitch in ${at} has an invalid step "${step.slice(0, 10)}".`);
  }
  const alterEl = child(pitch, 'alter');
  let alter = 0;
  if (alterEl !== null) {
    const a = parseNumber(textOf(alterEl));
    if (a === null || a < -2 || a > 2) {
      throw fail('UNSUPPORTED_NOTATION', `A pitch in ${at} has an unsupported alteration "${textOf(alterEl).trim().slice(0, 10)}".`);
    }
    alter = a;
  }
  const octave = parseInteger(childText(pitch, 'octave'));
  if (octave === null || octave < 0 || octave > 9) {
    throw fail('UNSUPPORTED_NOTATION', `A pitch in ${at} has a missing or invalid octave.`);
  }
  return { step: step as RawPitch['step'], alter, octave };
}

function readLyrics(note: Element, at: string): RawLyric[] {
  const out: RawLyric[] = [];
  for (const lyric of childrenNamed(note, 'lyric')) {
    let text = '';
    let hasText = false;
    let pendingElision: string | null = null;
    let syllabic: RawLyric['syllabic'] = 'single';
    for (let i = 0; i < lyric.children.length; i++) {
      const c = lyric.children[i] as Element;
      if (c.localName === 'syllabic') {
        const s = textOf(c).trim();
        syllabic = (SYLLABIC as readonly string[]).includes(s) ? (s as RawLyric['syllabic']) : 'single';
      } else if (c.localName === 'elision') {
        const e = textOf(c);
        pendingElision = e.trim() === '' ? ELISION_DEFAULT : e;
      } else if (c.localName === 'text') {
        const t = textOf(c);
        if (t.trim() === '') continue;
        text = hasText ? `${text}${pendingElision ?? ELISION_DEFAULT}${t}` : t;
        hasText = true;
        pendingElision = null;
      }
    }
    if (!hasText) continue;
    let verse = 1;
    const num = lyric.getAttribute('number');
    if (num !== null) {
      const v = /^\d+$/.test(num.trim()) ? Number(num.trim()) : 0;
      if (v < 1) {
        throw fail('UNSUPPORTED_NOTATION', `A lyric in ${at} has verse number "${num.slice(0, 10)}". Only positive whole verse numbers are supported.`);
      }
      verse = v;
    }
    // D-043 item 5: two lyric lines with one verse number (for example a verse and a chorus told
    // apart only by their name attribute) cannot be shown separately, so they are not merged.
    if (out.some((l) => l.verse === verse)) {
      throw fail(
        'UNSUPPORTED_NOTATION',
        `A note in ${at} has two lyrics for verse ${verse}. Give each lyric line its own number.`,
      );
    }
    out.push({ syllabic, text, verse });
  }
  return out;
}

/** Validates and converts one <note>. Throws on the first unsupported feature. */
function readNote(note: Element, part: PartCtx, measureNumber: string, voices: string[]): RawEvent {
  const at = where(part, measureNumber);
  if (child(note, 'grace') !== null) {
    throw fail('UNSUPPORTED_NOTE_DURATION', `A grace note was found in ${at}. Grace notes are not supported.`);
  }
  if (child(note, 'chord') !== null) {
    throw fail('UNSUPPORTED_CHORD', `Chords are not supported. A chord note was found in ${at}.`);
  }
  if (child(note, 'cue') !== null) {
    throw fail('UNSUPPORTED_NOTATION', `A cue note was found in ${at}. Cue notes are not supported.`);
  }
  const pitchEl = child(note, 'pitch');
  const restEl = child(note, 'rest');
  if (child(note, 'unpitched') !== null) {
    throw fail('UNSUPPORTED_NOTATION', `An unpitched note was found in ${at}. Unpitched notes are not supported.`);
  }
  if ((pitchEl === null) === (restEl === null)) {
    throw fail('UNSUPPORTED_NOTATION', `A note in ${at} must contain exactly one of pitch or rest.`);
  }
  const staffEl = child(note, 'staff');
  if (staffEl !== null && parseInteger(textOf(staffEl)) !== 1) {
    throw fail('UNSUPPORTED_NOTATION', `A note in ${at} is on staff "${textOf(staffEl).trim().slice(0, 10)}". Only staff 1 is supported.`);
  }
  const durationEl = child(note, 'duration');
  if (durationEl === null) {
    throw fail('UNSUPPORTED_NOTE_DURATION', `A note or rest in ${at} has no duration, which is not supported.`);
  }
  const duration = parseNumber(textOf(durationEl));
  if (duration === null || !Number.isInteger(duration) || duration <= 0) {
    throw fail('UNSUPPORTED_NOTE_DURATION', `A note or rest in ${at} has an invalid duration "${textOf(durationEl).trim().slice(0, 20)}". It must be a positive whole number.`);
  }
  const voiceText = childText(note, 'voice');
  const voice = voiceText === '' ? '1' : voiceText;
  // Up to two voices per part (D-042): two voices on one staff are separated by splitVoices.ts.
  if (!voices.includes(voice)) {
    if (voices.length >= 2) {
      throw fail('UNSUPPORTED_VOICE_STRUCTURE', `A third voice ("${voice.slice(0, 10)}") was found in ${at}. At most two voices per staff are supported.`);
    }
    voices.push(voice);
  }
  const typeText = childText(note, 'type');
  const durationType = typeText === '' ? null : typeText;
  const dotCount = countChildren(note, 'dot');

  if (restEl !== null) {
    const rest: RawRest = { kind: 'rest', duration, durationType, dotCount, voice };
    return rest;
  }
  const pitch = readPitch(pitchEl as Element, at);
  let tieStart = false;
  let tieStop = false;
  for (const tie of childrenNamed(note, 'tie')) {
    const type = tie.getAttribute('type');
    if (type === 'start') tieStart = true;
    else if (type === 'stop') tieStop = true;
  }
  const raw: RawNote = {
    kind: 'note',
    pitch,
    duration,
    durationType,
    dotCount,
    tieStart,
    tieStop,
    isChord: false,
    voice,
    lyrics: readLyrics(note, at),
  };
  return raw;
}

// ---- attributes -----------------------------------------------------------------------------

interface MeasureAcc {
  divisions: number | null;
  keys: RawKey[];
  times: RawTime[];
  events: RawEvent[];
  /** Cursor tick of each entry in `keys` and `times` (D-033 item 1, D-042) */
  keyTicks: number[];
  timeTicks: number[];
}

function readKey(key: Element, at: string, number: string, eventIndex: number): RawKey {
  const fifthsEl = child(key, 'fifths');
  if (fifthsEl === null) {
    throw fail('UNSUPPORTED_NOTATION', `A key signature in ${at} has no fifths value. Only traditional keys are supported.`);
  }
  const fifths = parseInteger(textOf(fifthsEl));
  if (fifths === null || fifths < -7 || fifths > 7) {
    throw fail('UNSUPPORTED_NOTATION', `A key signature in ${at} has fifths "${textOf(fifthsEl).trim().slice(0, 10)}". Only -7 to 7 is supported.`);
  }
  const mode = childText(key, 'mode');
  return { fifths, mode: mode === '' ? 'unknown' : mode, measureNumber: number, eventIndex };
}

function readTime(time: Element, number: string, eventIndex: number): RawTime {
  // More than one beats / beat-type element (compound or alternating meters) cannot be
  // represented faithfully, so both values are null and buildScore rejects with TIME_SIG_INVALID.
  const beatsEls = childrenNamed(time, 'beats');
  const typeEls = childrenNamed(time, 'beat-type');
  const single = beatsEls.length <= 1 && typeEls.length <= 1;
  const beats = single && beatsEls[0] !== undefined ? parseInteger(textOf(beatsEls[0])) : null;
  const beatType = single && typeEls[0] !== undefined ? parseInteger(textOf(typeEls[0])) : null;
  return { beats, beatType, measureNumber: number, eventIndex };
}

/** Sounding pitch would differ from written pitch, so transposed parts are rejected (M1). */
function checkTranspose(transpose: Element, at: string): void {
  const reject = (): ImportError =>
    fail('UNSUPPORTED_NOTATION', `Transposed parts are not supported. A transposition was found in ${at}.`);
  for (const name of ['chromatic', 'diatonic']) {
    const el = child(transpose, name);
    if (el === null) continue;
    const v = parseNumber(textOf(el));
    if (v === null || v !== 0) throw reject();
  }
}

/**
 * `cursor` is the position of the <attributes> element in ticks from the start of the measure, and
 * `inForce` the divisions value in force for this part before it (null when none yet). Positions
 * come from the cursor, not from how many notes precede the element in the file, so an element
 * written after a <backup> to the start of the measure applies from the start (D-033 item 1).
 */
function readAttributes(attrs: Element, acc: MeasureAcc, part: PartCtx, number: string, cursor: number, inForce: number | null): void {
  const at = where(part, number);
  for (let i = 0; i < attrs.children.length; i++) {
    const c = attrs.children[i] as Element;
    if (c.localName === 'divisions') {
      const d = parseInteger(textOf(c));
      if (cursor > 0) {
        throw fail('UNSUPPORTED_NOTATION', `A divisions change after the first note in ${at} is not supported.`);
      }
      if (d === null || d <= 0) {
        throw fail('SCORE_BUILD_ERROR', `Divisions in ${at} must be a positive whole number.`);
      }
      // At the start of the measure but after notes were read (after a <backup>): the notes already
      // read used the earlier value, so only a restatement of that same value can be represented.
      const current = acc.divisions ?? inForce;
      if (acc.events.length > 0 && d !== current) {
        throw fail('UNSUPPORTED_NOTATION', `Divisions change in ${at} after notes were written, so the measure would mix units.`);
      }
      acc.divisions = d;
    } else if (c.localName === 'key') {
      acc.keys.push(readKey(c, at, number, acc.events.length));
      acc.keyTicks.push(cursor);
    } else if (c.localName === 'time') {
      if (cursor > 0) {
        throw fail('UNSUPPORTED_NOTATION', `A time signature appears after the first note in ${at}. Mid-measure meter changes are not supported.`);
      }
      acc.times.push(readTime(c, number, acc.events.length));
      acc.timeTicks.push(cursor);
    } else if (c.localName === 'staves') {
      const s = parseInteger(textOf(c));
      if (s === null || s < 1 || s > 1) {
        throw fail('UNSUPPORTED_NOTATION', `${at} declares ${textOf(c).trim().slice(0, 10)} staves. Only one staff per part is supported.`);
      }
    } else if (c.localName === 'transpose') {
      checkTranspose(c, at);
    }
  }
}

// ---- parts ----------------------------------------------------------------------------------

/** Positive whole-number <duration> of a <backup> or <forward>. */
function cursorMove(el: Element, at: string): number {
  const durationEl = child(el, 'duration');
  const d = durationEl === null ? null : parseInteger(textOf(durationEl));
  if (d === null || d <= 0) {
    throw fail('UNSUPPORTED_VOICE_STRUCTURE', `A <${el.localName}> in ${at} has a missing or invalid duration, so the voices cannot be timed.`);
  }
  return d;
}

/** True for a <barline> that holds a repeat sign or an alternate ending (D-043 item 3). */
function isRepeatBarline(barline: Element): boolean {
  return child(barline, 'repeat') !== null || child(barline, 'ending') !== null;
}

/**
 * Reads one part. Returns one RawPart, or two when the part has two voices on its staff (D-042).
 * Numbers of measures with repeat signs or endings are added to `repeatMeasures`.
 */
function readPart(partEl: Element, ctx: PartCtx, index: number, abbreviation: string, repeatMeasures: string[]): RawPart[] {
  const measures: TimedMeasure[] = [];
  const voices: string[] = [];
  let inForce: number | null = null;
  let position = 0;
  for (let pi = 0; pi < partEl.children.length; pi++) {
    const m = partEl.children[pi] as Element;
    if (m.localName !== 'measure') continue;
    position += 1;
    const numAttr = m.getAttribute('number');
    const number = numAttr === null || numAttr === '' ? `#${position}` : numAttr;
    const acc: MeasureAcc = { divisions: null, keys: [], times: [], events: [], keyTicks: [], timeTicks: [] };
    const timed: TimedMeasure['events'] = [];
    let firstMove: 'backup' | 'forward' | null = null;
    // Cursor in ticks from the start of the measure. A note advances it by its duration; a
    // <backup> moves it back and a <forward> moves it on (D-042). Chords are rejected by readNote.
    let cursor = 0;
    for (let mi = 0; mi < m.children.length; mi++) {
      const c = m.children[mi] as Element;
      if (c.localName === 'attributes') {
        readAttributes(c, acc, ctx, number, cursor, inForce);
      } else if (c.localName === 'note') {
        const event = readNote(c, ctx, number, voices);
        acc.events.push(event);
        timed.push({ event, start: cursor, hidden: c.getAttribute('print-object') === 'no' });
        cursor += event.duration;
      } else if (c.localName === 'backup') {
        firstMove ??= 'backup';
        cursor -= cursorMove(c, where(ctx, number));
        if (cursor < 0) {
          throw fail('UNSUPPORTED_VOICE_STRUCTURE', `A <backup> in ${where(ctx, number)} moves before the start of the measure, so the voices cannot be timed.`);
        }
      } else if (c.localName === 'forward') {
        const staffEl = child(c, 'staff');
        if (staffEl !== null && parseInteger(textOf(staffEl)) !== 1) {
          throw fail('UNSUPPORTED_NOTATION', `A <forward> in ${where(ctx, number)} is on staff "${textOf(staffEl).trim().slice(0, 10)}". Only staff 1 is supported.`);
        }
        firstMove ??= 'forward';
        cursor += cursorMove(c, where(ctx, number));
      } else if (c.localName === 'barline') {
        if (isRepeatBarline(c) && !repeatMeasures.includes(number)) repeatMeasures.push(number);
      }
      // Any other child (direction, barline, print, sound, harmony, ...) is skipped (Req 6.8).
    }
    measures.push({
      measure: {
        number,
        implicit: m.getAttribute('implicit') === 'yes',
        divisions: acc.divisions,
        keys: acc.keys,
        times: acc.times,
        events: [],
      },
      events: timed,
      keyTicks: acc.keyTicks,
      timeTicks: acc.timeTicks,
      firstMove,
    });
    if (acc.divisions !== null) inForce = acc.divisions;
  }
  return splitVoices(
    { id: ctx.id, name: ctx.name, abbreviation, index, at: (n) => where(ctx, n) },
    measures,
  );
}

function readTitle(root: Element): string | null {
  const work = child(root, 'work');
  const fromWork = work === null ? '' : childText(work, 'work-title');
  if (fromWork !== '') return fromWork;
  const movement = childText(root, 'movement-title');
  return movement === '' ? null : movement;
}

export function parseMusicXml(xml: string): RawScore {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement as Element | null;
  if (root === null || root.localName === 'parsererror' || child(root, 'parsererror') !== null) {
    throw fail('XML_MALFORMED', 'The file is not well-formed XML. It may be damaged or incomplete.');
  }
  if (root.localName === 'score-timewise') {
    throw fail('XML_TIMEWISE_UNSUPPORTED', 'This MusicXML file uses the timewise layout (score-timewise), which is not supported.');
  }
  if (root.localName !== 'score-partwise') {
    throw fail('XML_NOT_MUSICXML', 'This file is XML but not a MusicXML score (no score-partwise root element).');
  }

  // part-list: score-part order defines RawScore.parts order (D-033 item 8).
  const declared: { ctx: PartCtx; abbreviation: string }[] = [];
  const partList = child(root, 'part-list');
  if (partList !== null) {
    for (const sp of childrenNamed(partList, 'score-part')) {
      const id = sp.getAttribute('id') ?? '';
      if (id === '' || declared.some((d) => d.ctx.id === id)) {
        throw fail('XML_NOT_MUSICXML', `A score-part has a missing or duplicate id "${id.slice(0, 30)}".`);
      }
      declared.push({ ctx: { id, name: childText(sp, 'part-name') }, abbreviation: childText(sp, 'part-abbreviation') });
    }
  }
  if (declared.length === 0) {
    throw fail('XML_NOT_MUSICXML', 'The score declares no parts in its part-list.');
  }
  const partEls = childrenNamed(root, 'part');
  const byId = new Map<string, Element>();
  for (const p of partEls) {
    const id = p.getAttribute('id') ?? '';
    if (!declared.some((d) => d.ctx.id === id) || byId.has(id)) {
      throw fail('XML_NOT_MUSICXML', `Part "${id.slice(0, 30)}" has no matching or unique score-part in the part-list.`);
    }
    byId.set(id, p);
  }
  for (const d of declared) {
    if (!byId.has(d.ctx.id)) {
      throw fail('XML_NOT_MUSICXML', `The part-list declares part "${d.ctx.id.slice(0, 30)}" but the score has no such part.`);
    }
  }

  // Parts are read and validated one at a time in part-list order (D-033 item 8).
  const parts: RawPart[] = [];
  const repeatMeasures: string[] = [];
  declared.forEach((d, index) => {
    parts.push(...readPart(byId.get(d.ctx.id) as Element, d.ctx, index, d.abbreviation, repeatMeasures));
  });
  const ids = new Set<string>();
  for (const p of parts) {
    if (ids.has(p.id)) {
      throw fail('XML_NOT_MUSICXML', `Two parts would share the id "${p.id.slice(0, 30)}" after separating voices.`);
    }
    ids.add(p.id);
  }
  return { title: readTitle(root), parts, repeatMeasures };
}
