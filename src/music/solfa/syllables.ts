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
