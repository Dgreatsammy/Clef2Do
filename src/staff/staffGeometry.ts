// Staff geometry (FEAT-003). Pure functions, no React or DOM.
// Vertical unit: one "position" is half a staff space. Position 0 is the bottom line of a five-line staff,
// position 8 the top line, so position 4 is the middle line. Larger is higher on the page.
import type { Clef, KeySignature, Pitch } from '../music/types.ts';

export const STEP_INDEX: Readonly<Record<Pitch['step'], number>> = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

/** Diatonic note number: C0 is 0, D0 is 1, C1 is 7. */
export function diatonicNumber(pitch: Pick<Pitch, 'step' | 'octave'>): number {
  return pitch.octave * 7 + STEP_INDEX[pitch.step];
}

/** The clef a drawn staff uses. `glyph` is what is drawn; `bottom` is the diatonic number on the bottom line. */
export interface StaffClef {
  glyph: 'G' | 'F' | 'C' | 'percussion' | 'none';
  bottom: number;
  /** Staff line (1 = bottom) the clef sits on. */
  line: number;
  octaveChange: number;
  /** Set when the clef could not be drawn as written (TAB or an unknown sign) and a treble clef stands in for it. */
  substituted?: true;
}

const REFERENCE: Readonly<Record<'G' | 'F' | 'C', { note: number; line: number }>> = {
  G: { note: 4 * 7 + 4, line: 2 }, // G4
  F: { note: 3 * 7 + 3, line: 4 }, // F3
  C: { note: 4 * 7, line: 3 }, // C4
};

export const TREBLE: StaffClef = staffClef({ sign: 'G', line: 2, octaveChange: 0 });
export const BASS: StaffClef = staffClef({ sign: 'F', line: 4, octaveChange: 0 });

/** Turns a model Clef into drawing data. Signs that cannot be drawn fall back to a treble staff. */
export function staffClef(clef: Clef): StaffClef {
  const octaveChange = Number.isInteger(clef.octaveChange) ? clef.octaveChange : 0;
  if (clef.sign === 'G' || clef.sign === 'F' || clef.sign === 'C') {
    const ref = REFERENCE[clef.sign];
    const line = clef.line !== null && Number.isInteger(clef.line) && clef.line >= 1 && clef.line <= 5 ? clef.line : ref.line;
    return { glyph: clef.sign, bottom: ref.note + 7 * octaveChange - 2 * (line - 1), line, octaveChange };
  }
  const treble = REFERENCE.G.note - 2;
  if (clef.sign === 'percussion') return { glyph: 'percussion', bottom: treble, line: 3, octaveChange: 0 };
  if (clef.sign === 'none') return { glyph: 'none', bottom: treble, line: 2, octaveChange: 0 };
  return { glyph: 'G', bottom: treble, line: 2, octaveChange: 0, substituted: true };
}

/** Staff position of a pitch (rounded to a diatonic step; the accidental does not move the head). */
export function staffPosition(pitch: Pick<Pitch, 'step' | 'octave'>, clef: StaffClef): number {
  return diatonicNumber(pitch) - clef.bottom;
}

/** Y of a position in staff spaces, measured down from the top line. */
export function positionY(position: number): number {
  return 4 - position / 2;
}

/** Ledger line positions (even numbers outside 0..8) a head at `position` needs, nearest the staff first. */
export function ledgerPositions(position: number): number[] {
  const out: number[] = [];
  if (position <= -2) for (let p = -2; p >= position; p -= 2) out.push(p);
  else if (position >= 10) for (let p = 10; p <= position; p += 2) out.push(p);
  return out;
}

const SHARP_ORDER: readonly Pitch['step'][] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER: readonly Pitch['step'][] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
// Treble-clef positions of the signature accidentals, in order of appearance.
const SHARP_TREBLE = [8, 5, 9, 6, 3, 7, 4];
const FLAT_TREBLE = [4, 7, 3, 6, 2, 5, 1];

/** Position of the i-th accidental of a key signature, shifted for the clef and kept in the usual window. */
function signaturePosition(treblePosition: number, clef: StaffClef, sharp: boolean): number {
  const shift = (((30 - clef.bottom) % 7) + 7 + 3) % 7 - 3; // treble bottom line is E4 = 30; shift in -3..3
  let p = treblePosition + shift;
  const [low, high] = sharp ? [1, 9] : [0, 7];
  while (p > high) p -= 7;
  while (p < low) p += 7;
  return p;
}

export interface SignatureMark {
  step: Pitch['step'];
  position: number;
  kind: 'sharp' | 'flat' | 'natural';
}

/** The accidentals drawn for a key signature, in order. */
export function keySignatureMarks(fifths: number, clef: StaffClef): SignatureMark[] {
  const n = Math.min(7, Math.abs(Math.trunc(fifths)));
  const sharp = fifths > 0;
  const order = sharp ? SHARP_ORDER : FLAT_ORDER;
  const table = sharp ? SHARP_TREBLE : FLAT_TREBLE;
  const out: SignatureMark[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ step: order[i] as Pitch['step'], position: signaturePosition(table[i] as number, clef, sharp), kind: sharp ? 'sharp' : 'flat' });
  }
  return out;
}

/** Naturals that cancel the accidentals of `from` that `to` no longer has (a change to fewer sharps/flats or the other kind). */
export function cancellationMarks(from: number, to: number, clef: StaffClef): SignatureMark[] {
  if (from === 0 || (Math.sign(from) === Math.sign(to) && Math.abs(to) >= Math.abs(from))) return [];
  const keep = Math.sign(from) === Math.sign(to) ? Math.abs(to) : 0;
  return keySignatureMarks(from, clef).slice(keep).map((m) => ({ ...m, kind: 'natural' as const }));
}

/** Alteration of each step in force from a key signature. */
export function keyAlterations(key: Pick<KeySignature, 'fifths'>): Map<Pitch['step'], number> {
  const map = new Map<Pitch['step'], number>();
  const n = Math.min(7, Math.abs(Math.trunc(key.fifths)));
  const order = key.fifths > 0 ? SHARP_ORDER : FLAT_ORDER;
  for (let i = 0; i < n; i++) map.set(order[i] as Pitch['step'], key.fifths > 0 ? 1 : -1);
  return map;
}

export type AccidentalKind = 'sharp' | 'flat' | 'natural' | 'double-sharp' | 'double-flat';

export function accidentalKind(alter: number): AccidentalKind {
  if (alter === 0) return 'natural';
  if (alter >= 1.5) return 'double-sharp';
  if (alter <= -1.5) return 'double-flat';
  return alter > 0 ? 'sharp' : 'flat';
}

/**
 * Tracks which accidentals a measure needs. The state starts from the key signature and is changed by each
 * written accidental, per step and octave, until the barline.
 */
export class AccidentalState {
  private readonly key: Map<Pitch['step'], number>;
  private readonly seen = new Map<string, number>();

  constructor(key: Pick<KeySignature, 'fifths'>) {
    this.key = keyAlterations(key);
  }

  /** The accidental to print for this pitch, or null when the signature or an earlier accidental already gives it. */
  next(pitch: Pitch): AccidentalKind | null {
    const id = `${pitch.step}${pitch.octave}`;
    const inForce = this.seen.get(id) ?? this.key.get(pitch.step) ?? 0;
    this.seen.set(id, pitch.alter);
    return pitch.alter === inForce ? null : accidentalKind(pitch.alter);
  }

  /** Records a pitch without printing anything (a tied note continuing over the barline). */
  record(pitch: Pitch): void {
    this.seen.set(`${pitch.step}${pitch.octave}`, pitch.alter);
  }
}

/** Stem direction for a set of head positions: down from the middle line upward, up below it. */
export function stemDirectionFor(positions: number[]): 'up' | 'down' {
  let far = 4;
  for (const p of positions) if (Math.abs(p - 4) > Math.abs(far - 4)) far = p;
  return far >= 4 ? 'down' : 'up';
}
