// @vitest-environment happy-dom
// Regression tests for D-069: a whole-measure rest written <rest measure="yes"/> with no <type> takes its length
// from its measure, in any metre (9/8, 5/4 and 7/8 included). Before, a bar that is not one note value
// (2160 ticks in 9/8) was rejected with DURATION_UNKNOWN_TYPE. Every negative test shows a malformed rest still rejected.
import { describe, it, expect } from 'vitest';
import { asWritten, caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { compactRowText, countUnsupportedDurations } from '../../presentation/compactNotation.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const attrs = (beats: number, beatType: number): string =>
  `<attributes><divisions>480</divisions><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time></attributes>`;
const measureRest = (duration: number, extra = ''): string => `<note><rest measure="yes"/><duration>${duration}</duration>${extra}</note>`;
const plainRest = (duration: number): string => `<note><rest/><duration>${duration}</duration></note>`;
const typedRests = (n: number, duration: number, type: string, dots = 0): string =>
  Array.from({ length: n }, () => `<note><rest/><duration>${duration}</duration><type>${type}</type>${'<dot/>'.repeat(dots)}</note>`).join('');
const notes = (n: number, duration: number, type: string, dots = 0): string =>
  Array.from({ length: n }, () => noteXml(dots > 0 ? '<dot/>'.repeat(dots) : '', 'C', duration, type)).join('');

const one = (measures: string): string => scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measures) });
const build = (xml: string) => buildScore(parseMusicXml(xml));
const caughtError = (xml: string): { code?: unknown; message?: unknown } => caught(() => build(xml)) as { code?: unknown; message?: unknown };
const viewOf = (xml: string) => {
  const s = build(xml);
  return buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
};

// metre, bar in ticks (divisions 480), a note value that fills the bar after the rest, and the same bar as typed rests.
// `flagged`: the bar is not one note value, so the rest is read by D-069 and carries wholeMeasure. The bar of 7/8 (3 1/2
// crotchets) is a double-dotted minim, which the existing inference already read, so that rest was never rejected.
const METRES = [
  { name: '9/8', beats: 9, beatType: 8, bar: 2160, flagged: true, fill: notes(3, 720, 'quarter', 1), typed: typedRests(3, 720, 'quarter', 1) },
  { name: '5/4', beats: 5, beatType: 4, bar: 2400, flagged: true, fill: notes(5, 480, 'quarter'), typed: typedRests(5, 480, 'quarter') },
  { name: '7/8', beats: 7, beatType: 8, bar: 1680, flagged: false, fill: notes(7, 240, 'eighth'), typed: typedRests(7, 240, 'eighth') },
];

describe('<rest measure="yes"/> with no type, bar that is not one note value', () => {
  for (const m of METRES) {
    describe(m.name, () => {
      const xml = one(measureXml('1', attrs(m.beats, m.beatType) + measureRest(m.bar)) + measureXml('2', m.fill));
      const typedXml = one(measureXml('1', attrs(m.beats, m.beatType) + m.typed) + measureXml('2', m.fill));

      it('is accepted as one rest lasting the whole bar', () => {
        const measure = build(xml).parts[0]?.measures[0];
        const events = measure?.beatCells.flatMap((c) => c.events) ?? [];
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ kind: 'rest', durationTicks: m.bar });
        expect(events[0]?.kind === 'rest' && events[0].wholeMeasure === true).toBe(m.flagged);
        expect(measure?.isImplicit).toBe(false);
        expect(measure?.beatCells[0]?.isRest).toBe(true);
        // No cell other than the first holds an event of its own.
        expect(measure?.beatCells.slice(1).every((c) => c.events.length === 0)).toBe(true);
      });

      it('plays silence for the full bar: the next measure starts where it does after typed rests', () => {
        const t = buildTimeline(build(xml));
        const typed = buildTimeline(build(typedXml));
        expect(t.measureStartBeats[1]).toBeGreaterThan(0);
        expect(t.measureStartBeats[1]).toBeCloseTo(typed.measureStartBeats[1] ?? -1, 9);
        expect(t.totalBeats).toBeCloseTo(typed.totalBeats, 9);
        expect(t.parts[0]?.notes[0]?.startBeat).toBeCloseTo(t.measureStartBeats[1] ?? -1, 9);
        expect(t.parts[0]?.notes.length).toBe(typed.parts[0]?.notes.length);
      });

      it('shows in the sol-fa view without errors', () => {
        const v = viewOf(xml);
        const row = v.measures[0]?.rows[0];
        expect(row?.cells[0]?.kind).toBe('rest');
        expect(compactRowText(row?.cells ?? [])).toContain('_');
        // The bar is not one of the six approved compact durations, so the existing bracket fallback is used.
        expect(countUnsupportedDurations(v)).toBe(1);
        expect(compactRowText(row?.cells ?? [])).toBe(m.name === '5/4' ? '_(5)' : m.name === '9/8' ? '_(9/2)' : '_(7/2)');
      });
    });
  }

  it('the compact view shows the 9/8 bar as the bracket fallback "_(9/2)"', () => {
    const v = viewOf(one(measureXml('1', attrs(9, 8) + measureRest(2160)) + measureXml('2', notes(3, 720, 'quarter', 1))));
    expect(compactRowText(v.measures[0]?.rows[0]?.cells ?? [])).toBe('_(9/2)');
  });
});

describe('<rest measure="yes"/> in a metre whose bar is one note value keeps working', () => {
  it('4/4 (1920 ticks) and 6/8 (1440 ticks) are accepted as before, without the new flag', () => {
    for (const [beats, beatType, bar, fill] of [
      [4, 4, 1920, notes(4, 480, 'quarter')],
      [6, 8, 1440, notes(2, 720, 'quarter', 1)],
    ] as const) {
      const measure = build(one(measureXml('1', attrs(beats, beatType) + measureRest(bar)) + measureXml('2', fill))).parts[0]?.measures[0];
      const e = measure?.beatCells.flatMap((c) => c.events)[0];
      expect(e).toMatchObject({ kind: 'rest', durationTicks: bar });
      expect(e).not.toHaveProperty('wholeMeasure');
    }
  });
});

describe('<rest measure="yes"/> on a shared staff and in a pickup', () => {
  it('D-043 item 4: one whole-measure rest in 9/8 stands for the voice that writes nothing', () => {
    const dotted = (voice: string, step: string): string =>
      Array.from({ length: 3 }, () => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>720</duration><voice>${voice}</voice><type>quarter</type><dot/></note>`).join('');
    const restV1 = `<note><rest measure="yes"/><duration>2160</duration><voice>1</voice></note>`;
    const xml = one(
      measureXml('1', attrs(9, 8) + dotted('1', 'C') + '<backup><duration>2160</duration></backup>' + dotted('2', 'E')) + measureXml('2', restV1),
    );
    const s = build(xml);
    expect(s.parts).toHaveLength(2);
    for (const p of s.parts) {
      const events = p.measures[1]?.beatCells.flatMap((c) => c.events) ?? [];
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ kind: 'rest', durationTicks: 2160, wholeMeasure: true });
    }
    expect(s.parts.some((p) => p.split?.restFromOtherVoice.includes('2'))).toBe(true);
  });

  it('a measure marked implicit takes its length from its written length (5 eighths of 9/8)', () => {
    const xml = one(measureXml('0', attrs(9, 8) + measureRest(1200), ' implicit="yes"') + measureXml('1', notes(3, 720, 'quarter', 1)));
    const m = build(xml).parts[0]?.measures[0];
    expect(m?.isImplicit).toBe(true);
    expect(m?.beatCells.flatMap((c) => c.events)[0]).toMatchObject({ kind: 'rest', durationTicks: 1200, wholeMeasure: true });
    expect(viewOf(xml).measures).toHaveLength(2);
  });

  it('an unmarked pickup read by D-045 amendment 3 may hold a whole-measure rest of its written length', () => {
    const full = notes(3, 720, 'quarter', 1);
    const xml = one(measureXml('1', attrs(9, 8) + measureRest(1200)) + measureXml('2', full) + measureXml('3', full));
    const m = build(xml).parts[0]?.measures[0];
    expect(m?.inferredPickup).toBe(true);
    expect(m?.beatCells.flatMap((c) => c.events)[0]).toMatchObject({ kind: 'rest', durationTicks: 1200, wholeMeasure: true });
  });
});

describe('malformed rests are read as written (D-090; they were rejected)', () => {
  const fill = notes(3, 720, 'quarter', 1);
  const restsOf = (xml: string, measure: number) =>
    (build(xml).parts[0]?.measures[measure]?.beatCells ?? []).flatMap((c) => c.events).filter((e) => e.kind === 'rest');

  it('a measure rest longer than the measure (2400 ticks in 9/8) makes a longer bar, which keeps its written length', () => {
    const xml = one(measureXml('1', attrs(9, 8) + measureRest(2400)) + measureXml('2', fill));
    const s = build(xml);
    expect(asWritten(s)).toEqual({ irregular: ['0:1'], inferredPickup: false });
    expect(s.parts[0]?.measures[0]?.irregular).toEqual({ writtenTicks: 2400, expectedTicks: 2160 });
    expect(restsOf(xml, 0)[0]).toMatchObject({ durationTicks: 2400, wholeMeasure: true });
  });

  it('a measure rest shorter than the measure (1200 ticks in 9/8, not one note value) makes a shorter bar', () => {
    // In the middle of the score. (As measure 1 before a full final bar it is a pickup under D-045 amendment 3.)
    const xml = one(measureXml('1', attrs(9, 8) + fill) + measureXml('2', measureRest(1200)) + measureXml('3', fill));
    const s = build(xml);
    expect(asWritten(s)).toEqual({ irregular: ['0:2'], inferredPickup: false });
    expect(s.parts[0]?.measures[1]?.irregular).toEqual({ writtenTicks: 1200, expectedTicks: 2160 });
  });

  it('a measure rest that, with the notes after it, adds up to the bar is a normal bar: nothing is rejected, nothing is added', () => {
    // 1200 + 4 x 240 = 2160. The rest keeps its written 1200 ticks.
    const xml = one(measureXml('1', attrs(9, 8) + fill) + measureXml('2', measureRest(1200) + notes(4, 240, 'eighth')) + measureXml('3', fill));
    expect(asWritten(build(xml))).toEqual({ irregular: [], inferredPickup: false });
    expect(restsOf(xml, 1)[0]).toMatchObject({ durationTicks: 1200 });
  });

  it('a measure rest inside a pickup measure keeps its written length (the pickup is 1440 ticks)', () => {
    const xml = one(measureXml('0', attrs(9, 8) + measureRest(1200) + notes(1, 240, 'eighth'), ' implicit="yes"') + measureXml('1', fill));
    const s = build(xml);
    expect(s.parts[0]?.measures[0]?.isImplicit).toBe(true);
    expect(asWritten(s).irregular).toEqual([]);
    expect(restsOf(xml, 0)[0]).toMatchObject({ durationTicks: 1200 });
  });

  it('a typeless rest without measure="yes" of 2160 ticks in 9/8 (unchanged)', () => {
    const e = caughtError(one(measureXml('1', attrs(9, 8) + plainRest(2160)) + measureXml('2', fill)));
    expect(e.code).toBe('DURATION_UNKNOWN_TYPE');
    expect(String(e.message)).toBe('The rest length (2160 ticks) in part P1 (Soprano), measure 1 has no note type and does not match a supported value.');
  });

  it('measure="no" is not a measure rest', () => {
    const xml = one(measureXml('1', attrs(9, 8) + '<note><rest measure="no"/><duration>2160</duration></note>') + measureXml('2', fill));
    expect(caughtError(xml).code).toBe('DURATION_UNKNOWN_TYPE');
  });

  it('a rest with a recognised type (a dotted quarter, 720 ticks) in a 9/8 bar is a short bar, measure="yes" or not', () => {
    const typed = one(measureXml('1', attrs(9, 8) + fill) + measureXml('2', measureRest(720, '<type>quarter</type><dot/>')) + measureXml('3', fill));
    const s = build(typed);
    expect(asWritten(s)).toEqual({ irregular: ['0:2'], inferredPickup: false });
    expect(s.parts[0]?.measures[1]?.irregular).toEqual({ writtenTicks: 720, expectedTicks: 2160 });
  });
});
