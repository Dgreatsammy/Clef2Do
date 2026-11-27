// Words for a bar that was read as written (D-090). Pure integer arithmetic; no DOM.
import type { Measure } from '../types.ts';

const NOTE_NAMES: Readonly<Record<number, string>> = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: 'sixteenth', 32: 'thirty-second', 64: 'sixty-fourth' };

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** The written length as a count of notes of the time signature's beat unit, such as "4 1/2" (exact, reduced). */
export function noteAmount(ticks: number, divisions: number, beatType: number): string {
  const n = ticks * beatType;
  const d = divisions * 4;
  const g = gcd(n, d);
  const num = n / g;
  const den = d / g;
  const whole = Math.floor(num / den);
  const rest = num - whole * den;
  return rest === 0 ? String(whole) : whole === 0 ? `${rest}/${den}` : `${whole} ${rest}/${den}`;
}

/** "4 1/2 quarter notes": the written length of a measure in notes of its time signature's beat unit. */
export function writtenLengthText(measure: Measure): string {
  const w = measure.irregular?.writtenTicks ?? 0;
  const amount = noteAmount(w, measure.divisionsPerQuarter, measure.timeSignature.beatType);
  const name = NOTE_NAMES[measure.timeSignature.beatType] ?? `1/${measure.timeSignature.beatType}`;
  return `${amount} ${name} ${amount === '1' ? 'note' : 'notes'}`;
}

/** What the time signature gives, in the same words: "4 quarter notes". */
export function expectedLengthText(measure: Measure): string {
  const { beats, beatType } = measure.timeSignature;
  return `${beats} ${NOTE_NAMES[beatType] ?? `1/${beatType}`} ${beats === 1 ? 'note' : 'notes'}`;
}

/** Short label for a bar that was read as written: "4 1/2 of 4" (written of expected, in beat-unit notes). */
export function shortLengthLabel(measure: Measure): string {
  const w = measure.irregular?.writtenTicks ?? 0;
  return `${noteAmount(w, measure.divisionsPerQuarter, measure.timeSignature.beatType)} of ${measure.timeSignature.beats}`;
}
