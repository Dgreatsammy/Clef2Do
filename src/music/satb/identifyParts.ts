// SATB part identification (task 6.1; Req 12).
import { SatbVoice } from '../types.ts';

export interface PartNameInput {
  partName: string;
  partAbbreviation: string;
  /**
   * True for one voice of a shared staff (D-042). Such a part is never identified: MusicXML
   * has no per-voice role names, and the shared part's name describes both voices.
   */
  isSplitVoice?: boolean;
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
 * when there are exactly four parts, none matched, and none is a split voice (Req 12.4, 12.5,
 * 12.6; D-042): four parts made by splitting two staves are not assumed to be S, A, T, B in order.
 */
export function identifyParts(parts: PartNameInput[]): (SatbVoice | null)[] {
  const matched = parts.map((p) => (p.isSplitVoice === true ? null : (match(p.partName) ?? match(p.partAbbreviation))));
  const anySplit = parts.some((p) => p.isSplitVoice === true);
  if (parts.length === 4 && !anySplit && matched.every((v) => v === null)) {
    return [...POSITIONAL];
  }
  return matched;
}
