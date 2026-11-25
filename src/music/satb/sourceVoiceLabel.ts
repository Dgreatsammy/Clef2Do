// The role a source part name gives to one voice of a shared staff (D-085).
import type { Part } from '../types.ts';
import { identifyParts } from './identifyParts.ts';

const ABBREVIATION = { Soprano: 'S', Alto: 'A', Tenor: 'T', Bass: 'B' } as const;

/**
 * "Soprano/Alto" names its first voice Soprano ("S") and its second Alto ("A"); "Solo/Descant" gives
 * "Solo" and "Descant". Null when the part is not a voice of a shared one-staff part, or its name does
 * does not list exactly one name for each voice written on that staff, so the position label ("1a") stays.
 */
export function sourceVoiceLabel(part: Part, parts: readonly Part[]): string | null {
  const split = part.split;
  if (split === null || split.staves > 1) return null;
  const pieces = part.name.split(/\s*(?:\/|&|,|\band\b)\s*/i).map((piece) => piece.trim());
  if (pieces.length < 2 || pieces.some((piece) => piece === '')) return null;
  const voices = parts.filter((q) => q.split?.sourceId === split.sourceId && q.split.staff === split.staff).length;
  if (voices !== pieces.length || split.order > pieces.length) return null;
  const piece = pieces[split.order - 1] ?? '';
  const role = identifyParts([{ partName: piece, partAbbreviation: '' }])[0];
  if (role !== null && role !== undefined) return ABBREVIATION[role];
  return piece.length <= 10 ? piece : null;
}
