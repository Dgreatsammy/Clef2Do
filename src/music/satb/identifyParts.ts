// SATB part identification (task 6.1; Req 12).
import { SatbVoice } from '../types.ts';

export interface PartNameInput {
  partName: string;
  partAbbreviation: string;
}

const TABLE: Readonly<Record<string, SatbVoice>> = {
  soprano: SatbVoice.Soprano,
  s: SatbVoice.Soprano,
  sop: SatbVoice.Soprano,
  alto: SatbVoice.Alto,
  a: SatbVoice.Alto,
  alt: SatbVoice.Alto,
  tenor: SatbVoice.Tenor,
  t: SatbVoice.Tenor,
  ten: SatbVoice.Tenor,
  bass: SatbVoice.Bass,
  b: SatbVoice.Bass,
  bas: SatbVoice.Bass,
};

const POSITIONAL: readonly SatbVoice[] = [
  SatbVoice.Soprano,
  SatbVoice.Alto,
  SatbVoice.Tenor,
  SatbVoice.Bass,
];

function match(text: string): SatbVoice | null {
  const key = text.trim().toLowerCase();
  return Object.hasOwn(TABLE, key) ? (TABLE[key] ?? null) : null;
}

/**
 * partName has priority over partAbbreviation (Req 12.7). Positional fallback applies only
 * when there are exactly four parts and none matched (Req 12.4, 12.5, 12.6).
 */
export function identifyParts(parts: PartNameInput[]): (SatbVoice | null)[] {
  const matched = parts.map((p) => match(p.partName) ?? match(p.partAbbreviation));
  if (parts.length === 4 && matched.every((v) => v === null)) {
    return [...POSITIONAL];
  }
  return matched;
}
