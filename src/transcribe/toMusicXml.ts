// Writes a Melody as MusicXML 4.0 (D-065). The result is read by the normal import pipeline, so a
// transcription opens in the same score view as any imported file. One part, 4/4, divisions = 4
// (a sixteenth is 1 division). Notes that cross a barline or have a length with no single note
// symbol are split and tied. The key signature is written without a <mode> unless the user has confirmed
// the key (D-067): a key guessed from the notes does not establish major or minor, so the score view says
// "mode not specified" instead of claiming major (D-065).
import type { Melody } from './melody.ts';
import { STEPS_PER_BEAT, STEPS_PER_MEASURE } from './melody.ts';
import { compactSolfaForPitch } from '../music/solfa/convert.ts';
import { LETTERS, NATURAL_PITCH_CLASS, majorTonic, normaliseSemitones } from '../music/solfa/majorKey.ts';
import type { Letter } from '../music/solfa/majorKey.ts';

/** Written lengths with one note symbol (largest first), in sixteenths. */
const SYMBOLS: readonly { steps: number; type: string; dots: number }[] = [
  { steps: 16, type: 'whole', dots: 0 },
  { steps: 12, type: 'half', dots: 1 },
  { steps: 8, type: 'half', dots: 0 },
  { steps: 6, type: 'quarter', dots: 1 },
  { steps: 4, type: 'quarter', dots: 0 },
  { steps: 3, type: 'eighth', dots: 1 },
  { steps: 2, type: 'eighth', dots: 0 },
  { steps: 1, type: '16th', dots: 0 },
];

const SHARP_NAMES: readonly (readonly [Letter, number])[] = [
  ['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0],
];
const FLAT_NAMES: readonly (readonly [Letter, number])[] = [
  ['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0],
];

/** Pitch-class sets of the major keys by number of sharps (negative: flats). */
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];

/** Tonic pitch class of the major key with `fifths` sharps (negative: flats). */
export function tonicOf(fifths: number): number {
  return (((fifths * 7) % 12) + 12) % 12;
}

/**
 * The major key (-5..6 sharps) in which the fewest note-steps fall outside the scale; ties go to the
 * key with fewer accidentals, so an ambiguous melody gets C major.
 */
export function suggestKey(melody: Melody): number {
  let best = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const fifths of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]) {
    const tonic = tonicOf(fifths);
    let outside = 0;
    for (const note of melody.notes) {
      if (note.midi === null) continue;
      if (!MAJOR_SCALE.includes((((note.midi - tonic) % 12) + 12) % 12)) outside += note.steps;
    }
    if (outside < bestScore) {
      bestScore = outside;
      best = fifths;
    }
  }
  return best;
}

/** Preference of an accidental: natural, then the key's lean, then the other way. */
const rank = (alter: number, lean: number): number =>
  alter === 0 ? 0 : alter === lean ? 1 : alter === -lean ? 2 : alter === 2 * lean ? 3 : 4;

/** Sharps (+) or flats (-) a key signature puts on `letter`. */
function signatureAlter(letter: Letter, fifths: number): number {
  const index = fifths >= 0 ? 'FCGDAEB'.indexOf(letter) : 'BEADGCF'.indexOf(letter);
  return fifths >= 0 ? (index < fifths ? 1 : 0) : index < -fifths ? -1 : 0;
}

/** Spelled pitch class -> [letter, alter] for the notes a key itself uses; cached per key and mode. */
const KEY_SPELLINGS = new Map<string, Map<number, readonly [Letter, number]>>();

/**
 * The notes of the key: the seven of its signature (major scale, or natural minor) and, for minor, the raised 6th and
 * 7th of the melodic and harmonic minor, each on its own letter (D minor: C♯; D♯ minor: C double sharp).
 */
function keySpellings(fifths: number, minor: boolean): Map<number, readonly [Letter, number]> {
  const id = `${String(fifths)}${minor ? 'm' : 'M'}`;
  const cached = KEY_SPELLINGS.get(id);
  if (cached !== undefined) return cached;
  const map = new Map<number, readonly [Letter, number]>();
  const add = (letter: Letter, alter: number): void => {
    const pc = (((NATURAL_PITCH_CLASS[LETTERS.indexOf(letter)]! + alter) % 12) + 12) % 12;
    if (!map.has(pc)) map.set(pc, [letter, alter]);
  };
  for (const letter of LETTERS) add(letter, signatureAlter(letter, fifths));
  if (minor) {
    const tonicIndex = (LETTERS.indexOf(majorTonic(fifths).letter) + 5) % 7;
    for (const offset of [5, 6]) {
      const letter = LETTERS[(tonicIndex + offset) % 7]!;
      add(letter, signatureAlter(letter, fifths) + 1);
    }
  }
  KEY_SPELLINGS.set(id, map);
  return map;
}

/**
 * The written spelling of a MIDI note in a key (`fifths` sharps, flats when negative) and mode (absent while the key
 * is only suggested: read as major, like the engine does). The recorded pitch is never changed, only its name:
 *  1. a note of the key itself (its scale, plus the raised 6th and 7th in minor) gets the letter the key gives it;
 *  2. any other note takes the spelling with an approved sol-fa syllable (de ri me fi se le, moh loh toh) over one
 *     without, so a letter name appears only where no approved syllable exists in either spelling;
 *  3. when both or neither spelling has one, sharps in C major and the sharp keys, flats in the flat keys.
 * The score and the on-screen sol-fa both read this one function, so a note is named the same way in the list and
 * after "Open in score".
 */
export function spellMidi(
  midi: number,
  fifths: number,
  mode?: 'major' | 'minor',
): { step: Letter; alter: number; octave: number } {
  const pc = ((midi % 12) + 12) % 12;
  let spelled = keySpellings(fifths, mode === 'minor').get(pc);
  if (spelled === undefined) {
    const key = { fifths, mode: mode ?? 'unknown' } as const;
    // Every letter that can name this pitch class with at most a double sharp or flat, in the order of
    // preference: plain letters, then the accidental the key leans to (sharps in C major and sharp keys, flats in flat
    // keys), then the other one, then doubles; within a group, by letter. The first with an approved syllable wins.
    const lean = fifths >= 0 ? 1 : -1;
    const candidates = LETTERS.flatMap((letter): (readonly [Letter, number])[] => {
      const alter = normaliseSemitones(pc - NATURAL_PITCH_CLASS[LETTERS.indexOf(letter)]!);
      return Math.abs(alter) <= 2 ? [[letter, alter]] : [];
    }).sort((x, y) => rank(x[1], lean) - rank(y[1], lean));
    spelled =
      candidates.find(([step, alter]) => compactSolfaForPitch({ step, alter, octave: 4 }, key).kind === 'syllable') ??
      (fifths >= 0 ? SHARP_NAMES : FLAT_NAMES)[pc]!;
  }
  const [step, alter] = spelled;
  // The octave number belongs to the written letter (C♭5 sounds as B4, B♯3 as C4).
  const octave = Math.round((midi - alter - NATURAL_PITCH_CLASS[LETTERS.indexOf(step)]!) / 12) - 1;
  return { step, alter, octave };
}

function pitchXml(midi: number, fifths: number, mode?: 'major' | 'minor'): string {
  const { step, alter, octave } = spellMidi(midi, fifths, mode);
  return `<pitch><step>${step}</step>${alter === 0 ? '' : `<alter>${String(alter)}</alter>`}<octave>${String(octave)}</octave></pitch>`;
}

/** Splits `steps` into written pieces at the measure position `offset`, never crossing a barline. */
function pieces(steps: number, offset: number): number[] {
  const out: number[] = [];
  let left = steps;
  let position = offset;
  while (left > 0) {
    const room = STEPS_PER_MEASURE - position;
    const fit = Math.min(left, room);
    const symbol = SYMBOLS.find((s) => s.steps <= fit)!;
    out.push(symbol.steps);
    left -= symbol.steps;
    position = (position + symbol.steps) % STEPS_PER_MEASURE;
  }
  return out;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export interface MusicXmlOptions {
  title?: string;
  /** Key signature: sharps (positive) or flats (negative). Default: suggestKey(melody). */
  fifths?: number;
  /**
   * The key's mode, written as <mode> only when the user has confirmed it. Left out (the default) the score says
   * "mode not specified" (D-060), because a key guessed from the notes does not establish major or minor.
   */
  mode?: 'major' | 'minor';
}

export function melodyToMusicXml(melody: Melody, options: MusicXmlOptions = {}): string {
  const fifths = options.fifths ?? suggestKey(melody);
  const title = escapeXml((options.title ?? 'Sung melody').slice(0, 100));
  const measures: string[][] = [[]];
  let position = 0;
  const push = (xml: string, length: number): void => {
    if (position === STEPS_PER_MEASURE) {
      measures.push([]);
      position = 0;
    }
    measures[measures.length - 1]!.push(xml);
    position += length;
  };

  for (const note of melody.notes) {
    const parts = pieces(note.steps, position % STEPS_PER_MEASURE);
    parts.forEach((length, index) => {
      const symbol = SYMBOLS.find((s) => s.steps === length)!;
      const dots = '<dot/>'.repeat(symbol.dots);
      if (note.midi === null) {
        push(`<note><rest/><duration>${String(length)}</duration><voice>1</voice><type>${symbol.type}</type>${dots}</note>`, length);
        return;
      }
      const tieStop = index > 0 ? '<tie type="stop"/>' : '';
      const tieStart = index < parts.length - 1 ? '<tie type="start"/>' : '';
      const notations =
        tieStop === '' && tieStart === ''
          ? ''
          : `<notations>${index > 0 ? '<tied type="stop"/>' : ''}${index < parts.length - 1 ? '<tied type="start"/>' : ''}</notations>`;
      push(
        `<note>${pitchXml(note.midi, fifths, options.mode)}<duration>${String(length)}</duration>${tieStop}${tieStart}<voice>1</voice><type>${symbol.type}</type>${dots}${notations}</note>`,
        length,
      );
    });
  }
  // Fill the last measure with rests so every measure is complete.
  if (position > 0 && position < STEPS_PER_MEASURE) {
    for (const length of pieces(STEPS_PER_MEASURE - position, position)) {
      const symbol = SYMBOLS.find((s) => s.steps === length)!;
      measures[measures.length - 1]!.push(
        `<note><rest/><duration>${String(length)}</duration><voice>1</voice><type>${symbol.type}</type>${'<dot/>'.repeat(symbol.dots)}</note>`,
      );
    }
  }
  if (measures[0]!.length === 0) {
    measures[0]!.push(`<note><rest/><duration>${String(STEPS_PER_MEASURE)}</duration><voice>1</voice><type>whole</type></note>`);
  }

  const body = measures
    .map((items, index) => {
      const head =
        index === 0
          ? `<attributes><divisions>${String(STEPS_PER_BEAT)}</divisions><key><fifths>${String(fifths)}</fifths>${options.mode === undefined ? '' : `<mode>${options.mode}</mode>`}</key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${String(melody.bpm)}</per-minute></metronome></direction-type><sound tempo="${String(melody.bpm)}"/></direction>`
          : '';
      return `    <measure number="${String(index + 1)}">${head}${items.join('')}</measure>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>${title}</work-title></work>
  <part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>
  <part id="P1">
${body}
  </part>
</score-partwise>
`;
}
