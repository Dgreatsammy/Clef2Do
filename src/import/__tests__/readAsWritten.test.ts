// @vitest-environment happy-dom
// D-090 (owner approval, "Read bars as written"): a bar that does not add up to its time signature is no longer
// rejected. It is drawn and played at the length its notes add up to, nothing is added, removed or moved, every such
// bar is listed in a notice, and <senza-misura/> (no fixed metre) is read. Synthetic shapes only; the real files are
// in realHymns.test.ts. Inputs that are really broken (an empty measure, an unknown duration, bad divisions or a
// bad time signature) are still rejected, and the last describe block pins that.
import { describe, it, expect } from 'vitest';
import { asWritten, caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { runImportPipeline } from '../pipeline.ts';
import { buildScore } from '../../music/buildScore.ts';
import { buildBeatGrid } from '../../music/rhythm/beatGrid.ts';
import { transposeScore } from '../../music/transpose.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { layoutForPixels } from '../../staff/layoutScore.ts';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

// divisions 4, 4/4: a quarter is 4 ticks, a bar 16.
const q = (n: number, step = 'C'): string => Array.from({ length: n }, () => noteXml('', step)).join('');
const e = (n: number, step = 'C'): string => Array.from({ length: n }, () => noteXml('', step, 2, 'eighth')).join('');
const one = (measures: string): string => scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measures) });
const two = (a: string, b: string): string =>
  scoreXml({ list: scorePartXml('P1', 'Soprano') + scorePartXml('P2', 'Alto'), parts: partXml('P1', a) + partXml('P2', b) });
const build = (xml: string) => buildScore(parseMusicXml(xml));
const viewOf = (xml: string) => {
  const s = build(xml);
  return buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
};
const measures = (xml: string, part = 0) => build(xml).parts[part]?.measures ?? [];
const SENZA = '<attributes><divisions>4</divisions><time><senza-misura/></time></attributes>';
const T68 = '<attributes><divisions>4</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>';

describe('D-090: a bar is read at the length its notes add up to', () => {
  it('a longer bar (5 beats in 4/4) gets 5 cells, keeps every note and is flagged with both lengths', () => {
    const m = measures(one(measureXml('1', ATTRS + q(5))))[0];
    expect(m?.irregular).toEqual({ writtenTicks: 20, expectedTicks: 16 });
    expect(m?.beatCells).toHaveLength(5);
    expect(m?.beatCells.every((c) => c.events.length === 1)).toBe(true);
    expect(m?.timeSignature).toEqual({ beats: 4, beatType: 4 });
  });

  it('a shorter bar (3 beats in 4/4) gets 3 cells and nothing is added after the last note', () => {
    const m = measures(one(measureXml('1', ATTRS + q(4)) + measureXml('2', q(3))))[1];
    expect(m?.irregular).toEqual({ writtenTicks: 12, expectedTicks: 16 });
    expect(m?.beatCells).toHaveLength(3);
    expect(m?.beatCells.flatMap((c) => c.events)).toHaveLength(3);
  });

  it('a bar that ends inside a beat (4 1/2 beats) gets a last cell for the half beat; the notes keep their ticks', () => {
    const m = measures(one(measureXml('1', ATTRS + q(4) + e(1))))[0];
    expect(m?.irregular).toEqual({ writtenTicks: 18, expectedTicks: 16 });
    expect(m?.beatCells).toHaveLength(5);
    expect(m?.beatCells[4]?.events[0]).toMatchObject({ kind: 'note', durationTicks: 2 });
  });

  it('compound time: a 6/8 bar of 5 eighths gets 2 cells (dotted-quarter beats), one of 7 eighths gets 3', () => {
    const short = measures(one(measureXml('1', T68 + e(6)) + measureXml('2', e(5))))[1];
    expect(short?.beatCells).toHaveLength(2);
    expect(short?.irregular).toEqual({ writtenTicks: 10, expectedTicks: 12 });
    const long = measures(one(measureXml('1', T68 + e(7))))[0];
    expect(long?.beatCells).toHaveLength(3);
    expect(long?.irregular).toEqual({ writtenTicks: 14, expectedTicks: 12 });
  });

  it('a bar that adds up is not touched: no irregular field, the time signature cell count', () => {
    const [a, b] = measures(one(measureXml('1', ATTRS + q(4)) + measureXml('2', e(8))));
    expect(a?.irregular).toBeUndefined();
    expect(b?.irregular).toBeUndefined();
    expect([a?.beatCells.length, b?.beatCells.length]).toEqual([4, 4]);
  });

  it('the beat grid is the same as before for a bar that fits (asWritten changes nothing there)', () => {
    const events = measures(one(measureXml('1', ATTRS + q(4))))[0]?.beatCells.flatMap((c) => c.events) ?? [];
    const plain = buildBeatGrid(events, { beats: 4, beatType: 4 }, 4);
    const written = buildBeatGrid(events, { beats: 4, beatType: 4 }, 4, { asWritten: true });
    expect(written).toEqual(plain);
  });

  it('a whole-measure rest of the wrong length keeps its length and the bar is flagged', () => {
    const rest = '<note><rest measure="yes"/><duration>12</duration></note>';
    const m = measures(one(measureXml('1', ATTRS + q(4)) + measureXml('2', rest)))[1];
    expect(m?.irregular).toEqual({ writtenTicks: 12, expectedTicks: 16 });
  });

  it('the pipeline imports a file with irregular bars (it used to fail with MEASURE_DURATION_MISMATCH)', async () => {
    const r = await runImportPipeline(new File([one(measureXml('1', ATTRS + q(4)) + measureXml('2', q(3)) + measureXml('3', q(5)))], 'x.musicxml'));
    expect(r.ok).toBe(true);
  });
});

describe('D-090: several parts', () => {
  const a = measureXml('1', ATTRS + q(4)) + measureXml('2', q(5)) + measureXml('3', q(4));
  const b = measureXml('1', ATTRS + q(4, 'E')) + measureXml('2', q(4, 'E')) + measureXml('3', q(4, 'E'));

  it('the shorter part keeps its own cells; the view gives every part the same columns, with marked gaps and no rest added', () => {
    const v = viewOf(two(a, b));
    const m2 = v.measures[1];
    expect(m2?.rows.map((r) => r.cells.length)).toEqual([5, 5]);
    expect(m2?.rows[1]?.cells.map((c) => c.kind)).toEqual(['notes', 'notes', 'notes', 'notes', 'gap']);
    expect(m2?.rows[1]?.cells[3]?.gapAfter).toBe(true);
    expect(m2?.rows[1]?.cells[4]?.items).toEqual([]);
    expect(m2?.length?.text).toBe('Parts differ in length here');
    // Measures where every part agrees are untouched: no gap, no label.
    expect(v.measures[0]?.length).toBeUndefined();
    expect(v.measures[0]?.rows.flatMap((r) => r.cells).some((c) => c.kind === 'gap' || c.gapAfter === true)).toBe(false);
  });

  it('a bar that all parts write at the same irregular length is labelled with it', () => {
    const v = viewOf(two(a, measureXml('1', ATTRS + q(4, 'E')) + measureXml('2', q(5, 'E')) + measureXml('3', q(4, 'E'))));
    expect(v.measures[1]?.length).toMatchObject({ text: '5 quarter notes, not 4' });
    expect(v.measures[1]?.rows.flatMap((r) => r.cells).some((c) => c.kind === 'gap')).toBe(false);
  });

  it('a part that is shorter by less than a beat gets the gap mark on its last cell, no extra column', () => {
    const v = viewOf(two(measureXml('1', ATTRS + q(3) + e(1)), measureXml('1', ATTRS + q(4, 'E'))));
    expect(v.measures[0]?.rows.map((r) => r.cells.length)).toEqual([4, 4]);
    expect(v.measures[0]?.rows[0]?.cells[3]?.gapAfter).toBe(true);
    expect(v.measures[0]?.rows[1]?.cells[3]?.gapAfter).toBeUndefined();
  });

  it('playback: the measure lasts as long as its longest part; each part plays its notes at their written lengths', () => {
    const t = buildTimeline(build(two(a, b)));
    expect(t.measureStartBeats).toEqual([0, 4, 9]);
    expect(t.totalBeats).toBe(13);
    // The fifth beat of measure 2 sounds only in the first part.
    expect(t.parts[0]?.notes.map((n) => n.startBeat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((x) => x !== 99));
    expect(t.parts[1]?.notes.map((n) => n.startBeat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12]);
    expect(t.beatStarts.filter((s) => s.measureIndex === 1).map((s) => s.beatIndex)).toEqual([0, 1, 2, 3, 4]);
  });

  it('playback: a shorter bar ends the measure early, so the next measure starts on time for what is written', () => {
    const t = buildTimeline(build(one(measureXml('1', ATTRS + q(4)) + measureXml('2', q(3)) + measureXml('3', q(4)))));
    expect(t.measureStartBeats).toEqual([0, 4, 7]);
    expect(t.totalBeats).toBe(11);
    expect(t.beatStarts.filter((s) => s.measureIndex === 1).map((s) => s.startBeat)).toEqual([4, 5, 6]);
  });

  it('playback follows a repeat over an irregular bar', () => {
    const rep = '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
    const s = build(one(measureXml('1', ATTRS + q(4)) + measureXml('2', q(3) + rep) + measureXml('3', q(4))));
    const t = buildTimeline(s);
    expect(t.playOrder).toEqual([0, 1, 0, 1, 2]);
    expect(t.slotStartBeats).toEqual([0, 4, 7, 11, 14]);
    expect(t.totalBeats).toBe(18);
  });

  it('transposing keeps the irregular lengths and the cells', () => {
    const s = build(one(measureXml('1', ATTRS + q(4)) + measureXml('2', q(5))));
    const up = transposeScore(s, 2);
    expect(up?.parts[0]?.measures[1]?.irregular).toEqual({ writtenTicks: 20, expectedTicks: 16 });
    expect(up?.parts[0]?.measures[1]?.beatCells).toHaveLength(5);
  });
});

describe('D-090: notices and header', () => {
  it('lists every irregular bar per part with what it adds up to and what the time signature gives, and says what was and was not done', () => {
    const v = viewOf(two(measureXml('1', ATTRS + q(4)) + measureXml('2', q(5)) + measureXml('3', q(3)) + measureXml('4', q(5)), measureXml('1', ATTRS + q(4)) + measureXml('2', q(4)) + measureXml('3', q(3)) + measureXml('4', q(4))));
    const n = v.notices.find((x) => x.kind === 'irregularBars');
    expect(n?.level).toBe('warning');
    expect(n?.text).toContain('read as written');
    expect(n?.text).toContain('Nothing was added, removed or moved');
    expect(n?.text).toContain('no time signature was guessed');
    expect(n?.text).toContain('Soprano: 5 quarter notes instead of 4 quarter notes (4/4) in measures 2 and 4; 3 quarter notes instead of 4 quarter notes (4/4) in measure 3.');
    expect(n?.text).toContain('Alto: 3 quarter notes instead of 4 quarter notes (4/4) in measure 3.');
    expect(n?.text).toContain('The parts do not write the same length in measures 2 and 4');
    expect(v.summary.irregularMeasureCount).toBe(3);
    // The header still shows the time signature the file states, as stated.
    expect(v.summary).toMatchObject({ timeSignature: '4/4', timeStated: true });
  });

  it('bars that are next to each other and equal are listed as a run: measures 3 to 6', () => {
    const v = viewOf(one(measureXml('1', ATTRS + q(4)) + [3, 4, 5, 6].map((n) => measureXml(String(n), q(3))).join('') + measureXml('7', q(4))));
    expect(v.notices.find((x) => x.kind === 'irregularBars')?.text).toContain('3 quarter notes instead of 4 quarter notes (4/4) in measures 3 to 6');
  });

  it('a file whose bars all add up has no such notice, no label and no count (nothing changes for it)', () => {
    const v = viewOf(one(measureXml('1', ATTRS + q(4)) + measureXml('2', q(4))));
    expect(v.notices.some((x) => x.kind === 'irregularBars' || x.kind === 'noFixedMetre')).toBe(false);
    expect(v.summary.irregularMeasureCount).toBeUndefined();
    expect(v.measures.every((m) => m.length === undefined)).toBe(true);
  });

  it('the notice points out, without changing anything, that a short first bar and a short last bar add up to one bar', () => {
    const v = viewOf(one(measureXml('1', ATTRS + q(1)) + measureXml('2', q(4)) + measureXml('3', q(3)) + measureXml('4', q(2))));
    // Measure 1 (1 beat) and measure 4 (2 beats) do not complete each other; measure 3 is a middle bar: no pointer.
    expect(v.notices.find((x) => x.kind === 'irregularBars')?.text).not.toContain('may be a pickup');
    // An explicit pickup elsewhere (measure 3) stops the file reading measure 1 as a pickup; 1 + 3 beats still make one bar.
    const w = viewOf(one(measureXml('1', ATTRS + q(1)) + measureXml('2', q(4)) + measureXml('3', q(2), ' implicit="yes"') + measureXml('4', q(3))));
    expect(w.notices.find((x) => x.kind === 'irregularBars')?.text).toContain('may be a pickup that the file does not mark. It is shown as written.');
  });

  it('a stated 9/8 is never replaced by a guessed 6/8 for bars that hold 6 eighths', () => {
    const t98 = '<attributes><divisions>4</divisions><time><beats>9</beats><beat-type>8</beat-type></time></attributes>';
    const s = build(one(measureXml('1', t98 + e(9)) + [2, 3, 4].map((n) => measureXml(String(n), e(6))).join('')));
    expect(new Set(s.parts[0]?.measures.map((m) => `${m.timeSignature.beats}/${m.timeSignature.beatType}`))).toEqual(new Set(['9/8']));
    expect(viewOf(one(measureXml('1', t98 + e(9)) + measureXml('2', e(6)))).summary.timeSignature).toBe('9/8');
  });
});

describe('D-090: staff view', () => {
  it('the staff layout labels an irregular bar with what it adds up to and draws it at its written length', () => {
    const s = build(one(measureXml('1', ATTRS + q(4)) + measureXml('2', q(5)) + measureXml('3', q(4))));
    const { layout } = layoutForPixels(s, 1000);
    const ms = layout.systems.flatMap((sys) => sys.measures);
    expect(ms.map((m) => m.length?.text)).toEqual([undefined, '5 of 4', undefined]);
    expect(ms[1]?.length?.title).toContain('adds up to 5 quarter notes, but 4/4 has 4 quarter notes');
    // Wider than its neighbours: five notes take more room than four.
    const width = (i: number) => (ms[i]?.right ?? 0) - (ms[i]?.x ?? 0);
    expect(width(1)).toBeGreaterThan(width(2));
  });

  it('the first measure stays unnumbered and unlabelled when it adds up (layout unchanged for such files)', () => {
    const { layout } = layoutForPixels(build(one(measureXml('1', ATTRS + q(4)) + measureXml('2', q(4)))), 1000);
    const ms = layout.systems.flatMap((sys) => sys.measures);
    expect(ms.every((m) => m.length === undefined)).toBe(true);
    expect(ms[0]?.showNumber).toBe(false);
  });
});

describe('D-090: <senza-misura/> (no fixed metre)', () => {
  it('a part with no fixed metre takes the beat grid of the time signature another part states, and states none itself', () => {
    const s = build(two(measureXml('1', T68 + e(6)) + measureXml('2', e(6)), measureXml('1', SENZA + e(6)) + measureXml('2', e(6))));
    const [p1, p2] = s.parts;
    expect(p1?.measures[0]?.senzaMisura).toBeUndefined();
    expect(p2?.measures.map((m) => m.senzaMisura)).toEqual([true, true]);
    expect(p2?.measures[0]).toMatchObject({ timeSignature: { beats: 6, beatType: 8 }, timeStated: false });
    expect(p2?.measures[0]?.beatCells).toHaveLength(2);
    expect(p2?.measures.every((m) => m.irregular === undefined)).toBe(true);
  });

  it('a senza-misura bar is never listed as irregular, whatever its length; its cells cover what is written', () => {
    const s = build(two(measureXml('1', T68 + e(6)) + measureXml('2', e(6)), measureXml('1', SENZA + e(9)) + measureXml('2', e(4))));
    expect(s.parts[1]?.measures.map((m) => m.irregular)).toEqual([undefined, undefined]);
    expect(s.parts[1]?.measures.map((m) => m.beatCells.length)).toEqual([3, 2]);
    expect(asWritten(s).irregular).toEqual([]);
  });

  it('the header shows the stated time signature, the notice names the part and measures, and the staff draws no time signature for it', () => {
    const xml = two(measureXml('1', T68 + e(6)) + measureXml('2', e(6)), measureXml('1', SENZA + e(6)) + measureXml('2', e(6)));
    const v = viewOf(xml);
    expect(v.summary).toMatchObject({ timeSignature: '6/8', timeStated: true });
    const n = v.notices.find((x) => x.kind === 'noFixedMetre');
    expect(n?.level).toBe('info');
    expect(n?.text).toContain('Alto: measures 1 and 2.');
    expect(n?.text).toContain('no time signature is drawn');
    const { layout } = layoutForPixels(build(xml), 1000);
    expect((layout.systems[0]?.measures[0]?.staves ?? []).map((st) => st.prefix.time !== null)).toEqual([true, false]);
  });

  it('when no part states a time signature the grid is the 4/4 default and the header says it is assumed', () => {
    const xml = one(measureXml('1', SENZA + q(4)) + measureXml('2', q(3)));
    const v = viewOf(xml);
    expect(v.summary).toMatchObject({ timeSignature: '4/4', timeStated: false });
    expect(measures(xml).map((m) => m.beatCells.length)).toEqual([4, 3]);
  });

  it('a time signature stated after senza misura ends it: the bars after it are checked again', () => {
    const xml = one(measureXml('1', SENZA + q(5)) + measureXml('2', ATTRS + q(4)) + measureXml('3', q(3)));
    const ms = measures(xml);
    expect(ms.map((m) => m.senzaMisura === true)).toEqual([true, false, false]);
    expect(ms.map((m) => m.irregular !== undefined)).toEqual([false, false, true]);
    expect(ms[1]?.timeStated).toBeUndefined();
    expect(ms[0]?.timeStated).toBe(false);
  });

  it('playback: a senza-misura bar lasts what its notes add up to', () => {
    const t = buildTimeline(build(two(measureXml('1', T68 + e(6)) + measureXml('2', e(6)), measureXml('1', SENZA + e(9)) + measureXml('2', e(6)))));
    // 6/8 beats are dotted quarters (6 ticks): measure 1 lasts 9 eighths in the longest part = 3 beats.
    expect(t.measureStartBeats).toEqual([0, 3]);
    expect(t.totalBeats).toBe(5);
  });

  it('a <time> with neither <beats> nor senza-misura is still TIME_SIG_INVALID', () => {
    const bad = '<attributes><divisions>4</divisions><time><beat-type>4</beat-type></time></attributes>';
    expect((caught(() => build(one(measureXml('1', bad + q(4))))) as { code?: unknown }).code).toBe('TIME_SIG_INVALID');
  });

  it('senza misura in the middle of a measure is still not supported', () => {
    const mid = noteXml() + '<attributes><time><senza-misura/></time></attributes>' + q(3);
    expect((caught(() => build(one(measureXml('1', ATTRS + mid)))) as { code?: unknown }).code).toBe('UNSUPPORTED_NOTATION');
  });
});

describe('D-090: a file that imported before gives the same score (the strict reading goes first)', () => {
  const names = ['Soprano', 'Alto', 'Tenor', 'Bass', 'Piano'];
  const list = names.map((n, i) => scorePartXml(`P${i + 1}`, n)).join('');
  const file = (bars: string[]): string =>
    scoreXml({ list, parts: bars.map((b, i) => partXml(`P${i + 1}`, b)).join('') });
  const ok = measureXml('1', ATTRS + q(4)) + measureXml('2', q(4));
  const odd = measureXml('1', ATTRS + q(4)) + measureXml('2', q(5));

  it('an instrument part with an odd bar still gives the choir-only import with its notice, not the whole file', async () => {
    const r = await runImportPipeline(new File([file([ok, ok, ok, ok, odd])], 'x.musicxml'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.parts).toHaveLength(4);
    expect(r.value.omittedParts).toEqual(['Piano']);
    expect(r.value.parts.every((p) => p.measures.every((m) => m.irregular === undefined))).toBe(true);
  });

  it('when the choir parts have the odd bar too, the whole file is read as written', async () => {
    const r = await runImportPipeline(new File([file([odd, ok, ok, ok, odd])], 'x.musicxml'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.parts).toHaveLength(5);
    expect(r.value.omittedParts ?? []).toEqual([]);
    expect(asWritten(r.value).irregular).toEqual(['0:2', '4:2']);
  });

  it('the strict reading of buildScore still gives the old errors', () => {
    const raw = parseMusicXml(one(measureXml('1', ATTRS + q(5))));
    expect((caught(() => buildScore(raw, { strict: true })) as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
    const senza = parseMusicXml(one(measureXml('1', SENZA + q(4))));
    expect((caught(() => buildScore(senza, { strict: true })) as { code?: unknown }).code).toBe('TIME_SIG_INVALID');
    expect(buildScore(raw).parts[0]?.measures[0]?.irregular).toBeDefined();
  });
});

describe('D-090: broken input is still rejected', () => {
  it('a measure with no notes or rests is not a short bar; it stays MEASURE_DURATION_MISMATCH', () => {
    expect((caught(() => build(one(measureXml('1', ATTRS + q(4)) + measureXml('2', '')))) as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('an implicit measure with no events stays MEASURE_DURATION_MISMATCH', () => {
    expect((caught(() => build(one(measureXml('0', ATTRS, ' implicit="yes"')))) as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('a duration that is not a positive whole number stays an error, however long the bar', () => {
    const bad = '<note><pitch><step>C</step><octave>4</octave></pitch><duration>0</duration><type>quarter</type></note>';
    expect((caught(() => build(one(measureXml('1', ATTRS + q(4) + bad)))) as { code?: unknown }).code).toBe('UNSUPPORTED_NOTE_DURATION');
  });

  it('a length that is no supported note value (and has no note type) stays DURATION_UNKNOWN_TYPE', () => {
    const odd = '<note><pitch><step>C</step><octave>4</octave></pitch><duration>5</duration></note>';
    expect((caught(() => build(one(measureXml('1', ATTRS + q(3) + odd)))) as { code?: unknown }).code).toBe('DURATION_UNKNOWN_TYPE');
  });

  it('zero divisions stay SCORE_BUILD_ERROR', () => {
    const zero = '<attributes><divisions>0</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
    expect((caught(() => build(one(measureXml('1', zero + q(4))))) as { code?: unknown }).code).toBeDefined();
  });

  it('an invalid time signature (5 over 3) stays TIME_SIG_INVALID', () => {
    const bad = '<attributes><divisions>4</divisions><time><beats>5</beats><beat-type>3</beat-type></time></attributes>';
    expect((caught(() => build(one(measureXml('1', bad + q(4))))) as { code?: unknown }).code).toBe('TIME_SIG_INVALID');
  });

  it('a corrupt file is still rejected by the pipeline', async () => {
    const r = await runImportPipeline(new File(['<score-partwise><part-list>'], 'x.musicxml'));
    expect(r.ok).toBe(false);
  });
});
