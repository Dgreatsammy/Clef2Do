// @vitest-environment happy-dom
// Real-score harness (task-musicxml-compat FEAT-001). Runs the CURRENT importer, unchanged, over a
// compact external corpus and records the outcome per file. The corpus is never copied into the
// repo: the whole suite is skipped when the corpus directories are absent.
//
// Environment: SOLFA_CORPUS_DIR and SOLFA_MAIALIB_DIR
// (both required; tests skip when unset). Set SOLFA_WRITE_MATRIX=1 to rewrite
// .kiro/specs/score-model-import/compat-matrix.md from the results of this run.
import { describe, it, expect, afterAll } from 'vitest';
import { buildTimeline } from '../../audio/timeline.ts';
import type { Score } from '../../music/types.ts';
import { decompressMxl } from '../decompressMxl.ts';
import { runImportPipeline } from '../pipeline.ts';
import { listParts } from '../parseMusicXml.ts';
import { selectChoirParts } from '../selectChoirParts.ts';

// The repo has no Node type definitions, so node modules are loaded dynamically (as multiVoice.test.ts does).
interface NodeFs {
  existsSync: (p: string) => boolean;
  readFileSync: (p: string) => Uint8Array & { buffer: ArrayBuffer; byteOffset: number; byteLength: number; toString: (enc: string) => string };
  writeFileSync: (p: string, data: string) => void;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const { existsSync, readFileSync, writeFileSync } = fs;
const join = (...parts: string[]): string => parts.join('/').replace(/\/{2,}/g, '/');
const basename = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

const env = import.meta.env as Record<string, string | undefined>;
const repoRoot = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;
const CORPUS = env.SOLFA_CORPUS_DIR ?? '';
const MAIALIB = env.SOLFA_MAIALIB_DIR ?? '';
const MATRIX_PATH = join(repoRoot, '.kiro/specs/score-model-import/compat-matrix.md');

const SCORES = join(MAIALIB, 'maialib/xml-scores-examples');
const UNIT = join(MAIALIB, 'test/xml_examples/unit_test');
const BACH_XML = join(MAIALIB, 'test/xml_examples/Bach');

const FILES: string[] = [
  join(CORPUS, 'bach/B001.musicxml'),
  join(CORPUS, 'bach/B002.musicxml'),
  join(CORPUS, 'bach/B010.musicxml'),
  join(SCORES, 'Mozart_Requiem_Introitus.mxl'),
  join(UNIT, 'test_musical_scale.xml'),
  join(UNIT, 'test_ties.xml'),
  join(BACH_XML, 'cello_suite_1_violin.xml'),
  join(BACH_XML, 'prelude_1_BWV_846.xml'),
  join(UNIT, 'test_multiple_voices.xml'),
  join(SCORES, 'Bach_Cello_Suite_1.mxl'),
  join(SCORES, 'Strauss_Also_Sprach_Zarathustra.mxl'),
  join(UNIT, 'test_triplets.xml'),
  join(SCORES, 'Beethoven_Symphony_5_mov_1.xml'),
  join(UNIT, 'test_getChords.xml'),
  join(UNIT, 'test_multiple_instruments3.musicxml'),
  join(UNIT, 'test_multiple_instruments4.musicxml'),
  join(UNIT, 'test_pattern.musicxml'),
  join(CORPUS, 'mt/Carol_of_the_Bells.mxl'),
  join(CORPUS, 'mt/Canon_in_D.mxl'),
  join(CORPUS, 'lieder/wandern.mxl'),
];

const present = CORPUS !== '' && MAIALIB !== '' && existsSync(CORPUS) && existsSync(MAIALIB);

/** Features found by a lightweight scan of the source XML (independent of the importer). */
interface SourceScan {
  exporter: string;
  parts: number;
  maxStaves: number;
  maxVoicesPerStaff: number;
  /** Pitched, non-chord, non-grace, non-cue notes: what the importer should turn into note events. */
  notes: number;
  /** Pitched chord tones after the first tone, not grace or cue (D-048); their pitches are in `pitches` too. */
  chordTones: number;
  pitches: string[];
  lyrics: number;
  tieStarts: number;
  tieStops: number;
  chords: number;
  grace: number;
  cue: number;
  unpitched: number;
  tuplets: number;
  transposing: number;
  midMeasureAttributes: number;
}

function childText(el: Element, name: string): string | null {
  for (let c = el.firstElementChild; c !== null; c = c.nextElementSibling) {
    if (c.localName === name) return (c.textContent ?? '').trim();
  }
  return null;
}

function children(el: Element, name: string): Element[] {
  const out: Element[] = [];
  for (let c = el.firstElementChild; c !== null; c = c.nextElementSibling) if (c.localName === name) out.push(c);
  return out;
}

function descendants(el: Element, name: string): Element[] {
  return Array.from(el.getElementsByTagName(name));
}

function scanSource(xml: string, only?: readonly string[]): SourceScan {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  const scan: SourceScan = {
    exporter: 'unknown',
    parts: 0,
    maxStaves: 1,
    maxVoicesPerStaff: 0,
    notes: 0,
    chordTones: 0,
    pitches: [],
    lyrics: 0,
    tieStarts: 0,
    tieStops: 0,
    chords: 0,
    grace: 0,
    cue: 0,
    unpitched: 0,
    tuplets: 0,
    transposing: 0,
    midMeasureAttributes: 0,
  };
  const software = descendants(root, 'software')[0];
  if (software !== undefined) scan.exporter = (software.textContent ?? '').trim() || 'unknown';
  const parts = children(root, 'part');
  scan.parts = parts.length;
  for (const part of parts) {
    // When the importer read only the choir parts (D-047), the independent count covers the same parts.
    if (only !== undefined && !only.includes(part.getAttribute('id') ?? '')) continue;
    const voices = new Map<string, Set<string>>();
    for (const attrs of descendants(part, 'attributes')) {
      const staves = Number(childText(attrs, 'staves') ?? '1');
      if (staves > scan.maxStaves) scan.maxStaves = staves;
      const transpose = children(attrs, 'transpose')[0];
      if (transpose !== undefined) {
        const chromatic = Number(childText(transpose, 'chromatic') ?? '0');
        const octave = Number(childText(transpose, 'octave-change') ?? '0');
        if (chromatic !== 0 || octave !== 0) scan.transposing++;
      }
    }
    for (const measure of children(part, 'measure')) {
      let seenNote = false;
      for (const el of Array.from(measure.children)) {
        if (el.localName === 'note') seenNote = true;
        if (el.localName === 'attributes' && seenNote) scan.midMeasureAttributes++;
        if (el.localName !== 'note') continue;
        const staff = childText(el, 'staff') ?? '1';
        const voice = childText(el, 'voice') ?? '1';
        let set = voices.get(staff);
        if (set === undefined) voices.set(staff, (set = new Set()));
        set.add(voice);
        const isChord = children(el, 'chord').length > 0;
        const isGrace = children(el, 'grace').length > 0;
        const isCue = children(el, 'cue').length > 0;
        const pitch = children(el, 'pitch')[0];
        if (isChord) scan.chords++;
        if (isGrace) scan.grace++;
        if (isCue) scan.cue++;
        if (children(el, 'unpitched').length > 0) scan.unpitched++;
        if (descendants(el, 'tuplet').length > 0) scan.tuplets++;
        for (const tie of children(el, 'tie')) {
          if (tie.getAttribute('type') === 'start') scan.tieStarts++;
          if (tie.getAttribute('type') === 'stop') scan.tieStops++;
        }
        if (pitch === undefined || isGrace || isCue) continue;
        if (isChord) scan.chordTones++;
        else scan.notes++;
        const alter = Number(childText(pitch, 'alter') ?? '0');
        scan.pitches.push(`${childText(pitch, 'step') ?? '?'}${alter}/${childText(pitch, 'octave') ?? '?'}`);
        if (isChord) continue;
        scan.lyrics += children(el, 'lyric').filter((l) => children(l, 'text').length > 0).length;
      }
    }
    for (const set of voices.values()) scan.maxVoicesPerStaff = Math.max(scan.maxVoicesPerStaff, set.size);
  }
  return scan;
}

/**
 * Independent per-(part, staff, voice) extraction from the XML (D-049). It has its own cursor: a note
 * advances it by <duration>, <backup> and <forward> move it, a chord tone and a grace note do not, a
 * cue note and a rest only advance it. For every pitched note it records the measure, the onset in
 * ticks, the duration, each tone's pitch and tie flags, and the lyric text. It shares no code with the
 * importer.
 */
function extractStreams(xml: string, only?: readonly string[]): Map<string, string[]> {
  interface Src {
    m: number;
    onset: number;
    duration: number;
    tones: string[];
    lyrics: string[];
  }
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out = new Map<string, Src[]>();
  for (const part of children(doc.documentElement, 'part')) {
    const id = part.getAttribute('id') ?? '';
    if (only !== undefined && !only.includes(id)) continue;
    children(part, 'measure').forEach((measure, m) => {
      let cursor = 0;
      let last: Src | null = null;
      for (const el of Array.from(measure.children)) {
        if (el.localName === 'backup') cursor -= Number(childText(el, 'duration'));
        else if (el.localName === 'forward') cursor += Number(childText(el, 'duration'));
        if (el.localName !== 'note' || children(el, 'grace').length > 0) continue;
        const isChord = children(el, 'chord').length > 0;
        const duration = Number(childText(el, 'duration'));
        const pitch = children(el, 'pitch')[0];
        if (children(el, 'cue').length > 0 || pitch === undefined) {
          if (!isChord) cursor += duration;
          last = null;
          continue;
        }
        const ties = children(el, 'tie').map((t) => t.getAttribute('type') ?? '');
        const alter = Number(childText(pitch, 'alter') ?? '0');
        const tone = `${childText(pitch, 'step') ?? '?'}${alter}/${childText(pitch, 'octave') ?? '?'}${ties.includes('start') ? 's' : ''}${ties.includes('stop') ? 'e' : ''}`;
        if (isChord) {
          last?.tones.push(tone);
          continue;
        }
        const lyrics = children(el, 'lyric')
          .map((l) => ({
            verse: l.getAttribute('number') ?? '1',
            text: children(l, 'text').map((t) => (t.textContent ?? '').trim()).filter((t) => t !== '').join('\u203F'),
          }))
          .filter((l) => l.text !== '')
          .map((l) => `${l.verse}:${l.text}`);
        const key = `${id}|${childText(el, 'staff') ?? '1'}|${childText(el, 'voice') ?? '1'}`;
        const src: Src = { m, onset: cursor, duration, tones: [tone], lyrics };
        out.set(key, [...(out.get(key) ?? []), src]);
        last = src;
        cursor += duration;
      }
    });
  }
  const result = new Map<string, string[]>();
  for (const [key, list] of out) {
    const ordered = [...list].sort((x, y) => x.m - y.m || x.onset - y.onset);
    result.set(key, ordered.map((e) => `${e.m}@${e.onset}+${e.duration}:${e.tones.join(',')}|${e.lyrics.join(';')}`));
  }
  return result;
}

/**
 * The same records read from the imported Score: onsets come from summing event lengths in a measure.
 * A split part is keyed by its source part, staff and voice; an ordinary part by its id and "*" (the
 * source must then have exactly one stream for that part).
 */
function importedStreams(score: Score): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const tie = (start: boolean, stop: boolean): string => `${start ? 's' : ''}${stop ? 'e' : ''}`;
  for (const part of score.parts) {
    const key = part.split === null ? `${part.id}|*` : `${part.split.sourceId}|${part.split.staff}|${part.split.voice}`;
    const list: string[] = [];
    part.measures.forEach((measure, m) => {
      let onset = 0;
      for (const cell of measure.beatCells) {
        for (const e of cell.events) {
          if (e.kind === 'note') {
            const tones = [
              `${e.pitch.step}${e.pitch.alter}/${e.pitch.octave}${tie(e.tieStart, e.tieStop)}`,
              ...(e.chordTones ?? []).map((t) => `${t.pitch.step}${t.pitch.alter}/${t.pitch.octave}${tie(t.tieStart, t.tieStop)}`),
            ];
            list.push(`${m}@${onset}+${e.durationTicks}:${tones.join(',')}|${e.lyrics.map((l) => `${l.verse}:${l.text}`).join(';')}`);
          }
          onset += e.durationTicks;
        }
      }
    });
    out.set(key, list);
  }
  return out;
}

/**
 * Per part id of the source: its <transpose> as "chromatic/octave-change" read straight from the XML
 * (D-050), and the first pitched note's sounding MIDI number (written + chromatic + 12 * octave-change).
 */
function extractTransposes(xml: string, only?: readonly string[]): Map<string, { transpose: string; firstSounding: number | null }> {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out = new Map<string, { transpose: string; firstSounding: number | null }>();
  const semitones: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  for (const part of children(doc.documentElement, 'part')) {
    const id = part.getAttribute('id') ?? '';
    if (only !== undefined && !only.includes(id)) continue;
    const t = descendants(part, 'transpose')[0];
    const chromatic = t === undefined ? 0 : Number(childText(t, 'chromatic') ?? '0');
    const octave = t === undefined ? 0 : Number(childText(t, 'octave-change') ?? '0');
    let first: number | null = null;
    for (const note of descendants(part, 'note')) {
      if (children(note, 'grace').length > 0 || children(note, 'cue').length > 0) continue;
      const pitch = children(note, 'pitch')[0];
      if (pitch === undefined) continue;
      const step = semitones[childText(pitch, 'step') ?? ''] as number;
      const midi = (Number(childText(pitch, 'octave')) + 1) * 12 + step + Number(childText(pitch, 'alter') ?? '0');
      first = midi + chromatic + 12 * octave;
      break;
    }
    out.set(id, { transpose: `${chromatic}/${octave}`, firstSounding: first });
  }
  return out;
}

/** Compares the two stream maps; returns the first difference, or null when every stream matches. */
function compareStreams(source: Map<string, string[]>, imported: Map<string, string[]>): string | null {
  const wanted = new Map<string, string[]>();
  for (const [key, list] of source) {
    const part = key.slice(0, key.indexOf('|'));
    const target = imported.has(`${part}|*`) ? `${part}|*` : key;
    if (target.endsWith('|*') && wanted.has(target)) return `part ${part} has more than one source stream but was imported as one`;
    wanted.set(target, list);
  }
  for (const key of new Set([...wanted.keys(), ...imported.keys()])) {
    const x = wanted.get(key) ?? [];
    const y = imported.get(key);
    if (y === undefined) return `stream ${key} is in the XML but was not imported`;
    if (x.length !== y.length) return `stream ${key}: ${x.length} source notes, ${y.length} imported`;
    const at = x.findIndex((v, i) => v !== y[i]);
    if (at >= 0) return `stream ${key}, note ${at + 1}: XML ${x[at] ?? ''} but imported ${y[at] ?? ''}`;
  }
  return null;
}

interface Imported {
  parts: number;
  voicesSplit: number;
  notes: number;
  chordTones: number;
  rests: number;
  unresolved: number;
  lyrics: number;
  pitches: string[];
  tieStarts: number;
  tieStops: number;
  timelineNotes: number;
}

function summarise(score: Score): Imported {
  const out: Imported = {
    parts: score.parts.length,
    voicesSplit: score.parts.filter((p) => p.split !== null).length,
    notes: 0,
    chordTones: 0,
    rests: 0,
    unresolved: 0,
    lyrics: 0,
    pitches: [],
    tieStarts: 0,
    tieStops: 0,
    timelineNotes: 0,
  };
  for (const part of score.parts) {
    for (const measure of part.measures) {
      for (const cell of measure.beatCells) {
        for (const e of cell.events) {
          if (e.kind === 'rest') out.rests++;
          else if (e.kind === 'unresolved') out.unresolved++;
          else {
            out.notes++;
            out.lyrics += e.lyrics.length;
            out.pitches.push(`${e.pitch.step}${e.pitch.alter}/${e.pitch.octave}`);
            if (e.tieStart) out.tieStarts++;
            if (e.tieStop) out.tieStops++;
            for (const t of e.chordTones ?? []) {
              out.chordTones++;
              out.pitches.push(`${t.pitch.step}${t.pitch.alter}/${t.pitch.octave}`);
              if (t.tieStart) out.tieStarts++;
              if (t.tieStop) out.tieStops++;
            }
          }
        }
      }
    }
  }
  // Counted in written order: since D-062 repeats play again, so the unrolled timeline can hold more notes than the
  // file has events. The play order itself is tested in audio/__tests__/playOrder*.test.ts.
  const written: Score = {
    ...score,
    parts: score.parts.map((p) => ({ ...p, measures: p.measures.map((m) => ({ ...m, barlines: undefined, navigation: undefined })) })),
  };
  out.timelineNotes = buildTimeline(written).parts.reduce((n, p) => n + p.notes.length, 0);
  return out;
}

interface Row {
  file: string;
  exporter: string;
  source: string;
  result: string;
  errorCode: string;
  message: string;
  contentPreserved: string;
  playback: string;
  limitation: string;
  ms: number;
}

const rows: Row[] = [];

/** Features that the current importer is documented to reject (context.json key_patterns). */
function expectedRejections(scan: SourceScan): string[] {
  const list: string[] = [];
  if (scan.chords > 0) list.push(`chords(${scan.chords})`);
  if (scan.maxStaves > 2) list.push(`staves(${scan.maxStaves})`);
  if (scan.grace > 0) list.push(`grace(${scan.grace})`);
  if (scan.cue > 0) list.push(`cue(${scan.cue})`);
  if (scan.unpitched > 0) list.push(`unpitched(${scan.unpitched})`);
  if (scan.midMeasureAttributes > 0) list.push(`midMeasureAttributes(${scan.midMeasureAttributes})`);
  if (scan.maxVoicesPerStaff > 4) list.push(`voices(${scan.maxVoicesPerStaff})`);
  return list;
}

function sourceSummary(scan: SourceScan): string {
  const bits = [
    `${scan.parts}p`,
    `${scan.maxStaves}st`,
    `${scan.maxVoicesPerStaff}v`,
    `${scan.notes} notes`,
    `${scan.lyrics} lyrics`,
  ];
  if (scan.chords > 0) bits.push(`${scan.chords} chord tones`);
  if (scan.tieStarts > 0) bits.push(`${scan.tieStarts} ties`);
  if (scan.tuplets > 0) bits.push(`${scan.tuplets} tuplet notes`);
  if (scan.grace > 0) bits.push(`${scan.grace} grace`);
  if (scan.cue > 0) bits.push(`${scan.cue} cue`);
  if (scan.unpitched > 0) bits.push(`${scan.unpitched} unpitched`);
  if (scan.transposing > 0) bits.push('transposing');
  if (scan.midMeasureAttributes > 0) bits.push(`${scan.midMeasureAttributes} mid-measure attrs`);
  return bits.join(', ');
}

function sorted(list: string[]): string[] {
  return [...list].sort();
}

function cell(text: string): string {
  return text.replace(/\|/g, '/').replace(/\s+/g, ' ');
}

function matrixMarkdown(): string {
  const lines = [
    '# MusicXML real-score compatibility matrix',
    '',
    'Generated by `src/import/__tests__/realScores.test.ts` (run with `SOLFA_WRITE_MATRIX=1 pnpm test`).',
    'The real-score tests need a corpus outside the repository (`SOLFA_CORPUS_DIR`, and `SOLFA_MAIALIB_DIR`). They skip themselves when it is absent, so a fresh clone does not run them; the hand-written XML suites (`multiStaff`, `transpose`, `chords`, `unwrittenTime`, `pickupFinalBar`) always run and cover the same rules. The corpus files are large and are not vendored.',
    'It records the outcome of the importer exactly as it behaves for each file. Validation is not',
    'relaxed for any file. "Source verified" is a lightweight XML scan, independent of the importer.',
    '"Content preserved" compares imported note count, pitch multiset, lyric count and tie flags',
    'against that scan. "Playback verified" means `buildTimeline` ran and produced sounding notes',
    '(no audio is played).',
    '',
    '| File | Exporter | Source verified | Parser accepts | App imports | Error code | Content preserved | Playback verified | Known limitation |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of rows) {
    const accepted = r.result === 'imported';
    lines.push(
      `| ${cell(r.file)} | ${cell(r.exporter)} | ${cell(r.source)} | ${accepted ? 'yes' : 'no'} | ${accepted ? 'yes' : 'no'} | ${r.errorCode === '' ? 'none' : r.errorCode} | ${cell(r.contentPreserved)} | ${cell(r.playback)} | ${cell(r.limitation || r.message)} |`,
    );
  }
  lines.push(
    '',
    '## Browser playback check (FEAT-003, run by hand, not by the test suite)',
    '',
    'The production build (`dist/`) was served over local http and driven with chrome-headless-shell',
    '(`--no-sandbox --autoplay-policy=no-user-gesture-required`) through the DevTools protocol. `OscillatorNode.start`',
    'and `AudioNode.connect` were wrapped before the page loaded; each file was imported through the real',
    'file input (or the sample button) and Play was pressed. Oscillator starts counted after playback:',
    '',
    '| Input | Expected sounding notes | Oscillator starts | Result |',
    '| --- | --- | --- | --- |',
    '| Self-authored chord fixture (4 bars of a 3-tone chord and 3 single notes, tempo 240) | 24 (every chord tone) | 24 | playback ended normally |',
    '| Bach B010 (4 split voices, tempo 300) | 234 (timeline above) | 234 | playback ended normally |',
    '| Alleluia sample (8 measures) | not counted to the end | 32 after 6 s | imported, 8 measures shown, playing |',
    '',
    'This shows that the importer output reaches the Web Audio engine one oscillator per sounding note, including',
    'chord tones. It does not judge how the audio sounds. The temporary files and scripts were deleted.',
    '',
    '## Known limitations',
    '',
    '- Chord octaves are not displayed (D-048). The octave setting is hidden by default (D-019); when it is switched on,',
    '  a single note shows its octave but a chord item never does, because its tones may lie in different octaves. Every',
    '  tone still plays at its written octave.',
    '- Multi-staff parts (D-049): every (part, staff, voice) stream is compared with an independent XML extraction. A voice',
    '  id written on two staves that never sound together is rejected (it may be one voice crossing staves). More than two',
    '  staves in one part are rejected. A voice with no events in a measure where another voice of its staff sounds shows',
    '  that time as unresolved (D-044), for example voice 6 in the last bar of prelude_1_BWV_846.',
    '- Choir fallback cost (D-047): when a whole-file import fails, the file is read again for the part list and a third',
    '  time for the choir parts (plus the validation parse), up to four DOM parses on that failure path only. This is',
    '  accepted because a successful import parses once and the fallback is rare; sharing one DOM is not worth the new',
    '  plumbing between the validation, parser and part-list stages.',
    '',
  );
  return lines.join('\n');
}

describe.skipIf(!present)('real-score compatibility harness', () => {
  afterAll(() => {
    if (rows.length === 0) return;
    console.table(rows.map((r) => ({ file: r.file, result: r.result, code: r.errorCode, ms: r.ms })));
    if (env.SOLFA_WRITE_MATRIX === '1') writeFileSync(MATRIX_PATH, matrixMarkdown());
  });

  for (const path of FILES) {
    const name = basename(path);
    it(`records the outcome for ${name}`, { timeout: 120_000 }, async () => {
      if (!existsSync(path)) {
        // A partial corpus is allowed; the file is simply not recorded.
        return;
      }
      const bytes = readFileSync(path);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const xml = name.endsWith('.mxl') ? await decompressMxl(buffer) : bytes.toString('utf8');
      const scan = scanSource(xml);

      const started = Date.now();
      const result = await runImportPipeline(new File([buffer], name));
      const ms = Date.now() - started;

      const row: Row = {
        file: name,
        exporter: scan.exporter,
        source: sourceSummary(scan),
        result: result.ok ? 'imported' : 'rejected',
        errorCode: '',
        message: '',
        contentPreserved: 'n/a',
        playback: 'n/a',
        limitation: '',
        ms,
      };
      rows.push(row);

      if (!result.ok) {
        row.errorCode = result.error.code;
        row.message = result.error.message.slice(0, 160);
        row.limitation = expectedRejections(scan).join(', ');
        // A rejection must be a typed importer error, never an internal failure.
        expect(result.error.code).not.toBe('INTERNAL_ERROR');
        return;
      }

      const omitted = result.value.omittedParts ?? [];
      const choirIds = omitted.length > 0 ? selectChoirParts(listParts(xml)) : null;
      const counted = choirIds === null ? scan : scanSource(xml, choirIds);
      const got = summarise(result.value);
      row.limitation = `${got.parts} parts (${got.voicesSplit} split voices), ${got.rests} rests, ${got.unresolved} unresolved`;
      if (omitted.length > 0) row.limitation += `; only the SATB parts were read, ${omitted.length} parts omitted (notice)`;
      const skippedNotes = result.value.skippedNotes;
      if (skippedNotes !== undefined && (skippedNotes.graceNotes > 0 || skippedNotes.cueNotes > 0)) {
        row.limitation += `; ${skippedNotes.graceNotes} grace notes skipped, ${skippedNotes.cueNotes} cue notes as rests (notice)`;
      }

      // Independent comparison against the XML scan. Any mismatch fails the test.
      expect(got.notes, `${name}: note count`).toBe(counted.notes);
      expect(got.chordTones, `${name}: chord tone count`).toBe(counted.chordTones);
      expect(sorted(got.pitches), `${name}: pitches`).toEqual(sorted(counted.pitches));
      expect(got.lyrics, `${name}: lyric count`).toBe(counted.lyrics);
      expect(got.tieStarts, `${name}: tie starts`).toBe(counted.tieStarts);
      expect(got.tieStops, `${name}: tie stops`).toBe(counted.tieStops);
      // Per (part, staff, voice): count, order, onset, duration, every chord tone, ties and lyric text.
      expect(compareStreams(extractStreams(xml, choirIds ?? undefined), importedStreams(result.value)), `${name}: per-stream comparison`).toBeNull();
      row.contentPreserved = `yes (per staff and voice: onsets, durations, tones, ties, lyrics match the XML): ${got.notes} notes${got.chordTones > 0 ? ` + ${got.chordTones} chord tones` : ''}, ${got.lyrics} lyrics, ${got.tieStarts} ties`;

      // Transposition (D-050): per source part, the imported offset equals the XML's, and the first
      // note of each ordinary part sounds at written + chromatic + 12 * octave-change.
      const sourceT = extractTransposes(xml, choirIds ?? undefined);
      const timelineFirst = buildTimeline(result.value).parts;
      let transposedParts = 0;
      result.value.parts.forEach((part, index) => {
        const sourceId = part.split === null ? part.id : part.split.sourceId;
        const want = sourceT.get(sourceId);
        const gotT = part.transpose === undefined ? '0/0' : `${part.transpose.chromatic}/${part.transpose.octaveChange}`;
        expect(gotT, `${name}: transposition of ${sourceId}`).toBe(want?.transpose);
        if (part.transpose !== undefined) transposedParts++;
        const freq = timelineFirst[index]?.notes[0]?.frequency;
        if (part.split === null && want?.firstSounding != null && freq !== undefined) {
          expect(freq, `${name}: first sounding pitch of ${sourceId}`).toBeCloseTo(440 * Math.pow(2, (want.firstSounding - 69) / 12), 6);
        }
      });
      if (transposedParts > 0) row.limitation += `; ${transposedParts} transposing parts (sounding offset applied in playback, written pitch kept)`;

      // Playback: the timeline builds, and tied notes merge so it never has more notes than events.
      expect(got.timelineNotes, `${name}: timeline notes`).toBeGreaterThan(0);
      expect(got.timelineNotes).toBeLessThanOrEqual(got.notes + got.chordTones);
      row.playback = `timeline ${got.timelineNotes} sounding notes`;
    });
  }
});
