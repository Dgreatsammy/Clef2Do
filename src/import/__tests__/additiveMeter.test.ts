// @vitest-environment happy-dom
// D5: additive (3+2/8, 3+3+2/8, 5+3+1/4) and composite (3/4 + 2/8) time signatures, end to end: the measure length,
// the beat groups (which cells the sol-fa and staff views draw), the display, and playback timing.
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { compactRowText } from '../../presentation/compactNotation.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { layoutScore } from '../../staff/layoutScore.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { beatWidths, cellStarter, classifyTimeSignature, formatTimeSignature, parseTimeSignature, unitsPerBeat } from '../../music/rhythm/timeSignature.ts';
import { buildBeatGrid } from '../../music/rhythm/beatGrid.ts';
import { measureXml, singlePart } from './musicXmlBuilders.ts';
import type { Score, ScoreEvent, TimeSignature } from '../../music/types.ts';

/** divisions 2: an eighth is 1 tick, a quarter 2, a dotted quarter 3. */
const note = (ticks: number, type: string, step = 'C', extra = ''): string =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${ticks}</duration><type>${type}</type>${extra}</note>`;
const E = (step = 'C'): string => note(1, 'eighth', step);
const Q = (step = 'C'): string => note(2, 'quarter', step);
const DQ = (step = 'C'): string => note(3, 'quarter', step, '<dot/>');
const time = (inner: string): string => `<attributes><divisions>2</divisions><time>${inner}</time></attributes>`;
const meter = (beats: string, type: string): string => time(`<beats>${beats}</beats><beat-type>${type}</beat-type>`);
const build = (xml: string, strict = false): Score => buildScore(parseMusicXml(xml), { strict });
const one = (attrs: string, body: string, more = ''): Score => build(singlePart(measureXml('1', attrs + body) + more));
const shape = (s: Score, m = 0): string[][] => (s.parts[0]?.measures[m]?.beatCells ?? []).map((c) => c.events.map((e: ScoreEvent) => `${e.kind}:${e.durationTicks}`));
const failure = (xml: string): { code: unknown; message: string } => {
  const e = caught(() => build(xml));
  return { code: (e as { code?: unknown }).code, message: e instanceof Error ? e.message : '' };
};

describe('the time signature model', () => {
  const ts32 = parseTimeSignature(5, 8, { groups: [3, 2], label: '3+2/8' });

  it('keeps the whole measure in beats and beatType, and the groups apart', () => {
    expect(ts32).toEqual({ beats: 5, beatType: 8, additive: { groups: [3, 2], label: '3+2/8' } });
    expect(formatTimeSignature(ts32)).toBe('3+2/8');
    expect(formatTimeSignature({ beats: 6, beatType: 8 })).toBe('6/8');
  });

  it('gives each group as a beat cell, and counts beats in single units unless every group is 3', () => {
    expect(beatWidths(ts32)).toEqual([3, 2]);
    expect(classifyTimeSignature(ts32)).toBe('simple');
    expect(unitsPerBeat(ts32)).toBe(1);
    const sixEight = parseTimeSignature(6, 8, { groups: [3, 3], label: '3+3/8' });
    expect(classifyTimeSignature(sixEight)).toBe('compound');
    expect(unitsPerBeat(sixEight)).toBe(3);
    const twos = parseTimeSignature(6, 8, { groups: [2, 2, 2], label: '2+2+2/8' });
    expect(beatWidths(twos)).toEqual([2, 2, 2]);
    expect(classifyTimeSignature(twos)).toBe('simple');
  });

  it('starts cell i after the groups before it, and repeats the pattern for a bar read as written', () => {
    const start = cellStarter(ts32);
    expect([0, 1, 2, 3, 4].map(start)).toEqual([0, 3, 5, 8, 10]);
  });

  it('is unchanged for ordinary meters', () => {
    expect(beatWidths({ beats: 4, beatType: 4 })).toEqual([1, 1, 1, 1]);
    expect(beatWidths({ beats: 6, beatType: 8 })).toEqual([3, 3]);
    expect(beatWidths({ beats: 5, beatType: 8 })).toEqual([1, 1, 1, 1, 1]);
  });

  it('rejects groups that do not add up, a bad beat type, or a measure that is too long, naming the meter', () => {
    const bad = (beats: number, type: number, groups: number[], label: string): string => {
      const e = caught(() => parseTimeSignature(beats, type, { groups, label }));
      return e instanceof Error ? e.message : '';
    };
    expect(bad(6, 8, [3, 2], '3+2/8')).toContain('3+2/8');
    expect(bad(5, 7, [3, 2], '3+2/7')).toContain('beat type (7)');
    expect(bad(80, 8, [40, 40], '40+40/8')).toContain('At most 64');
    expect(bad(3, 8, [3], '3/8')).toContain('beat groups');
  });
});

describe('beat grid for an additive meter', () => {
  const grid = (events: ScoreEvent[], ts: TimeSignature): string[][] => buildBeatGrid(events, ts, 2).cells.map((c) => c.events.map((e) => `${e.kind}:${e.durationTicks}`));
  const ev = (ticks: number, type: 'eighth' | 'quarter' = 'eighth'): ScoreEvent => ({ kind: 'rest', durationTicks: ticks, durationType: type, dotCount: 0 });
  const ts32 = parseTimeSignature(5, 8, { groups: [3, 2], label: '3+2/8' });

  it('3+2/8: two cells, the first three eighths long and the second two', () => {
    expect(grid([ev(1), ev(1), ev(1), ev(1), ev(1)], ts32)).toEqual([['rest:1', 'rest:1', 'rest:1'], ['rest:1', 'rest:1']]);
    expect(grid([ev(2, 'quarter'), ev(1), ev(2, 'quarter')], ts32)).toEqual([['rest:2', 'rest:1'], ['rest:2']]);
  });

  it('a note that runs across the group boundary holds the next cell', () => {
    const g = buildBeatGrid([ev(1), ev(2, 'quarter'), ev(2, 'quarter')], ts32, 2).cells;
    // eighth (0-1), quarter (1-3), quarter (3-5): every group has one origin
    expect(g.map((c) => c.events.length)).toEqual([2, 1]);
    const held = buildBeatGrid([ev(2, 'quarter'), ev(2, 'quarter'), ev(1)], ts32, 2).cells;
    // quarter (0-2), quarter (2-4) starts in cell 0 and runs into cell 1, eighth (4-5) starts in cell 1
    expect(held.map((c) => c.events.length)).toEqual([2, 1]);
    const long = buildBeatGrid([ev(1), ev(4, 'quarter')], ts32, 2).cells;
    expect(long.map((c) => [c.events.length, c.isContinuation])).toEqual([[2, false], [0, true]]);
  });

  it('3+3+2/8 has three cells; 5+3+1/4 has cells of five, three and one quarters', () => {
    const t332 = parseTimeSignature(8, 8, { groups: [3, 3, 2], label: '3+3+2/8' });
    expect(buildBeatGrid([], t332, 2).cells).toHaveLength(3);
    const t531 = parseTimeSignature(9, 4, { groups: [5, 3, 1], label: '5+3+1/4' });
    expect(beatWidths(t531)).toEqual([5, 3, 1]);
    expect(buildBeatGrid([], t531, 2).cells).toHaveLength(3);
  });

  it('a bar that is not the written length is read as written with the groups repeating, and reports the mismatch', () => {
    const r = buildBeatGrid([ev(1), ev(1), ev(1), ev(1), ev(1), ev(1)], ts32, 2, { asWritten: true });
    expect(r.warning).toMatchObject({ kind: 'duration_mismatch', actualTicks: 6 });
    expect(r.cells).toHaveLength(3);
    expect(r.cells.map((c) => c.events.length)).toEqual([3, 2, 1]);
    const short = buildBeatGrid([ev(1), ev(1), ev(1), ev(1)], ts32, 2, { asWritten: true });
    expect(short.cells).toHaveLength(2);
  });
});

describe('importing additive meters', () => {
  it('3+2/8: a full measure imports with two beat cells', () => {
    const s = one(meter('3+2', '8'), E() + E() + E() + E() + E());
    const m = s.parts[0]?.measures[0];
    expect(m?.timeSignature).toEqual({ beats: 5, beatType: 8, additive: { groups: [3, 2], label: '3+2/8' } });
    expect(m?.irregular).toBeUndefined();
    expect(shape(s)).toEqual([['note:1', 'note:1', 'note:1'], ['note:1', 'note:1']]);
  });

  it('2+3/8 groups differently from 3+2/8 with the same notes (a dotted quarter then a quarter)', () => {
    expect(shape(one(meter('3+2', '8'), DQ() + Q()))).toEqual([['note:3'], ['note:2']]);
    expect(shape(one(meter('2+3', '8'), Q() + DQ()))).toEqual([['note:2'], ['note:3']]);
    // The same dotted quarter + quarter under 2+3 starts its quarter in the middle of group 2.
    expect(shape(one(meter('2+3', '8'), DQ() + Q()))).toEqual([['note:3'], ['note:2']]);
  });

  it('3+3+2/8 and 5+3+1/4 import', () => {
    const a = one(meter('3+3+2', '8'), DQ() + DQ() + Q());
    expect(shape(a)).toEqual([['note:3'], ['note:3'], ['note:2']]);
    const b = build(singlePart(measureXml('1', meter('5+3+1', '4') + note(10, 'whole', 'C', '<dot/>') + note(6, 'half', 'D', '<dot/>') + note(2, 'quarter', 'E'))));
    expect(shape(b)).toEqual([['note:10'], ['note:6'], ['note:2']]);
  });

  it('the groups hold from measure to measure and a following ordinary meter returns to ordinary cells', () => {
    const m2 = measureXml('2', meter('3', '4') + Q() + Q() + Q());
    const s = one(meter('3+2', '8'), E() + E() + E() + E() + E(), m2);
    expect(shape(s, 0)).toHaveLength(2);
    expect(shape(s, 1)).toHaveLength(3);
    expect(s.parts[0]?.measures[1]?.timeSignature.additive).toBeUndefined();
  });

  it('a bar that does not add up is still reported: rejected in the strict reading, read as written otherwise', () => {
    const xml = singlePart(measureXml('1', meter('3+2', '8') + E() + E() + E() + E() + E() + E()));
    const strict = caught(() => build(xml, true)) as { code: string; message: string };
    expect(strict.code).toBe('MEASURE_DURATION_MISMATCH');
    expect(strict.message).toContain('has 6 ticks but its time signature needs 5');
    const m = build(xml).parts[0]?.measures[0];
    expect(m?.irregular).toEqual({ writtenTicks: 6, expectedTicks: 5 });
    expect(m?.beatCells).toHaveLength(3);
  });

  it('does not guess a missing time signature: with none, 4/4 is assumed and reported as not stated', () => {
    const s = build(singlePart(measureXml('1', '<attributes><divisions>2</divisions></attributes>' + Q() + Q() + Q() + Q())));
    expect(s.parts[0]?.measures[0]?.timeSignature).toEqual({ beats: 4, beatType: 4 });
    expect(s.parts[0]?.measures[0]?.timeStated).toBe(false);
  });
});

describe('composite meters (several beats / beat-type pairs)', () => {
  it('3/4 + 2/8 is eight eighths long: three quarter beats, then two eighth beats', () => {
    const s = one(time('<beats>3</beats><beat-type>4</beat-type><beats>2</beats><beat-type>8</beat-type>'), Q() + Q() + Q() + E() + E());
    const ts = s.parts[0]?.measures[0]?.timeSignature;
    expect(ts).toEqual({ beats: 8, beatType: 8, additive: { groups: [2, 2, 2, 1, 1], label: '3/4 + 2/8' } });
    expect(shape(s)).toEqual([['note:2'], ['note:2'], ['note:2'], ['note:1'], ['note:1']]);
    expect(s.parts[0]?.measures[0]?.irregular).toBeUndefined();
  });

  it('an additive pair inside a composite meter (W3C 11e: 3+2/8 + 3/4) and a compound pair (3/8 + 2/8 + 3/4)', () => {
    const a = one(time('<beats>3+2</beats><beat-type>8</beat-type><beats>3</beats><beat-type>4</beat-type>'), DQ() + Q() + Q() + Q() + Q());
    expect(a.parts[0]?.measures[0]?.timeSignature).toMatchObject({ beats: 11, beatType: 8, additive: { groups: [3, 2, 2, 2, 2] } });
    const b = one(time('<beats>3</beats><beat-type>8</beat-type><beats>2</beats><beat-type>8</beat-type><beats>3</beats><beat-type>4</beat-type>'), DQ() + Q() + Q() + Q() + Q());
    expect(b.parts[0]?.measures[0]?.timeSignature).toMatchObject({ beats: 11, additive: { groups: [3, 1, 1, 2, 2, 2] } });
  });

  it('pairs with one beat type are their sum: 3/4 + 2/4 is five quarters', () => {
    const s = one(time('<beats>3</beats><beat-type>4</beat-type><beats>2</beats><beat-type>4</beat-type>'), Q() + Q() + Q() + Q() + Q());
    expect(s.parts[0]?.measures[0]?.timeSignature).toMatchObject({ beats: 5, beatType: 4 });
  });

  it('an <interchangeable> alternative does not change the measure', () => {
    const s = one(time('<beats>3</beats><beat-type>4</beat-type><interchangeable><time-relation>parentheses</time-relation><beats>6</beats><beat-type>8</beat-type></interchangeable>'), Q() + Q() + Q());
    expect(s.parts[0]?.measures[0]?.timeSignature).toEqual({ beats: 3, beatType: 4 });
  });
});

describe('what stays unsupported, with the PR #30 wording and the reason', () => {
  const t = (inner: string): { code: unknown; message: string } => failure(singlePart(measureXml('1', time(inner) + Q())));
  it.each([
    ['<beats>3+x</beats><beat-type>8</beat-type>', 'Additive time signature 3+x/8 is not supported yet: every group must be a whole number of at least 1'],
    ['<beats>3+</beats><beat-type>8</beat-type>', 'Additive time signature 3+/8 is not supported yet: every group'],
    ['<beats>0+3</beats><beat-type>8</beat-type>', 'Additive time signature 0+3/8 is not supported yet'],
    ['<beats>3+2</beats><beat-type>7</beat-type>', 'Additive time signature 3+2/7 is not supported yet: the beat type must be 1, 2, 4, 8, 16 or 32'],
    ['<beats>3+2</beats>', 'Additive time signature 3+2/? is not supported yet: the beat type must be'],
    ['<beats>20+20</beats><beat-type>8</beat-type>', 'it adds up to 40 beats and at most 32 are supported'],
    ['<beats>3</beats><beat-type>4</beat-type><beats>2</beats><beat-type>7</beat-type>', 'Mixed time signature 3/4 + 2/7 is not supported yet: the beat type must be'],
    ['<beats>3</beats><beat-type>4</beat-type><beats>2</beats>', 'Mixed time signature 3/4 + 2/? is not supported yet: the beats and beat-type elements do not come in pairs'],
    ['<beats>3</beats><beat-type>4</beat-type><beats>x</beats><beat-type>8</beat-type>', 'Mixed time signature 3/4 + x/8 is not supported yet: every group'],
  ])('%s', (inner, text) => {
    const f = t(inner);
    expect(f.code).toBe('TIME_SIG_INVALID');
    expect(f.message).toContain(text);
    expect(f.message).toContain('part P1 (Soprano), measure 1');
    expect(f.message).not.toContain('null');
  });

  it('keeps the other time-signature messages', () => {
    expect(t('<beats>4</beats><beat-type>64</beat-type>').message).toContain('(64) is not supported');
    expect(t('<beats>33</beats><beat-type>4</beat-type>').message).toContain('(33) is not supported');
    const strictSenza = caught(() => build(singlePart(measureXml('1', time('<senza-misura/>') + Q())), true)) as { code: string };
    expect(strictSenza.code).toBe('TIME_SIG_INVALID');
  });
});

describe('an additive meter with a pickup, an implicit measure and a change of meter', () => {
  const view = (s: Score) => buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);

  it('a marked pickup of two eighths in 3+2/8 is one implicit measure; the full bars after it keep both groups', () => {
    const s = build(singlePart(measureXml('0', meter('3+2', '8') + E() + E(), ' implicit="yes"') + measureXml('1', E() + E() + E() + E() + E())));
    const pickup = s.parts[0]?.measures[0];
    expect(pickup?.isImplicit).toBe(true);
    expect(pickup?.irregular).toBeUndefined();
    expect(pickup?.timeSignature.additive).toEqual({ groups: [3, 2], label: '3+2/8' });
    expect(shape(s, 0).flat()).toEqual(['note:1', 'note:1']);
    expect(shape(s, 1)).toEqual([['note:1', 'note:1', 'note:1'], ['note:1', 'note:1']]);
    expect(buildTimeline(s).measureStartBeats).toEqual([0, 2]);
    expect(view(s).summary.timeSignature).toBe('3+2/8');
  });

  it('an implicit measure that is one group long does not fill the second group', () => {
    const s = build(singlePart(measureXml('0', meter('3+2', '8') + E() + E() + E(), ' implicit="yes"') + measureXml('1', E() + E() + E() + E() + E())));
    expect(s.parts[0]?.measures[0]?.isImplicit).toBe(true);
    expect(s.parts[0]?.measures[0]?.irregular).toBeUndefined();
    expect(buildTimeline(s).measureStartBeats).toEqual([0, 3]);
  });

  it('an unmarked pickup that the last bar completes is read as a pickup in an additive meter', () => {
    const s = build(singlePart(measureXml('1', meter('3+2', '8') + E() + E()) + measureXml('2', E() + E() + E() + E() + E()) + measureXml('3', E() + E() + E())));
    expect(s.parts[0]?.measures[0]?.inferredPickup).toBe(true);
    expect(s.parts[0]?.measures[0]?.irregular).toBeUndefined();
    expect(s.parts[0]?.measures.every((m) => m.timeSignature.additive?.label === '3+2/8')).toBe(true);
  });

  it('a change between two additive meters moves the groups at the change, and the next bars keep the new ones', () => {
    const s = build(
      singlePart(measureXml('1', meter('3+2', '8') + DQ() + Q()) + measureXml('2', DQ() + Q()) + measureXml('3', meter('2+3', '8') + Q() + DQ()) + measureXml('4', Q() + DQ())),
    );
    expect(s.parts[0]?.measures.map((m) => m.timeSignature.additive?.label)).toEqual(['3+2/8', '3+2/8', '2+3/8', '2+3/8']);
    expect([0, 1, 2, 3].map((m) => shape(s, m).map((c) => c.length))).toEqual([[1, 1], [1, 1], [1, 1], [1, 1]]);
    expect(shape(s, 2)).toEqual([['note:2'], ['note:3']]);
    expect(buildTimeline(s).measureStartBeats).toEqual([0, 5, 10, 15]);
    const layout = layoutScore(s, { width: 200 });
    const times = layout.systems.flatMap((sys) => sys.measures.map((m) => m.staves[0]?.prefix.time?.numerator));
    expect(times.filter((t) => t !== undefined)).toEqual(expect.arrayContaining(['3+2', '2+3']));
    expect(view(s).notices.some((n) => n.kind === 'meterChange')).toBe(true);
  });

  it('a change from an additive to a composite meter is drawn as written on each side', () => {
    const s = build(
      singlePart(measureXml('1', meter('3+2', '8') + E() + E() + E() + E() + E()) + measureXml('2', time('<beats>3</beats><beat-type>4</beat-type><beats>2</beats><beat-type>8</beat-type>') + Q() + Q() + Q() + E() + E())),
    );
    const shown = layoutScore(s, { width: 200 }).systems.flatMap((sys) => sys.measures.map((m) => m.staves[0]?.prefix.time));
    expect(shown.find((t) => t?.numerator === '3+2')).toBeDefined();
    expect(shown.find((t) => t?.pairs !== undefined)?.pairs?.map((p) => p.numerator)).toEqual(['3', '2']);
  });
});

describe('what the rest of the app does with an additive meter', () => {
  const two = (a: string, b: string): Score => build(singlePart(measureXml('1', meter('3+2', '8') + a) + measureXml('2', b)));
  const score = two(DQ('D') + Q('E'), E('F') + E('G') + E('A') + Q('B'));

  it('writes the meter as written in the summary and keeps one cell per group in the sol-fa view', () => {
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    expect(view.summary.timeSignature).toBe('3+2/8');
    expect(view.measures[0]?.rows[0]?.cells).toHaveLength(2);
    expect(view.measures[1]?.rows[0]?.cells).toHaveLength(2);
  });

  it('keeps the sol-fa punctuation: a dotted quarter is :. and a quarter :, an eighth .', () => {
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    const row = (m: number): string => compactRowText(view.measures[m]?.rows[0]?.cells ?? []);
    expect(row(0)).toMatch(/^\S+:\.\S+:$/);
    expect(row(1)).toMatch(/^\S+\.\S+\.\S+\.\S+:$/);
    // The held note across the group boundary is drawn once, in the cell where it starts, and the next cell is held.
    const held = build(singlePart(measureXml('1', meter('3+2', '8') + E() + note(4, 'half', 'D'))));
    const heldView = buildScoreView(held, solfaForScore(held), DEFAULT_CONVENTIONS);
    expect(heldView.measures[0]?.rows[0]?.cells.map((c) => c.kind)).toEqual(['notes', 'held']);
  });

  it('plays the measure at its real length: five eighths, the second group starting after three', () => {
    const tl = buildTimeline(score);
    // Beats are displayed beats: an eighth in 3+2/8 (single units), so a measure is 5 beats.
    expect(tl.measureStartBeats).toEqual([0, 5]);
    expect(tl.totalBeats).toBe(10);
    expect(tl.parts[0]?.notes.map((n) => [n.startBeat, n.lengthBeats])).toEqual([[0, 3], [3, 2], [5, 1], [6, 1], [7, 1], [8, 2]]);
    const m0 = tl.beatStarts.filter((b) => b.measureIndex === 0);
    expect(m0.map((b) => [b.beatIndex, b.startBeat])).toEqual([[0, 0], [1, 3]]);
    expect(tl.beatStarts.filter((b) => b.measureIndex === 1).map((b) => b.startBeat)).toEqual([5, 8]);
  });

  it('3+3/8 plays like 6/8, two dotted-quarter beats', () => {
    const s = build(singlePart(measureXml('1', meter('3+3', '8') + DQ() + DQ())));
    const tl = buildTimeline(s);
    expect(tl.totalBeats).toBe(2);
    expect(tl.parts[0]?.notes.map((n) => [n.startBeat, n.lengthBeats])).toEqual([[0, 1], [1, 1]]);
    const plain = buildTimeline(build(singlePart(measureXml('1', meter('6', '8') + DQ() + DQ()))));
    expect(tl.parts[0]?.notes).toEqual(plain.parts[0]?.notes);
  });

  it('a composite measure plays its real length: 3/4 + 2/8 is eight eighth-beats', () => {
    const s = build(singlePart(measureXml('1', time('<beats>3</beats><beat-type>4</beat-type><beats>2</beats><beat-type>8</beat-type>') + Q() + Q() + Q() + E() + E())));
    const tl = buildTimeline(s);
    expect(tl.totalBeats).toBe(8);
    expect(tl.beatStarts.map((b) => b.startBeat)).toEqual([0, 2, 4, 6, 7]);
  });

  it('lays out the staff view with "3+2" over 8, and beams the eighths by group', () => {
    const layout = layoutScore(two(E() + E() + E() + E() + E(), E() + E() + E() + E() + E()), { width: 120 });
    const first = layout.systems[0]?.measures[0];
    expect(first?.staves[0]?.prefix.time).toMatchObject({ beats: 5, beatType: 8, numerator: '3+2' });
    expect(first?.staves[0]?.beams.length).toBe(2);
  });

  it('shows a composite meter as its pairs, not as its whole length', () => {
    const s = build(singlePart(measureXml('1', time('<beats>3</beats><beat-type>4</beat-type><beats>2</beats><beat-type>8</beat-type>') + Q() + Q() + Q() + E() + E())));
    const layout = layoutScore(s, { width: 120 });
    const t = layout.systems[0]?.measures[0]?.staves[0]?.prefix.time;
    expect(t?.pairs?.map((p) => [p.numerator, p.beatType])).toEqual([['3', 4], ['2', 8]]);
    expect(t?.numerator).toBeUndefined();
  });
});

describe('hand-written fixture file additive-3-2-8.musicxml', () => {
  it('imports strictly, with the meter as written, the groups as cells, and the right length for every measure', () => {
    const xml = readFileSync(`${(import.meta as ImportMeta & { dirname: string }).dirname}/fixtures/additive-3-2-8.musicxml`, 'utf8');
    const s = build(xml, true);
    const ms = s.parts[0]?.measures ?? [];
    expect(ms.map((m) => formatTimeSignature(m.timeSignature))).toEqual(['3+2/8', '3+3+2/8', '3/4 + 2/8']);
    expect(ms.map((m) => m.beatCells.length)).toEqual([2, 3, 5]);
    expect(ms.every((m) => m.irregular === undefined)).toBe(true);
    expect(shape(s, 0)).toEqual([['note:3'], ['note:2']]);
    expect(shape(s, 1)).toEqual([['note:1', 'note:1', 'note:1'], ['note:3'], ['note:2']]);
    expect(shape(s, 2)).toEqual([['note:2'], ['note:2'], ['note:2'], ['note:1'], ['note:1']]);
    const tl = buildTimeline(s);
    expect(tl.measureStartBeats).toEqual([0, 5, 13]);
    expect(tl.totalBeats).toBe(21);
  });
});
