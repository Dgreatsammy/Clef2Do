// @vitest-environment happy-dom
// Regression tests for D-045: an explicit pickup plus the short final bar that
// completes it. Shape taken from Bach Chorale-Corpus B001/B002 (MuseScore 4); the file is not bundled.
import { describe, it, expect } from 'vitest';
import { asWritten } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml, ATTRS } from './musicXmlBuilders.ts';

// divisions 4, 4/4: bar = 16 ticks.
const q = (n: number): string => Array.from({ length: n }, () => noteXml()).join('');
const build = (measures: string) =>
  buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measures) })));

describe('D-045: pickup and complementary short final bar', () => {
  it('accepts a 1-beat implicit pickup, full bars, and a 3-beat final bar', () => {
    const s = build(
      measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', q(3)),
    );
    const m = s.parts[0]?.measures ?? [];
    expect(m.map((x) => x.isImplicit)).toEqual([true, false, true]);
    const t = buildTimeline(s);
    expect(t.totalBeats).toBe(8);
  });

  it('reads an unmarked short first measure as a pickup when the final bar completes it (D-045 amended; was a rejection)', () => {
    const s = build(measureXml('1', ATTRS + q(1)) + measureXml('2', q(4)) + measureXml('3', q(3)));
    expect(s.parts[0]?.measures.map((x) => [x.isImplicit, x.inferredPickup === true])).toEqual([[true, true], [false, false], [true, false]]);
  });

  it('D-090, was a rejection, now read as written: a short final bar that does not complete the pickup', () => {
    expect(asWritten(build(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', q(2))))).toEqual({ irregular: ['0:2'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a short middle bar even after a pickup', () => {
    expect(asWritten(build(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(3)) + measureXml('2', q(4))))).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('accepts the bar before a repeated pickup (a bar split at a repeat sign)', () => {
    // pickup 1 beat, bars, a 3-beat bar, then the same 1-beat pickup again (as MuseScore exports a repeat in a bar).
    const s = build(
      measureXml('0', ATTRS + q(1), ' implicit="yes"') +
        measureXml('1', q(4)) +
        measureXml('2', q(3)) +
        measureXml('X1', q(1), ' implicit="yes"') +
        measureXml('3', q(4)) +
        measureXml('4', q(3)),
    );
    expect(s.parts[0]?.measures.map((m) => m.isImplicit)).toEqual([true, false, true, true, false, true]);
    expect(s.parts[0]?.measures.map((m) => m.number)).toEqual(['0', '1', '2', 'X1', '3', '4']);
  });

  it('keeps repeated and non-numeric measure numbers and loses no events', () => {
    const s = build(
      measureXml('0', ATTRS + q(1), ' implicit="yes"') +
        measureXml('1', q(4)) +
        measureXml('1', q(4)) +
        measureXml('X1', q(3)),
    );
    expect(s.parts[0]?.measures.map((m) => m.number)).toEqual(['0', '1', '1', 'X1']);
    const count = (s.parts[0]?.measures ?? []).reduce((n, m) => n + m.beatCells.reduce((k, c) => k + c.events.length, 0), 0);
    expect(count).toBe(12);
  });

  it('accepts the bar before a new movement that states its time signature', () => {
    const time = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    const s = build(
      measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', q(3)) + measureXml('1', time + q(3)),
    );
    expect(s.parts[0]?.measures).toHaveLength(4);
  });

  it('D-090, was a rejection, now read as written: a short bar that completes the pickup in the middle of a section', () => {
    expect(asWritten(build(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(3)) + measureXml('2', q(4)) + measureXml('3', q(4))))).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: does not complete a pickup that belongs to an earlier section (a different time signature starts a new one)', () => {
    const time = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    expect(asWritten(build(
        measureXml('0', ATTRS + q(1), ' implicit="yes"') +
          measureXml('1', q(4)) +
          measureXml('2', time + q(3)) +
          measureXml('3', q(3)) +
          measureXml('4', q(2)),
      ))).toEqual({ irregular: ['0:4'], inferredPickup: false });
  });

  it('still completes the pickup when the same time signature is restated in between (D-045 amendment 5)', () => {
    const time = '<attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
    const s = build(
      measureXml('0', ATTRS + q(1), ' implicit="yes"') +
        measureXml('1', q(4)) +
        measureXml('2', time + q(4)) +
        measureXml('3', q(4)) +
        measureXml('4', q(3)),
    );
    expect(s.parts[0]?.measures.map((m) => m.isImplicit)).toEqual([true, false, false, false, true]);
  });

  it('D-090, was a rejection, now read as written: a later implicit pickup of any length, then a final bar that complements only the first one', () => {
    // The latest pickup (2 beats) is the one a final bar must complete; 2 + 3 beats is not one bar.
    expect(asWritten(build(
        measureXml('0', ATTRS + q(1), ' implicit="yes"') +
          measureXml('1', q(4)) +
          measureXml('2', q(2), ' implicit="yes"') +
          measureXml('3', q(3)),
      ))).toEqual({ irregular: ['0:3'], inferredPickup: false });
  });

  it('accepts a later implicit pickup and the final bar that complements it', () => {
    const s = build(
      measureXml('0', ATTRS + q(1), ' implicit="yes"') +
        measureXml('1', q(4)) +
        measureXml('2', q(2), ' implicit="yes"') +
        measureXml('3', q(2)),
    );
    expect(s.parts[0]?.measures.map((m) => m.isImplicit)).toEqual([true, false, true, true]);
  });

  it('D-090, was a rejection, now read as written: a short final bar that complements a pickup written with other divisions', () => {
    // The pickup is 4 ticks at divisions 4. The final bar is 28 ticks at divisions 8 (3.5 beats), so the raw
    // ticks add up to one 32-tick bar only if the divisions are ignored; the rule must compare divisions.
    const div8 = '<attributes><divisions>8</divisions></attributes>';
    expect(asWritten(build(
        measureXml('0', ATTRS + q(1), ' implicit="yes"') +
          measureXml('1', q(4)) +
          measureXml('2', div8 + noteXml('', 'C', 8, 'quarter').repeat(3) + noteXml('', 'C', 4, 'eighth')),
      ))).toEqual({ irregular: ['0:2'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a short final bar when the pickup is followed by a new time signature in the same part', () => {
    const time = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    expect(asWritten(build(
        measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', time + q(3)) + measureXml('3', q(2)),
      ))).toEqual({ irregular: ['0:3'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a file that is only one short bar (no pickup, no time context to complete it)', () => {
    expect(asWritten(build(measureXml('1', ATTRS + q(3))))).toEqual({ irregular: ['0:1'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: a final bar longer than the bar even when a pickup exists', () => {
    expect(asWritten(build(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', q(5))))).toEqual({ irregular: ['0:2'], inferredPickup: false });
  });

  it('D-090, was a rejection, now read as written: names the part, measure and written length in the notice', () => {
    const s = build(measureXml('1', ATTRS + q(3)));
    const notice = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS).notices.find((n) => n.kind === 'irregularBars');
    expect(notice?.level).toBe('warning');
    expect(notice?.text).toContain('Soprano: 3 quarter notes instead of 4 quarter notes (4/4) in measure 1.');
    expect(notice?.text).toContain('Nothing was added, removed or moved');
  });
});
