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
import { buildTimeline } from '../../audio/timeline.ts';
import type { Score } from '../../music/types.ts';
import { viewOf } from './compactFixtures.ts';
import { marksOf, midiOfDisplayed, oracleMedian, oracleOctave4Median, oracleTone } from './registerOracle.ts';
import type { OracleTranspose } from './registerOracle.ts';

interface NodeFs {
  existsSync: (p: string) => boolean;
  readdirSync: (p: string) => string[];
  statSync: (p: string) => { size: number };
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
  /** Key and transposition in force at the tone (read from the source). */
  fifths: number;
  mode: string;
  transpose: OracleTranspose | undefined;
  tieStart: boolean;
  tieStop: boolean;
  /** Syllable or letter name WITHOUT register marks; '!' first when no syllable is approved. */
  syllable: string;
  /** The same with the register marks of D-058, computed from the source pitch, key and transposition. */
  marked: string;
  octave: number;
  /** Sounding MIDI number from the source (transposition included). */
  midi: number;
  /** Register marks the standard style shows for this tone. */
  standardMarks: string;
  /** The marks the superseded fixed octave-4 rule would have shown (for the before/after comparison only). */
  oldMarks: string;
  /** Sounding MIDI number implied by the displayed syllable and marks (null for a letter name). */
  displayedMidi: number | null;
  /** This tone continues a tie, so playback holds the earlier note instead of sounding it again. */
  continued?: boolean;
}
interface SrcEvent {
  measure: number;
  line: string;
  rest: boolean;
  ticks: number;
  divisions: number;
  tones: SrcTone[];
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
    let transpose: OracleTranspose | undefined;
    kids(part, 'measure').forEach((measure, m) => {
      measures = Math.max(measures, m + 1);
      let last: SrcEvent | null = null;
      for (const el of measure.children) {
        if (el.localName === 'attributes') {
          const d = kid(el, 'divisions');
          if (d !== undefined) divisions = Number(text(d));
          const tr = kid(el, 'transpose');
          if (tr !== undefined) {
            const diatonic = kid(tr, 'diatonic');
            const octaveChange = kid(tr, 'octave-change');
            transpose = { diatonic: diatonic === undefined ? null : Number(text(diatonic)), chromatic: Number(text(kid(tr, 'chromatic'))), octaveChange: octaveChange === undefined ? 0 : Number(text(octaveChange)) };
            if (transpose.chromatic === 0 && transpose.octaveChange === 0 && (transpose.diatonic ?? 0) === 0) transpose = undefined;
          }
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
        const octave = Number(text(kid(pitch, 'octave')));
        const ties = kids(el, 'tie').map((t) => t.getAttribute('type'));
        const midi = 12 * (octave + 1) + (({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as Record<string, number>)[step] ?? 0) + alter + (transpose === undefined ? 0 : transpose.chromatic + 12 * transpose.octaveChange);
        // The derived fields (syllable, marks) need the part's median, so they are filled in below once every tone is known.
        const tone: SrcTone = {
          step, alter, octave, fifths, mode, transpose, tieStart: ties.includes('start'), tieStop: ties.includes('stop'),
          syllable: '', marked: '', midi, standardMarks: '', oldMarks: '', displayedMidi: null,
        };
        if (isChord && last !== null && !last.rest) {
          last.tones.push(tone);
        } else {
          last = { measure: m, line: `${p}:${text(kid(el, 'staff'))}:${text(kid(el, 'voice'))}`, rest: false, ticks: duration, divisions, tones: [tone] };
          events.push(last);
        }
      }
    });
  });
  // A tone that continues a tie from the previous event of its line is held by playback, not sounded again.
  const previous = new Map<string, SrcEvent>();
  for (const e of events) {
    const before = previous.get(e.line);
    previous.set(e.line, e);
    if (e.rest || before === undefined || before.rest) continue;
    for (const t of e.tones) {
      t.continued = t.tieStop && before.tones.some((b) => b.tieStart && b.step === t.step && b.alter === t.alter && b.octave === t.octave);
    }
  }
  // The part's reference median (D-058, Option B): sounding MIDI of every attack of the line (staff + voice of the source
  // part), tie continuations and rests excluded, read from the source only.
  const samples = new Map<string, number[]>();
  for (const e of events) {
    for (const t of e.tones) if (t.continued !== true) samples.set(e.line, [...(samples.get(e.line) ?? []), t.midi]);
  }
  for (const e of events) {
    const median = oracleMedian(samples.get(e.line) ?? []);
    for (const t of e.tones) {
      if (median === undefined) throw new Error('a line with a tone always has a median');
      const found = oracleTone(t.step, t.alter, t.octave, t.fifths, t.mode, median, t.transpose);
      t.syllable = found.supported ? found.base : `!${found.base}`;
      t.marked = found.text;
      t.standardMarks = marksOf(found.standardRegister);
      t.oldMarks = marksOf(oracleTone(t.step, t.alter, t.octave, t.fifths, t.mode, oracleOctave4Median(t.fifths, t.mode, t.transpose), t.transpose).standardRegister);
      t.displayedMidi = found.supported ? midiOfDisplayed(found.base, found.register, t.fifths, t.mode, median, t.transpose) : null;
    }
  }
  return { events, measures, minor };
}


/** Per measure: the sorted tokens the source says must be drawn (notes), and the rests written in the file. */
function expectedTokens(events: SrcEvent[]): { notes: Map<number, string[]>; rests: Map<number, string[]>; unsupportedTones: number; syllables: Map<string, number> } {
  const notes = new Map<number, string[]>();
  const rests = new Map<number, string[]>();
  const syllables = new Map<string, number>();
  let unsupportedTones = 0;
  for (const e of events) {
    const dur = durationText(e.ticks, e.divisions);
    const target = e.rest ? rests : notes;
    const token = e.rest ? `_${dur}` : `${e.tones.map((t) => t.marked).join('/')}${dur}`;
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
    const continues = e.tones.some((t) => t.tieStop && before.tones.some((b) => b.tieStart && b.step === t.step && b.alter === t.alter && b.octave === t.octave));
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

/**
 * Register checks (D-058) against the independent reading of the source:
 *  1. the standard style's marks for every tone, measure by measure;
 *  2. the oracle's own consistency: the displayed syllable + marks stand for the source's sounding MIDI number;
 *  3. playback: the timeline's pitches, measure by measure, are the source's sounding pitches (tied tones once).
 * The compact style's marks are part of the token strings compared by the caller.
 */
function registerChecks(source: ReturnType<typeof readSource>, view: ScoreView, score: Score): Record<string, number> {
  const stats = { tones: 0, marked: 0, markedOld: 0, up: 0, down: 0, timelineNotes: 0 };
  const shownMarks = new Map<number, string[]>();
  view.measures.forEach((measure, m) => {
    for (const row of measure.rows) {
      for (const cell of row.cells) {
        for (const item of cell.items) {
          if (item.kind === 'note') shownMarks.set(m, [...(shownMarks.get(m) ?? []), ...item.registers.map(marksOf)]);
        }
      }
    }
  });
  const sourceMarks = new Map<number, string[]>();
  const sourceMidi = new Map<number, number[]>();
  for (const e of source.events) {
    for (const t of e.tones) {
      stats.tones += 1;
      if (t.standardMarks !== '') stats.marked += 1;
      if (t.oldMarks !== '') stats.markedOld += 1;
      if (t.standardMarks.startsWith("'")) stats.up += 1;
      if (t.standardMarks.startsWith(',')) stats.down += 1;
      sourceMarks.set(e.measure, [...(sourceMarks.get(e.measure) ?? []), t.standardMarks]);
      if (t.displayedMidi !== null) expect(t.displayedMidi, `${t.marked}: displayed pitch is the sounding pitch`).toBe(t.midi);
      if (t.continued !== true) sourceMidi.set(e.measure, [...(sourceMidi.get(e.measure) ?? []), t.midi]);
    }
  }
  for (let m = 0; m < source.measures; m++) {
    expect([...(shownMarks.get(m) ?? [])].sort(), `measure index ${m}: standard register marks`).toEqual([...(sourceMarks.get(m) ?? [])].sort());
  }
  const timeline = buildTimeline(score);
  const played = new Map<number, number[]>();
  // With repeats and navigation (D-062) a measure may sound several times; the written content of
  // each measure is read from its first pass, which is what this check compares with the source.
  const order = timeline.playOrder;
  const slotStarts = timeline.slotStartBeats ?? [];
  const firstPass = (startBeat: number): boolean => {
    if (order === undefined) return true;
    let slot = 0;
    while (slot + 1 < slotStarts.length && (slotStarts[slot + 1] ?? Infinity) <= startBeat + 1e-9) slot += 1;
    return order.indexOf(order[slot] ?? -1) === slot;
  };
  for (const part of timeline.parts) {
    for (const n of part.notes) {
      if (!firstPass(n.startBeat)) continue;
      stats.timelineNotes += 1;
      played.set(n.measureIndex, [...(played.get(n.measureIndex) ?? []), Math.round(69 + 12 * Math.log2(n.frequency / 440))]);
    }
  }
  for (let m = 0; m < source.measures; m++) {
    // A measure that navigation skips (after a Fine, or an ending that is not played) is not heard at all.
    if (order !== undefined && !order.includes(m)) continue;
    expect([...(played.get(m) ?? [])].sort((a, b) => a - b), `measure index ${m}: playback pitches`).toEqual([...(sourceMidi.get(m) ?? [])].sort((a, b) => a - b));
  }
  return stats;
}

const sorted = (m: Map<number, string[]>, i: number): string[] => [...(m.get(i) ?? [])].sort();

async function load(path: string): Promise<{ xml: string; view: ScoreView; score: Score }> {
  const bytes = fs.readFileSync(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const xml = path.endsWith('.mxl') ? await decompressMxl(buffer) : bytes.toString('utf8');
  const result = await runImportPipeline(new File([buffer], path.slice(path.lastIndexOf('/') + 1)));
  if (!result.ok) throw new Error(`${path}: ${result.error.message}`);
  return { xml, view: viewOf(result.value), score: result.value };
}

interface Case {
  /** Feature(s) this file is chosen for. */
  features: string[];
  path: string;
  /** Source features that must really be present in the file (counted from the MusicXML). */
  expect: { minor?: true; ties?: true; acrossBarline?: true; unsupported?: true; restsOf?: string[]; syllables?: string[]; longNotes?: true; /** Text that must be in the source MusicXML (proves the file really has the octave feature). */ contains?: string[] };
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
  // Octave features (D-058). <clef-octave-change> and <octave-shift> are display-only in MusicXML: the <pitch> is the sounding
  // pitch, so the importer applies nothing for them, and the oracle (which reads <pitch> only) must agree with the app.
  { features: ['SATB, tenor in a treble-8vb clef'], path: 'lieder/6c49d78a73e1.mxl', expect: { contains: ['<clef-octave-change>-1'] } },
  { features: ['SATB, tenor in a treble-8vb clef (second file)'], path: 'lieder/42b070f38e9d.mxl', expect: { contains: ['<clef-octave-change>-1'] } },
  { features: ['voice and piano, treble-8vb clef'], path: 'lieder/a607466fc318.mxl', expect: { contains: ['<clef-octave-change>-1'] } },
  { features: ['two sopranos, tenor and bass, treble-8vb clef'], path: 'lieder/a9059ed0482d.mxl', expect: { contains: ['<clef-octave-change>-1'] } },
  { features: ['8va octave-shift line (voice and piano)'], path: 'lieder/3bd808fffdc3.mxl', expect: { unsupported: true, contains: ['<octave-shift type="up" size="8"'] } },
  { features: ['8vb octave-shift line (no octave clef)'], path: 'lieder/67cc574071e0.mxl', expect: { contains: ['<octave-shift type="down" size="8"'] } },
  { features: ['8vb octave-shift line (second file)'], path: 'lieder/e208a02e9d96.mxl', expect: { contains: ['<octave-shift type="down" size="8"'] } },
  { features: ['Requiem: transposing parts incl. octave-change -1'], path: 'mai/maialib_xml-scores-examples_Mozart_Requiem_Introitus.mxl', expect: { contains: ['<octave-change>-1</octave-change>', '<chromatic>-7</chromatic>'] } },
];

describe('compact tokens equal the independent reading of the real MusicXML', () => {
  for (const c of CASES) {
    const path = `${CORPUS}/${c.path}`;
    it.skipIf(!fs.existsSync(path))(`${c.path} (${c.features.join('; ')})`, { timeout: 120_000 }, async () => {
      const { xml, view, score } = await load(path);
      const source = readSource(xml);
      const wanted = expectedTokens(source.events);
      const drawn = viewTokens(view);
      const stats = registerChecks(source, view, score);
      console.log(`octave check ${c.path}: ${JSON.stringify(stats)}`);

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
      for (const needle of c.expect.contains ?? []) expect(xml.replace(/\s+/g, ' ').includes(needle), `source contains ${needle}`).toBe(true);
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

  // Sweep (D-058): every importable file of these corpus folders is checked against the independent reading, in both styles
  // and in playback. Files the importer rejects (unsupported notation) are counted, never silently skipped.
  it.skipIf(!fs.existsSync(`${CORPUS}/bach`))('sweep: every importable Bach chorale and maialib/test example agrees with the independent reading', { timeout: 600_000 }, async () => {
    const totals = { files: 0, rejected: 0, tones: 0, marked: 0, markedOld: 0, timelineNotes: 0 };
    for (const dir of ['bach', 'mai', 'lieder']) {
      if (!fs.existsSync(`${CORPUS}/${dir}`)) continue;
      let taken = 0;
      for (const name of fs.readdirSync(`${CORPUS}/${dir}`).sort()) {
        if (!/\.(xml|musicxml|mxl)$/.test(name)) continue;
        const path = `${CORPUS}/${dir}/${name}`;
        // Memory is limited: compressed files expand about tenfold, so large orchestral scores are covered by the named cases above.
        if (fs.statSync(path).size > (name.endsWith('.mxl') ? 60_000 : 200_000)) continue;
        if (dir === 'lieder' && taken >= 60) break; // the first 60 small lieder, by file name
        taken += 1;
        let loaded: Awaited<ReturnType<typeof load>>;
        try {
          loaded = await load(path);
        } catch {
          totals.rejected += 1;
          continue;
        }
        const source = readSource(loaded.xml);
        const wanted = expectedTokens(source.events);
        const drawn = viewTokens(loaded.view);
        for (let m = 0; m < source.measures; m++) {
          expect(sorted(drawn.notes, m), `${dir}/${name} measure index ${m}`).toEqual(sorted(wanted.notes, m));
        }
        const stats = registerChecks(source, loaded.view, loaded.score);
        totals.files += 1;
        totals.tones += stats.tones ?? 0;
        totals.marked += stats.marked ?? 0;
        totals.markedOld += stats.markedOld ?? 0;
        console.log(`octave sweep file ${dir}/${name}: ${JSON.stringify(stats)}`);
        totals.timelineNotes += stats.timelineNotes ?? 0;
      }
    }
    console.log(`octave sweep: ${JSON.stringify(totals)}`);
    expect(totals.files).toBeGreaterThan(0);
  });

  it.skipIf(!fs.existsSync(`${CORPUS}/bach/B001.musicxml`))('SATB real chorales: four separate rows per measure, none merged, labelled from the source names "Soprano/Alto" and "Tenor/Bass" (D-085)', async () => {
    for (const name of ['B001', 'B097', 'B203']) {
      const { view } = await load(`${CORPUS}/bach/${name}.musicxml`);
      for (const measure of view.measures) {
        expect(measure.rows.length, name).toBe(4);
        expect(measure.rows.map((r) => r.label), name).toEqual(['S', 'A', 'T', 'B']);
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
    // EDITED (D-058, nearest tonic): the part's 20 notes (C4 D4 ... C5 ... C4 B3 A3 B3 C4 C4) have median 64 (E4). A3 = 57 is 7 away and
    // A4 = 69 is 5 away, so the reference Do is A4: C4 to G4 read moh, f, s, loh, toh, one octave below it, and A4 B4 C5 are d r moh.
    // Before (containing octave, Do = A3): the first five were unmarked and A4 B4 C5 were d' r' moh'.
    expect(line).toContain('moh,:f,:s,:loh,:toh,:d:r:moh:');
  });
});
