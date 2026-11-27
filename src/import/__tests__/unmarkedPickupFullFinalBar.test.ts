// @vitest-environment happy-dom
// Regression tests for D-045 amendment 3 (owner approval, Option 2): an unmarked short first measure is also
// read as a pickup when every part starts with the same short measure and the final measure is a complete
// bar. Shape of the reported "private test hymn P" file: 9/8, divisions 480 (a bar is 2160 ticks), measure 1
// of 240 ticks (one eighth), no implicit="yes". These are synthetic shapes; the real score is not bundled.
// Every negative test shows a malformed file still rejected.
import { describe, it, expect } from 'vitest';
import { asWritten, caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const MISMATCH = 'MEASURE_DURATION_MISMATCH';
const attrs = (beats: number, beatType: number, divisions = 480, extra = ''): string =>
  `<attributes><divisions>${divisions}</divisions><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>${extra}</attributes>`;
const A98 = attrs(9, 8);
const A44 = attrs(4, 4);
/** n eighths of 240 ticks. */
const eighths = (n: number, step = 'C'): string => Array.from({ length: n }, () => noteXml('', step, 240, 'eighth')).join('');
/** n quarters of 480 ticks. */
const quarters = (n: number, step = 'C'): string => Array.from({ length: n }, () => noteXml('', step, 480, 'quarter')).join('');

const one = (measures: string): string => scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measures) });
const build = (xml: string) => buildScore(parseMusicXml(xml));
const code = (xml: string): unknown => (caught(() => build(xml)) as { code?: unknown }).code;
const written = (xml: string) => asWritten(build(xml));
const flags = (xml: string, part = 0): boolean[] => build(xml).parts[part]?.measures.map((m) => m.inferredPickup === true) ?? [];
const view = (xml: string) => {
  const s = build(xml);
  return buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
};
const pickupNotices = (xml: string) => view(xml).notices.filter((n) => n.kind === 'inferredPickup');

const TAIL = 'Nothing was added or changed. If this is wrong, check the printed score.';
const FULL_TEXT = `Measure 1 is shorter than a full measure and the file does not mark it as a pickup. It was read as a pickup because every part starts with the same short measure and the final measure is a complete measure. ${TAIL}`;
const COMPLETES_TEXT = `Measure 1 is shorter than a full measure and the file does not mark it as a pickup. It was read as a pickup because the final measure (3) completes it to exactly one measure. ${TAIL}`;

// 9/8: pickup of one eighth (240), a full bar (2160), and a full final bar.
const m98 = (...bars: string[]): string => bars.map((b, i) => measureXml(String(i + 1), (i === 0 ? A98 : '') + b)).join('');
const full98 = eighths(9);

describe('amendment 3: unmarked short first measure and a complete final bar', () => {
  it('9/8: 240 ticks + full bars + a full final bar is accepted, flagged, and plays 240 + 2160 + 2160 ticks (6 1/3 beats)', () => {
    const xml = one(m98(eighths(1), full98, full98));
    const s = build(xml);
    expect(flags(xml)).toEqual([true, false, false]);
    expect(s.parts[0]?.measures.map((m) => m.isImplicit)).toEqual([true, false, false]);
    expect(s.parts[0]?.measures[0]?.inferredPickupBasis).toBe('full-final-bar');
    expect(buildTimeline(s).totalBeats).toBeCloseTo((240 + 2160 + 2160) / 720, 9); // a 9/8 beat is a dotted quarter, 720 ticks
  });

  it('9/8: also with only two measures, and with a three-eighth pickup', () => {
    expect(flags(one(m98(eighths(1), full98)))).toEqual([true, false]);
    expect(flags(one(m98(eighths(3), full98, full98)))).toEqual([true, false, false]);
  });

  it('4/4 (divisions 480): a one-quarter first measure and a full final bar', () => {
    const bar = quarters(4);
    const xml = one(measureXml('1', A44 + quarters(1)) + measureXml('2', bar) + measureXml('3', bar));
    expect(flags(xml)).toEqual([true, false, false]);
  });

  it('adds nothing and changes no duration', () => {
    const s = build(one(m98(eighths(1), full98, full98)));
    const events = (n: number): number => s.parts[0]?.measures[n]?.beatCells.reduce((sum, c) => sum + c.events.length, 0) ?? -1;
    expect([events(0), events(1), events(2)]).toEqual([1, 9, 9]);
  });

  it('chord tones in the pickup add no time', () => {
    const chord = noteXml('<chord/>', 'E', 240, 'eighth');
    const xml = one(m98(eighths(1) + chord, full98, full98));
    const s = build(xml);
    expect(flags(xml)).toEqual([true, false, false]);
    expect(buildTimeline(s).totalBeats).toBeCloseTo((240 + 2160 + 2160) / 720, 9); // a 9/8 beat is a dotted quarter, 720 ticks
  });

  it('shows the new notice, once, with exact wording', () => {
    const n = pickupNotices(one(m98(eighths(1), full98, full98)));
    expect(n).toHaveLength(1);
    expect(n[0]?.level).toBe('info');
    expect(n[0]?.text).toBe(FULL_TEXT);
  });

  it('keeps the existing notice byte for byte when the final bar completes the pickup', () => {
    // 240 + 1920 = 2160.
    const n = pickupNotices(one(m98(eighths(1), full98, eighths(8))));
    expect(n).toHaveLength(1);
    expect(n[0]?.text).toBe(COMPLETES_TEXT);
    expect(build(one(m98(eighths(1), full98, eighths(8)))).parts[0]?.measures[0]?.inferredPickupBasis).toBe('completes');
  });
});

// A voice of a shared staff: n eighths, or dotted quarters (720 ticks each) when `dotted`.
const voiceNote = (voice: string, step: string, duration: number, type: string, dots = 0): string =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${'<dot/>'.repeat(dots)}</note>`;
const dottedBar = (voice: string, step: string, extraEighths = 0): string =>
  voiceNote(voice, step, 720, 'quarter', 1).repeat(3) + voiceNote(voice, step, 240, 'eighth').repeat(extraEighths);

describe('amendment 3: several parts', () => {
  const two = (soprano: string, alto: string): string =>
    scoreXml({ list: scorePartXml('P1', 'Soprano') + scorePartXml('P2', 'Alto'), parts: partXml('P1', soprano) + partXml('P2', alto) });

  it('Soprano and Alto agreeing on 240 ticks are both read as pickups, with one notice', () => {
    const xml = two(m98(eighths(1), full98, full98), m98(eighths(1, 'E'), eighths(9, 'E'), eighths(9, 'E')));
    expect(flags(xml, 0)).toEqual([true, false, false]);
    expect(flags(xml, 1)).toEqual([true, false, false]);
    expect(pickupNotices(xml)).toHaveLength(1);
  });

  it('agreement is exact: 240 ticks at divisions 480 equals 120 ticks at divisions 240', () => {
    const alto = measureXml('1', attrs(9, 8, 240) + Array.from({ length: 1 }, () => noteXml('', 'E', 120, 'eighth')).join('')) +
      measureXml('2', Array.from({ length: 9 }, () => noteXml('', 'E', 120, 'eighth')).join('')) +
      measureXml('3', Array.from({ length: 9 }, () => noteXml('', 'E', 120, 'eighth')).join(''));
    const xml = two(m98(eighths(1), full98, full98), alto);
    expect(flags(xml, 0)).toEqual([true, false, false]);
    expect(flags(xml, 1)).toEqual([true, false, false]);
  });

  it('D-090, was a rejection, now read as written: parts that disagree on the first measure (240 and 480) are read as written', () => {
    const xml = two(m98(eighths(1), full98, full98), m98(eighths(2, 'E'), eighths(9, 'E'), eighths(9, 'E')));
    expect(written(xml)).toEqual({ irregular: ['0:1', '1:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: one part short and another part full in the first measure is read as written', () => {
    const xml = two(m98(eighths(1), full98, full98), m98(eighths(9, 'E'), eighths(9, 'E'), eighths(9, 'E')));
    expect(written(xml)).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: one part with a complete final bar and another whose final bar only completes the pickup is read as written', () => {
    const xml = two(m98(eighths(1), full98, full98), m98(eighths(1, 'E'), eighths(9, 'E'), eighths(8, 'E')));
    // The second part is read by amendment 2 on its own; the first has no agreement of the full-bar kind.
    expect(written(xml)).toEqual({ irregular: ['0:1'], inferredPickup: true });
  });

  it('a shared staff of two voices with a backup, both short in measure 1, is accepted', () => {
    const back = (d: number): string => `<backup><duration>${d}</duration></backup>`;
    const bar = dottedBar('1', 'C') + back(2160) + dottedBar('2', 'E');
    const first = voiceNote('1', 'C', 240, 'eighth') + back(240) + voiceNote('2', 'E', 240, 'eighth');
    const xml = scoreXml({
      list: scorePartXml('P1', 'Soprano Alto'),
      parts: partXml('P1', measureXml('1', A98 + first) + measureXml('2', bar) + measureXml('3', bar)),
    });
    const s = build(xml);
    expect(s.parts).toHaveLength(2);
    expect(s.parts.map((p) => p.measures[0]?.inferredPickup === true)).toEqual([true, true]);
    expect(pickupNotices(xml)).toHaveLength(1);
  });

  it('D-090, was a rejection, now read as written: a shared staff whose two voices write different lengths in measure 1 uses the staff length, so one voice overrunning is read as written', () => {
    const back = (d: number): string => `<backup><duration>${d}</duration></backup>`;
    const over = dottedBar('1', 'C') + back(2160) + dottedBar('2', 'E', 1);
    const xml = scoreXml({
      list: scorePartXml('P1', 'Soprano Alto'),
      parts: partXml('P1', measureXml('1', A98 + voiceNote('1', 'C', 240, 'eighth') + back(240) + voiceNote('2', 'E', 240, 'eighth')) + measureXml('2', over) + measureXml('3', over)),
    });
    expect(written(xml)).toEqual({ irregular: ['0:1', '0:2', '0:3', '1:1', '1:2', '1:3'], inferredPickup: false });
  });
});

describe('what is still accepted without the new rule', () => {
  it('a full first measure is not a pickup', () => {
    for (const xml of [one(m98(full98, full98)), one(measureXml('1', A44 + quarters(4)) + measureXml('2', quarters(4)))]) {
      expect(flags(xml)).toEqual([false, false]);
      expect(pickupNotices(xml)).toHaveLength(0);
    }
  });

  it('an explicit implicit="yes" pickup is accepted with a full final bar, or with a completing final bar', () => {
    const marked = (final: string): string => one(measureXml('0', A98 + eighths(1), ' implicit="yes"') + measureXml('1', full98) + measureXml('2', final));
    expect(flags(marked(full98))).toEqual([false, false, false]);
    expect(flags(marked(eighths(8)))).toEqual([false, false, false]);
    expect(pickupNotices(marked(eighths(8)))).toHaveLength(0);
    expect(build(marked(eighths(8))).parts[0]?.measures.map((m) => m.isImplicit)).toEqual([true, false, true]);
  });
});

describe('amendment 3: malformed files are read as written (D-090; was a rejection)', () => {
  it('D-090, was a rejection, now read as written: a short middle bar', () => {
    const xml = one(m98(eighths(1), eighths(4), full98));
    expect(written(xml)).toEqual({ irregular: ['0:2'], inferredPickup: true });
  });

  it('D-090, was a rejection, now read as written: a short middle bar that would complete the pickup is read as written when it closes a repeat (the final bar is full)', () => {
    const repeatEnd = '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
    const xml = one(measureXml('1', A98 + eighths(1)) + measureXml('2', eighths(8) + repeatEnd) + measureXml('3', full98));
    // 240 + 1920 = a bar, and the barline ends a section, but only an explicit or completing-final-bar pickup is completed that way.
    expect(written(xml)).toEqual({ irregular: ['0:2'], inferredPickup: true });
  });

  it('D-090, was a rejection, now read as written: an overfull first measure', () => {
    expect(written(one(m98(eighths(10), full98)))).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: an overfull later bar', () => {
    expect(written(one(m98(eighths(1), eighths(10), full98)))).toEqual({ irregular: ['0:2'], inferredPickup: true });
  });

  it('an empty first measure', () => {
    expect(code(one(m98('', full98, full98)))).toBe(MISMATCH);
  });

  it('D-090, was a rejection, now read as written: a final bar that is neither complete nor completing (1440)', () => {
    const xml = one(m98(eighths(1), full98, eighths(6)));
    expect(written(xml)).toEqual({ irregular: ['0:1', '0:3'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a later time-signature restatement with a different signature', () => {
    const xml = one(measureXml('1', A98 + eighths(1)) + measureXml('2', attrs(4, 4, 480).replace('<divisions>480</divisions>', '') + full98) + measureXml('3', full98));
    expect(written(xml)).toEqual({ irregular: ['0:1', '0:2', '0:3'], inferredPickup: false });
  });

  it('the same time signature restated in a later measure is accepted (D-045 amendment 5)', () => {
    const xml = one(measureXml('1', A98 + eighths(1)) + measureXml('2', attrs(9, 8, 480).replace('<divisions>480</divisions>', '') + full98) + measureXml('3', full98));
    expect(flags(xml)).toEqual([true, false, false]);
  });

  it('D-090, was a rejection, now read as written: another measure marked implicit', () => {
    const xml = one(measureXml('1', A98 + eighths(1)) + measureXml('2', full98) + measureXml('3', eighths(4), ' implicit="yes"') + measureXml('4', full98));
    expect(written(xml)).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a divisions change', () => {
    const half = Array.from({ length: 9 }, () => noteXml('', 'C', 120, 'eighth')).join('');
    const xml = one(measureXml('1', A98 + eighths(1)) + measureXml('2', '<attributes><divisions>240</divisions></attributes>' + half) + measureXml('3', half));
    expect(written(xml)).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a single-measure file', () => {
    expect(written(one(m98(eighths(1))))).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a first measure without a time signature of its own', () => {
    const xml = one(measureXml('1', '<attributes><divisions>480</divisions></attributes>' + eighths(1)) + measureXml('2', full98));
    expect(written(xml)).toEqual({ irregular: ['0:1', '0:2'], inferredPickup: false });
  });
});

describe('the rule is the same at a simple metre', () => {
  it('D-090, was a rejection, now read as written: 4/4: a short middle bar and a bad final bar are read as written', () => {
    expect(written(one(measureXml('1', A44 + quarters(1)) + measureXml('2', quarters(2)) + measureXml('3', quarters(4))))).toEqual({ irregular: ['0:2'], inferredPickup: true });
    expect(written(one(measureXml('1', A44 + quarters(1)) + measureXml('2', quarters(4)) + measureXml('3', quarters(2))))).toEqual({ irregular: ['0:1', '0:3'], inferredPickup: false });
  });
});
