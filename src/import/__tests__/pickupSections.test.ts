// @vitest-environment happy-dom
// Regression tests for two pickup shapes found in real scores (D-045, amended by D-052):
//  - OpenScore-style / Bach Chorale-Corpus B097 (MuseScore 3): a pickup, a second ending written as a
//    full-length measure marked implicit="yes" (number "X1"), and a final bar that completes the pickup.
//  - MuseTrainer "Fur Elise" (MuseScore 2.3.2): a pickup and the short first-ending bar that completes it,
//    closed by a backward repeat and an ending stop.
// The scores are not bundled; these fixtures reproduce only their measure structure.
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml, ATTRS } from './musicXmlBuilders.ts';

// divisions 4, 4/4: bar = 16 ticks.
const q = (n: number): string => Array.from({ length: n }, () => noteXml()).join('');
const xml = (measures: string): string => scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measures) });
const build = (measures: string) => buildScore(parseMusicXml(xml(measures)));
const code = (measures: string): unknown => (caught(() => build(measures)) as { code?: unknown }).code;

const endingStart = (n: string): string => `<barline location="left"><ending number="${n}" type="start"/></barline>`;
const endingStop = '<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>';
const endingDiscontinue = '<barline location="right"><ending number="2" type="discontinue"/></barline>';
const backward = '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
const forward = '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>';
const pickup = measureXml('0', ATTRS + q(1), ' implicit="yes"');

describe('a full-length implicit measure is not a pickup (B097 shape)', () => {
  const b097 = (last: number): string =>
    pickup +
    measureXml('1', q(4)) +
    measureXml('2', endingStart('1') + q(4) + endingStop) +
    measureXml('X1', endingStart('2') + q(4) + endingDiscontinue, ' implicit="yes"') +
    measureXml('3', q(4)) +
    measureXml('4', q(last));

  it('accepts the final bar that completes the real pickup after a full-length implicit second ending', () => {
    const s = build(b097(3));
    expect(s.parts[0]?.measures.map((m) => m.number)).toEqual(['0', '1', '2', 'X1', '3', '4']);
    expect(s.parts[0]?.measures.map((m) => m.isImplicit)).toEqual([true, false, false, true, false, true]);
    // Nothing is added or dropped: the final bar keeps its written 3 beats.
    expect(s.parts[0]?.measures[5]?.beatCells.filter((c) => c.events.length > 0)).toHaveLength(3);
  });

  it('still rejects a final bar that does not complete the pickup', () => {
    expect(code(b097(2))).toBe('MEASURE_DURATION_MISMATCH');
    expect(code(b097(5))).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('still rejects an implicit measure that is longer than the bar', () => {
    expect(code(pickup + measureXml('1', q(4)) + measureXml('X1', q(5), ' implicit="yes"') + measureXml('2', q(3)))).toBe(
      'MEASURE_DURATION_MISMATCH',
    );
  });

  it('a later implicit measure that is short still becomes the pickup (D-045 unchanged)', () => {
    expect(code(pickup + measureXml('1', q(4)) + measureXml('2', q(2), ' implicit="yes"') + measureXml('3', q(3)))).toBe(
      'MEASURE_DURATION_MISMATCH',
    );
  });
});

describe('a short bar that closes a repeat or an ending completes the pickup (Fur Elise shape)', () => {
  const furElise = (firstEnding: string): string =>
    pickup + measureXml('1', q(4)) + measureXml('2', q(4)) + measureXml('3', firstEnding) + measureXml('4', q(4));

  it('accepts the first-ending bar closed by an ending stop and a backward repeat', () => {
    const s = build(furElise(endingStart('1') + q(3) + endingStop));
    expect(s.parts[0]?.measures.map((m) => m.isImplicit)).toEqual([true, false, false, true, false]);
  });

  it('accepts a bar closed by a backward repeat alone', () => {
    expect(build(furElise(q(3) + backward)).parts[0]?.measures[3]?.isImplicit).toBe(true);
  });

  it('accepts a bar closed by an ending discontinue alone', () => {
    expect(build(furElise(q(3) + endingDiscontinue)).parts[0]?.measures[3]?.isImplicit).toBe(true);
  });

  it('still rejects the same short bar when nothing in the file closes a section', () => {
    expect(code(furElise(q(3)))).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('a forward repeat or an ending start does not end a section', () => {
    expect(code(furElise(forward + q(3)))).toBe('MEASURE_DURATION_MISMATCH');
    expect(code(furElise(endingStart('1') + q(3)))).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('still rejects a repeat-closing bar that does not complete the pickup', () => {
    expect(code(furElise(q(2) + backward))).toBe('MEASURE_DURATION_MISMATCH');
    expect(code(furElise(q(4) + q(1) + backward))).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('still rejects a short repeat-closing bar when the file states no pickup', () => {
    expect(code(measureXml('1', ATTRS + q(4)) + measureXml('2', q(3) + backward) + measureXml('3', q(4)))).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('does not complete a pickup of an earlier section after a different time signature', () => {
    const time = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    expect(code(pickup + measureXml('1', q(4)) + measureXml('2', time + q(3)) + measureXml('3', q(2) + backward))).toBe('MEASURE_DURATION_MISMATCH');
  });

  it('still completes the pickup after the same time signature restated (D-045 amendment 5)', () => {
    const time = '<attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
    expect(build(pickup + measureXml('1', q(4)) + measureXml('2', time + q(4)) + measureXml('3', q(3) + backward)).parts[0]?.measures[3]?.isImplicit).toBe(true);
  });
});

describe('RawMeasure.sectionEnd', () => {
  const flags = (...bodies: string[]): boolean[] =>
    parseMusicXml(xml(bodies.map((b, i) => measureXml(String(i + 1), (i === 0 ? ATTRS : '') + q(4) + b)).join(''))).parts[0]?.measures.map((m) => m.sectionEnd === true) ?? [];

  it('is set by a backward repeat, an ending stop and an ending discontinue only', () => {
    expect(flags(backward, endingStop, endingDiscontinue, forward, endingStart('1'), '')).toEqual([true, true, true, false, false, false]);
  });
});
