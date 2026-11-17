// SATB part identification (task 6.1; Req 12).
import { SatbVoice } from '../types.ts';

export interface PartNameInput {
  partName: string;
  partAbbreviation: string;
  /**
   * True for one voice of a shared staff (D-042). Such a part is never identified: MusicXML
   * has no per-voice role names, and the shared part's name describes all of its voices.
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
  tenore: SatbVoice.Tenor,
  t: SatbVoice.Tenor,
  ten: SatbVoice.Tenor,
  bass: SatbVoice.Bass,
  basso: SatbVoice.Bass,
  b: SatbVoice.Bass,
  bas: SatbVoice.Bass,
};

function match(text: string): SatbVoice | null {
  // A closing full stop is an abbreviation mark ("Soprano.", "S."), not part of the name.
  const key = text.trim().replace(/\.$/, '').toLowerCase();
  return Object.hasOwn(TABLE, key) ? (TABLE[key] ?? null) : null;
}

/**
 * partName has priority over partAbbreviation (Req 12.7). A part is identified only by its own
 * name or abbreviation: there is no positional fallback (D-043 item 1), so an unnamed four-part
 * score is not assumed to be S, A, T, B in order. A split voice is never identified (D-042).
 * Assigning roles to unidentified parts is open as U-020.
 */
export function identifyParts(parts: PartNameInput[]): (SatbVoice | null)[] {
  return parts.map((p) => (p.isSplitVoice === true ? null : (match(p.partName) ?? match(p.partAbbreviation))));
}
