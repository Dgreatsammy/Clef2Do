// @vitest-environment happy-dom
// Regression tests on 16 real hymn files uploaded by the owner. The files are NOT in the repo (their
// licensing is unclear); point SOLFA_REAL_HYMNS_DIR at a directory holding byte-for-byte copies to run them.
// Without the variable, or for any file missing from the directory, the matching tests are skipped. The
// behaviours these files exercise are also covered by synthetic tests that always run (hiddenEmptyPart,
// unmarkedPickup*, pickupSections, lyricVerseIds, parseMusicXml, sharedStaffLabels tests). Each file has an expected outcome: it imports (with its key, time signature,
// part and staff counts, staff labels and notices) or it fails with a named code and a message that names the
// real cause. They cover: a hidden empty part (D-087), a pickup with a restated time signature (D-045
// amendment 5), verse 0 (D-051), a chord note without <voice>, staff labels (D-085) and the senza-misura message.
import { describe, it, expect } from 'vitest';
import { buildTimeline } from '../../audio/timeline.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { groupStaves } from '../../staff/layoutScore.ts';
import { decompressMxl } from '../decompressMxl.ts';
import { runImportPipeline } from '../pipeline.ts';

// The repo has no Node type definitions, so node modules are loaded dynamically (as realScores.test.ts does).
interface NodeFs {
  existsSync: (p: string) => boolean;
  readFileSync: (p: string) => Uint8Array & { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
}
const fsSpec = 'node:fs';
const { readFileSync, existsSync } = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const DIR = (import.meta.env as Record<string, string | undefined>).SOLFA_REAL_HYMNS_DIR ?? '';
const missing = (name: string): boolean => DIR === '' || !existsSync(`${DIR}/${name}`);

/**
 * TEST ENVIRONMENT WORKAROUND (not needed in production). happy-dom's XML parser throws on the processing
 * instructions `<?SmartMusic maxVoice=4?>` and `<?Finale link="p1.musicxml"?>` that these five files contain
 * ("createProcessingInstruction ... not a valid name"). A browser's DOMParser reads them (checked in Chromium,
 * see the PR). For these files only, the test removes exactly those instructions before importing; the
 * fixture on disk is never changed, and `stripProcessingInstructions` is itself tested below.
 */
const NEEDS_PI_STRIPPING = new Set([
  'private-hymn-E.mxl',
  'private-hymn-H.mxl',
  'private-hymn-I.mxl',
  'private-hymn-J.mxl',
  'private-hymn-L.mxl',
]);
const PI = /<\?(?:SmartMusic|Finale)\b[^>]*\?>/g;
const stripProcessingInstructions = (xml: string): string => xml.replace(PI, '');

async function load(name: string) {
  const bytes = readFileSync(`${DIR}/${name}`);
  if (!NEEDS_PI_STRIPPING.has(name)) return runImportPipeline(new File([bytes], name));
  const xml = await decompressMxl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return runImportPipeline(new File([stripProcessingInstructions(xml)], name.replace(/\.mxl$/, '.musicxml')));
}

async function imported(name: string) {
  const r = await load(name);
  if (!r.ok) throw new Error(`${name} failed: ${r.error.code}: ${r.error.message}`);
  const score = r.value;
  const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
  return { score, view, staves: groupStaves(score) };
}

interface Works {
  file: string;
  key: string;
  time: string;
  measures: number;
  /** Score parts after separating voices (the rows of the sol-fa view). */
  parts: number;
  /** Staff labels of the staff view, in order. */
  staffLabels: string[];
  /** Notice kinds that must be present. */
  notices: string[];
}

const WORKS: Works[] = [
  { file: 'private-hymn-A.mxl', key: 'B♭ major · Do = B♭', time: '4/4', measures: 12, parts: 4, staffLabels: ['', ''], notices: ['hiddenEmptyPart'] },
  { file: 'private-hymn-B.mxl', key: 'G major · Do = G', time: '4/4', measures: 12, parts: 4, staffLabels: ['', ''], notices: ['hiddenEmptyPart'] },
  { file: 'private-hymn-D.mxl', key: 'B♭ major · Do = B♭', time: '4/4', measures: 48, parts: 4, staffLabels: ['', ''], notices: ['hiddenEmptyPart'] },
  // The hidden placeholder states 4/4; the hymn is 3/4, which is what is imported.
  { file: 'private-hymn-F.mxl', key: 'G major · Do = G', time: '3/4', measures: 24, parts: 4, staffLabels: ['', ''], notices: ['hiddenEmptyPart'] },
  // An unmarked 480-tick pickup in 3/4 with 3/4 restated in measure 6.
  { file: 'private-hymn-C.mxl', key: 'G major · Do = G', time: '3/4', measures: 17, parts: 4, staffLabels: ['', ''], notices: ['inferredPickup'] },
  // One part name ("Music") for every voice of a staff: the label is drawn once, not "Mus./Mus./Mus./Mus.".
  { file: 'private-hymn-E.mxl', key: 'B♭ major · Do = B♭', time: '4/4', measures: 16, parts: 7, staffLabels: ['Mus.', 'Mus.'], notices: ['sharedStaff', 'unresolvedVoiceTime'] },
  { file: 'private-hymn-J.mxl', key: 'A♭ major · Do = A♭', time: '2/2', measures: 85, parts: 5, staffLabels: ['SOP.', 'TEN.'], notices: ['sharedStaff', 'unresolvedVoiceTime'] },
  // Measure 84 of P1 has a chord note without <voice>; it takes the voice of the note before it.
  { file: 'private-hymn-K.mxl', key: 'A♭ major · Do = A♭', time: '4/4', measures: 85, parts: 15, staffLabels: ['Sop.', 'Alto', 'Ten.', 'Bass', 'Pia.', 'Pia.'], notices: ['fermatas'] },
  { file: 'private-hymn-M.mxl', key: 'G major · Do = G', time: '4/4', measures: 20, parts: 4, staffLabels: ['S', 'A', 'T', 'Bar.'], notices: [] },
  { file: 'private-hymn-O.mxl', key: '1 sharp · mode not specified · Do = G', time: '3/4', measures: 24, parts: 4, staffLabels: ['S A', 'T B'], notices: ['repeats'] },
];

interface Fails {
  file: string;
  code: string;
  /** Pieces of the message: the real cause, where it is. */
  message: string[];
}

const FAILS: Fails[] = [
  // Two lyric lines on one note are both numbered "part1verse0" (the words "No" and "He"); D-043 item 5 refuses to merge them.
  { file: 'private-hymn-G.mxl', code: 'UNSUPPORTED_NOTATION', message: ['part P1 (SOPRANO), measure 1', 'two lyrics for verse 0'] },
  // Parts P2 and P3 have no fixed metre (<senza-misura/>), which is not supported (D: deferred).
  { file: 'private-hymn-H.mxl', code: 'TIME_SIG_INVALID', message: ['part P2 (S. A.)', 'measure 1', 'senza-misura', 'not supported'] },
  { file: 'private-hymn-I.mxl', code: 'MEASURE_DURATION_MISMATCH', message: ['part P1 (Soprano Contralto), measure 7 has 29 ticks but its time signature needs 32'] },
  { file: 'private-hymn-L.mxl', code: 'MEASURE_DURATION_MISMATCH', message: ['part P1 (Soprano & Alto), measure 23 has 36 ticks but its time signature needs 32'] },
  // The hidden placeholder P1 is left out; the real part P2 has a short bar (the file's own fault).
  { file: 'private-hymn-N.mxl', code: 'MEASURE_DURATION_MISMATCH', message: ['part P2, measure 12 has 1440 ticks but its time signature needs 1920'] },
  { file: 'private-hymn-P.xml', code: 'MEASURE_DURATION_MISMATCH', message: ['part P1, measure 1 has 240 ticks but its time signature needs 2160'] },
];

describe('real hymn files (16 uploaded originals, SOLFA_REAL_HYMNS_DIR)', () => {
  // Needs no files: checks the lists above.
  it('every fixture is covered once', () => {
    expect(WORKS.length + FAILS.length).toBe(16);
    expect(new Set([...WORKS, ...FAILS].map((w) => w.file)).size).toBe(16);
  });

  describe.each(WORKS)('imports: $file', (w) => {
    it.skipIf(missing(w.file))('has the expected header, parts, staves and notices', { timeout: 60000 }, async () => {
      const { view, score, staves } = await imported(w.file);
      expect(view.summary.key).toBe(w.key);
      expect(view.summary.timeSignature).toBe(w.time);
      expect(view.summary.measureCount).toBe(w.measures);
      expect(score.parts).toHaveLength(w.parts);
      expect(staves.map((s) => s.label)).toEqual(w.staffLabels);
      const kinds = view.notices.map((n) => n.kind);
      for (const k of w.notices) expect(kinds).toContain(k);
      // The score is playable: every kind of output builds from it.
      expect(buildTimeline(score).totalBeats).toBeGreaterThan(0);
    });
  });

  describe.each(FAILS)('fails with a named cause: $file', (f) => {
    it.skipIf(missing(f.file))(`${f.code}, naming the real cause`, { timeout: 60000 }, async () => {
      const r = await load(f.file);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe(f.code);
      for (const piece of f.message) expect(r.error.message).toContain(piece);
    });
  });

  describe('hidden empty part (D-087)', () => {
    it.each([
      'private-hymn-A.mxl',
      'private-hymn-B.mxl',
      'private-hymn-D.mxl',
      'private-hymn-F.mxl',
    ])('%s: the placeholder part is left out and a notice says so; the other parts stay', { timeout: 60000 }, async (file) => {
      if (missing(file)) return;
      const { score, view } = await imported(file);
      expect(score.hiddenEmptyParts).toEqual(['Part 1']);
      const notice = view.notices.find((n) => n.kind === 'hiddenEmptyPart');
      expect(notice?.level).toBe('info');
      expect(notice?.text).toContain('hidden in the file and has no notes');
      expect(notice?.text).toContain('Part 1');
      // Two staves of two voices each remain; no row for the placeholder.
      expect(view.measures[0]?.rows.map((r) => r.label)).toEqual(['2a', '2b', '3a', '3b']);
    });
  });

  describe('pickup with a restated time signature (D-045 amendment 5)', () => {
    it('Away in a Manger: measure 0 is the pickup and the notice says it was inferred, nothing added', { timeout: 60000 }, async () => {
      if (missing('private-hymn-C.mxl')) return;
      const { score, view } = await imported('private-hymn-C.mxl');
      expect(score.parts.every((p) => p.measures[0]?.inferredPickup === true)).toBe(true);
      const notice = view.notices.find((n) => n.kind === 'inferredPickup');
      expect(notice?.text).toContain('Measure 0 is shorter than a full measure');
      expect(notice?.text).toContain('Nothing was added or changed');
    });
  });

  describe('chord note without <voice>', () => {
    it('Good King Wenceslas (Shaw) imports: the chord note joins the voice of the note before it', { timeout: 60000 }, async () => {
      if (missing('private-hymn-K.mxl')) return;
      const r = await load('private-hymn-K.mxl');
      expect(r.ok).toBe(true);
    });
  });

  describe('processing instructions (test environment only)', () => {
    it.each([...NEEDS_PI_STRIPPING])('%s: stripping removes only SmartMusic and Finale instructions', async (name) => {
      if (missing(name)) return;
      const bytes = readFileSync(`${DIR}/${name}`);
      const xml = await decompressMxl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      const removed = xml.match(PI) ?? [];
      expect(removed.length).toBeGreaterThan(0);
      const stripped = stripProcessingInstructions(xml);
      expect(stripped.length).toBe(xml.length - removed.reduce((n, s) => n + s.length, 0));
      expect(stripped).not.toMatch(/<\?(?!xml[ ?])[A-Za-z]/);
    });
  });
});
