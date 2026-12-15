// Diatonic display syllables (D-005, D-035). One table; "Sol" is spelled with an l, never "So".
// Pure: no React or DOM imports.

export type ScaleDegree = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const DIATONIC_SYLLABLES: readonly [string, string, string, string, string, string, string] = [
  'Do',
  'Re',
  'Mi',
  'Fa',
  'Sol',
  'La',
  'Ti',
];

export function syllableForDegree(degree: ScaleDegree): string {
  return DIATONIC_SYLLABLES[degree - 1];
}

/** Short Tonic Sol-fa letters (Curwen), in degree order. Used by the compact style only. */
export const DIATONIC_SHORT_SYLLABLES: readonly [string, string, string, string, string, string, string] = [
  'd',
  'r',
  'm',
  'f',
  's',
  'l',
  't',
];

export function shortSyllableForDegree(degree: ScaleDegree): string {
  return DIATONIC_SHORT_SYLLABLES[degree - 1];
}

/**
 * Compact-style chromatic vocabulary (D-054, approved by the owner). Spelling is exact:
 * de = raised Do, ri = raised Re, fi = raised Fa, se = raised Sol, le = RAISED La,
 * moh = lowered Mi, loh = LOWERED La, toh = lowered Ti.
 * D-102 (owner instruction) adds me = raised Mi: a note SPELLED as raised Mi (scale degree 3, alteration +1,
 * for example E♯ in C major) reads `me`. A natural Fa (degree 4) stays `f`.
 * Keys are `${degree},${alteration}`, read against the major reference as in majorDegree().
 * Lowered Re, lowered Sol, any double alteration and every other combination have no approved
 * syllable and are deliberately absent: nothing is invented for them.
 */
export const COMPACT_CHROMATIC_SYLLABLES: Readonly<Record<string, string>> = {
  '1,1': 'de',
  '2,1': 'ri',
  '3,1': 'me',
  '4,1': 'fi',
  '5,1': 'se',
  '6,1': 'le',
  '3,-1': 'moh',
  '6,-1': 'loh',
  '7,-1': 'toh',
};

/**
 * Spellings that land on another diatonic pitch (solfa-rules section 3):
 * degree 7 raised = Do, 4 lowered = Mi, 1 lowered = Ti. Raised Mi is no longer one of them (D-102): it reads `me`.
 */
const COMPACT_ENHARMONIC: Readonly<Record<string, ScaleDegree>> = { '7,1': 1, '4,-1': 3, '1,-1': 7 };

/** Every syllable the compact style can show, longest spelling first (the parser reads them in this order). */
export const COMPACT_SYLLABLES: readonly string[] = [
  'moh', 'loh', 'toh', 'de', 'ri', 'me', 'fi', 'se', 'le', 'd', 'r', 'm', 'f', 's', 'l', 't',
];

/** The compact syllable for a degree and alteration, or null when none is approved. */
export function compactSyllableFor(degree: ScaleDegree, alteration: number): string | null {
  if (alteration === 0) return shortSyllableForDegree(degree);
  const key = `${degree},${alteration}`;
  const enharmonic = COMPACT_ENHARMONIC[key];
  if (enharmonic !== undefined) return shortSyllableForDegree(enharmonic);
  return COMPACT_CHROMATIC_SYLLABLES[key] ?? null;
}

/** Plain-English meaning of a chromatic compact syllable (tooltips and screen readers). */
export const COMPACT_SYLLABLE_MEANING: Readonly<Record<string, string>> = {
  de: 'raised Do',
  ri: 'raised Re',
  me: 'raised Mi',
  fi: 'raised Fa',
  se: 'raised Sol',
  le: 'raised La',
  moh: 'lowered Mi',
  loh: 'lowered La',
  toh: 'lowered Ti',
};
