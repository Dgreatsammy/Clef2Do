// Written dynamics as a gain curve (D-111). Pure: no DOM or Web Audio.
// A level is a gain multiplier on the part's output, relative to the loudness every score had before dynamics were read: 1.0 is
// that loudness (forte), so a score without markings is unchanged. Nothing here touches a pitch, a duration or a unit of ACAPELLA.
import type { DynamicMark } from '../music/types.ts';

/** Gain of each marking relative to the nominal level (forte = 1). Louder than ff is held at the cap so four parts cannot clip. */
export const DYNAMIC_GAIN: Readonly<Record<string, number>> = {
  ppp: 0.25,
  pp: 0.35,
  p: 0.5,
  mp: 0.65,
  mf: 0.8,
  f: 1,
  ff: 1.15,
  fff: 1.15,
  // fp: forte on the note, piano after it (see ACCENTS). The level that stays is the second letter.
  fp: 0.5,
  sfp: 0.5,
};
/** Highest gain any marking or accent reaches (measured: see decision D-111). */
export const GAIN_CAP = 1.15;
/** Lowest gain a percentage or a diminuendo reaches. */
export const GAIN_FLOOR = 0.2;
/** The level before the first marking of a part that has markings (mezzo forte, as most players read it). */
export const START_LEVEL = 0.8;
/** A crescendo or diminuendo with no mark at its end changes the level by this factor. */
export const WEDGE_STEP = 1.25;
/** How far after the end of a wedge (in beats) a marking still counts as the level the wedge was heading for. */
const TARGET_REACH = 1.01;
/** Marks that sound as a short accent on their note: the multiplier on the level in force, or the fixed level for fp. */
const ACCENT_FACTOR = 1.3;
/** An accent sign (`>`) on a note. */
export const ACCENT_SIGN_FACTOR = 1.2;
const ACCENT_MARKS = new Set(['sf', 'sfz', 'sfp', 'sffz', 'fz', 'rf', 'rfz']);
/** Seconds an accent takes to fall back to the level of the note. */
export const ACCENT_DECAY = 0.25;

export const clampGain = (value: number): number => Math.min(GAIN_CAP, Math.max(GAIN_FLOOR, value));

interface Key {
  at: number;
  level: number;
  /** True: the level rises or falls linearly from the key before to this one. False: it steps to this level at `at`. */
  ramp: boolean;
}

export interface DynamicsCurve {
  /** The gain at `beat` (written beats from the start of the score). */
  levelAt(beat: number): number;
  /** The peak gain of an accent that falls on `beat` (sf, sfz, fp, ...), or undefined. */
  accentAt(beat: number): number | undefined;
  /** Wedges that never stopped, and stops with no wedge: ignored. */
  unbalanced: number;
}

export interface PlacedDynamic {
  /** Position in written beats from the start of the score */
  at: number;
  mark: DynamicMark;
}

/**
 * Builds the curve of one part from its markings in written order. Returns null when the part has none (it then plays at its
 * nominal level, as before). Wedges interpolate linearly from the level where they start to the level of the marking that
 * follows their end (within one beat, and going the way the wedge goes), else one step louder or softer.
 */
export function buildCurve(marks: readonly PlacedDynamic[]): DynamicsCurve | null {
  if (marks.length === 0) return null;
  const sorted = marks.map((m, i) => ({ m, i })).sort((a, b) => a.m.at - b.m.at || a.i - b.i).map((x) => x.m);
  const keys: Key[] = [];
  const accents: { at: number; peak: number }[] = [];
  const open = new Map<number, { level: number; dir: 1 | -1 }>();
  let unbalanced = 0;
  let current = START_LEVEL;
  const levelOf = (mark: DynamicMark): number | null => {
    if (mark.kind === 'percent') return clampGain(mark.value / 100);
    if (mark.kind === 'level') {
      const gain = DYNAMIC_GAIN[mark.mark];
      return gain === undefined ? null : gain;
    }
    return null;
  };
  const setLevel = (at: number, level: number): void => {
    // Inside a wedge a marking is a waypoint: the level moves to it, then keeps going the way the wedge was going.
    keys.push({ at, level, ramp: open.size > 0 });
    for (const [n, w] of open) open.set(n, { ...w, level });
    current = level;
  };
  sorted.forEach((placed, i) => {
    const { at, mark } = placed;
    if (mark.kind === 'wedge') {
      if (mark.wedge === 'stop') {
        const w = open.get(mark.number) ?? (open.size === 1 ? [...open.values()][0] : undefined);
        const key = open.has(mark.number) ? mark.number : [...open.keys()][0];
        if (w === undefined || key === undefined) {
          unbalanced += 1;
          return;
        }
        let target = clampGain(w.dir > 0 ? w.level * WEDGE_STEP : w.level / WEDGE_STEP);
        for (let j = i + 1; j < sorted.length; j++) {
          const next = sorted[j] as PlacedDynamic;
          if (next.at > at + TARGET_REACH) break;
          if (next.mark.kind === 'wedge') continue;
          const lvl = levelOf(next.mark);
          if (lvl !== null && (w.dir > 0 ? lvl > w.level : lvl < w.level)) target = lvl;
          break;
        }
        open.delete(key);
        keys.push({ at, level: target, ramp: true });
        current = target;
        return;
      }
      if (open.has(mark.number)) return;
      keys.push({ at, level: current, ramp: false });
      open.set(mark.number, { level: current, dir: mark.wedge === 'crescendo' ? 1 : -1 });
      return;
    }
    const name = mark.kind === 'level' ? mark.mark : '';
    if (ACCENT_MARKS.has(name)) accents.push({ at, peak: clampGain(current * ACCENT_FACTOR) });
    if (name === 'fp') accents.push({ at, peak: DYNAMIC_GAIN.f as number });
    const level = levelOf(mark);
    // sf, sfz and the like are accents on one note, not a new level; fp and sfp leave piano behind.
    if (level !== null && !(ACCENT_MARKS.has(name) && name !== 'sfp')) setLevel(at, level);
  });
  // A wedge still open at the end of the part is dropped: its start key is a step to the level already in force.
  unbalanced += open.size;
  const levelAt = (beat: number): number => {
    let low = 0;
    let high = keys.length - 1;
    let found = -1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if ((keys[mid] as Key).at <= beat + 1e-9) {
        found = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    if (found < 0) return START_LEVEL;
    const key = keys[found] as Key;
    const next = keys[found + 1];
    if (next !== undefined && next.ramp && next.at > key.at + 1e-9) {
      return key.level + ((beat - key.at) / (next.at - key.at)) * (next.level - key.level);
    }
    return key.level;
  };
  const accentAt = (beat: number): number | undefined => {
    let peak: number | undefined;
    for (const a of accents) if (Math.abs(a.at - beat) < 1e-6) peak = Math.max(peak ?? 0, a.peak);
    return peak;
  };
  return { levelAt, accentAt, unbalanced };
}

/** The parameter calls a note's dynamics need; an AudioParam has them. */
export interface GainParam {
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
}

/** What the scheduler knows about a note's dynamics, in gain units. */
export interface NoteDynamics {
  gain: number;
  gainEnd?: number;
  accent?: number;
}

/**
 * Writes one note's dynamics on its part's dynamics gain: the level at its start (an accent first, falling back to the level over
 * ACCENT_DECAY), then a linear change to `gainEnd` across the note. Events are written in time order as the scheduler hands the
 * notes over, so the automation stays valid. Returns nothing; the gain is only ever between GAIN_FLOOR and GAIN_CAP.
 */
export function writeNoteDynamics(param: GainParam, note: NoteDynamics, startTime: number, duration: number): void {
  const end = startTime + Math.max(0, duration);
  const start = clampGain(note.gain);
  const stop = clampGain(note.gainEnd ?? note.gain);
  if (note.accent !== undefined && note.accent > start + 0.02) {
    const fall = Math.min(ACCENT_DECAY, (end - startTime) * 0.6);
    param.setValueAtTime(clampGain(note.accent), startTime);
    param.linearRampToValueAtTime(start, startTime + fall);
  } else {
    param.setValueAtTime(start, startTime);
  }
  if (note.gainEnd !== undefined && end > startTime) param.linearRampToValueAtTime(stop, end);
}
