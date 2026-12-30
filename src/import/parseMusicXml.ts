// Stage 4: MusicXML parser (task 7.1; D-032, D-033, D-022, D-030, D-042). Reachable only through the
// dynamic import in pipeline.ts. Targeted traversal: direct children only, matched by localName.
// No descendant-search DOM APIs are used to find musical content.
import { ImportError } from './errors.ts';
import type { ImportErrorCode } from './errors.ts';
import { MAX_STAVES, MAX_VOICES_PER_STAFF, splitVoices } from './splitVoices.ts';
import type { TimedMeasure } from './splitVoices.ts';
import type { RawArticulation, RawBarline, RawClef, RawDynamic, RawEvent, RawFermata, RawKey, RawLyric, RawNavigation, RawNote, RawPart, RawPitch, RawRest, RawScore, RawSlur, RawTempo, RawTime, RawTranspose } from './types.ts';

const MAX_MESSAGE = 200;

/** Longest piece of a file's text quoted in an error message (long enough for "part12verse345"). */
const TOKEN_IN_MESSAGE = 40;

/** Notes left out or turned into rests while reading (D-046); reported in a notice, never silent. */
interface SkippedNotes {
  graceNotes: number;
  cueNotes: number;
  /** Lyric syllables that were on a grace or cue note and so are not shown. */
  lyrics: number;
  /** Fermatas on grace or cue notes, which are not shown on a token (D-055). */
  fermatas: number;
  /** Notes and rests inside a tuplet (<time-modification>); the staff view draws no bracket or number for them (D-073). */
  tuplets: number;
  /** Tempo markings with a number that cannot be used, and dynamics that are not understood (D-111). Counted in `Score.ignoredMarks`, not shown to the user; they are kept out of `skippedNotes`. */
  ignoredTempos: number;
  ignoredDynamics: number;
}

/** Options for {@link parseMusicXml}. */
export interface ParseOptions {
  /**
   * When set, only the parts with these ids are read (D-047). The other parts are not parsed, so
   * their notation cannot fail the import; their names are returned in `RawScore.omittedParts`.
   */
  partIds?: readonly string[];
  /** Used as the title when the file names none, e.g. its file name without the extension (D-074). */
  fallbackTitle?: string;
}

/** id, name and abbreviation of every part the file declares, without reading any music (D-047). */
export function listParts(source: string | Document): { id: string; name: string; abbreviation: string }[] {
  const doc = typeof source === 'string' ? new DOMParser().parseFromString(source, 'application/xml') : source;
  const root = doc.documentElement as Element | null;
  const list = root === null ? null : child(root, 'part-list');
  if (list === null) return [];
  return childrenNamed(list, 'score-part').map((sp) => ({
    id: sp.getAttribute('id') ?? '',
    name: childText(sp, 'part-name'),
    abbreviation: childText(sp, 'part-abbreviation'),
  }));
}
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
    throw fail('UNSUPPORTED_NOTATION', `A pitch in ${at} has an invalid step "${step.slice(0, TOKEN_IN_MESSAGE)}".`);
  }
  const alterEl = child(pitch, 'alter');
  let alter = 0;
  if (alterEl !== null) {
    const a = parseNumber(textOf(alterEl));
    if (a === null || a < -2 || a > 2) {
      throw fail('UNSUPPORTED_NOTATION', `A pitch in ${at} has an unsupported alteration "${textOf(alterEl).trim().slice(0, TOKEN_IN_MESSAGE)}".`);
    }
    alter = a;
  }
  const octave = parseInteger(childText(pitch, 'octave'));
  if (octave === null || octave < 0 || octave > 9) {
    throw fail('UNSUPPORTED_NOTATION', `A pitch in ${at} has a missing or invalid octave.`);
  }
  return { step: step as RawPitch['step'], alter, octave };
}

/**
 * The verse a <lyric number="..."> names, or -1 when it names none we can place. The schema types
 * `number` as an NMTOKEN, so it need not be a whole number. Only two forms are read: a plain
 * whole number (0 or more), and "part<N>verse<M>" (the form Sibelius writes, where M is the verse and
 * N the part's position), which is verse M. Any other token is not guessed at.
 */
function verseFromNumber(raw: string): number {
  const text = raw.trim();
  const digits = /^\d+$/.test(text) ? text : /^part\d+verse(\d+)$/.exec(text)?.[1];
  if (digits === undefined) return -1;
  const v = Number(digits);
  return Number.isSafeInteger(v) ? v : -1;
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
      const v = verseFromNumber(num);
      if (v < 0) {
        throw fail(
          'UNSUPPORTED_NOTATION',
          `A lyric in ${at} has verse number "${num.slice(0, TOKEN_IN_MESSAGE)}". Only whole verse numbers (0 or more), or "part<N>verse<M>", are supported.`,
        );
      }
      verse = v;
    }
    // D-103 (amends D-043 item 5): a second lyric with the same number is a distinct line of the same number (some
    // exporters number every extra verse "part1verse0"). It is kept, never merged: `line` is its place among the lyrics
    // of that number on this note, and `name` is the <lyric name> when present. The same number AND the same non-empty
    // name twice on one note names one line twice, which has no reading, so that is still rejected. The name is compared
    // whole: two names that share their first characters are two lines.
    const name = (lyric.getAttribute('name') ?? '').trim();
    const same = out.filter((l) => l.verse === verse);
    if (name !== '' && same.some((l) => (l.name ?? '') === name)) {
      throw fail(
        'UNSUPPORTED_NOTATION',
        `A note in ${at} has two lyrics for verse ${verse} with one name. Nothing was merged.`,
      );
    }
    out.push({ syllabic, text, verse, ...(same.length > 0 ? { line: same.length } : {}), ...(name === '' ? {} : { name }) });
  }
  return out;
}

/**
 * D-103: checks that the extra lyric lines of one number are the same lines on every note of a voice, so that line 2
 * of a verse number is line 2 on every note. A note with fewer lines than the voice's fullest note is placed by the
 * `name` of its lines when every one is named and found among them; otherwise it is ambiguous, and the import fails
 * rather than guess which line it belongs to. Nothing is merged, dropped or renumbered.
 */
function resolveLyricLines(part: PartCtx, measures: TimedMeasure[]): void {
  const groups = new Map<string, { number: string; lyrics: RawLyric[] }[]>();
  for (const tm of measures) {
    for (const t of tm.events) {
      if (t.event.kind !== 'note' || t.event.lyrics.length === 0) continue;
      const key = `${t.staff}:${t.event.voice}`;
      const list = groups.get(key) ?? [];
      list.push({ number: tm.measure.number, lyrics: t.event.lyrics });
      groups.set(key, list);
    }
  }
  for (const notes of groups.values()) {
    const verses = new Set<number>();
    for (const n of notes) for (const l of n.lyrics) if (l.line !== undefined) verses.add(l.verse);
    for (const verse of verses) {
      const names = (lyrics: RawLyric[]): string[] => lyrics.filter((l) => l.verse === verse).map((l) => l.name ?? '');
      let full: string[] = [];
      for (const n of notes) if (names(n.lyrics).length > full.length) full = names(n.lyrics);
      for (const n of notes) {
        const mine = n.lyrics.filter((l) => l.verse === verse);
        if (mine.length === 0 || mine.length === full.length) {
          if (mine.some((l, k) => (l.name ?? '') !== full[k])) {
            throw fail(
              'UNSUPPORTED_NOTATION',
              `The lyric lines numbered ${verse} in ${where(part, n.number)} are named differently from the same lines on other notes, so which line is which cannot be told. Nothing was merged.`,
            );
          }
          continue;
        }
        const placed = mine.map((l) => (l.name === undefined ? -1 : full.indexOf(l.name)));
        if (placed.some((k) => k < 0) || new Set(placed).size !== placed.length) {
          throw fail(
            'UNSUPPORTED_NOTATION',
            `A note in ${where(part, n.number)} has ${mine.length} lyric line${mine.length === 1 ? '' : 's'} numbered ${verse}, but other notes of the voice have ${full.length}. Which line it belongs to cannot be told. Nothing was merged.`,
          );
        }
        mine.forEach((l, k) => {
          const line = placed[k] as number;
          if (line === 0) delete l.line;
          else l.line = line;
        });
      }
    }
  }
}

/** The staves a part declares (D-049): null until a <staves> element is read, which means one staff. */
interface StaffState {
  declared: number | null;
  /** The part's <transpose> (D-050); null until one is read, which means no transposition. */
  transpose: RawTranspose | null;
  /** <transpose number="N"> values by staff number; they are resolved with `transpose` when the part ends. */
  numbered: Map<number, RawTranspose>;
  /** True once a note or rest of the part has been read, so a later first <transpose> is a change. */
  notesSeen: boolean;
}

/**
 * The 1-based staff named by a <note> or <forward> (D-049): 1 when <staff> is absent, which is how
 * the schema defaults it. A non-numeric value, or one outside 1 to the declared <staves>, is rejected.
 */
function readStaff(el: Element, part: PartCtx, number: string, staves: StaffState): number {
  const staffEl = child(el, 'staff');
  if (staffEl === null) return 1;
  const raw = textOf(staffEl).trim();
  const staff = parseInteger(raw);
  const count = staves.declared ?? 1;
  if (staff === null || staff < 1 || staff > count) {
    throw fail(
      'UNSUPPORTED_NOTATION',
      `A <${el.localName}> in ${where(part, number)} is on staff "${raw.slice(0, TOKEN_IN_MESSAGE)}", but the part has ${count} ${count === 1 ? 'staff' : 'staves'}. A staff must be a whole number from 1 to ${count}.`,
    );
  }
  return staff;
}

/** Distinct placements of <fermata> elements in file order (D-055), or undefined when there are none. */
function fermataOf(fermatas: Element[]): RawFermata | undefined {
  const placements: RawFermata['placements'] = [];
  for (const f of fermatas) {
    const t = f.getAttribute('type');
    const p = t === 'upright' || t === 'inverted' ? t : 'unspecified';
    if (!placements.includes(p)) placements.push(p);
  }
  return placements.length === 0 ? undefined : { placements };
}

/** The <fermata> elements of a note's <notations> (D-055). */
function readFermata(parent: Element): RawFermata | undefined {
  const found: Element[] = [];
  for (const n of childrenNamed(parent, 'notations')) found.push(...childrenNamed(n, 'fermata'));
  return fermataOf(found);
}

function countFermatas(parent: Element): number {
  let n = 0;
  for (const notations of childrenNamed(parent, 'notations')) n += countChildren(notations, 'fermata');
  return n;
}

/** Validates and converts one <note>. Throws on the first unsupported feature. */
function readNote(
  note: Element,
  part: PartCtx,
  measureNumber: string,
  staff: number,
  voices: { staff: number; voice: string }[],
  skipped: SkippedNotes,
  chordVoice: string | null,
): RawEvent | null {
  const voiceText = childText(note, 'voice');
  // A chord note without its own <voice> sounds with the note before it, so it takes that note's voice.
  const voice = voiceText !== '' ? voiceText : child(note, 'chord') !== null && chordVoice !== null ? chordVoice : '1';
  const place = where(part, measureNumber);
  const at = `${place}, voice ${voice.slice(0, TOKEN_IN_MESSAGE)}`;
  // D-046: a grace note has no <duration> and takes no time, so it is left out and counted.
  if (child(note, 'grace') !== null) {
    skipped.graceNotes += 1;
    skipped.fermatas += countFermatas(note);
    skipped.lyrics += readLyrics(note, at).length;
    return null;
  }
  const isCue = child(note, 'cue') !== null;
  if (isCue && child(note, 'chord') !== null) {
    // An extra tone of a cue chord takes no time of its own.
    skipped.cueNotes += 1;
    skipped.fermatas += countFermatas(note);
    skipped.lyrics += readLyrics(note, at).length;
    return null;
  }
  const isChord = child(note, 'chord') !== null;
  const pitchEl = child(note, 'pitch');
  const restEl = child(note, 'rest');
  // D-046: a cue note shows another instrument's music. It takes time but this part does not play
  // it, so it becomes a rest of the same length and is counted.
  if (!isCue && child(note, 'unpitched') !== null) {
    throw fail('UNSUPPORTED_NOTATION', `An unpitched note was found in ${at}. Unpitched notes are not supported.`);
  }
  if (isChord && pitchEl === null) {
    throw fail('UNSUPPORTED_CHORD', `A chord tone in ${at} is not a pitched note. Only pitched chord tones are supported.`);
  }
  if (!isCue && (pitchEl === null) === (restEl === null)) {
    throw fail('UNSUPPORTED_NOTATION', `A note in ${at} must contain exactly one of pitch or rest.`);
  }
  const durationEl = child(note, 'duration');
  if (durationEl === null) {
    throw fail('UNSUPPORTED_NOTE_DURATION', `A note or rest in ${at} has no duration, which is not supported.`);
  }
  const duration = parseNumber(textOf(durationEl));
  if (duration === null || !Number.isInteger(duration) || duration <= 0) {
    throw fail('UNSUPPORTED_NOTE_DURATION', `A note or rest in ${at} has an invalid duration "${textOf(durationEl).trim().slice(0, 20)}". It must be a positive whole number.`);
  }
  // Up to MAX_VOICES_PER_STAFF voices per staff (D-042, D-044, D-049); splitVoices.ts separates them.
  if (!voices.some((v) => v.voice === voice && v.staff === staff)) {
    if (voices.filter((v) => v.staff === staff).length >= MAX_VOICES_PER_STAFF) {
      throw fail(
        'UNSUPPORTED_VOICE_STRUCTURE',
        `A fifth voice ("${voice.slice(0, TOKEN_IN_MESSAGE)}") was found in ${place}. At most ${MAX_VOICES_PER_STAFF} voices per staff are supported.`,
      );
    }
    voices.push({ staff, voice });
  }
  const typeText = childText(note, 'type');
  const durationType = typeText === '' ? null : typeText;
  const dotCount = countChildren(note, 'dot');
  if (!isChord && child(note, 'time-modification') !== null) skipped.tuplets += 1;

  if (restEl !== null || isCue) {
    if (isCue) {
      skipped.cueNotes += 1;
      skipped.fermatas += countFermatas(note);
      skipped.lyrics += readLyrics(note, at).length;
    }
    const rest: RawRest = { kind: 'rest', duration, durationType, dotCount, voice };
    if (!isCue && restEl?.getAttribute('measure') === 'yes') rest.measureRest = true;
    // A cue note is turned into a rest; its fermata is not this part's, so it is counted, not shown.
    const restFermata = isCue ? undefined : readFermata(note);
    if (restFermata !== undefined) rest.fermata = restFermata;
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
  // D1: some files mark a tie only with <notations><tied>. It counts when the note has no <tie> at all (so the two are never
  // added together); "continue" is a stop and a start, "let-ring" and anything else is not a tie. Pairing by pitch is later.
  if (childrenNamed(note, 'tie').length === 0) {
    for (const notations of childrenNamed(note, 'notations')) {
      for (const tied of childrenNamed(notations, 'tied')) {
        const type = tied.getAttribute('type');
        if (type === 'start' || type === 'continue') tieStart = true;
        if (type === 'stop' || type === 'continue') tieStop = true;
      }
    }
  }
  const raw: RawNote = {
    kind: 'note',
    pitch,
    duration,
    durationType,
    dotCount,
    tieStart,
    tieStop,
    isChord,
    voice,
    lyrics: readLyrics(note, at),
  };
  const fermata = readFermata(note);
  if (fermata !== undefined) raw.fermata = fermata;
  const slurs = readSlurs(note);
  if (slurs.length > 0) raw.slurs = slurs;
  const articulations = readArticulations(note);
  if (articulations.length > 0) raw.articulations = articulations;
  return raw;
}

// ---- slurs, articulations, tempo and dynamics (D-111) ---------------------------------------------

/** The <slur> elements of a note's <notations>, in file order. A slur is data only: it never touches the note's pitch, duration or tie. */
function readSlurs(note: Element): RawSlur[] {
  const out: RawSlur[] = [];
  for (const notations of childrenNamed(note, 'notations')) {
    for (const slur of childrenNamed(notations, 'slur')) {
      const type = slur.getAttribute('type');
      if (type !== 'start' && type !== 'stop' && type !== 'continue') continue;
      const n = parseInteger(slur.getAttribute('number') ?? '');
      out.push({ type, number: n !== null && n >= 0 ? n : 1 });
    }
  }
  return out;
}

const ARTICULATION_NAMES: Record<string, RawArticulation> = {
  staccato: 'staccato',
  staccatissimo: 'staccato',
  tenuto: 'tenuto',
  accent: 'accent',
  'strong-accent': 'accent',
};

/** Staccato (and staccatissimo), tenuto and accent (and strong accent) of a note, once each, in file order. */
function readArticulations(note: Element): RawArticulation[] {
  const out: RawArticulation[] = [];
  for (const notations of childrenNamed(note, 'notations')) {
    for (const group of childrenNamed(notations, 'articulations')) {
      for (const a of Array.from(group.children)) {
        const kind = ARTICULATION_NAMES[a.localName];
        if (kind !== undefined && !out.includes(kind)) out.push(kind);
      }
    }
  }
  return out;
}

/** Quarter notes in one beat-unit value; null for a value that is not known. */
const BEAT_UNIT_QUARTERS: Record<string, number> = {
  maxima: 32, long: 16, breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125, '64th': 0.0625, '128th': 0.03125,
};

/** Highest tempo accepted, in quarter notes per minute. Anything higher is read as a mistake and not used. */
const MAX_FILE_QPM = 1000;

/**
 * The tempo a <direction> or <sound> states as a number, in quarter notes per minute. `<sound tempo>` is the playback value
 * and wins; otherwise a <metronome> with a beat unit (dotted or not) and a plain number per minute. Words such as "Allegro"
 * or "rit." give no number and are left out without comment. Returns `'ignored'` for a number that cannot be used.
 */
function readTempoQpm(el: Element): number | 'ignored' | null {
  const sound = el.localName === 'sound' ? el : child(el, 'sound');
  const attr = sound?.getAttribute('tempo');
  if (attr !== null && attr !== undefined && attr.trim() !== '') {
    const n = parseNumber(attr);
    return n !== null && n > 0 && n <= MAX_FILE_QPM ? n : 'ignored';
  }
  if (el.localName === 'sound') return null;
  for (const type of childrenNamed(el, 'direction-type')) {
    const metronome = child(type, 'metronome');
    if (metronome === null) continue;
    const unit = child(metronome, 'beat-unit');
    const perMinute = child(metronome, 'per-minute');
    // Two beat units and no per-minute is a metric modulation: it states no number of beats per minute.
    if (unit === null || perMinute === null) return countChildren(metronome, 'beat-unit') > 1 ? 'ignored' : null;
    const base = BEAT_UNIT_QUARTERS[textOf(unit).trim()];
    // "c. 72" or "60-66": the first number is taken.
    const found = /(\d+(?:\.\d+)?)/.exec(textOf(perMinute));
    if (base === undefined || found === null) return 'ignored';
    const dots = countChildren(metronome, 'beat-unit-dot');
    const qpm = Number(found[1]) * base * (2 - Math.pow(0.5, dots));
    return qpm > 0 && qpm <= MAX_FILE_QPM ? qpm : 'ignored';
  }
  return null;
}

/** A dynamic or wedge whose position is not known yet (ticks are turned into quarters once the measure's divisions are known). */
type Unplaced = RawDynamic extends infer T ? (T extends unknown ? Omit<T, 'quarters'> : never) : never;

/** The dynamic marks a MusicXML <dynamics> element may hold that the importer plays. Others are counted as not understood. */
const DYNAMIC_MARKS = new Set(['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'fp', 'sf', 'sfz', 'sfp', 'sffz', 'fz', 'rf', 'rfz']);

/** Where a direction takes effect, in ticks from the measure start: the cursor, moved by `<offset sound="yes">` only (otherwise the offset is placement). */
function soundingTicks(el: Element, cursor: number): number {
  const offset = el.localName === 'direction' ? child(el, 'offset') : null;
  if (offset === null || offset.getAttribute('sound') !== 'yes') return cursor;
  const n = parseNumber(textOf(offset));
  return n === null ? cursor : Math.max(0, cursor + n);
}

/** Dynamic marks, wedges and `<sound dynamics>` of one direction, with their position still in ticks. */
function readDynamicsOf(el: Element, ticks: number, skipped: SkippedNotes): { ticks: number; dynamic: Unplaced }[] {
  const out: { ticks: number; dynamic: Unplaced }[] = [];
  let marked = false;
  for (const type of el.localName === 'sound' ? [] : childrenNamed(el, 'direction-type')) {
    for (const d of childrenNamed(type, 'dynamics')) {
      for (const m of Array.from(d.children)) {
        if (DYNAMIC_MARKS.has(m.localName)) {
          out.push({ ticks, dynamic: { kind: 'level', mark: m.localName } });
          marked = true;
        } else {
          skipped.ignoredDynamics += 1;
        }
      }
    }
    for (const w of childrenNamed(type, 'wedge')) {
      const t = w.getAttribute('type');
      if (t !== 'crescendo' && t !== 'diminuendo' && t !== 'stop') continue;
      const n = parseInteger(w.getAttribute('number') ?? '');
      out.push({ ticks, dynamic: { kind: 'wedge', wedge: t, number: n !== null && n >= 0 ? n : 1 } });
    }
  }
  // <sound dynamics="80"> is a percentage of the default forte. A direction that also names a mark uses the mark (files often give both).
  const sound = el.localName === 'sound' ? el : child(el, 'sound');
  const percent = sound?.getAttribute('dynamics');
  if (!marked && percent !== null && percent !== undefined && percent.trim() !== '') {
    const value = parseNumber(percent);
    if (value !== null && value > 0 && value <= 1000) out.push({ ticks, dynamic: { kind: 'percent', value } });
    else skipped.ignoredDynamics += 1;
  }
  // The direction's own <staff> says which staff the mark is for (splitVoices keeps it for the voices of that staff only).
  const dirStaff = el.localName === 'direction' ? parseInteger(childText(el, 'staff')) : null;
  if (dirStaff !== null) for (const item of out) Object.assign(item.dynamic, { staff: dirStaff });
  return out;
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
  clefs: RawClef[];
  clefTicks: number[];
}

// ---- barlines and navigation directions (D-055) ------------------------------------------------

function readBarline(el: Element, eventIndex: number): RawBarline {
  const loc = el.getAttribute('location');
  const location = loc === 'left' || loc === 'middle' ? loc : 'right';
  const styleEl = child(el, 'bar-style');
  const out: RawBarline = { location, style: styleEl === null ? null : textOf(styleEl).trim(), eventIndex: location === 'middle' ? eventIndex : 0 };
  const repeat = child(el, 'repeat');
  const dir = repeat?.getAttribute('direction');
  if (repeat !== null && (dir === 'forward' || dir === 'backward')) {
    const times = parseInteger(repeat.getAttribute('times') ?? '');
    out.repeat = { direction: dir, times: times !== null && times >= 1 ? times : null };
  }
  const ending = child(el, 'ending');
  const type = ending?.getAttribute('type');
  if (ending !== null && (type === 'start' || type === 'stop' || type === 'discontinue')) {
    out.ending = { number: (ending.getAttribute('number') ?? '').trim(), type, text: textOf(ending).trim() };
  }
  const fermata = fermataOf(childrenNamed(el, 'fermata'));
  if (fermata !== undefined) out.fermata = fermata;
  return out;
}

const NAV_DS = /^(?:d\.?\s?s\.?|dal\s+segno)(?:\s+al\s+(fine|coda))?\.?$/i;
const NAV_DC = /^(?:d\.?\s?c\.?|da\s+capo)(?:\s+al\s+(fine|coda))?\.?$/i;
const NAV_TOCODA = /^to\s+coda\.?$/i;
const NAV_FINE = /^fine\.?$/i;

/** Navigation marks of one <direction> or measure-level <sound> (D-055). Words that name no navigation are ignored. */
function readDirection(el: Element, eventIndex: number): RawNavigation[] {
  const sound = el.localName === 'sound' ? el : child(el, 'sound');
  const attr = (name: string): string | null => {
    const v = sound?.getAttribute(name);
    return v === undefined || v === null || v.trim() === '' ? null : v.trim();
  };
  const out: RawNavigation[] = [];
  const add = (m: Omit<RawNavigation, 'eventIndex'>): void => {
    if (!out.some((o) => o.kind === m.kind)) out.push({ ...m, eventIndex });
  };
  for (const type of el.localName === 'sound' ? [] : childrenNamed(el, 'direction-type')) {
    for (const d of Array.from(type.children)) {
      if (d.localName === 'segno') add({ kind: 'segno', text: 'Segno', id: attr('segno') ?? (d.getAttribute('id')?.trim() || null) });
      else if (d.localName === 'coda') add({ kind: 'coda', text: 'Coda', id: attr('coda') ?? (d.getAttribute('id')?.trim() || null) });
      else if (d.localName === 'words') {
        const text = textOf(d).trim().replace(/\s+/g, ' ');
        let m: RegExpExecArray | null;
        if ((m = NAV_DS.exec(text)) !== null) add({ kind: 'dalsegno', text, id: attr('dalsegno'), ...(m[1] !== undefined ? { al: m[1].toLowerCase() as 'fine' | 'coda' } : {}) });
        else if ((m = NAV_DC.exec(text)) !== null) add({ kind: 'dacapo', text, id: null, ...(attr('dacapo') === 'yes' ? { stated: true as const } : {}), ...(m[1] !== undefined ? { al: m[1].toLowerCase() as 'fine' | 'coda' } : {}) });
        else if (NAV_TOCODA.test(text)) add({ kind: 'tocoda', text, id: attr('tocoda') });
        else if (NAV_FINE.test(text)) add({ kind: 'fine', text, id: null });
      }
    }
  }
  // <sound> attributes with no matching symbol or words in the same direction.
  if (attr('segno') !== null) add({ kind: 'segno', text: 'Segno', id: attr('segno') });
  if (attr('coda') !== null) add({ kind: 'coda', text: 'Coda', id: attr('coda') });
  if (attr('dalsegno') !== null) add({ kind: 'dalsegno', text: 'D.S.', id: attr('dalsegno') });
  if (attr('dacapo') === 'yes') add({ kind: 'dacapo', text: 'D.C.', id: null, stated: true });
  if (attr('tocoda') !== null) add({ kind: 'tocoda', text: 'To Coda', id: attr('tocoda') });
  if (attr('fine') === 'yes') add({ kind: 'fine', text: 'Fine', id: null });
  return out;
}

function readKey(key: Element, at: string, number: string, eventIndex: number): RawKey {
  const fifthsEl = child(key, 'fifths');
  if (fifthsEl === null) {
    throw fail('UNSUPPORTED_NOTATION', `A key signature in ${at} has no fifths value. Only traditional keys are supported.`);
  }
  const fifths = parseInteger(textOf(fifthsEl));
  if (fifths === null || fifths < -7 || fifths > 7) {
    throw fail('UNSUPPORTED_NOTATION', `A key signature in ${at} has fifths "${textOf(fifthsEl).trim().slice(0, TOKEN_IN_MESSAGE)}". Only -7 to 7 is supported.`);
  }
  const mode = childText(key, 'mode');
  return { fifths, mode: mode === '' ? 'unknown' : mode, measureNumber: number, eventIndex };
}

/** Reads a <clef> (D-070). Never throws: a clef that cannot be represented returns null and is ignored. */
function readClef(clef: Element, eventIndex: number): RawClef | null {
  const sign = childText(clef, 'sign').trim();
  if (sign === '') return null;
  const numberAttr = clef.getAttribute('number');
  const staff = numberAttr === null || numberAttr.trim() === '' ? 1 : parseInteger(numberAttr);
  if (staff === null || staff < 1) return null;
  const line = parseInteger(childText(clef, 'line'));
  const octaveChange = parseInteger(childText(clef, 'clef-octave-change')) ?? 0;
  return { sign: sign.slice(0, 24), line, octaveChange, staff, eventIndex };
}

/** Element text without white space, cut to 12 characters, '?' when the element is absent. */
function shortText(el: Element | undefined): string {
  const t = el === undefined ? '' : textOf(el).replace(/\s+/g, '');
  return t === '' ? '?' : t.slice(0, 12);
}

const METER_BEAT_TYPES: readonly number[] = [1, 2, 4, 8, 16, 32];

/** The terms of a <beats> text: "3" gives [3], "3+2" gives [3, 2]; null when any term is not a whole number of at least 1. */
function beatTerms(text: string): number[] | null {
  const terms = text.split('+').map((t) => t.trim());
  const out: number[] = [];
  for (const t of terms) {
    if (!/^\d{1,3}$/.test(t) || Number(t) < 1) return null;
    out.push(Number(t));
  }
  return out;
}

/**
 * The beat groups of one beats / beat-type pair in units of 1/unitOf, where `unitOf` is the finest beat type of the meter (D5).
 * An additive "3+2" gives its terms. A plain count follows the usual grouping of a time signature of that beat type: in
 * compound time (beat type 8 or finer, count a multiple of 3) groups of 3, else one group per beat.
 */
function pairGroups(terms: number[], beatType: number, unitOf: number): number[] {
  const unit = unitOf / beatType;
  if (terms.length > 1) return terms.map((t) => t * unit);
  const count = terms[0] as number;
  return beatType >= 8 && count % 3 === 0 ? Array.from({ length: count / 3 }, () => 3 * unit) : Array.from({ length: count }, () => unit);
}

function readTime(time: Element, number: string, eventIndex: number): RawTime {
  const beatsEls = childrenNamed(time, 'beats');
  const typeEls = childrenNamed(time, 'beat-type');
  // <senza-misura/> (no fixed metre) is not supported in the strict reading; it is flagged so the error can say so.
  const senzaMisura = child(time, 'senza-misura') !== null;
  const base = { measureNumber: number, eventIndex, ...(senzaMisura ? { senzaMisura: true as const } : {}) };
  const single = beatsEls.length <= 1 && typeEls.length <= 1;
  const written = (reason: string): RawTime => {
    // The meter as written, so the error can name it (an additive 3+2/8, or several pairs such as 3/4 and 2/8).
    const n = Math.max(beatsEls.length, typeEls.length);
    const pairs = Array.from({ length: n }, (_, i) => `${shortText(beatsEls[i])}/${shortText(typeEls[i])}`);
    return {
      beats: null,
      beatType: null,
      ...base,
      unsupportedMeter: { kind: single ? 'additive' : 'mixed', text: pairs.join(' + '), reason },
    };
  };
  if (single) {
    const beatsText = beatsEls[0] === undefined ? '' : textOf(beatsEls[0]);
    const beatType = typeEls[0] === undefined ? null : parseInteger(textOf(typeEls[0]));
    if (!/\+/.test(beatsText)) return { beats: beatsEls[0] === undefined ? null : parseInteger(beatsText), beatType, ...base };
    // An additive meter: 3+2 over 8. Its length is the sum of the groups; the groups are the beat cells.
    const terms = beatTerms(beatsText);
    if (terms === null) return written('every group must be a whole number of at least 1');
    if (beatType === null || !METER_BEAT_TYPES.includes(beatType)) return written('the beat type must be 1, 2, 4, 8, 16 or 32');
    const sum = terms.reduce((a, b) => a + b, 0);
    if (sum > 32) return written(`it adds up to ${sum} beats and at most 32 are supported`);
    return { beats: sum, beatType, ...base, additive: { groups: terms, label: `${terms.join('+')}/${beatType}` } };
  }
  // Several beats / beat-type pairs: a composite meter such as 3/4 + 2/8, whose length is the sum of its pairs.
  if (beatsEls.length !== typeEls.length) return written('the beats and beat-type elements do not come in pairs');
  const pairs: { terms: number[]; beatType: number; text: string }[] = [];
  for (let i = 0; i < beatsEls.length; i++) {
    const terms = beatTerms(textOf(beatsEls[i] as Element));
    const bt = parseInteger(textOf(typeEls[i] as Element));
    if (terms === null) return written('every group must be a whole number of at least 1');
    if (bt === null || !METER_BEAT_TYPES.includes(bt)) return written('the beat type must be 1, 2, 4, 8, 16 or 32');
    pairs.push({ terms, beatType: bt, text: `${terms.join('+')}/${bt}` });
  }
  const unitOf = Math.max(...pairs.map((p) => p.beatType));
  const groups = pairs.flatMap((p) => pairGroups(p.terms, p.beatType, unitOf));
  const total = groups.reduce((a, b) => a + b, 0);
  if (total > 64) return written('it is longer than 64 units of its shortest note value');
  return { beats: total, beatType: unitOf, ...base, additive: { groups, label: pairs.map((p) => p.text).join(' + ') } };
}

/** Semitones of a major-scale interval of 0..6 diatonic steps (D-050 consistency check). */
const MAJOR_SCALE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const MAX_CHROMATIC = 24;
const MAX_OCTAVE_CHANGE = 3;

/**
 * Reads a <transpose> (D-050). The values must be whole numbers, the diatonic and chromatic steps
 * must describe the same interval (within one semitone of the major-scale interval of that many
 * steps, which covers minor, augmented and diminished forms), and <double> is rejected because it
 * adds doubled notes that the file does not write.
 */
function readTranspose(el: Element, at: string): RawTranspose {
  const whole = (name: string, required: boolean): number | null => {
    const found = child(el, name);
    if (found === null) {
      if (required) throw fail('UNSUPPORTED_NOTATION', `A <transpose> in ${at} has no <${name}>, so the transposition cannot be read.`);
      return null;
    }
    const v = parseInteger(textOf(found));
    if (v === null) {
      throw fail('UNSUPPORTED_NOTATION', `The <${name}> of a <transpose> in ${at} is "${textOf(found).trim().slice(0, 20)}", which is not a whole number. It is not supported.`);
    }
    return v;
  };
  if (child(el, 'double') !== null) {
    throw fail('UNSUPPORTED_NOTATION', `A <transpose> in ${at} has <double>, which doubles the notes at another octave. That would add notes the file does not write, so it is not supported.`);
  }
  const chromatic = whole('chromatic', true) as number;
  const diatonic = whole('diatonic', false);
  const octaveChange = whole('octave-change', false) ?? 0;
  if (Math.abs(chromatic) > MAX_CHROMATIC || Math.abs(octaveChange) > MAX_OCTAVE_CHANGE) {
    throw fail('UNSUPPORTED_NOTATION', `The <transpose> in ${at} (chromatic ${chromatic}, octave-change ${octaveChange}) is out of range.`);
  }
  if (diatonic !== null) {
    const octaves = Math.floor(diatonic / 7);
    const expected = octaves * 12 + (MAJOR_SCALE_SEMITONES[((diatonic % 7) + 7) % 7] as number);
    if (Math.abs(chromatic - expected) > 1) {
      throw fail('UNSUPPORTED_NOTATION', `The <transpose> in ${at} has diatonic ${diatonic} and chromatic ${chromatic}, which are not the same interval, so it is not supported.`);
    }
  }
  return { diatonic, chromatic, octaveChange };
}

function sameTranspose(a: RawTranspose, b: RawTranspose): boolean {
  return a.diatonic === b.diatonic && a.chromatic === b.chromatic && a.octaveChange === b.octaveChange;
}

/** No transposition: what a part has before any <transpose> and after one with all zeros. */
function isIdentity(t: RawTranspose): boolean {
  return t.chromatic === 0 && t.octaveChange === 0 && (t.diatonic ?? 0) === 0;
}

/**
 * The part's one transposition. A <transpose number="N"> applies to staff N only, but the model keeps
 * one offset per part, so the staves must agree: each staff takes its own element, else the part-wide
 * one, else none. Staves that differ, or a number beyond the part's staves, are rejected.
 */
function resolveTranspose(staves: StaffState, part: PartCtx): RawTranspose | null {
  if (staves.numbered.size === 0) return staves.transpose;
  const count = staves.declared ?? 1;
  for (const n of staves.numbered.keys()) {
    if (n > count) {
      throw fail('UNSUPPORTED_NOTATION', `${partLabel(part)} has a <transpose> for staff ${n}, but the part has ${count} ${count === 1 ? 'staff' : 'staves'}.`);
    }
  }
  const none: RawTranspose = { diatonic: null, chromatic: 0, octaveChange: 0 };
  const perStaff: RawTranspose[] = [];
  for (let n = 1; n <= count; n++) perStaff.push(staves.numbered.get(n) ?? staves.transpose ?? none);
  const first = perStaff[0] as RawTranspose;
  const differs = perStaff.some((t) => !sameTranspose(t, first) && !(isIdentity(t) && isIdentity(first)));
  if (differs) {
    throw fail(
      'UNSUPPORTED_NOTATION',
      `${partLabel(part)} transposes its staves differently (a <transpose> applies to some staves only). One offset per part is kept, so playing every staff at the same offset would be wrong. This score cannot be imported.`,
    );
  }
  return first;
}

/**
 * `cursor` is the position of the <attributes> element in ticks from the start of the measure, and
 * `inForce` the divisions value in force for this part before it (null when none yet). Positions
 * come from the cursor, not from how many notes precede the element in the file, so an element
 * written after a <backup> to the start of the measure applies from the start (D-033 item 1).
 */
function readAttributes(
  attrs: Element,
  acc: MeasureAcc,
  part: PartCtx,
  number: string,
  cursor: number,
  inForce: number | null,
  staves: StaffState,
): void {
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
    } else if (c.localName === 'clef') {
      const clef = readClef(c, acc.events.length);
      if (clef !== null) {
        acc.clefs.push(clef);
        acc.clefTicks.push(cursor);
      }
    } else if (c.localName === 'time') {
      if (cursor > 0) {
        throw fail('UNSUPPORTED_NOTATION', `A time signature appears after the first note in ${at}. Mid-measure meter changes are not supported.`);
      }
      acc.times.push(readTime(c, number, acc.events.length));
      acc.timeTicks.push(cursor);
    } else if (c.localName === 'staves') {
      const n = parseInteger(textOf(c));
      if (n === null || n < 1 || n > MAX_STAVES) {
        throw fail(
          'UNSUPPORTED_NOTATION',
          `${partLabel(part)} has ${textOf(c).trim().slice(0, TOKEN_IN_MESSAGE)} staves (declared in measure ${number.slice(0, 20)}). Only 1 to ${MAX_STAVES} staves per part are supported, so this score cannot be imported.`,
        );
      }
      // A later restatement may repeat the count but not change it: notes already read would then
      // belong to a different staff layout.
      if (staves.declared !== null && staves.declared !== n) {
        throw fail(
          'UNSUPPORTED_NOTATION',
          `${partLabel(part)} changes from ${staves.declared} to ${n} staves in measure ${number.slice(0, 20)}. A change in the number of staves is not supported.`,
        );
      }
      staves.declared = n;
    } else if (c.localName === 'transpose') {
      const t = readTranspose(c, at);
      const numAttr = c.getAttribute('number');
      let key: number | null = null;
      if (numAttr !== null) {
        key = parseInteger(numAttr);
        if (key === null || key < 1) {
          throw fail('UNSUPPORTED_NOTATION', `A <transpose> in ${at} names staff "${numAttr.slice(0, TOKEN_IN_MESSAGE)}", which is not a staff number.`);
        }
      }
      const previous = key === null ? staves.transpose : (staves.numbered.get(key) ?? null);
      // Before any note the first <transpose> sets the value; after notes, none means no transposition.
      const current = previous ?? (staves.notesSeen ? { diatonic: null, chromatic: 0, octaveChange: 0 } : t);
      // One value is stored per staff (or per part), so a different one later cannot be represented.
      if (!sameTranspose(t, current) && !(isIdentity(t) && isIdentity(current))) {
        throw fail(
          'UNSUPPORTED_NOTATION',
          `The transposition${key === null ? '' : ` of staff ${key}`} changes in ${at} (from chromatic ${current.chromatic}, octave-change ${current.octaveChange} to chromatic ${t.chromatic}, octave-change ${t.octaveChange}). A change of transposition is not supported.`,
        );
      }
      if (key === null) staves.transpose = t;
      else staves.numbered.set(key, t);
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

/** True for a <barline> that closes a repeat or an alternate ending: a section of the score ends here (D-045). */
function endsSection(barline: Element): boolean {
  const repeat = child(barline, 'repeat');
  if (repeat !== null && repeat.getAttribute('direction') === 'backward') return true;
  const ending = child(barline, 'ending');
  const type = ending?.getAttribute('type');
  return type === 'stop' || type === 'discontinue';
}

/** True for a <barline> that holds a repeat sign or an alternate ending (D-043 item 3). */
function isRepeatBarline(barline: Element): boolean {
  return child(barline, 'repeat') !== null || child(barline, 'ending') !== null;
}

/**
 * Attaches a <chord/> note to the note before it (D-048). The tone keeps its place in file order,
 * is never dropped, and never becomes a part of its own. Anything that would make the chord
 * ambiguous is rejected by name instead. A tone on another staff than the note before it (a cross-staff
 * chord) joins the chord and keeps its staff (D4).
 */
function addChordTone(tone: RawNote, base: RawNote | null, baseStaff: number, staff: number, part: PartCtx, number: string): void {
  const at = `${where(part, number)}, voice ${tone.voice.slice(0, TOKEN_IN_MESSAGE)}`;
  if (base === null) {
    throw fail('UNSUPPORTED_CHORD', `A chord tone in ${at} does not follow a pitched note, so it has no chord to join.`);
  }
  if (tone.voice !== base.voice) {
    throw fail('UNSUPPORTED_CHORD', `A chord tone in ${at} is in a different voice from the note before it.`);
  }
  if (tone.duration !== base.duration) {
    throw fail('UNSUPPORTED_CHORD', `A chord tone in ${at} lasts ${tone.duration} ticks but the note before it lasts ${base.duration}.`);
  }
  if (tone.lyrics.length > 0) {
    throw fail('UNSUPPORTED_CHORD', `A chord tone in ${at} carries a lyric. Lyrics are only supported on the first note of a chord.`);
  }
  if (tone.fermata !== undefined) {
    const merged = base.fermata?.placements ?? [];
    for (const p of tone.fermata.placements) if (!merged.includes(p)) merged.push(p);
    base.fermata = { placements: merged };
  }
  // Slur marks and articulations on a tone belong to the chord's one event (a slur joins notes of a voice, not tones).
  if (tone.slurs !== undefined) (base.slurs ??= []).push(...tone.slurs);
  if (tone.articulations !== undefined) {
    const merged = base.articulations ?? [];
    for (const a of tone.articulations) if (!merged.includes(a)) merged.push(a);
    base.articulations = merged;
  }
  // D4: a tone written on the other staff of a keyboard part is still one tone of the same chord (the voice, the start
  // and the duration are the note before it, which the checks above enforce). Its staff is kept, never used to move it.
  (base.chordTones ??= []).push({ pitch: tone.pitch, tieStart: tone.tieStart, tieStop: tone.tieStop, ...(staff !== baseStaff ? { staff } : {}) });
}

/**
 * A hidden empty part (D-087): every <staff-details> of the part says print-object="no" and together they
 * cover all of its staves, and the part holds no note at all (pitched or unpitched, cue and grace included;
 * only rests). Editors such as Sibelius write such a part as a hidden placeholder. A part that is hidden
 * but has a note, or empty but not hidden, is never a placeholder.
 */
function isHiddenEmptyPart(partEl: Element): boolean {
  const hiddenStaves = new Set<number>();
  let allStaves = false;
  let declaredStaves = 1;
  let visible = false;
  for (const measure of childrenNamed(partEl, 'measure')) {
    for (const note of childrenNamed(measure, 'note')) {
      if (child(note, 'rest') === null) return false;
    }
    for (const attributes of childrenNamed(measure, 'attributes')) {
      const staves = parseInteger(childText(attributes, 'staves'));
      if (staves !== null && staves > declaredStaves) declaredStaves = staves;
      for (const details of childrenNamed(attributes, 'staff-details')) {
        if ((details.getAttribute('print-object') ?? '').trim() !== 'no') {
          visible = true;
          continue;
        }
        const n = parseInteger(details.getAttribute('number') ?? '');
        if (n === null) allStaves = true;
        else hiddenStaves.add(n);
      }
    }
  }
  if (visible) return false;
  if (allStaves) return true;
  for (let n = 1; n <= declaredStaves; n++) if (!hiddenStaves.has(n)) return false;
  return hiddenStaves.size > 0;
}

/**
 * Reads one part. Returns one RawPart, or one per voice when its staff holds two to four voices (D-042, D-044).
 * Numbers of measures with repeat signs or endings are added to `repeatMeasures`.
 */
function readPart(
  partEl: Element,
  ctx: PartCtx,
  index: number,
  abbreviation: string,
  repeatMeasures: string[],
  skipped: SkippedNotes,
): RawPart[] {
  const measures: TimedMeasure[] = [];
  const voices: { staff: number; voice: string }[] = [];
  const staves: StaffState = { declared: null, transpose: null, numbered: new Map(), notesSeen: false };
  let inForce: number | null = null;
  let position = 0;
  for (let pi = 0; pi < partEl.children.length; pi++) {
    const m = partEl.children[pi] as Element;
    if (m.localName !== 'measure') continue;
    position += 1;
    const numAttr = m.getAttribute('number');
    const number = numAttr === null || numAttr === '' ? `#${position}` : numAttr;
    const acc: MeasureAcc = { divisions: null, keys: [], times: [], events: [], keyTicks: [], timeTicks: [], clefs: [], clefTicks: [] };
    const timed: TimedMeasure['events'] = [];
    let firstMove: 'backup' | 'forward' | null = null;
    // Cursor in ticks from the start of the measure. A note advances it by its duration; a
    // <backup> moves it back and a <forward> moves it on (D-042). A chord tone does not move it (D-048).
    let cursor = 0;
    // The note a following <chord/> note belongs to: the note element just before it (D-048).
    let chordBase: RawNote | null = null;
    let chordBaseStaff = 1;
    // Furthest cursor position reached. A trailing <forward> extends the measure past the last note,
    // and a trailing <backup> does not shorten it, so this, not the final cursor, is its length.
    let extent = 0;
    let sectionEnd = false;
    const barlines: RawBarline[] = [];
    const directions: RawNavigation[] = [];
    const directionTicks: number[] = [];
    // Numeric tempos and dynamics of the measure, positioned in ticks until the measure's divisions are known (D-111).
    const tempoAt: { ticks: number; qpm: number }[] = [];
    const dynamicAt: { ticks: number; dynamic: Unplaced }[] = [];
    const barlineTicks: number[] = [];
    for (let mi = 0; mi < m.children.length; mi++) {
      const c = m.children[mi] as Element;
      if (c.localName === 'attributes') {
        readAttributes(c, acc, ctx, number, cursor, inForce, staves);
      } else if (c.localName === 'note') {
        const staff = readStaff(c, ctx, number, staves);
        const event = readNote(c, ctx, number, staff, voices, skipped, chordBase === null ? null : chordBase.voice);
        if (event === null) continue;
        if (event.kind === 'note' && event.isChord) {
          addChordTone(event, chordBase, chordBaseStaff, staff, ctx, number);
          continue;
        }
        chordBase = event.kind === 'note' ? event : null;
        chordBaseStaff = staff;
        staves.notesSeen = true;
        acc.events.push(event);
        timed.push({ event, start: cursor, staff, hidden: c.getAttribute('print-object') === 'no' });
        cursor += event.duration;
        extent = Math.max(extent, cursor);
      } else if (c.localName === 'backup') {
        firstMove ??= 'backup';
        chordBase = null;
        cursor -= cursorMove(c, where(ctx, number));
        if (cursor < 0) {
          throw fail('UNSUPPORTED_VOICE_STRUCTURE', `A <backup> in ${where(ctx, number)} moves before the start of the measure, so the voices cannot be timed.`);
        }
      } else if (c.localName === 'forward') {
        readStaff(c, ctx, number, staves);
        firstMove ??= 'forward';
        chordBase = null;
        cursor += cursorMove(c, where(ctx, number));
        extent = Math.max(extent, cursor);
      } else if (c.localName === 'barline') {
        if (isRepeatBarline(c) && !repeatMeasures.includes(number)) repeatMeasures.push(number);
        if (endsSection(c)) sectionEnd = true;
        barlines.push(readBarline(c, acc.events.length));
        barlineTicks.push(cursor);
      } else if (c.localName === 'direction' || c.localName === 'sound') {
        for (const d of readDirection(c, acc.events.length)) {
          directions.push(d);
          directionTicks.push(cursor);
        }
        const at = soundingTicks(c, cursor);
        const qpm = readTempoQpm(c);
        if (qpm === 'ignored') skipped.ignoredTempos += 1;
        else if (qpm !== null) tempoAt.push({ ticks: at, qpm });
        dynamicAt.push(...readDynamicsOf(c, at, skipped));
      }
      // Any other child (direction, barline, print, sound, harmony, ...) is skipped (Req 6.8).
    }
    // Quarter-note positions of the measure's tempos and dynamics (D-111), now that its divisions are final.
    const perQuarter = acc.divisions ?? inForce ?? 1;
    const tempos: RawTempo[] = tempoAt.map((t) => ({ quarters: t.ticks / perQuarter, qpm: t.qpm }));
    const dynamics: RawDynamic[] = dynamicAt.map((d) => ({ ...d.dynamic, quarters: d.ticks / perQuarter }) as RawDynamic);
    measures.push({
      measure: {
        number,
        implicit: m.getAttribute('implicit') === 'yes',
        ...(sectionEnd ? { sectionEnd: true } : {}),
        divisions: acc.divisions,
        keys: acc.keys,
        times: acc.times,
        ...(acc.clefs.length > 0 ? { clefs: acc.clefs } : {}),
        events: [],
        ...(barlines.length > 0 ? { barlines } : {}),
        ...(directions.length > 0 ? { directions } : {}),
        ...(tempos.length > 0 ? { tempos } : {}),
        ...(dynamics.length > 0 ? { dynamics } : {}),
      },
      directionTicks,
      barlineTicks,
      events: timed,
      keyTicks: acc.keyTicks,
      timeTicks: acc.timeTicks,
      clefTicks: acc.clefTicks,
      firstMove,
      divisionsInForce: acc.divisions ?? inForce,
      extent,
    });
    if (acc.divisions !== null) inForce = acc.divisions;
  }
  resolveLyricLines(ctx, measures);
  const out = splitVoices(
    { id: ctx.id, name: ctx.name, abbreviation, index, staves: staves.declared ?? 1, at: (n) => where(ctx, n) },
    measures,
  );
  // Every stream of the part sounds with the part's transposition (D-050); a part without one has no field.
  const transpose = resolveTranspose(staves, ctx);
  if (transpose === null || isIdentity(transpose)) return out;
  return out.map((p) => ({ ...p, transpose: { ...transpose } }));
}

/** Placeholder titles that notation programs write when the user never set one (D-074). */
const PLACEHOLDER_TITLES = new Set([
  'title', 'untitled', 'untitled score', 'untitled composition', 'subtitle', 'composer', 'lyricist', 'titel', 'titre',
  'titulo', 'titolo', 'untitled document', 'movement title', 'work title', 'partitura sem titulo', 'sans titre',
  'sin titulo', 'ohne titel', 'senza titolo', 'score sans titre', 'partitura sin titulo', 'partitura senza titolo',
]);

function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isPlaceholderTitle(text: string): boolean {
  const key = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s.:!_-]+$/g, '')
    .replace(/\s+/g, ' ');
  return PLACEHOLDER_TITLES.has(key);
}

/** Text of a credit: its credit-words joined with spaces and whitespace squashed. */
function creditText(credit: Element): string {
  return squash(childrenNamed(credit, 'credit-words').map((w) => textOf(w)).join(' '));
}

/**
 * The title a score prints on its first page, from its credits (D-074). A credit marked credit-type
 * "title" wins. Without any credit-type, the first credit in the largest font (at least 18) is the title.
 */
function creditTitle(root: Element): string {
  const credits = childrenNamed(root, 'credit');
  for (const c of credits) {
    if (childrenNamed(c, 'credit-type').some((t) => squash(textOf(t)).toLowerCase() === 'title')) {
      const text = creditText(c);
      if (text !== '' && !isPlaceholderTitle(text)) return text;
    }
  }
  let best = '';
  let bestSize = 17.999;
  for (const c of credits) {
    if (childrenNamed(c, 'credit-type').length > 0) continue;
    const words = child(c, 'credit-words');
    const size = parseNumber(words?.getAttribute('font-size') ?? '');
    const text = creditText(c);
    if (size !== null && size > bestSize && text !== '' && !isPlaceholderTitle(text)) {
      best = text;
      bestSize = size;
    }
  }
  return best;
}

/** The score's title: movement and work titles, then the first-page title credit, then the fallback (D-074). */
/** True when `needle` occurs in `hay` as whole words (case-insensitive, punctuation ignored). */
function containsWords(hay: string, needle: string): boolean {
  const words = (t: string): string[] => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const h = words(hay);
  const n = words(needle);
  if (n.length === 0 || n.length > h.length) return false;
  for (let i = 0; i + n.length <= h.length; i += 1) {
    if (n.every((word, k) => h[i + k] === word)) return true;
  }
  return false;
}

function readTitle(root: Element, fallback: string): string | null {
  const work = child(root, 'work');
  const rawWork = work === null ? '' : squash(childText(work, 'work-title'));
  const rawMovement = squash(childText(root, 'movement-title'));
  const w = isPlaceholderTitle(rawWork) ? '' : rawWork;
  const m = isPlaceholderTitle(rawMovement) ? '' : rawMovement;
  if (w !== '' && m !== '') {
    const lw = w.toLowerCase();
    const lm = m.toLowerCase();
    if (lw === lm) return m;
    if (containsWords(lw, lm)) return w;
    if (containsWords(lm, lw)) return m;
    return `${w}: ${m}`;
  }
  if (w !== '' || m !== '') return w !== '' ? w : m;
  const credit = creditTitle(root);
  if (credit !== '') return credit;
  const name = squash(fallback);
  if (name !== '') return name;
  // Only a placeholder is left: it is still better than nothing.
  return [rawMovement, rawWork].find((t) => t !== '') ?? null;
}

/**
 * Reads a score part by part. The generator yields after each part, so a caller reading a large score can give the
 * browser a turn between parts (`parseMusicXmlAsync`); `parseMusicXml` just runs it to the end.
 */
function* parseSteps(source: string | Document, options: ParseOptions): Generator<{ done: number; total: number }, RawScore, void> {
  const doc = typeof source === 'string' ? new DOMParser().parseFromString(source, 'application/xml') : source;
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
  const skipped: SkippedNotes = { graceNotes: 0, cueNotes: 0, lyrics: 0, fermatas: 0, tuplets: 0, ignoredTempos: 0, ignoredDynamics: 0 };
  const omittedParts: string[] = [];
  const hiddenEmptyParts: string[] = [];
  const selected = options.partIds;
  // D-087: a hidden empty part is left out, but only when another part remains to import.
  const hiddenEmpty = new Set(declared.filter((d) => isHiddenEmptyPart(byId.get(d.ctx.id) as Element)).map((d) => d.ctx.id));
  const dropHidden = hiddenEmpty.size < declared.length;
  for (const [index, d] of declared.entries()) {
    if (dropHidden && hiddenEmpty.has(d.ctx.id)) {
      hiddenEmptyParts.push(d.ctx.name === '' ? `Part ${index + 1}` : d.ctx.name);
      continue;
    }
    if (selected !== undefined && !selected.includes(d.ctx.id)) {
      omittedParts.push(d.ctx.name === '' ? `Part ${index + 1}` : d.ctx.name);
      continue;
    }
    parts.push(...readPart(byId.get(d.ctx.id) as Element, d.ctx, index, d.abbreviation, repeatMeasures, skipped).map((p) => (p.voiceSplit === null ? { ...p, sourceIndex: index } : p)));
    yield { done: index + 1, total: declared.length };
  }
  const ids = new Set<string>();
  for (const p of parts) {
    if (ids.has(p.id)) {
      throw fail('XML_NOT_MUSICXML', `Two parts would share the id "${p.id.slice(0, 30)}" after separating voices.`);
    }
    ids.add(p.id);
  }
  const { fermatas, tuplets, ignoredTempos, ignoredDynamics, ...counted } = skipped;
  return {
    title: readTitle(root, options.fallbackTitle ?? ''),
    parts,
    repeatMeasures,
    skippedNotes: fermatas > 0 || tuplets > 0 ? { ...counted, ...(fermatas > 0 ? { fermatas } : {}), ...(tuplets > 0 ? { tuplets } : {}) } : counted,
    omittedParts,
    ...(hiddenEmptyParts.length > 0 ? { hiddenEmptyParts } : {}),
    ...(ignoredTempos > 0 || ignoredDynamics > 0 ? { ignoredMarks: { ...(ignoredTempos > 0 ? { tempos: ignoredTempos } : {}), ...(ignoredDynamics > 0 ? { dynamics: ignoredDynamics } : {}) } } : {}),
  };
}

export function parseMusicXml(source: string | Document, options: ParseOptions = {}): RawScore {
  const steps = parseSteps(source, options);
  for (;;) {
    const next = steps.next();
    if (next.done === true) return next.value;
  }
}

/** The same as `parseMusicXml`, calling `afterPart` after each part so the caller can report progress and give the browser a turn. */
export async function parseMusicXmlAsync(
  source: string | Document,
  options: ParseOptions,
  afterPart: (done: number, total: number) => Promise<void>,
): Promise<RawScore> {
  const steps = parseSteps(source, options);
  for (;;) {
    const next = steps.next();
    if (next.done === true) return next.value;
    await afterPart(next.value.done, next.value.total);
  }
}
