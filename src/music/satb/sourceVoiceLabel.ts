// The role a source part name gives to one voice of a shared staff (D-085).
import type { Part, VoiceSplit } from '../types.ts';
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
  return fromName(part, parts, split) ?? fromClefs(part, parts, split);
}

const isRole = (text: string): boolean => identifyParts([{ partName: text, partAbbreviation: '' }])[0] != null;

/** Pieces of a name that lists one name per voice: "Soprano/Alto", or role words only: "S A" (D-085 amendment 2). */
function namePieces(name: string): string[] | null {
  const pieces = name.split(/\s*(?:\/|&|,|\band\b)\s*/i).map((piece) => piece.trim());
  if (pieces.length >= 2 && pieces.every((piece) => piece !== '')) return pieces;
  const words = name.trim().split(/\s+/);
  return words.length >= 2 && words.every(isRole) ? words : null;
}

function fromName(part: Part, parts: readonly Part[], split: VoiceSplit): string | null {
  const pieces = namePieces(part.name);
  if (pieces === null) return null;
  const voices = parts.filter((q) => q.split?.sourceId === split.sourceId && q.split.staff === split.staff).length;
  if (voices !== pieces.length || split.order > pieces.length) return null;
  const piece = pieces[split.order - 1] ?? '';
  const role = identifyParts([{ partName: piece, partAbbreviation: '' }])[0];
  if (role !== null && role !== undefined) return ABBREVIATION[role];
  return piece.length <= 10 ? piece : null;
}

/** Names a source gives to an unnamed or generic staff; these neither support nor contradict a role. */
const GENERIC_NAME = /^(?:music|musicxml part|part\s*\d*|staff\s*\d*|voices?|vocal|choir|chorus|hymn|satb|harmony)$/i;

const STEPS = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 } as const;

/** Mean diatonic height of the single notes of each measure of a voice (null for a measure without notes). */
function measureHeights(part: Part): (number | null)[] {
  return part.measures.map((measure) => {
    let sum = 0;
    let count = 0;
    for (const cell of measure.beatCells) {
      for (const event of cell.events) {
        if (event.kind !== 'note' || cell.isContinuation) continue;
        sum += event.pitch.octave * 7 + STEPS[event.pitch.step];
        count += 1;
      }
    }
    return count === 0 ? null : sum / count;
  });
}

/** Share of the measures sounding in both voices where the first lies at or below the second that is tolerated. */
const MAX_CROSSED = 0.25;

/**
 * True when the first voice lies above the second: overall (strictly) and in all but a quarter of the measures
 * where both have notes. A voice without notes, or voices that cross a lot, do not support the order.
 */
function firstIsHigher(first: Part, second: Part): boolean {
  const a = measureHeights(first);
  const b = measureHeights(second);
  let compared = 0;
  let crossed = 0;
  let sumA = 0;
  let sumB = 0;
  a.forEach((high, i) => {
    const low = b[i];
    if (high === null || low === null || low === undefined) return;
    compared += 1;
    sumA += high;
    sumB += low;
    if (high <= low) crossed += 1;
  });
  return compared > 0 && sumA > sumB && crossed <= compared * MAX_CROSSED;
}

function clefSign(part: Part): string | null {
  return part.measures.find((m) => m.clef !== undefined)?.clef?.sign ?? null;
}

/**
 * A closed score written as exactly two shared staves, a treble (G clef) one and a bass (F clef) one with two voices
 * each, and nothing else (D-085 amendment 2): the upper voice of the treble staff is S, the lower A; the upper voice
 * of the bass staff is T, the lower B. The staff names must be absent or generic, so nothing contradicts it, and the
 * first voice of each staff must sit higher than its second, overall and in nearly every measure (a stand-in for stem
 * direction, which the model lacks), so the order of the voices is borne out by the notes; a voice of rests only fails it. Otherwise null and the position label stays.
 */
function fromClefs(part: Part, parts: readonly Part[], split: VoiceSplit): string | null {
  if (parts.some((q) => q.split === null || q.split.staves > 1)) return null;
  const staves = new Map<string, Part[]>();
  for (const q of parts) {
    const key = `${q.split?.sourceId ?? ''}|${q.split?.staff ?? 0}`;
    staves.set(key, [...(staves.get(key) ?? []), q]);
  }
  if (staves.size !== 2) return null;
  const [first, second] = [...staves.values()];
  if (first === undefined || second === undefined || first.length !== 2 || second.length !== 2) return null;
  const roles: [Part[], string, string, string][] = [
    [first, 'G', 'S', 'A'],
    [second, 'F', 'T', 'B'],
  ];
  for (const [staff, sign] of roles) {
    const [a, b] = staff;
    if (a === undefined || b === undefined) return null;
    if (clefSign(a) !== sign || clefSign(b) !== sign) return null;
    if (a.name !== b.name || (a.name.trim() !== '' && !GENERIC_NAME.test(a.name.trim()))) return null;
    if (!firstIsHigher(a, b)) return null;
  }
  const mine = roles.find(([staff]) => staff.includes(part));
  if (mine === undefined || (split.order !== 1 && split.order !== 2)) return null;
  const index = mine[0].indexOf(part);
  return index === 0 ? mine[2] : mine[3];
}
