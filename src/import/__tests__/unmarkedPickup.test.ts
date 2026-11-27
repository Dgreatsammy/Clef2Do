// @vitest-environment happy-dom
// Regression tests for D-045 as amended (D-052 item 3): an unmarked short first measure is read as a
// pickup only when every inference condition holds. Fixture shapes follow Bella Ciao (MuseTrainer),
// "Das Bluemchen Wunderhold" (OpenScore Lieder) and the God Rest You Merry report; no score is bundled.
import { describe, it, expect } from 'vitest';
import { asWritten } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml, ATTRS } from './musicXmlBuilders.ts';

// divisions 4, 4/4: a quarter is 4 ticks, a bar 16.
const q = (n: number): string => Array.from({ length: n }, () => noteXml()).join('');
const xml = (measures: string): string => scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measures) });
const build = (measures: string) => buildScore(parseMusicXml(xml(measures)));
const written = (measures: string) => asWritten(build(measures));
const flags = (measures: string): boolean[] => build(measures).parts[0]?.measures.map((m) => m.inferredPickup === true) ?? [];
const view = (measures: string) => {
  const s = build(measures);
  return buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
};

describe('an unmarked short first measure completed exactly by the final measure', () => {
  it('is read as a pickup: 1 beat + full bars + 3 beats', () => {
    const m = measureXml('1', ATTRS + q(1)) + measureXml('2', q(4)) + measureXml('3', q(4)) + measureXml('4', q(3));
    const s = build(m);
    expect(s.parts[0]?.measures.map((x) => x.isImplicit)).toEqual([true, false, false, true]);
    expect(flags(m)).toEqual([true, false, false, false]);
    expect(buildTimeline(s).totalBeats).toBe(1 + 4 + 4 + 3);
  });

  it('works with only two measures', () => {
    expect(flags(measureXml('1', ATTRS + q(1)) + measureXml('2', q(3)))).toEqual([true, false]);
  });

  it('works in 3/4 (1 beat + 2 beats)', () => {
    const attrs = '<attributes><divisions>4</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    expect(flags(measureXml('1', attrs + q(1)) + measureXml('2', q(3)) + measureXml('3', q(2)))).toEqual([true, false, false]);
  });

  it('works when the first measure starts with a written rest', () => {
    const m = measureXml('1', ATTRS + '<note><rest/><duration>8</duration><type>half</type></note>') + measureXml('2', q(4)) + measureXml('3', q(2));
    expect(flags(m)).toEqual([true, false, false]);
  });

  it('adds nothing and changes no duration: every written beat is kept', () => {
    const s = build(measureXml('1', ATTRS + q(1)) + measureXml('2', q(4)) + measureXml('3', q(3)));
    const events = (n: number): number => s.parts[0]?.measures[n]?.beatCells.reduce((sum, c) => sum + c.events.length, 0) ?? -1;
    expect([events(0), events(1), events(2)]).toEqual([1, 4, 3]);
    expect(s.parts[0]?.measures[0]?.beatCells.filter((c) => c.events.length > 0).map((c) => c.beatIndex)).toEqual([0]);
  });

  it('does not change a file that already marks the pickup, or one that opens with a full bar', () => {
    expect(flags(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', q(3)))).toEqual([false, false, false]);
    expect(flags(measureXml('1', ATTRS + q(4)) + measureXml('2', q(4)))).toEqual([false, false]);
  });
});

describe('the pickup inference warning', () => {
  it('is shown, once, naming the first and the final measure', () => {
    const v = view(measureXml('1', ATTRS + q(1)) + measureXml('2', q(4)) + measureXml('3', q(3)));
    const notices = v.notices.filter((n) => n.kind === 'inferredPickup');
    expect(notices).toHaveLength(1);
    expect(notices[0]?.text).toContain('Measure 1 is shorter than a full measure');
    expect(notices[0]?.text).toContain('does not mark it as a pickup');
    expect(notices[0]?.text).toContain('final measure (3) completes it to exactly one measure');
    expect(notices[0]?.text).toContain('Nothing was added or changed');
  });

  it('is not shown for a marked pickup, a full first bar, or a rejected file', () => {
    const none = (m: string): boolean => view(m).notices.every((n) => n.kind !== 'inferredPickup');
    expect(none(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', q(3)))).toBe(true);
    expect(none(measureXml('1', ATTRS + q(4)) + measureXml('2', q(4)))).toBe(true);
  });
});

describe('the inference is refused, so the file is read as written (D-090; was a rejection)', () => {
  const pickup = measureXml('1', ATTRS + q(1));

  it('D-090, was a rejection, now read as written: a short first measure alone, with no later measure', () => {
    expect(written(pickup)).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: the final measure neither completes it nor is a full bar (too short or too long)', () => {
    expect(written(pickup + measureXml('2', q(4)) + measureXml('3', q(2)))).toEqual({ irregular: ['0:1', '0:3'], inferredPickup: false });
    // A final measure of 5 beats is overfull. (A final measure of exactly 4 beats is a full bar: D-045 amendment 3, see unmarkedPickupFullFinalBar.test.ts.)
    expect(written(pickup + measureXml('2', q(4)) + measureXml('3', q(5)))).toEqual({ irregular: ['0:1', '0:3'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: the sum is one sixteenth short: nothing is rounded', () => {
    // 4 + (8 + 2 + 1) = 15 ticks of a 16-tick bar.
    const last = q(2) + noteXml('', 'C', 2, 'eighth') + noteXml('', 'C', 1, '16th');
    expect(written(pickup + measureXml('2', q(4)) + measureXml('3', last))).toEqual({ irregular: ['0:1', '0:3'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: the first measure is not shorter than the bar', () => {
    expect(written(measureXml('1', ATTRS + q(5)) + measureXml('2', q(3)))).toEqual({ irregular: ['0:1', '0:2'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a measure marked implicit exists elsewhere (an explicit pickup competes)', () => {
    expect(written(pickup + measureXml('2', q(4)) + measureXml('3', q(2), ' implicit="yes"') + measureXml('4', q(3)))).toEqual({ irregular: ['0:1', '0:4'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a later measure states a different time signature', () => {
    const other = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    expect(written(pickup + measureXml('2', other + q(3)) + measureXml('3', q(3)))).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a later measure restates the same time signature at its start: the pickup is still read (D-045 amendment 5)', () => {
    const same = '<attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
    expect(flags(pickup + measureXml('2', same + q(4)) + measureXml('3', q(3)))).toEqual([true, false, false]);
    // The restated signature does not hide a wrong bar: a short middle bar is still a mismatch.
    expect(written(pickup + measureXml('2', same + q(3)) + measureXml('3', q(4)) + measureXml('4', q(3)))).toEqual({ irregular: ['0:2'], inferredPickup: true });
  });

  it('D-090, was a rejection, now read as written: the first measure states no time signature', () => {
    const noTime = '<attributes><divisions>4</divisions></attributes>';
    expect(written(measureXml('1', noTime + q(1)) + measureXml('2', q(4)) + measureXml('3', q(3)))).toEqual({ irregular: ['0:1', '0:3'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: the divisions change before the final measure', () => {
    const div8 = '<attributes><divisions>8</divisions></attributes>';
    const quarters = (n: number): string => Array.from({ length: n }, () => noteXml('', 'C', 8, 'quarter')).join('');
    expect(written(pickup + measureXml('2', div8 + quarters(4)) + measureXml('3', quarters(3)))).toEqual({ irregular: ['0:1', '0:3'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: another measure is wrong, although the first and last measures add up', () => {
    expect(written(pickup + measureXml('2', q(3)) + measureXml('3', q(4)) + measureXml('4', q(3)))).toEqual({ irregular: ['0:2'], inferredPickup: true });
    expect(written(pickup + measureXml('2', q(5)) + measureXml('3', q(3)))).toEqual({ irregular: ['0:2'], inferredPickup: true });
  });

  it('D-090, was a rejection, now read as written: only the first measure is ever inferred: a short middle bar is read as written', () => {
    expect(written(measureXml('1', ATTRS + q(4)) + measureXml('2', q(1)) + measureXml('3', q(3)))).toEqual({ irregular: ['0:2', '0:3'], inferredPickup: false });
  });
});

// Shared staff (D-044). Shape of the OpenScore Lieder piano staves that the audit of the 13 files covered: a
// second voice that writes nothing in the first measure (the first voice sings there) and a measure length
// that always comes from what the written voices of the staff write.
describe('an unmarked pickup on a shared staff', () => {
  const note = (voice: string, duration: number, step = 'C'): string =>
    `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration><voice>${voice}</voice></note>`;
  const back = (d: number): string => `<backup><duration>${d}</duration></backup>`;
  const shared = (...measures: string[]): string =>
    scoreXml({
      list: scorePartXml('P1', 'Soprano Alto'),
      parts: partXml('P1', measures.map((m, i) => measureXml(String(i + 1), (i === 0 ? ATTRS : '') + m)).join('')),
    });
  const parts = (xmlText: string) => buildScore(parseMusicXml(xmlText)).parts;
  const first = note('1', 4);
  const full = note('1', 16) + back(16) + note('2', 16, 'E');
  const kinds = (p: ReturnType<typeof parts>[number], n: number): string[] =>
    p.measures[n]?.beatCells.flatMap((c) => c.events.map((e) => e.kind)) ?? [];

  it('uses the staff length for the voice that writes nothing, and adds nothing', () => {
    const xmlText = shared(first, full, note('1', 4) + note('1', 4) + note('1', 4) + back(12) + note('2', 4, 'E') + note('2', 8, 'E'));
    const p = parts(xmlText);
    expect(p).toHaveLength(2);
    expect(p.map((x) => x.measures[0]?.inferredPickup === true)).toEqual([true, true]);
    expect(kinds(p[0] as never, 0)).toEqual(['note']);
    expect(kinds(p[1] as never, 0)).toEqual(['unresolved']);
    expect(kinds(p[1] as never, 2)).toEqual(['note', 'note']);
    const s = buildScore(parseMusicXml(xmlText));
    const v = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
    expect(v.notices.filter((n) => n.kind === 'inferredPickup')).toHaveLength(1);
    expect(v.notices.some((n) => n.kind === 'unresolvedVoiceTime')).toBe(true);
  });

  it('reads the staff length, not the shorter voice: a full last bar is accepted by amendment 3, not by amendment 2', () => {
    // Voice 1 writes 3 beats, voice 2 writes 4: the staff's last measure is 16 ticks, so 4 + 16 is not one
    // bar (amendment 2 refuses), but 16 is a complete bar and both voices agree on the 4-tick start (amendment 3).
    const p = parts(shared(first, full, note('1', 12) + back(12) + note('2', 16, 'E')));
    expect(p.map((x) => x.measures[0]?.inferredPickupBasis)).toEqual(['full-final-bar', 'full-final-bar']);
  });

  it('D-090, was a rejection, now read as written: is refused when the staff length of the last measure is neither 12 nor 16 ticks', () => {
    const xmlText = shared(first, full, note('1', 12) + back(12) + note('2', 14, 'E'));
    expect(asWritten({ parts: parts(xmlText) })).toEqual({ irregular: ['0:1', '0:3', '1:1', '1:3'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: is refused when the written voices do not complete the first measure', () => {
    const xmlText = shared(first, full, note('1', 8) + back(8) + note('2', 8, 'E'));
    expect(asWritten({ parts: parts(xmlText) })).toEqual({ irregular: ['0:1', '0:3', '1:1', '1:3'], inferredPickup: false });
  });
});
