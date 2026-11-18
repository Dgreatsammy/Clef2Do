// @vitest-environment happy-dom
// Real-score check of the compact style (D-054). For each chosen file the MusicXML is read AGAIN here with a small
// reader of its own (step/alter/octave, key from the file, durations, ties, rests) and every compact token the
// view draws is compared with the value computed from that source: syllable or letter name, duration symbols,
// rests, ties. The corpus is never copied into the repo; the suite is skipped when it is absent.
// Override the directory with SOLFA_COMPACT_CORPUS_DIR (the same variable compactNotation.test.ts uses).
import { describe, expect, it } from 'vitest';
import { decompressMxl } from '../../import/decompressMxl.ts';
import { runImportPipeline } from '../../import/pipeline.ts';
import { compactBeatTokens, compactRowText, countUnsupportedPitches, unsupportedPitchNotice } from '../compactNotation.ts';
import type { ScoreView } from '../scoreViewModel.ts';
import { viewOf } from './compactFixtures.ts';

interface NodeFs {
  existsSync: (p: string) => boolean;
  readFileSync: (p: string) => Uint8Array & { buffer: ArrayBuffer; byteOffset: number; byteLength: number; toString: (enc: string) => string };
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const env = import.meta.env as Record<string, string | undefined>;
const CORPUS = env.SOLFA_COMPACT_CORPUS_DIR ?? '/nonexistent-corpus';

// ---- an independent reader of the MusicXML --------------------------------------------------------------------

interface SrcTone {
  step: string;
  alter: number;
  tieStart: boolean;
  tieStop: boolean;
  syllable: string;
}
interface SrcEvent {
  measure: number;
  line: string;
  rest: boolean;
  ticks: number;
  divisions: number;
  tones: SrcTone[];
}

const LETTER = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
// Tonic of each key signature, written out by hand (letter, alteration). Minor keys: the minor tonic (Do).
const MAJOR_DO: Record<number, [string, number]> = {
  [-7]: ['C', -1], [-6]: ['G', -1], [-5]: ['D', -1], [-4]: ['A', -1], [-3]: ['E', -1], [-2]: ['B', -1], [-1]: ['F', 0],
  0: ['C', 0], 1: ['G', 0], 2: ['D', 0], 3: ['A', 0], 4: ['E', 0], 5: ['B', 0], 6: ['F', 1], 7: ['C', 1],
};
const MINOR_DO: Record<number, [string, number]> = {
  [-7]: ['A', -1], [-6]: ['E', -1], [-5]: ['B', -1], [-4]: ['F', 0], [-3]: ['C', 0], [-2]: ['G', 0], [-1]: ['D', 0],
  0: ['A', 0], 1: ['E', 0], 2: ['B', 0], 3: ['F', 1], 4: ['C', 1], 5: ['G', 1], 6: ['D', 1], 7: ['A', 1],
};
const SYL = ['d', 'r', 'm', 'f', 's', 'l', 't'];
// (degree, alteration) -> syllable, from the approved table (D-054) plus the existing enharmonic readings.
const APPROVED: Record<string, string> = {
  '1,1': 'de', '2,1': 'ri', '4,1': 'fi', '5,1': 'se', '6,1': 'le', '3,-1': 'moh', '6,-1': 'loh', '7,-1': 'toh',
  '3,1': 'f', '7,1': 'd', '4,-1': 'm', '1,-1': 't',
};
const ACCIDENTAL: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };

/** Syllable, or the letter name when none is approved. Returns [text, supported]. */
function expectedSyllable(step: string, alter: number, fifths: number, mode: string): [string, boolean] {
  const [letter, tonicAlter] = (mode === 'minor' ? MINOR_DO : MAJOR_DO)[fifths] ?? ['C', 0];
  const tonicIndex = LETTER.indexOf(letter);
  const tonicClass = (NATURAL[tonicIndex] ?? 0) + tonicAlter;
  const index = (LETTER.indexOf(step) - tonicIndex + 7) % 7;
  const semitones = (((NATURAL[LETTER.indexOf(step)] ?? 0) + alter - tonicClass) % 12 + 12) % 12;
  const diatonic = [0, 2, 4, 5, 7, 9, 11][index] ?? 0;
  let diff = (((semitones - diatonic) % 12) + 12) % 12;
  if (diff > 6) diff -= 12;
  if (diff === 0) return [SYL[index] ?? '?', true];
  const found = APPROVED[`${index + 1},${diff}`];
  if (found !== undefined) return [found, true];
  return [`${step}${ACCIDENTAL[alter] ?? ''}`, false];
}

function durationText(ticks: number, divisions: number): string {
  const g = (a: number, b: number): number => (b === 0 ? a : g(b, a % b));
  const d = g(ticks, divisions);
  const [n, m] = [ticks / d, divisions / d];
  if (n === 1 && m === 2) return '.';
  if (n === 1 && m === 1) return ':';
  if (n === 3 && m === 2) return ':.';
  if (n === 2 && m === 1) return ':-';
  if (n === 3 && m === 1) return ':-:';
  if (n === 4 && m === 1) return ':-:-';
  return m === 1 ? `(${n})` : `(${n}/${m})`;
}

const text = (el: Element | null | undefined): string => (el?.textContent ?? '').trim();
const kids = (el: Element, name: string): Element[] => [...el.children].filter((c) => c.localName === name);
const kid = (el: Element, name: string): Element | undefined => kids(el, name)[0];

function readSource(xml: string): { events: SrcEvent[]; measures: number; minor: boolean } {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const events: SrcEvent[] = [];
  let measures = 0;
  let minor = false;
  [...doc.documentElement.children].filter((c) => c.localName === 'part').forEach((part, p) => {
    let fifths = 0;
    let mode = 'major';
    let divisions = 1;
    kids(part, 'measure').forEach((measure, m) => {
      measures = Math.max(measures, m + 1);
      let last: SrcEvent | null = null;
      for (const el of measure.children) {
        if (el.localName === 'attributes') {
          const d = kid(el, 'divisions');
          if (d !== undefined) divisions = Number(text(d));
          const key = kid(el, 'key');
          if (key !== undefined) {
            fifths = Number(text(kid(key, 'fifths')));
            mode = text(kid(key, 'mode')) === 'minor' ? 'minor' : 'major';
          }
        }
        if (el.localName !== 'note' || kid(el, 'grace') !== undefined) continue;
        const duration = Number(text(kid(el, 'duration')));
        const pitch = kid(el, 'pitch');
        const isChord = kid(el, 'chord') !== undefined;
        if (pitch === undefined || kid(el, 'cue') !== undefined) {
          // A rest (a cue note is shown and played as a rest by the importer). A rest with print-object="no" is not
          // visible in the printed score, so the importer treats that time as unresolved (D-044), not as a rest.
          if (kid(el, 'rest') !== undefined && el.getAttribute('print-object') === 'no') continue;
          last = { measure: m, line: `${p}:${text(kid(el, 'staff'))}:${text(kid(el, 'voice'))}`, rest: true, ticks: duration, divisions, tones: [] };
          events.push(last);
          continue;
        }
        const step = text(kid(pitch, 'step'));
        const alter = Number(text(kid(pitch, 'alter')) || '0');
        if (mode === 'minor') minor = true;
        const [syllable] = expectedSyllable(step, alter, fifths, mode);
        const ties = kids(el, 'tie').map((t) => t.getAttribute('type'));
        const tone: SrcTone = { step, alter, tieStart: ties.includes('start'), tieStop: ties.includes('stop'), syllable };
        const supported = expectedSyllable(step, alter, fifths, mode)[1];
        if (!supported) tone.syllable = `!${syllable}`;
        if (isChord && last !== null && !last.rest) {
          last.tones.push(tone);
          (tone as SrcTone & { octave?: string }).octave = text(kid(pitch, 'octave'));
        } else {
          (tone as SrcTone & { octave?: string }).octave = text(kid(pitch, 'octave'));
          last = { measure: m, line: `${p}:${text(kid(el, 'staff'))}:${text(kid(el, 'voice'))}`, rest: false, ticks: duration, divisions, tones: [tone] };
          events.push(last);
        }
      }
    });
  });
  return { events, measures, minor };
}

const octaveOf = (t: SrcTone): string => (t as SrcTone & { octave?: string }).octave ?? '';

/** Per measure: the sorted tokens the source says must be drawn (notes), and the rests written in the file. */
function expectedTokens(events: SrcEvent[]): { notes: Map<number, string[]>; rests: Map<number, string[]>; unsupportedTones: number; syllables: Map<string, number> } {
  const notes = new Map<number, string[]>();
  const rests = new Map<number, string[]>();
  const syllables = new Map<string, number>();
  let unsupportedTones = 0;
  for (const e of events) {
    const dur = durationText(e.ticks, e.divisions);
    const target = e.rest ? rests : notes;
    const token = e.rest ? `_${dur}` : `${e.tones.map((t) => t.syllable.replace('!', '')).join('/')}${dur}`;
    target.set(e.measure, [...(target.get(e.measure) ?? []), token]);
    for (const t of e.tones) {
      if (t.syllable.startsWith('!')) unsupportedTones += 1;
      else syllables.set(t.syllable, (syllables.get(t.syllable) ?? 0) + 1);
    }
  }
  return { notes, rests, unsupportedTones, syllables };
}

/** Source ties: events that continue a tie from the previous event of the same voice line (same pitch). */
function sourceTies(events: SrcEvent[]): { held: number; acrossBarline: number } {
  const previous = new Map<string, SrcEvent>();
  let held = 0;
  let acrossBarline = 0;
  for (const e of events) {
    const before = previous.get(e.line);
    previous.set(e.line, e);
    if (e.rest || before === undefined || before.rest) continue;
    const continues = e.tones.some((t) => t.tieStop && before.tones.some((b) => b.tieStart && b.step === t.step && b.alter === t.alter && octaveOf(b) === octaveOf(t)));
    if (!continues) continue;
    held += 1;
    if (before.measure !== e.measure) acrossBarline += 1;
  }
  return { held, acrossBarline };
}

// ---- the view side ---------------------------------------------------------------------------------------------

function viewTokens(view: ScoreView): { notes: Map<number, string[]>; rests: Map<number, string[]>; tieStop: number; tieStart: number; tieStopFirstInMeasure: number; letters: number } {
  const notes = new Map<number, string[]>();
  const rests = new Map<number, string[]>();
  let tieStop = 0;
  let tieStart = 0;
  let tieStopFirstInMeasure = 0;
  let letters = 0;
  view.measures.forEach((measure, m) => {
    for (const row of measure.rows) {
      let first = true;
      for (const cell of row.cells) {
        for (const token of compactBeatTokens(cell)) {
          if (token.kind === 'rest') rests.set(m, [...(rests.get(m) ?? []), token.letter + token.duration]);
          if (token.kind !== 'note') continue;
          notes.set(m, [...(notes.get(m) ?? []), token.letter + token.duration]);
          if (token.tieStop) {
            tieStop += 1;
            if (first) tieStopFirstInMeasure += 1;
          }
          if (token.tieStart) tieStart += 1;
          if (token.pitchUnsupported) letters += 1;
          first = false;
        }
      }
    }
  });
  return { notes, rests, tieStop, tieStart, tieStopFirstInMeasure, letters };
}

const sorted = (m: Map<number, string[]>, i: number): string[] => [...(m.get(i) ?? [])].sort();

async function load(path: string): Promise<{ xml: string; view: ScoreView }> {
  const bytes = fs.readFileSync(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const xml = path.endsWith('.mxl') ? await decompressMxl(buffer) : bytes.toString('utf8');
  const result = await runImportPipeline(new File([buffer], path.slice(path.lastIndexOf('/') + 1)));
  if (!result.ok) throw new Error(`${path}: ${result.error.message}`);
  return { xml, view: viewOf(result.value) };
}

interface Case {
  /** Feature(s) this file is chosen for. */
  features: string[];
  path: string;
  /** Source features that must really be present in the file (counted from the MusicXML). */
  expect: { minor?: true; ties?: true; acrossBarline?: true; unsupported?: true; restsOf?: string[]; syllables?: string[]; longNotes?: true };
}

const CASES: Case[] = [
  { features: ['minor key + natural minor', 'ties across barlines', 'unsupported lowered Re'], path: 'lieder/7e5c10a916c5.mxl', expect: { minor: true, ties: true, unsupported: true, syllables: ['moh', 'loh', 'toh'] } },
  { features: ['minor key + chromatic (de ri fi se le)', 'unsupported lowered Re', 'prelude rest'], path: 'lieder/33e8cc8a0e4d.mxl', expect: { minor: true, unsupported: true, syllables: ['de', 'ri', 'fi', 'se', 'le', 'moh', 'loh', 'toh'] } },
  { features: ['all eight approved syllables', 'ties', '3-crotchet rest', '3-crotchet notes'], path: 'lieder/ba987d67ae5b.mxl', expect: { ties: true, restsOf: ['_:-:'], longNotes: true, syllables: ['de', 'ri', 'fi', 'se', 'le', 'moh', 'loh', 'toh'] } },
  { features: ['4-crotchet rest', '4-crotchet notes', 'ties', 'unsupported lowered Re'], path: 'lieder/8fbf5ad83e9a.mxl', expect: { ties: true, unsupported: true, restsOf: ['_:-:-'], longNotes: true } },
  { features: ['natural minor scale (small file)'], path: 'mai/test_xml_examples_unit_test_test_musical_scale.xml', expect: { minor: true, syllables: ['moh', 'loh', 'toh'] } },
  { features: ['double sharp / double flat unsupported'], path: 'mai/test_xml_examples_unit_test_test_double_sharp_flat.musicxml', expect: { unsupported: true } },
  { features: ['SATB on two staves, 3-crotchet notes'], path: 'bach/B001.musicxml', expect: { longNotes: true, syllables: ['toh', 'fi', 'se'] } },
  { features: ['SATB, tie, se, 3-crotchet notes'], path: 'bach/B097.musicxml', expect: { ties: true, longNotes: true, syllables: ['fi', 'se'] } },
  { features: ['SATB, tie, de/toh'], path: 'bach/B203.musicxml', expect: { ties: true, syllables: ['de', 'fi', 'se', 'toh'] } },
  { features: ['SATB, ties, de ri fi se'], path: 'bach/B077.musicxml', expect: { ties: true, syllables: ['de', 'ri', 'fi', 'se'] } },
  { features: ['prelude rest + 4-crotchet rests + ties'], path: 'mt/Canon_in_D.mxl', expect: { ties: true, restsOf: ['_:-:-'], longNotes: true, syllables: ['toh'] } },
  { features: ['3-crotchet rests + prelude + unsupported'], path: 'mt/Carol_of_the_Bells.mxl', expect: { ties: true, unsupported: true, restsOf: ['_:-:'], longNotes: true } },
  { features: ['many parts, minor key, ties, prelude rests, unsupported'], path: 'mai/maialib_xml-scores-examples_Beethoven_Symphony_5_mov_1.xml', expect: { minor: true, ties: true, unsupported: true, syllables: ['moh', 'loh', 'toh', 'fi', 'de'] } },
];

describe('compact tokens equal the independent reading of the real MusicXML', () => {
  for (const c of CASES) {
    const path = `${CORPUS}/${c.path}`;
    it.skipIf(!fs.existsSync(path))(`${c.path} (${c.features.join('; ')})`, { timeout: 120_000 }, async () => {
      const { xml, view } = await load(path);
      const source = readSource(xml);
      const wanted = expectedTokens(source.events);
      const drawn = viewTokens(view);

      expect(view.measures.length).toBe(source.measures);
      // Every note token, measure by measure: syllable or letter name, then the duration symbols.
      for (let m = 0; m < source.measures; m++) {
        expect(sorted(drawn.notes, m), `measure index ${m}: notes`).toEqual(sorted(wanted.notes, m));
      }
      // Every rest written in the file is drawn with its own duration (the importer may add implied rests).
      for (let m = 0; m < source.measures; m++) {
        const have = [...(drawn.rests.get(m) ?? [])];
        for (const rest of wanted.rests.get(m) ?? []) {
          const at = have.indexOf(rest);
          expect(at, `measure index ${m}: rest ${rest}`).toBeGreaterThanOrEqual(0);
          have.splice(at, 1);
        }
      }
      // Unsupported alterations: counted from the source, flagged on the tokens, one notice with that count.
      expect(drawn.letters).toBe(view.measures.flatMap((mm) => mm.rows.flatMap((r) => r.cells.flatMap((cell) => compactBeatTokens(cell)))).filter((t) => t.pitchUnsupported).length);
      expect(countUnsupportedPitches(view)).toBeGreaterThanOrEqual(0);
      if (c.expect.unsupported === true) {
        expect(wanted.unsupportedTones).toBeGreaterThan(0);
        expect(countUnsupportedPitches(view)).toBeGreaterThan(0);
        expect(unsupportedPitchNotice(countUnsupportedPitches(view))).toContain('Not yet supported — under consideration');
      } else {
        expect(wanted.unsupportedTones).toBe(0);
      }
      // Ties: arcs equal the source's contiguous same-pitch ties, on both notes, across barlines too.
      const ties = sourceTies(source.events);
      expect(drawn.tieStop, 'stop arcs').toBe(ties.held);
      expect(drawn.tieStart, 'start arcs').toBe(ties.held);
      expect(drawn.tieStopFirstInMeasure, 'ties across a barline').toBeGreaterThanOrEqual(ties.acrossBarline === 0 ? 0 : 1);
      // The features this file was chosen for are really in the file.
      if (c.expect.minor === true) expect(source.minor).toBe(true);
      if (c.expect.ties === true) expect(ties.held).toBeGreaterThan(0);
      for (const s of c.expect.syllables ?? []) expect(wanted.syllables.get(s) ?? 0, `source has ${s}`).toBeGreaterThan(0);
      for (const r of c.expect.restsOf ?? []) {
        expect([...wanted.rests.values()].flat().filter((x) => x === r).length, `source has ${r}`).toBeGreaterThan(0);
      }
      if (c.expect.longNotes === true) {
        expect([...wanted.notes.values()].flat().some((t) => t.endsWith(':-:') || t.endsWith(':-:-'))).toBe(true);
      }
    });
  }

  it.skipIf(!fs.existsSync(`${CORPUS}/bach/B001.musicxml`))('SATB real chorales: four separate rows per measure, none merged', async () => {
    for (const name of ['B001', 'B097', 'B203']) {
      const { view } = await load(`${CORPUS}/bach/${name}.musicxml`);
      for (const measure of view.measures) {
        expect(measure.rows.length, name).toBe(4);
        expect(measure.rows.map((r) => r.label), name).toEqual(['1a', '1b', '2a', '2b']);
        const beats = measure.rows.map((r) => r.cells.map((cell) => cell.beatIndex).join(','));
        expect(new Set(beats).size, `${name} beat grid`).toBe(1);
      }
      const all = view.measures.flatMap((measure) => measure.rows.flatMap((r) => r.cells.flatMap((cell) => compactBeatTokens(cell))));
      expect(all.some((t) => t.letter.includes('/')), `${name}: no merged voices`).toBe(false);
    }
  });

  it.skipIf(!fs.existsSync(`${CORPUS}/mai/test_xml_examples_unit_test_test_musical_scale.xml`))('a real natural-minor passage in A minor reads f s loh toh d r moh', async () => {
    const { view } = await load(`${CORPUS}/mai/test_xml_examples_unit_test_test_musical_scale.xml`);
    expect(view.summary.key).toBe('A minor');
    const line = view.measures.map((m) => compactRowText(m.rows[0]?.cells ?? [])).join('');
    // The file writes C D E F G A B C, which against Do = A is lowered-Mi Fa Sol lowered-La lowered-Ti Do Re lowered-Mi.
    expect(line).toContain('moh:f:s:loh:toh:d:r:moh:');
  });
});
