// @vitest-environment happy-dom
// Regression tests on 17 real hymn files uploaded by the owner: 16 originals (SOLFA_REAL_HYMNS_DIR) and the second
// "private test hymn P" file, a MuseScore 3.2.3 export (SOLFA_REAL_HYMNS_NEW_DIR), and corrected copies of both "P" files
// (SOLFA_REAL_HYMNS_CORRECTED_DIR). The files are NOT in the repo (their
// licensing is unclear); point the variables at directories holding byte-for-byte copies to run them.
// Without the variable, or for any file missing from the directory, the matching tests are skipped. The
// behaviours these files exercise are also covered by synthetic tests that always run (hiddenEmptyPart,
// unmarkedPickup*, pickupSections, lyricVerseIds, parseMusicXml, sharedStaffLabels tests). Each file has an expected outcome: it imports (with its key, time signature,
// part and staff counts, staff labels and notices) or it fails with a named code and a message that names the
// real cause. They cover: a hidden empty part (D-087), a pickup with a restated time signature (D-045
// amendment 5), verse 0 (D-051), a chord note without <voice>, staff labels (D-085), and bars read as written
// (D-090: private test hymn I, private test hymn L, another private test hymn, both "private test hymn P" files) and <senza-misura/> (private test hymn H).
import { describe, it, expect } from 'vitest';
import { buildTimeline } from '../../audio/timeline.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { groupStaves, layoutForPixels } from '../../staff/layoutScore.ts';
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
const NEW_DIR = (import.meta.env as Record<string, string | undefined>).SOLFA_REAL_HYMNS_NEW_DIR ?? '';
/** Corrected copies of two files (a stated 6/8 added at measure 10 and nothing else), kept in the owner's private repository. */
const CORRECTED_DIR = (import.meta.env as Record<string, string | undefined>).SOLFA_REAL_HYMNS_CORRECTED_DIR ?? '';
const CORRECTED_FILES = new Set(['private-hymn-P-corrected.xml', 'private-hymn-Q-corrected.mxl']);
/** The second "private test hymn P" file lives in its own directory. */
const NEW_FILES = new Set(['private-hymn-Q.mxl']);
const dirOf = (name: string): string => (CORRECTED_FILES.has(name) ? CORRECTED_DIR : NEW_FILES.has(name) ? NEW_DIR : DIR);
const missing = (name: string): boolean => dirOf(name) === '' || !existsSync(`${dirOf(name)}/${name}`);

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
  const bytes = readFileSync(`${dirOf(name)}/${name}`);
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
  /** D-090: the measure numbers where some part's bar was read as written (they do not add up to the time signature). Empty or absent for none. */
  irregular?: string[];
}

const WORKS: Works[] = [
  { file: 'private-hymn-A.mxl', key: 'B♭ major · Do = B♭', time: '4/4', measures: 12, parts: 4, staffLabels: ['S/A', 'T/B'], notices: ['hiddenEmptyPart'] },
  { file: 'private-hymn-B.mxl', key: 'G major · Do = G', time: '4/4', measures: 12, parts: 4, staffLabels: ['S/A', 'T/B'], notices: ['hiddenEmptyPart'] },
  { file: 'private-hymn-D.mxl', key: 'B♭ major · Do = B♭', time: '4/4', measures: 48, parts: 4, staffLabels: ['S/A', 'T/B'], notices: ['hiddenEmptyPart'] },
  // The hidden placeholder states 4/4; the hymn is 3/4, which is what is imported.
  { file: 'private-hymn-F.mxl', key: 'G major · Do = G', time: '3/4', measures: 24, parts: 4, staffLabels: ['S/A', 'T/B'], notices: ['hiddenEmptyPart'] },
  // An unmarked 480-tick pickup in 3/4 with 3/4 restated in measure 6.
  { file: 'private-hymn-C.mxl', key: 'G major · Do = G', time: '3/4', measures: 17, parts: 4, staffLabels: ['S/A', 'T/B'], notices: ['inferredPickup'] },
  // One part name ("Music") for every voice of a staff: the label is drawn once, not "Mus./Mus./Mus./Mus.".
  { file: 'private-hymn-E.mxl', key: 'B♭ major · Do = B♭', time: '4/4', measures: 16, parts: 7, staffLabels: ['Mus.', 'Mus.'], notices: ['sharedStaff', 'unresolvedVoiceTime'] },
  { file: 'private-hymn-J.mxl', key: 'A♭ major · Do = A♭', time: '2/2', measures: 85, parts: 5, staffLabels: ['SOP.', 'T/B'], notices: ['sharedStaff', 'unresolvedVoiceTime'] },
  // Measure 84 of P1 has a chord note without <voice>; it takes the voice of the note before it.
  { file: 'private-hymn-K.mxl', key: 'A♭ major · Do = A♭', time: '4/4', measures: 85, parts: 15, staffLabels: ['Sop.', 'Alto', 'Ten.', 'Bass', 'Pia.', 'Pia.'], notices: ['fermatas'] },
  { file: 'private-hymn-M.mxl', key: 'G major · Do = G', time: '4/4', measures: 20, parts: 4, staffLabels: ['S', 'A', 'T', 'Bar.'], notices: [] },
  { file: 'private-hymn-O.mxl', key: '1 sharp · mode not specified · Do = G', time: '3/4', measures: 24, parts: 4, staffLabels: ['S/A', 'T/B'], notices: ['repeats'] },
  // D-090: read as written. Parts P2 and P3 write <senza-misura/>; their bars take the beat grid of the 6/8 that P1 and P4 state, and no time signature is drawn for them.
  { file: 'private-hymn-H.mxl', key: 'B♭ major · Do = B♭', time: '6/8', measures: 56, parts: 10, staffLabels: ['Alt.', 'S/A', 'T/B', 'Key.', 'Key.'], notices: ['noFixedMetre', 'repeats'], irregular: [] },
  // D-090: measure 7 of the first staff has 29 of 32 ticks (the second staff has 32).
  { file: 'private-hymn-I.mxl', key: 'C major · Do = C', time: '4/4', measures: 20, parts: 7, staffLabels: ['Sop.', 'Ten.'], notices: ['irregularBars', 'inferredPickup'], irregular: ['7'] },
  // D-090: 64 bars of the 15-part brass and handbell arrangement are not 4/4; all are listed.
  { file: 'private-hymn-L.mxl', key: 'F major · Do = F', time: '4/4', measures: 671, parts: 27, staffLabels: ['Sop.', 'Ten.', 'Han.', 'Han.', 'You.', 'Org.', 'Org.', 'Org.', 'Tru.', 'Tru.', 'Tru.', 'Hor.', 'Tro.', 'Tuba', 'Tim.'], notices: ['irregularBars', 'repeats', 'keyChange'], irregular: ['23', '32', '48', '57', '84', '109', '159', '185', '189', '197', '220', '221', '223', '224', '246', '250', '258', '281', '282', '284', '285', '307', '311', '319', '342', '343', '345', '346', '368', '372', '380', '403', '404', '406', '407', '429', '433', '441', '464', '465', '467', '468', '477', '490', '494', '502', '525', '526', '528', '551', '555', '563', '586', '587', '589', '590', '612', '616', '624', '643', '647', '648', '650', '651'] },
  // D-103: every note carries four lyric lines, two of them both numbered "part<N>verse0"; all four are kept.
  { file: 'private-hymn-G.mxl', key: 'G major · Do = G', time: '2/2', measures: 26, parts: 5, staffLabels: ['S', 'ALTO', 'T', 'B'], notices: ['verses'], irregular: [] },
  // D-090: the hidden placeholder P1 is left out; measure 12 has 3 beats and measure 16 has 5 (one beat moved across two barlines).
  { file: 'private-hymn-N.mxl', key: 'G major · Do = G', time: '4/4', measures: 16, parts: 4, staffLabels: ['S/A', 'T/B'], notices: ['irregularBars', 'hiddenEmptyPart'], irregular: ['12', '16'] },
  // D-090: 9/8 is stated once in measure 1. Measure 1 is one eighth; measures 10 to 16 hold 6 eighths and measure 17 five; staff 2 measures 2, 6 and 8 hold 12 eighths (staff 1 holds 9).
  { file: 'private-hymn-P.xml', key: 'E♭ major · Do = E♭', time: '9/8', measures: 17, parts: 4, staffLabels: ['', ''], notices: ['irregularBars'], irregular: ['1', '2', '6', '8', '10', '11', '12', '13', '14', '15', '16', '17'] },
  // D-090: the MuseScore 3.2.3 export of the same hymn has the same bars; both staves hold 12 eighths in measures 2, 6 and 8.
  { file: 'private-hymn-Q.mxl', key: 'E♭ major · Do = E♭', time: '9/8', measures: 17, parts: 4, staffLabels: ['', ''], notices: ['irregularBars'], irregular: ['1', '2', '6', '8', '10', '11', '12', '13', '14', '15', '16', '17'] },
];

interface Fails {
  file: string;
  code: string;
  /** Pieces of the message: the real cause, where it is. */
  message: string[];
}

// No file is expected to fail at present: private test hymn G (two lyric lines both numbered verse 0) imports since D-103.
const FAILS: Fails[] = [];

describe('real hymn files (17 uploaded: 16 in SOLFA_REAL_HYMNS_DIR, 1 in SOLFA_REAL_HYMNS_NEW_DIR)', () => {
  // Needs no files: checks the lists above.
  it('every fixture is covered once', () => {
    expect(WORKS.length + FAILS.length).toBe(17);
    expect(new Set([...WORKS, ...FAILS].map((w) => w.file)).size).toBe(17);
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
      // D-090: exactly these measures were read as written, and the notice and the header agree.
      const irregular = w.irregular ?? [];
      expect(view.measures.filter((m) => m.length !== undefined).map((m) => m.number)).toEqual(irregular);
      expect(view.summary.irregularMeasureCount ?? 0).toBe(irregular.length);
      expect(view.notices.some((n) => n.kind === 'irregularBars')).toBe(irregular.length > 0);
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
      // D-085 amendment 2: the placeholder is not numbered (no "2a", "3a"); the closed score is S, A, T, B.
      expect(view.measures[0]?.rows.map((r) => r.label)).toEqual(['S', 'A', 'T', 'B']);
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

  describe('bars read as written (D-090)', () => {
    it('private test hymn P (old and new file): 9/8 stays as stated, no 6/8 is guessed, every bar keeps its written length', { timeout: 60000 }, async () => {
      for (const file of ['private-hymn-P.xml', 'private-hymn-Q.mxl']) {
        if (missing(file)) continue;
        const { score, view } = await imported(file);
        expect(view.summary.timeSignature).toBe('9/8');
        expect(view.summary.timeStated).toBe(true);
        // Only 9/8 is ever stated: no measure carries another time signature.
        const times = new Set(score.parts.flatMap((p) => p.measures.map((m) => `${m.timeSignature.beats}/${m.timeSignature.beatType}`)));
        expect([...times]).toEqual(['9/8']);
        // Measures 10 to 16 add up to 6 eighths each, in both parts.
        for (const p of score.parts) {
          for (const n of ['10', '11', '12', '13', '14', '15', '16']) {
            expect(p.measures.find((m) => m.number === n)?.irregular).toEqual({ writtenTicks: 6 * (p.measures[0]?.divisionsPerQuarter ?? 0) / 2, expectedTicks: 9 * (p.measures[0]?.divisionsPerQuarter ?? 0) / 2 });
          }
        }
        const text = view.notices.find((n) => n.kind === 'irregularBars')?.text ?? '';
        expect(text).toContain('read as written');
        expect(text).toContain('no time signature was guessed');
        expect(text).toContain('6 eighth notes instead of 9 eighth notes (9/8) in measures 10 to 16');
        // Playback: every measure has a start, in order, and the music is all there.
        const t = buildTimeline(score);
        expect(t.measureStartBeats).toHaveLength(17);
        expect(t.measureStartBeats.every((b, i) => i === 0 || b > (t.measureStartBeats[i - 1] ?? 0))).toBe(true);
      }
    });

    it('the two private test hymn P files differ only in measures 2, 6 and 8 of staff 1: 9 eighths in the old file, 12 in the new one', { timeout: 60000 }, async () => {
      if (missing('private-hymn-P.xml') || missing('private-hymn-Q.mxl')) return;
      const oldFile = await imported('private-hymn-P.xml');
      const newFile = await imported('private-hymn-Q.mxl');
      // Irregular measure numbers per row (staff 1 voices, then staff 2 voices).
      const rows = (s: typeof oldFile.score) => s.parts.map((p) => p.measures.filter((m) => m.irregular !== undefined).map((m) => m.number).join(' '));
      const common = '10 11 12 13 14 15 16 17';
      expect(rows(oldFile.score)).toEqual([`1 ${common}`, `1 ${common}`, `1 2 6 8 ${common}`, `1 2 6 8 ${common}`]);
      expect(rows(newFile.score)).toEqual([`1 2 6 8 ${common}`, `1 2 6 8 ${common}`, `1 2 6 8 ${common}`, `1 2 6 8 ${common}`]);
    });

    it('private test hymn I: the first staff writes 29 of 32 ticks in measure 7 and the second 32; the shorter part shows a marked gap, no rest is added', { timeout: 60000 }, async () => {
      if (missing('private-hymn-I.mxl')) return;
      const { score, view } = await imported('private-hymn-I.mxl');
      expect(score.parts.map((p) => p.measures[6]?.irregular?.writtenTicks)).toEqual([29, 29, 29, 29, undefined, undefined, undefined]);
      const m7 = view.measures[6];
      expect(m7?.length?.text).toBe('Parts differ in length here');
      // The first staff's rows end their written bar before the second staff's: a marked gap after the last written beat.
      expect(m7?.rows[0]?.cells.some((c) => c.gapAfter === true)).toBe(true);
      expect(view.notices.find((n) => n.kind === 'irregularBars')?.text).toContain('the shorter part shows a marked gap');
    });

    it('private test hymn N: the hidden placeholder is left out and measures 12 and 16 are 3 and 5 beats', { timeout: 60000 }, async () => {
      if (missing('private-hymn-N.mxl')) return;
      const { score, view } = await imported('private-hymn-N.mxl');
      expect(score.hiddenEmptyParts).toEqual(['Part 1']);
      expect(score.parts.map((p) => [p.measures[11]?.beatCells.length, p.measures[15]?.beatCells.length])).toEqual([[3, 5], [3, 5], [3, 5], [3, 5]]);
      expect(view.measures[11]?.length?.text).toBe('3 quarter notes, not 4');
      expect(view.measures[15]?.length?.text).toBe('5 quarter notes, not 4');
    });

    it('private test hymn L: playback follows all 671 measures, longer and shorter bars included', { timeout: 120000 }, async () => {
      if (missing('private-hymn-L.mxl')) return;
      const { score } = await imported('private-hymn-L.mxl');
      const t = buildTimeline(score);
      expect(t.measureStartBeats).toHaveLength(671);
      // Measure 23 is 4 1/2 quarter notes in the soprano and alto staff: the next measure starts that much later.
      expect((t.measureStartBeats[23] ?? 0) - (t.measureStartBeats[22] ?? 0)).toBeCloseTo(4.5, 9);
      // Measure 477 is 4 1/8 quarter notes in the second staff and the handbells.
      expect((t.measureStartBeats[477] ?? 0) - (t.measureStartBeats[476] ?? 0)).toBeCloseTo(4.125, 9);
      // Every part's notes lie inside the timeline.
      for (const part of t.parts) for (const n of part.notes) expect(n.startBeat + n.lengthBeats).toBeLessThanOrEqual(t.totalBeats + 1e-6);
    });

    it('private test hymn H: parts P2 and P3 have no fixed metre; no time signature is drawn for them and nothing is flagged irregular', { timeout: 60000 }, async () => {
      if (missing('private-hymn-H.mxl')) return;
      const { score, view } = await imported('private-hymn-H.mxl');
      const senza = score.parts.filter((p) => p.measures.every((m) => m.senzaMisura === true)).map((p) => p.split?.sourceId ?? p.id);
      expect([...new Set(senza)]).toEqual(['P2', 'P3']);
      expect(score.parts.every((p) => p.measures.every((m) => m.irregular === undefined))).toBe(true);
      expect(view.summary.timeSignature).toBe('6/8');
      const notice = view.notices.find((n) => n.kind === 'noFixedMetre');
      expect(notice?.text).toContain('S. A. (staff 2): measures 1 to 56');
      expect(notice?.text).toContain('no time signature is drawn');
      // Staff view: the first staff of S. A. and T. B. draws no time signature; the 6/8 parts do.
      const { layout } = layoutForPixels(score, 1000);
      const times = (layout.systems[0]?.measures[0]?.staves ?? []).map((st) => st.prefix.time !== null);
      expect(times).toEqual([true, false, false, true, true]);
    });
  });

  describe('independent spot-check against the XML (D-090 files)', () => {
    // Expected values below were read straight from the files' XML with a separate script (step, alter, octave, the
    // key's <fifths>, the clef) and worked out by hand rules, not taken from the app's output: moveable do is
    // (pitch - major tonic of the key) mod 12; the staff position is the diatonic number minus the diatonic number of the
    // clef's bottom line. Four measures of each part, starting at the part's first sounding measure (0-based index
    // `first`). Notes only: rests, forward time and hidden rests are left out, and the register marks (, ') are removed
    // from the syllables because the staff pitches below carry the octave. Chromatic notes show as letter names.
    interface Spot {
      file: string;
      part: string;
      first: number;
      /** Row part id to the notes of each of the four measures. */
      sol: Record<string, string[]>;
      /** Staff index to the notes (voice, pitch and position) of each of the four measures. */
      staff: Record<number, string[]>;
    }
    const SPOTS: Spot[] = [
      {
        file: 'private-hymn-H.mxl',
        part: 'P1',
        first: 4,
        sol: {
          'P1~1': ['Mi Mi Mi La Mi', 'Sol Fa', 'Fa Fa Fa Ti La', 'Sol Sol'],
        },
        staff: {
          0: ['v1:D4@-1 v1:D4@-1 v1:D4@-1 v1:G4@2 v1:D4@-1', 'v1:F4@1 v1:Eb4@0', 'v1:Eb4@0 v1:Eb4@0 v1:Eb4@0 v1:A4@3 v1:G4@2', 'v1:F4@1 v1:F4@1'],
        },
      },
      {
        file: 'private-hymn-H.mxl',
        part: 'P2',
        first: 20,
        sol: {
          'P2~1': ['Mi Re Do Do Re', 'Do Ti Ti', 'Ti La Sol La Ti', 'La Sol Sol'],
          'P2~2': ['Sol Fa Mi Mi Mi', 'Fa Fa Fa', 'Fa Fa Fa Fa Fa', 'Mi Mi Mi'],
        },
        staff: {
          1: ['v1:D5@6 v1:C5@5 v1:Bb4@4 v1:Bb4@4 v1:C5@5 v2:F4@1 v2:Eb4@0 v2:D4@-1 v2:D4@-1 v2:D4@-1', 'v1:Bb4@4 v1:A4@3 v1:A4@3 v2:Eb4@0 v2:Eb4@0 v2:Eb4@0', 'v1:A4@3 v1:G4@2 v1:F4@1 v1:G4@2 v1:A4@3 v2:Eb4@0 v2:Eb4@0 v2:Eb4@0 v2:Eb4@0 v2:Eb4@0', 'v1:G4@2 v1:F4@1 v1:F4@1 v2:D4@-1 v2:D4@-1 v2:D4@-1'],
        },
      },
      {
        file: 'private-hymn-H.mxl',
        part: 'P3',
        first: 20,
        sol: {
          'P3~1': ['Sol Sol Sol Sol Sol', 'Sol Sol Sol', 'Re Do Ti Do Re', 'Do Do Do'],
          'P3~2': ['Do Do Do Do Do', 'Re Re Re', 'Sol Sol Sol Sol Sol', 'Do Do Do'],
        },
        staff: {
          2: ['v1:F3@6 v1:F3@6 v1:F3@6 v1:F3@6 v1:F3@6 v2:Bb2@2 v2:Bb2@2 v2:Bb2@2 v2:Bb2@2 v2:Bb2@2', 'v1:F3@6 v1:F3@6 v1:F3@6 v2:C3@3 v2:C3@3 v2:C3@3', 'v1:C4@10 v1:Bb3@9 v1:A3@8 v1:Bb3@9 v1:C4@10 v2:F3@6 v2:F3@6 v2:F3@6 v2:F3@6 v2:F3@6', 'v1:Bb3@9 v1:Bb3@9 v1:Bb3@9 v2:Bb2@2 v2:Bb2@2 v2:Bb2@2'],
        },
      },
      {
        file: 'private-hymn-H.mxl',
        part: 'P4',
        first: 0,
        sol: {
          'P4~1': ['Mi Re Do Sol Do Do/Mi', 'Sol', 'Sol/Do Mi/La', 'Fa/Sol'],
          'P4~2': ['', 'Do Ti', '', ''],
          'P4~3': ['', 'Mi Sol/Fa', 'Mi Do', 'Ti'],
          'P4~4': ['', '', '', 'Re Sol'],
        },
        staff: {
          3: ['v1:D5@6 v1:C5@5 v1:Bb4@4 v1:F4@1 v1:Bb4@4 v1:Bb4@4+D5@6', 'v1:F5@8 v2:Bb4@4 v2:A4@3', 'v1:F4@1+Bb4@4 v1:D4@-1+G4@2', 'v1:Eb4@0+F4@1'],
          4: ['', 'v1:D4@11 v1:F3@6+Eb4@12', 'v1:D4@11 v1:Bb3@9', 'v1:A3@8 v2:C3@3 v2:F2@-1'],
        },
      },
      {
        file: 'private-hymn-I.mxl',
        part: 'P1',
        first: 0,
        sol: {
          'P1~1': ['Re', 'Re La La Sol', 'Fa Mi Re Do', 'Re Mi Fa Sol'],
          'P1~2': ['Re', 'Re Re Mi Mi', 'La Ti Do La Do', 'B♭ La La Do'],
        },
        staff: {
          0: ['v1:D4@-1 v2:D4@-1', 'v1:D4@-1 v1:A4@3 v1:A4@3 v1:G4@2 v2:D4@-1 v2:D4@-1 v2:E4@0 v2:E4@0', 'v1:F4@1 v1:E4@0 v1:D4@-1 v1:C4@-2 v2:A3@-4 v2:B3@-3 v2:C4@-2 v2:A3@-4 v2:C4@-2', 'v1:D4@-1 v1:E4@0 v1:F4@1 v1:G4@2 v2:Bb3@-3 v2:A3@-4 v2:A3@-4 v2:C4@-2'],
        },
      },
      {
        file: 'private-hymn-I.mxl',
        part: 'P2',
        first: 0,
        sol: {
          'P2~1': ['La', 'La Sol Fa Do Ti', 'La Sol Fa Mi', 'Re La Sol Fa Mi'],
          'P2~2': ['Re', 'Re Mi Fa La Mi', 'Fa Do Re La', 'B♭ Do Re Do'],
        },
        staff: {
          1: ['v1:A3@8 v2:D3@4', 'v1:A3@8 v1:G3@7 v1:F3@6 v1:C4@10 v1:B3@9 v2:D3@4 v2:E3@5 v2:F3@6 v2:A3@8 v2:E3@5', 'v1:A3@8 v1:G3@7 v1:F3@6 v1:E3@5 v2:F3@6 v2:C3@3 v2:D3@4 v2:A2@1', 'v1:D3@4 v1:A3@8 v1:G3@7 v1:F3@6 v1:E3@5 v2:Bb2@2 v2:C3@3 v2:D3@4 v2:C3@3'],
        },
      },
      {
        file: 'private-hymn-L.mxl',
        part: 'P1',
        first: 15,
        sol: {
          'P1~1': ['Sol Do', 'Do Ti Do Mi', 'Mi Re Sol Sol', 'Sol Fa Mi Re'],
          'P1~2': ['Sol Do', 'Do Ti Do Do', 'Do Ti Do Ti', 'La Ti Do Ti'],
        },
        staff: {
          0: ['v1:C4@-2 v1:F4@1 v2:C4@-2 v2:F4@1', 'v1:F4@1 v1:E4@0 v1:F4@1 v1:A4@3 v2:F4@1 v2:E4@0 v2:F4@1 v2:F4@1', 'v1:A4@3 v1:G4@2 v1:C5@5 v1:C5@5 v2:F4@1 v2:E4@0 v2:F4@1 v2:E4@0', 'v1:C5@5 v1:Bb4@4 v1:A4@3 v1:G4@2 v2:D4@-1 v2:E4@0 v2:F4@1 v2:E4@0'],
        },
      },
      {
        file: 'private-hymn-L.mxl',
        part: 'P2',
        first: 15,
        sol: {
          'P2~1': ['Sol Do', 'Do Ti Do Sol', 'Sol Sol Sol', 'La La Sol Sol'],
          'P2~2': ['Sol Do', 'Do Ti Do Sol', 'Sol Mi/Mi Mi/Mi', 'Fa/Fa Fa/Fa Sol Sol'],
          'P2~3': ['', 'Sol', 'Sol', 'Sol Sol'],
        },
        staff: {
          1: ['v1:C3@3 v1:F3@6 v2:C3@3 v2:F3@6', 'v1:F3@6 v1:E3@5 v1:F3@6 v1:C4@10 v2:F3@6 v2:E3@5 v2:F3@6 v2:C4@10 v3:C3@3', 'v1:C4@10 v1:C4@10 v1:C4@10 v2:C4@10 v2:A2@1+A3@8 v2:A2@1+A3@8 v3:C3@3', 'v1:D4@11 v1:D4@11 v1:C4@10 v1:C4@10 v2:Bb2@2+Bb3@9 v2:Bb2@2+Bb3@9 v2:C4@10 v2:C4@10 v3:C3@3 v3:C3@3'],
        },
      },
      {
        file: 'private-hymn-L.mxl',
        part: 'P3',
        first: 0,
        sol: {
          'P3': ['Sol Do', 'Do Sol', 'Do Sol', 'Do'],
        },
        staff: {
          2: ['v1:C4@-2 v1:F4@1', 'v1:F4@1 v1:C4@-2', 'v1:F4@1 v1:C4@-2', 'v1:F4@1'],
        },
      },
      {
        file: 'private-hymn-N.mxl',
        part: 'P2',
        first: 0,
        sol: {
          'P2~1': ['Mi Mi Fa Sol', 'Sol Fa Mi Re', 'Do Do Re Mi', 'Mi Re Re'],
          'P2~2': ['Sol Sol Sol Sol', 'Sol La Ti Do Sol', 'Sol Sol Ti Do', 'Do Ti Ti'],
        },
        staff: {
          0: ['v1:B4@4 v1:B4@4 v1:C5@5 v1:D5@6 v2:D4@-1 v2:D4@-1 v2:D4@-1 v2:D4@-1', 'v1:D5@6 v1:C5@5 v1:B4@4 v1:A4@3 v2:D4@-1 v2:E4@0 v2:F#4@1 v2:G4@2 v2:D4@-1', 'v1:G4@2 v1:G4@2 v1:A4@3 v1:B4@4 v2:D4@-1 v2:D4@-1 v2:F#4@1 v2:G4@2', 'v1:B4@4 v1:A4@3 v1:A4@3 v2:G4@2 v2:F#4@1 v2:F#4@1'],
        },
      },
      {
        file: 'private-hymn-N.mxl',
        part: 'P3',
        first: 0,
        sol: {
          'P3~1': ['Do Do Re Mi', 'Mi Re Do Ti', 'Do Mi Fa Sol', 'Sol Sol Sol'],
          'P3~2': ['Do Do Do Do', 'Sol Sol Sol Fa', 'Mi Mi Re Do', 'Sol Sol Sol'],
        },
        staff: {
          1: ['v1:G3@7 v1:G3@7 v1:A3@8 v1:B3@9 v2:G3@7 v2:G3@7 v2:G3@7 v2:G3@7', 'v1:B3@9 v1:A3@8 v1:G3@7 v1:F#3@6 v2:D3@4 v2:D3@4 v2:D3@4 v2:C3@3', 'v1:G3@7 v1:B3@9 v1:C4@10 v1:D4@11 v2:B2@2 v2:B2@2 v2:A2@1 v2:G2@0', 'v1:D4@11 v1:D4@11 v1:D4@11 v2:D3@4 v2:D3@4 v2:D3@4'],
        },
      },
      {
        file: 'private-hymn-P.xml',
        part: 'P1',
        first: 0,
        sol: {
          'P1~1': ['Mi/Sol', 'Sol Sol Sol/Mi Fa/Re Sol/Mi Do/Mi Ti/Sol La/Fa', 'Sol Sol Mi/Do Mi/Do Do/Mi', 'Ti Ti Ti/Sol La/Fa Sol/Mi Fa/Re Sol/Mi Fa/Re'],
          'P1~2': ['', 'Mi', 'Mi', 'Sol'],
        },
        staff: {
          0: ['v1:G3@-5+Bb3@-3', 'v1:Bb3@-3 v1:Bb3@-3 v1:Bb3@-3+G4@2 v1:Ab3@-4+F4@1 v1:Bb3@-3+G4@2 v1:Eb4@0+G4@2 v1:D4@-1+Bb4@4 v1:C4@-2+Ab4@3 v2:G4@2', 'v1:Bb3@-3 v1:Bb3@-3 v1:G3@-5+Eb4@0 v1:G3@-5+Eb4@0 v1:Eb4@0+G4@2 v2:G4@2', 'v1:D4@-1 v1:D4@-1 v1:D4@-1+Bb4@4 v1:C4@-2+Ab4@3 v1:Bb3@-3+G4@2 v1:Ab3@-4+F4@1 v1:Bb3@-3+G4@2 v1:Ab3@-4+F4@1 v2:Bb4@4'],
        },
      },
      {
        file: 'private-hymn-P.xml',
        part: 'P2',
        first: 0,
        sol: {
          'P2~1': ['Mi', 'Sol Sol Fa Sol Do Ti La', 'Sol Do/Mi Mi Do', 'Ti Ti La Sol Fa Sol Fa'],
          'P2~2': ['', 'Do Do Do/Do', 'Do Do/Do', 'Sol/Sol Sol/Sol'],
        },
        staff: {
          1: ['v1:G3@7', 'v1:Bb3@9 v1:Bb3@9 v1:Ab3@8 v1:Bb3@9 v1:Eb4@12 v1:D4@11 v1:C4@10 v2:Eb2@-2 v2:Eb3@5 v2:Eb2@-2+Eb3@5', 'v1:Bb3@9 v1:Eb3@5+G3@7 v1:G3@7 v1:Eb4@12 v2:Eb2@-2 v2:Eb2@-2+Eb3@5', 'v1:D4@11 v1:D4@11 v1:C4@10 v1:Bb3@9 v1:Ab3@8 v1:Bb3@9 v1:Ab3@8 v2:Bb1@-5+Bb2@2 v2:Bb1@-5+Bb2@2'],
        },
      },
      {
        file: 'private-hymn-Q.mxl',
        part: 'P1',
        first: 0,
        sol: {
          'P1~1': ['Mi/Sol', 'Sol/Mi Fa/Re Sol/Mi Do/Mi Ti/Sol La/Fa', 'Mi/Do Mi/Do Do/Mi', 'Ti/Sol La/Fa Sol/Mi Fa/Re Sol/Mi Fa/Re'],
          'P1~2': ['', 'Mi Sol Sol', 'Mi Sol Sol', 'Sol Ti Ti'],
        },
        staff: {
          0: ['v1:G3@-5+Bb3@-3', 'v1:Bb3@-3+G4@2 v1:Ab3@-4+F4@1 v1:Bb3@-3+G4@2 v1:Eb4@0+G4@2 v1:D4@-1+Bb4@4 v1:C4@-2+Ab4@3 v2:G4@2 v2:Bb3@-3 v2:Bb3@-3', 'v1:G3@-5+Eb4@0 v1:G3@-5+Eb4@0 v1:Eb4@0+G4@2 v2:G4@2 v2:Bb3@-3 v2:Bb3@-3', 'v1:D4@-1+Bb4@4 v1:C4@-2+Ab4@3 v1:Bb3@-3+G4@2 v1:Ab3@-4+F4@1 v1:Bb3@-3+G4@2 v1:Ab3@-4+F4@1 v2:Bb4@4 v2:D4@-1 v2:D4@-1'],
        },
      },
      {
        file: 'private-hymn-Q.mxl',
        part: 'P2',
        first: 0,
        sol: {
          'P2~1': ['Mi', 'Sol Sol Fa Sol Do Ti La', 'Sol Do/Mi Mi Do', 'Ti Ti La Sol Fa Sol Fa'],
          'P2~2': ['', 'Do Do Do/Do', 'Do Do/Do', 'Sol/Sol Sol/Sol'],
        },
        staff: {
          1: ['v1:G3@7', 'v1:Bb3@9 v1:Bb3@9 v1:Ab3@8 v1:Bb3@9 v1:Eb4@12 v1:D4@11 v1:C4@10 v2:Eb2@-2 v2:Eb3@5 v2:Eb2@-2+Eb3@5', 'v1:Bb3@9 v1:Eb3@5+G3@7 v1:G3@7 v1:Eb4@12 v2:Eb2@-2 v2:Eb2@-2+Eb3@5', 'v1:D4@11 v1:D4@11 v1:C4@10 v1:Bb3@9 v1:Ab3@8 v1:Bb3@9 v1:Ab3@8 v2:Bb1@-5+Bb2@2 v2:Bb1@-5+Bb2@2'],
        },
      },
    ];
    const acc = (alter: number): string => (alter < 0 ? 'b'.repeat(-alter) : '#'.repeat(alter));

    for (const spot of SPOTS) {
      it.skipIf(missing(spot.file))(`${spot.file} ${spot.part}: sol-fa and staff pitches match the XML`, { timeout: 120000 }, async () => {
        const { score, view } = await imported(spot.file);
        const { layout } = layoutForPixels(score, 1000);
        const layoutMeasures = layout.systems.flatMap((s) => s.measures);
        for (let k = 0; k < 4; k++) {
          const i = spot.first + k;
          for (const [rowId, expected] of Object.entries(spot.sol)) {
            const row = view.measures[i]?.rows.find((r) => r.partId === rowId);
            const got = (row?.cells ?? []).flatMap((c) => c.items.filter((it) => it.kind === 'note').map((it) => it.text.replace(/[,']/g, ''))).join(' ');
            expect({ measure: i, row: rowId, got }).toEqual({ measure: i, row: rowId, got: expected[k] });
          }
          for (const [staveIndex, expected] of Object.entries(spot.staff)) {
            const stave = layoutMeasures.find((m) => m.index === i)?.staves[Number(staveIndex)];
            const got = (stave?.events ?? [])
              .flatMap((e) => (e.kind === 'note' ? [`v${e.voice}:` + e.heads.map((h) => `${h.pitch.step}${acc(h.pitch.alter)}${h.pitch.octave}@${h.position}`).join('+')] : []))
              .join(' ');
            expect({ measure: i, stave: Number(staveIndex), got }).toEqual({ measure: i, stave: Number(staveIndex), got: expected[k] });
          }
        }
      });
    }
  });

  describe('chord note without <voice>', () => {
    it('Good King Wenceslas (Shaw) imports: the chord note joins the voice of the note before it', { timeout: 60000 }, async () => {
      if (missing('private-hymn-K.mxl')) return;
      const r = await load('private-hymn-K.mxl');
      expect(r.ok).toBe(true);
    });
  });

  describe('private test hymn P, corrected copies: 6/8 stated at measure 10 (D-045 amendment 6, D-090)', () => {
    const PAIRS = [
      ['private-hymn-P.xml', 'private-hymn-P-corrected.xml'],
      ['private-hymn-Q.mxl', 'private-hymn-Q-corrected.mxl'],
    ] as const;
    /** Every note as shown, per measure and part: syllable and its screen-reader text (which carries the lyric). Cell grouping is left out. */
    const shown = (view: Awaited<ReturnType<typeof imported>>['view']): string[][] =>
      view.measures.map((m) => m.rows.map((r) => r.cells.flatMap((c) => c.items.map((i) => `${i.compact}|${i.ariaLabel}`)).join(' ')));
    const allLyrics = (score: Awaited<ReturnType<typeof imported>>['score']): string =>
      JSON.stringify(score.parts.map((p) => p.measures.flatMap((m) => m.beatCells.flatMap((c) => c.events.map((e) => (e.kind === 'note' ? e.lyrics : null))))));

    it.each(PAIRS)('%s -> %s: 9/8 to measure 9, 6/8 from measure 10, pickup completed by the final bar, only measures 2, 6 and 8 irregular', { timeout: 60000 }, async (original, corrected) => {
      if (missing(original) || missing(corrected)) return;
      const { score, view } = await imported(corrected);
      for (const p of score.parts) {
        expect(p.measures.slice(0, 9).every((m) => m.timeSignature.beats === 9 && m.timeSignature.beatType === 8)).toBe(true);
        expect(p.measures.slice(9).map((m) => `${m.number}:${m.timeSignature.beats}/${m.timeSignature.beatType}`)).toEqual(['10:6/8', '11:6/8', '12:6/8', '13:6/8', '14:6/8', '15:6/8', '16:6/8', '17:6/8']);
        expect(p.measures[0]).toMatchObject({ inferredPickup: true, inferredPickupBasis: 'completes-meter-change' });
      }
      // Measures 2, 6 and 8 hold 12 eighths in a part: not a pure encoding error, so still read as written.
      expect(view.measures.filter((m) => m.length !== undefined).map((m) => m.number)).toEqual(['2', '6', '8']);
      expect(view.summary.timeSignature).toBe('9/8');
      const kinds = view.notices.map((n) => n.kind);
      expect(kinds).toContain('meterChange');
      expect(kinds).toContain('inferredPickup');
      expect(view.notices.find((n) => n.kind === 'meterChange')?.text).toContain('9/8 to 6/8 in measure 10');
    });

    it.each(PAIRS)('%s -> %s: the sol-fa of every note and the lyrics are unchanged by the stated 6/8', { timeout: 60000 }, async (original, corrected) => {
      if (missing(original) || missing(corrected)) return;
      const a = await imported(original);
      const b = await imported(corrected);
      expect(shown(b.view)).toEqual(shown(a.view));
      expect(allLyrics(b.score)).toBe(allLyrics(a.score));
      expect(shown(b.view).flat().join('').length).toBeGreaterThan(1000);
      // The "Refrain" direction sits at the start of measure 10 of part 1; it is not navigation.
      expect(b.view.notices.some((n) => n.kind === 'navigation')).toBe(a.view.notices.some((n) => n.kind === 'navigation'));
    });
  });

  describe('two lyric lines numbered the same (D-103)', () => {
    const notesOf = (score: { parts: { measures: { beatCells: { events: { kind: string }[] }[] }[] }[] }) =>
      score.parts.map((p) => p.measures.flatMap((m) => m.beatCells.flatMap((c) => c.events)));

    it('private test hymn G: every note keeps all its lines, "part<N>verse0" twice as verse 0 lines 0 and 1, in file order', { timeout: 60000 }, async () => {
      if (missing('private-hymn-G.mxl')) return;
      const { score, view } = await imported('private-hymn-G.mxl');
      const first = score.parts[0]?.measures[0]?.beatCells.flatMap((c) => c.events).find((e) => e.kind === 'note');
      expect(first?.kind === 'note' ? first.lyrics.map((l) => [l.verse, l.line ?? 0, l.text]) : []).toEqual([[0, 0, 'No'], [0, 1, 'He'], [1, 0, 'Joy'], [2, 0, 'Joy']]);
      for (const part of score.parts) {
        const lines = part.measures.flatMap((m) => m.beatCells.flatMap((c) => c.events)).flatMap((e) => (e.kind === 'note' ? e.lyrics : []));
        const count = (verse: number, line: number): number => lines.filter((l) => l.verse === verse && (l.line ?? 0) === line).length;
        expect(count(0, 1)).toBe(count(0, 0));
        expect(count(0, 0)).toBeGreaterThan(0);
      }
      const notice = view.notices.find((n) => n.kind === 'verses');
      expect(notice?.text).toContain('more than one lyric line the same number (verse 0)');
      expect(notice?.text).toContain('all of them were kept');
    });

    it('private test hymn G: the notes and durations are identical with and without the lyrics', { timeout: 60000 }, async () => {
      if (missing('private-hymn-G.mxl')) return;
      const bytes = readFileSync(`${DIR}/private-hymn-G.mxl`);
      const xml = await decompressMxl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      const bare = await runImportPipeline(new File([xml.replace(/<lyric(?=[\s>])[\s\S]*?<\/lyric>/g, '')], 'bare.musicxml'));
      expect(bare.ok ? 'ok' : bare.error.message).toBe('ok');
      if (!bare.ok) return;
      const { score } = await imported('private-hymn-G.mxl');
      const strip = (s: typeof score): string => JSON.stringify(notesOf(s).map((es) => es.map((e) => ({ ...e, lyrics: undefined }))));
      expect(strip(score)).toBe(strip(bare.value));
      expect(JSON.stringify(notesOf(score))).toContain('"lyrics":[{');
    });
  });

  describe('processing instructions (test environment only)', () => {
    it.each([...NEEDS_PI_STRIPPING])('%s: stripping removes only SmartMusic and Finale instructions', async (name) => {
      if (missing(name)) return;
      const bytes = readFileSync(`${dirOf(name)}/${name}`);
      const xml = await decompressMxl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      const removed = xml.match(PI) ?? [];
      expect(removed.length).toBeGreaterThan(0);
      const stripped = stripProcessingInstructions(xml);
      expect(stripped.length).toBe(xml.length - removed.reduce((n, s) => n + s.length, 0));
      expect(stripped).not.toMatch(/<\?(?!xml[ ?])[A-Za-z]/);
    });
  });
});
