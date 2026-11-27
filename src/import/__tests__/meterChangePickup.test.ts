// @vitest-environment happy-dom
// D-045 amendment 6 (owner approval): an unmarked short first measure is read as a pickup when the final
// measure completes it to exactly one bar of the FINAL time signature, after a meter change. Shape of
// "private test hymn P": 9/8 verses, 6/8 chorus, divisions 480, a 240-tick pickup (one eighth) and a final
// bar of 1200 ticks (five eighths); 240 + 1200 = 1440 = one 6/8 bar. Synthetic shapes only.
// D-090: a file the inference does not cover is no longer rejected. It is read as written: the first bar is not
// a pickup and every bar that does not match its time signature is listed. Each former rejection below asserts that.
import { describe, it, expect } from 'vitest';
import { asWritten, caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const time = (beats: number, beatType: number): string => `<time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>`;
const A98 = `<attributes><divisions>480</divisions>${time(9, 8)}</attributes>`;
const A68 = `<attributes>${time(6, 8)}</attributes>`;
const eighths = (n: number, step = 'C'): string => Array.from({ length: n }, () => noteXml('', step, 240, 'eighth')).join('');
const two = (soprano: string, alto: string): string =>
  scoreXml({ list: scorePartXml('P1', 'Soprano') + scorePartXml('P2', 'Alto'), parts: partXml('P1', soprano) + partXml('P2', alto) });
const one = (measures: string): string => scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measures) });
const build = (xml: string) => buildScore(parseMusicXml(xml));
const written = (xml: string) => asWritten(build(xml));
const err = (xml: string): { code?: unknown; message?: unknown } => caught(() => build(xml)) as { code?: unknown; message?: unknown };
const view = (xml: string) => {
  const s = build(xml);
  return buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
};
const notices = (xml: string) => view(xml).notices.filter((n) => n.kind === 'inferredPickup');

/** 9/8 pickup (1 eighth), a full 9/8 bar, then 6/8 from measure 3 and a final bar. */
const piece = (opts: { step?: string; pickup?: number; middle?: number; sixEight?: number; final?: number; changeAt?: number; tail?: string } = {}): string => {
  const step = opts.step ?? 'C';
  const bars = [eighths(opts.pickup ?? 1, step), eighths(opts.middle ?? 9, step), eighths(opts.sixEight ?? 6, step), eighths(opts.final ?? 5, step)];
  const at = opts.changeAt ?? 3;
  return (
    bars.map((b, i) => measureXml(String(i + 1), (i === 0 ? A98 : i + 1 === at ? A68 : '') + b)).join('') + (opts.tail ?? '')
  );
};

const TEXT =
  'Measure 1 is shorter than a full measure and the file does not mark it as a pickup. It was read as a pickup because the final measure (4) completes it to exactly one measure of the final time signature (6/8). The time signature changes from 9/8 to 6/8 in measure 3. Nothing was added or changed. If this is wrong, check the printed score.';

describe('amendment 6: the final bar completes the pickup across a meter change', () => {
  it('accepts 9/8 pickup of 240 + ... + 6/8 final bar of 1200, in two parts that change at the same measure', () => {
    const s = build(two(piece(), piece({ step: 'E' })));
    for (const p of s.parts) {
      expect(p.measures.map((m) => m.isImplicit)).toEqual([true, false, false, true]);
      expect(p.measures[0]?.inferredPickup).toBe(true);
      expect(p.measures[0]?.inferredPickupBasis).toBe('completes-meter-change');
      expect(p.measures[3]?.inferredPickup).toBeUndefined();
      expect(p.measures.map((m) => `${m.timeSignature.beats}/${m.timeSignature.beatType}`)).toEqual(['9/8', '9/8', '6/8', '6/8']);
    }
  });

  it('shows one notice with the exact text', () => {
    expect(notices(two(piece(), piece({ step: 'E' }))).map((n) => n.text)).toEqual([TEXT]);
  });

  it('adds nothing: the timeline is 240 + 2160 + 1440 + 1200 ticks (7 beats of 720)', () => {
    const s = build(two(piece(), piece({ step: 'E' })));
    expect(buildTimeline(s).totalBeats).toBeCloseTo(5040 / 720, 9);
    expect(s.parts[0]?.measures[3]?.beatCells.reduce((n, c) => n + c.events.length, 0)).toBe(5);
  });

  it('accepts a single part', () => {
    expect(build(one(piece())).parts[0]?.measures[0]?.inferredPickupBasis).toBe('completes-meter-change');
  });

  it('D-090, was a rejection, now read as written: a final bar that does not complete the pickup to one 6/8 bar', () => {
    expect(written(one(piece({ final: 4 })))).toEqual({ irregular: ['0:1', '0:4'], inferredPickup: false });
    expect(written(one(piece({ final: 6 })))).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: when the final bar is a complete 6/8 bar (no full-final-bar reading across a meter change)', () => {
    expect(written(one(piece({ final: 6 })))).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: when divisions change', () => {
    const xml = one(piece({ tail: '' }).replace('<measure number="3">', '<measure number="3"><attributes><divisions>240</divisions></attributes>'));
    expect(written(xml)).toEqual({ irregular: ['0:1', '0:3', '0:4'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: when the parts disagree on the measure of the change', () => {
    expect(written(two(piece(), piece({ step: 'E', changeAt: 2, middle: 6 })))).toEqual({ irregular: ['0:1', '0:4', '1:1', '1:4'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: when one part lacks the meter change', () => {
    const noChange = measureXml('1', A98 + eighths(1, 'E')) + measureXml('2', eighths(9, 'E')) + measureXml('3', eighths(9, 'E')) + measureXml('4', eighths(5, 'E'));
    expect(written(two(piece(), noChange))).toEqual({ irregular: ['0:1', '0:4', '1:1', '1:4'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: when the parts disagree on the first measure length', () => {
    expect(written(two(piece(), piece({ step: 'E', pickup: 2, final: 4 })))).toEqual({ irregular: ['0:1', '0:4', '1:1', '1:4'], inferredPickup: false });
  });

  it('rejects a time change in the middle of a measure', () => {
    const mid = measureXml('3', eighths(3) + A68 + eighths(3));
    const xml = one(measureXml('1', A98 + eighths(1)) + measureXml('2', eighths(9)) + mid + measureXml('4', eighths(5)));
    expect(err(xml).code).toBe('UNSUPPORTED_NOTATION');
  });

  it('D-090, was a rejection, now read as written: when a measure is marked implicit (an explicit pickup is not mixed with the inference)', () => {
    const xml = one(measureXml('1', A98 + eighths(1)) + measureXml('2', eighths(9)) + measureXml('3', A68 + eighths(6)) + measureXml('4', eighths(5), ' implicit="yes"'));
    expect(written(xml)).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a middle bar that is wrong in the new meter', () => {
    expect(written(one(piece({ sixEight: 5 })))).toEqual({ irregular: ['0:3'], inferredPickup: true });
  });

  it('D-090, was a rejection, now read as written: a middle bar that is wrong in the old meter', () => {
    expect(written(one(piece({ middle: 8 })))).toEqual({ irregular: ['0:2'], inferredPickup: true });
  });

  it('D-090, was a rejection, now read as written: a return to the first meter', () => {
    const xml = one(measureXml('1', A98 + eighths(1)) + measureXml('2', A68 + eighths(6)) + measureXml('3', `<attributes>${time(9, 8)}</attributes>` + eighths(9)) + measureXml('4', eighths(8)));
    expect(written(xml)).toEqual({ irregular: ['0:1', '0:4'], inferredPickup: false });
  });

  it('keeps the old behaviour without a meter change: completes reads as before, a full final bar needs no change', () => {
    const plain = measureXml('1', A98 + eighths(1)) + measureXml('2', eighths(9)) + measureXml('3', eighths(8));
    expect(build(one(plain)).parts[0]?.measures[0]?.inferredPickupBasis).toBe('completes');
  });

  it('D-090, was a rejection, now read as written: the real-shape file without a stated 6/8 is read as written', () => {
    const xml = two(
      measureXml('1', A98 + eighths(1)) + measureXml('2', eighths(9)) + measureXml('3', eighths(6)) + measureXml('4', eighths(5)),
      measureXml('1', A98 + eighths(1, 'E')) + measureXml('2', eighths(9, 'E')) + measureXml('3', eighths(6, 'E')) + measureXml('4', eighths(5, 'E')),
    );
    expect(written(xml)).toEqual({ irregular: ['0:1', '0:3', '0:4', '1:1', '1:3', '1:4'], inferredPickup: false });
  });
});
