// Choir part selection (D-047). Pure: works on the part-list only, before any music is parsed.
import { identifyParts } from '../music/satb/identifyParts.ts';

/**
 * The ids of the Soprano, Alto, Tenor and Bass parts when the file declares more than four parts and
 * exactly one part for each of the four voices (identified by name or abbreviation, as in D-009 and
 * D-043 item 1). Otherwise null: nothing is guessed, and no part is chosen by position.
 */
export function selectChoirParts(parts: { id: string; name: string; abbreviation: string }[]): string[] | null {
  if (parts.length <= 4) return null;
  const voices = identifyParts(parts.map((p) => ({ partName: p.name, partAbbreviation: p.abbreviation })));
  const chosen: string[] = [];
  for (const wanted of ['Soprano', 'Alto', 'Tenor', 'Bass']) {
    const matches = parts.filter((_, i) => voices[i] === wanted);
    const only = matches.length === 1 ? matches[0] : undefined;
    if (only === undefined) return null;
    chosen.push(only.id);
  }
  return chosen;
}
