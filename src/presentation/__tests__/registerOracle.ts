// Test-only INDEPENDENT oracle for sol-fa degree, register and sounding pitch (D-058, part-relative reference,
// Option B). It shares no code with src/music/solfa: tables are written out by hand and the arithmetic is
// deliberately different (diatonic positions and semitone counts; the reference Do octave is found by SEARCHING
// every octave for the tonic NEAREST the median, ties to the lower, not by the engine's lower/upper comparison). Real-score tests read
// the source MusicXML with it and compare the result with what the app displays and plays.

export const LETTER = 'CDEFGAB';
export const NATURAL = [0, 2, 4, 5, 7, 9, 11];
/** Tonic (letter, alteration) of each key signature, written out by hand. */
export const MAJOR_DO: Record<number, [string, number]> = {
  [-7]: ['C', -1], [-6]: ['G', -1], [-5]: ['D', -1], [-4]: ['A', -1], [-3]: ['E', -1], [-2]: ['B', -1], [-1]: ['F', 0],
  0: ['C', 0], 1: ['G', 0], 2: ['D', 0], 3: ['A', 0], 4: ['E', 0], 5: ['B', 0], 6: ['F', 1], 7: ['C', 1],
};
/** Minor keys: the minor tonic is Do (D-054, D-058). */
export const MINOR_DO: Record<number, [string, number]> = {
  [-7]: ['A', -1], [-6]: ['E', -1], [-5]: ['B', -1], [-4]: ['F', 0], [-3]: ['C', 0], [-2]: ['G', 0], [-1]: ['D', 0],
  0: ['A', 0], 1: ['E', 0], 2: ['B', 0], 3: ['F', 1], 4: ['C', 1], 5: ['G', 1], 6: ['D', 1], 7: ['A', 1],
};
export const SYL = ['d', 'r', 'm', 'f', 's', 'l', 't'];
export const MAJOR_OFFSETS = [0, 2, 4, 5, 7, 9, 11];
/** (degree, alteration) -> compact syllable, from the approved table plus the enharmonic readings. */
export const APPROVED: Record<string, string> = {
  '1,1': 'de', '2,1': 'ri', '4,1': 'fi', '5,1': 'se', '6,1': 'le', '3,-1': 'moh', '6,-1': 'loh', '7,-1': 'toh',
  '3,1': 'me', '7,1': 'd', '4,-1': 'm', '1,-1': 't',
};
export const ACCIDENTAL: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };
/** Letter steps of the usual interval for 0..11 semitones (used only when <diatonic> is absent). */
const STEPS = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];

export interface OracleTranspose {
  diatonic: number | null;
  chromatic: number;
  octaveChange: number;
}

export interface OracleTone {
  /** Syllable (supported) or letter name (unsupported). */
  base: string;
  supported: boolean;
  degree: number;
  alteration: number;
  /** Octaves from the reference register of the SOUNDING pitch. */
  register: number;
  /** Register the STANDARD style shows: as `register`, except that a minor key shows letter names, so the enharmonic reading does not apply. */
  standardRegister: number;
  /** "d'" / "s," / "F♯'" etc. */
  text: string;
  /** Sounding MIDI number (C4 = 60), transposition included. */
  soundingMidi: number;
}

export function marksOf(register: number): string {
  return register >= 0 ? "'".repeat(register) : ','.repeat(-register);
}

/** Letter steps (with octaves) of a transposition. */
function stepsOf(t: OracleTranspose): number {
  const octaves = Math.floor(t.chromatic / 12);
  const within = t.chromatic - 12 * octaves;
  const diatonic = t.diatonic ?? 7 * octaves + (STEPS[within] ?? 0);
  return diatonic + 7 * t.octaveChange;
}

/** Median of sounding MIDI numbers: middle value, or the mean of the two middle ones; undefined when there are none. */
export function oracleMedian(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const ordered = values.slice().sort((a, b) => a - b);
  const n = ordered.length;
  return n % 2 === 1 ? ordered[(n - 1) / 2] : ((ordered[n / 2 - 1] ?? 0) + (ordered[n / 2] ?? 0)) / 2;
}

/**
 * Scientific octave of the reference Do (owner's rule, 2026-11-19): the sounding tonic (letter + alteration at that
 * octave) NEAREST the median. Every octave is tried from the bottom up and a later one wins only if it is strictly
 * nearer, so an exact tie keeps the lower tonic.
 */
export function oracleReferenceOctave(fifths: number, mode: string, median: number, transpose?: OracleTranspose): number {
  const [tonicLetter, tonicAlter] = (mode === 'minor' ? MINOR_DO : MAJOR_DO)[fifths] ?? ['C', 0];
  const tonicIndex = LETTER.indexOf(tonicLetter);
  const steps = transpose === undefined ? 0 : stepsOf(transpose) - 7 * transpose.octaveChange;
  const letterIndex = (((tonicIndex + steps) % 7) + 7) % 7;
  const writtenClass = (NATURAL[tonicIndex] ?? 0) + tonicAlter;
  const soundingClass = writtenClass + (transpose === undefined ? 0 : transpose.chromatic + 12 * transpose.octaveChange);
  let alter = (((soundingClass - (NATURAL[letterIndex] ?? 0)) % 12) + 12) % 12;
  if (alter > 6) alter -= 12;
  let best = -4;
  let bestDistance = Infinity;
  for (let octave = -4; octave < 14; octave += 1) {
    const distance = Math.abs(12 * (octave + 1) + (NATURAL[letterIndex] ?? 0) + alter - median);
    if (distance < bestDistance) {
      best = octave;
      bestDistance = distance;
    }
  }
  return best;
}

/** A median that puts the reference Do in octave 4: used only to reproduce the superseded fixed octave-4 rule for comparison. */
export function oracleOctave4Median(fifths: number, mode: string, transpose?: OracleTranspose): number {
  for (let median = 30; median <= 100; median += 1) if (oracleReferenceOctave(fifths, mode, median, transpose) === 4) return median;
  throw new RangeError('no octave-4 median');
}

export function oracleTone(step: string, alter: number, octave: number, fifths: number, mode: string, median: number, transpose?: OracleTranspose): OracleTone {
  const [tonicLetter, tonicAlter] = (mode === 'minor' ? MINOR_DO : MAJOR_DO)[fifths] ?? ['C', 0];
  const tonicIndex = LETTER.indexOf(tonicLetter);
  const tonicClass = (NATURAL[tonicIndex] ?? 0) + tonicAlter;
  const letterIndex = LETTER.indexOf(step);
  const index = (letterIndex - tonicIndex + 7) % 7;
  const semitones = ((((NATURAL[letterIndex] ?? 0) + alter - tonicClass) % 12) + 12) % 12;
  let diff = ((((semitones - (MAJOR_OFFSETS[index] ?? 0)) % 12) + 12) % 12);
  if (diff > 6) diff -= 12;
  const degree = index + 1;

  // Register: how many whole octaves the note's diatonic position lies from the reference Do.
  // Position = 7 * octave + letter. The reference Do is the tonic letter in the octave of the tonic nearest the part's
  // median. In the sounding frame both move by the transposition's letter steps, and the reference letter follows the sounding key.
  const shift = transpose === undefined ? 0 : stepsOf(transpose);
  const referenceLetter = (((tonicIndex + (transpose === undefined ? 0 : stepsOf(transpose) - 7 * transpose.octaveChange)) % 7) + 7) % 7;
  const position = 7 * octave + letterIndex + shift;
  const reference = 7 * oracleReferenceOctave(fifths, mode, median, transpose) + referenceLetter;
  let register = Math.floor((position - reference) / 7);
  const letterRegister = register;

  const found = diff === 0 ? SYL[index] : APPROVED[`${degree},${diff}`];
  // A raised seventh read as Do lies in the octave above; a lowered Do read as Ti lies in the octave below.
  if (found !== undefined && diff !== 0 && degree === 7 && diff === 1) register += 1;
  if (found !== undefined && diff !== 0 && degree === 1 && diff === -1) register -= 1;

  const supported = found !== undefined;
  const base = found ?? `${step}${ACCIDENTAL[alter] ?? `${alter > 0 ? '+' : ''}${alter}`}`;
  const soundingMidi =
    12 * (octave + 1) + (NATURAL[letterIndex] ?? 0) + alter + (transpose === undefined ? 0 : transpose.chromatic + 12 * transpose.octaveChange);
  return { base, supported, degree, alteration: diff, register, standardRegister: mode === 'minor' ? letterRegister : register, text: base + marksOf(register), soundingMidi };
}

/**
 * MIDI number the displayed syllable and marks stand for: the sounding Do of the key, plus the syllable's interval,
 * plus 12 per register. Independent of the pitch that produced the display.
 */
export function midiOfDisplayed(syllable: string, register: number, fifths: number, mode: string, median: number, transpose?: OracleTranspose): number | null {
  // The seven plain syllables first: d, f, m and t are also the enharmonic readings, and then mean degree 1, 4, 3 and 7.
  const plain = SYL.indexOf(syllable);
  const chromatic = plain >= 0 ? undefined : Object.entries(APPROVED).find(([, name]) => name === syllable);
  if (plain < 0 && chromatic === undefined) return null;
  const [degree, alteration] = plain >= 0 ? [plain + 1, 0] : (chromatic?.[0] ?? '1,0').split(',').map(Number) as [number, number];
  const [tonicLetter, tonicAlter] = (mode === 'minor' ? MINOR_DO : MAJOR_DO)[fifths] ?? ['C', 0];
  // Reference Do by pitch class alone: the sounding tonic's pitch class, at the MIDI number of that class nearest
  // the median (an exact tie goes to the lower).
  const soundingClass = (((NATURAL[LETTER.indexOf(tonicLetter)] ?? 0) + tonicAlter + (transpose === undefined ? 0 : transpose.chromatic + 12 * transpose.octaveChange)) % 12 + 12) % 12;
  let referenceDo = soundingClass;
  for (let candidate = soundingClass; candidate < 160; candidate += 12) {
    if (Math.abs(candidate - median) < Math.abs(referenceDo - median)) referenceDo = candidate;
  }
  // The enharmonic readings need nothing extra: B#-as-d already carries +1 octave, Cb-as-t -1, in the register.
  return referenceDo + (MAJOR_OFFSETS[degree - 1] ?? 0) + alteration + 12 * register;
}
