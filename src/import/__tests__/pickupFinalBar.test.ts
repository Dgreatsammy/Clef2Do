// @vitest-environment happy-dom
// Regression tests for D-045: an explicit pickup plus the short final bar that
// completes it. Shape taken from Bach Chorale-Corpus B001/B002 (MuseScore 4); the file is not bundled.
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { buildTimeline } from '../../audio/timeline.ts';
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

  it('still rejects a short final bar that does not complete the pickup', () => {
    const e = caught(() =>
      build(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', q(2))),
    );
    expect((e as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('still rejects a short middle bar even after a pickup', () => {
    const e = caught(() =>
      build(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(3)) + measureXml('2', q(4))),
    );
    expect((e as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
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

  it('still rejects a short bar that completes the pickup in the middle of a section', () => {
    const e = caught(() =>
      build(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(3)) + measureXml('2', q(4)) + measureXml('3', q(4))),
    );
    expect((e as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('does not complete a pickup that belongs to an earlier section (a different time signature starts a new one)', () => {
    const time = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    const e = caught(() =>
      build(
        measureXml('0', ATTRS + q(1), ' implicit="yes"') +
          measureXml('1', q(4)) +
          measureXml('2', time + q(3)) +
          measureXml('3', q(3)) +
          measureXml('4', q(2)),
      ),
    );
    expect((e as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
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

  it('accepts a later implicit pickup of any length, then rejects a final bar that complements only the first one', () => {
    // The latest pickup (2 beats) is the one a final bar must complete; 2 + 3 beats is not one bar.
    const e = caught(() =>
      build(
        measureXml('0', ATTRS + q(1), ' implicit="yes"') +
          measureXml('1', q(4)) +
          measureXml('2', q(2), ' implicit="yes"') +
          measureXml('3', q(3)),
      ),
    );
    expect((e as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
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

  it('rejects a short final bar that complements a pickup written with other divisions', () => {
    // The pickup is 4 ticks at divisions 4. The final bar is 28 ticks at divisions 8 (3.5 beats), so the raw
    // ticks add up to one 32-tick bar only if the divisions are ignored; the rule must compare divisions.
    const div8 = '<attributes><divisions>8</divisions></attributes>';
    const e = caught(() =>
      build(
        measureXml('0', ATTRS + q(1), ' implicit="yes"') +
          measureXml('1', q(4)) +
          measureXml('2', div8 + noteXml('', 'C', 8, 'quarter').repeat(3) + noteXml('', 'C', 4, 'eighth')),
      ),
    );
    expect((e as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('rejects a short final bar when the pickup is followed by a new time signature in the same part', () => {
    const time = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    const e = caught(() =>
      build(
        measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', time + q(3)) + measureXml('3', q(2)),
      ),
    );
    expect((e as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('rejects a file that is only one short bar (no pickup, no time context to complete it)', () => {
    const e = caught(() => build(measureXml('1', ATTRS + q(3))));
    expect((e as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('rejects a final bar longer than the bar even when a pickup exists', () => {
    const e = caught(() =>
      build(measureXml('0', ATTRS + q(1), ' implicit="yes"') + measureXml('1', q(4)) + measureXml('2', q(5))),
    );
    expect((e as { code?: unknown }).code).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('names the part, measure and voice in the mismatch message', () => {
    const e = caught(() => build(measureXml('1', ATTRS + q(3))));
    expect(e).toMatchObject({
      code: 'MEASURE_DURATION_MISMATCH',
      message: 'part P1 (Soprano), measure 1, voice 1 has 12 ticks but its time signature needs 16.',
    });
  });
});
