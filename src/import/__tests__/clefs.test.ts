// @vitest-environment happy-dom
// Clefs (D-070): read from <attributes>, carried to each measure, and chosen per staff for voices split from a staff.
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { transposeScore } from '../../music/transpose.ts';
import { measureXml, noteXml, partXml, restXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';
import type { Score } from '../../music/types.ts';

const DIV = '<divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>';
const clef = (sign: string, line?: number, extra = '', number?: number): string =>
  `<clef${number === undefined ? '' : ` number="${number}"`}><sign>${sign}</sign>${line === undefined ? '' : `<line>${line}</line>`}${extra}</clef>`;
const attrs = (inner: string): string => `<attributes>${inner}</attributes>`;
const four = noteXml() + noteXml() + noteXml() + noteXml();
const one = (measures: string): string => scoreXml({ list: scorePartXml('P1', 'Part'), parts: partXml('P1', measures) });
const build = (xml: string): Score => buildScore(parseMusicXml(xml));

describe('reading a clef', () => {
  it.each([
    ['G', 2, 0, { sign: 'G', line: 2, octaveChange: 0 }],
    ['F', 4, 0, { sign: 'F', line: 4, octaveChange: 0 }],
    ['C', 3, 0, { sign: 'C', line: 3, octaveChange: 0 }],
    ['C', 4, 0, { sign: 'C', line: 4, octaveChange: 0 }],
  ])('%s clef on line %s', (sign, line, _o, expected) => {
    const s = build(one(measureXml('1', attrs(DIV + clef(sign, line)) + four)));
    expect(s.parts[0]?.measures[0]?.clef).toEqual(expected);
    expect(s.parts[0]?.measures[0]?.clefChanges).toBeUndefined();
  });

  it('keeps clef-octave-change', () => {
    const s = build(one(measureXml('1', attrs(DIV + clef('G', 2, '<clef-octave-change>-1</clef-octave-change>')) + four)));
    expect(s.parts[0]?.measures[0]?.clef).toEqual({ sign: 'G', line: 2, octaveChange: -1 });
  });

  it('gives G, F and C their usual line when <line> is absent', () => {
    const s = build(one(measureXml('1', attrs(DIV + clef('F')) + four)));
    expect(s.parts[0]?.measures[0]?.clef).toEqual({ sign: 'F', line: 4, octaveChange: 0 });
  });

  it('keeps percussion, TAB, none and unknown signs without throwing', () => {
    for (const sign of ['percussion', 'TAB', 'none', 'jianpu', 'Z']) {
      const s = build(one(measureXml('1', attrs(DIV + clef(sign)) + four)));
      expect(s.parts[0]?.measures[0]?.clef).toEqual({ sign, line: null, octaveChange: 0 });
    }
  });

  it('ignores a clef with no sign or a bad number, and treats a bad line as absent', () => {
    const s = build(
      one(measureXml('1', attrs(DIV + '<clef><line>2</line></clef>' + clef('G', undefined, '', 0) + '<clef><sign>G</sign><line>x</line></clef>') + four)),
    );
    expect(s.parts[0]?.measures[0]?.clef).toEqual({ sign: 'G', line: 2, octaveChange: 0 });
  });

  it('leaves the clef absent when the file gives none', () => {
    const s = build(one(measureXml('1', attrs(DIV) + four)));
    expect(s.parts[0]?.measures[0]).not.toHaveProperty('clef');
    expect(s.parts[0]?.measures[0]).not.toHaveProperty('clefChanges');
    expect(parseMusicXml(one(measureXml('1', attrs(DIV) + four))).parts[0]?.measures[0]).not.toHaveProperty('clefs');
  });
});

describe('a clef through the measures', () => {
  const xml = one(
    measureXml('1', attrs(DIV + clef('G', 2)) + four) +
      measureXml('2', four) +
      measureXml('3', noteXml() + noteXml() + attrs(clef('F', 4)) + noteXml() + noteXml()) +
      measureXml('4', four) +
      measureXml('5', four + attrs(clef('G', 2))) +
      measureXml('6', four),
  );
  const ms = build(xml).parts[0]?.measures ?? [];

  it('is inherited by later measures', () => {
    expect(ms[1]?.clef?.sign).toBe('G');
    expect(ms[1]?.clefChanges).toBeUndefined();
  });

  it('records a change between notes with its event index, and the clef at the start of that measure', () => {
    expect(ms[2]?.clef?.sign).toBe('G');
    expect(ms[2]?.clefChanges).toEqual([{ eventIndex: 2, clef: { sign: 'F', line: 4, octaveChange: 0 } }]);
  });

  it('carries the changed clef into the next measure', () => {
    expect(ms[3]?.clef?.sign).toBe('F');
    expect(ms[3]?.clefChanges).toBeUndefined();
  });

  it('applies a clef after the last note from the next measure', () => {
    expect(ms[4]?.clef?.sign).toBe('F');
    expect(ms[4]?.clefChanges).toBeUndefined();
    expect(ms[5]?.clef?.sign).toBe('G');
  });

  it('applies a clef given in an otherwise empty first measure', () => {
    const s = build(one(measureXml('1', attrs(DIV + clef('F', 4)) + restXml('', 16, 'whole'))));
    expect(s.parts[0]?.measures[0]?.clef?.sign).toBe('F');
  });
});

describe('a two-staff part split into voices', () => {
  const n = (staff: number, voice: string, step: string): string =>
    `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>16</duration><voice>${voice}</voice><type>whole</type><staff>${staff}</staff></note>`;
  const backup = '<backup><duration>16</duration></backup>';
  const choir = (m2: string): string =>
    one(
      measureXml(
        '1',
        attrs(`${DIV}<staves>2</staves>${clef('G', 2, '', 1)}${clef('F', 4, '', 2)}`) + n(1, '1', 'C') + backup + n(1, '2', 'E') + backup + n(2, '3', 'G') + backup + n(2, '4', 'C'),
      ) + measureXml('2', m2),
    );

  it('gives treble to the soprano and alto voices and bass to the tenor and bass voices', () => {
    const s = build(choir(n(1, '1', 'D') + backup + n(1, '2', 'F') + backup + n(2, '3', 'A') + backup + n(2, '4', 'D')));
    expect(s.parts.map((p) => p.split?.staff)).toEqual([1, 1, 2, 2]);
    expect(s.parts.map((p) => p.measures[0]?.clef?.sign)).toEqual(['G', 'G', 'F', 'F']);
    expect(s.parts.map((p) => p.measures[1]?.clef?.sign)).toEqual(['G', 'G', 'F', 'F']);
  });

  it('changes the clef of one staff only', () => {
    const second = attrs(clef('G', 2, '', 2)) + n(1, '1', 'D') + backup + n(1, '2', 'F') + backup + n(2, '3', 'A') + backup + n(2, '4', 'D');
    const s = build(choir(second));
    expect(s.parts.map((p) => p.measures[1]?.clef?.sign)).toEqual(['G', 'G', 'G', 'G']);
    expect(s.parts.map((p) => p.measures[0]?.clef?.sign)).toEqual(['G', 'G', 'F', 'F']);
  });

  it('uses a mid-measure staff clef for that staff only', () => {
    const second =
      n(1, '1', 'D') + backup + n(1, '2', 'F') + backup + n(2, '3', 'A') + backup + n(2, '4', 'D');
    const half = (staff: number): string =>
      `<note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><voice>${staff === 1 ? '1' : '3'}</voice><type>half</type><staff>${staff}</staff></note>`;
    const xml = one(
      measureXml(
        '1',
        attrs(`${DIV}<staves>2</staves>${clef('G', 2, '', 1)}${clef('F', 4, '', 2)}`) +
          half(1) + attrs(clef('F', 4, '', 1)) + half(1) + backup + half(2) + half(2),
      ) + measureXml('2', second),
    );
    const s = build(xml);
    expect(s.parts[0]?.measures[0]?.clefChanges).toEqual([{ eventIndex: 1, clef: { sign: 'F', line: 4, octaveChange: 0 } }]);
    expect(s.parts[1]?.measures[0]).not.toHaveProperty('clefChanges');
    expect(s.parts[0]?.measures[1]?.clef?.sign).toBe('F');
  });
});

describe('transposeScore', () => {
  it('keeps the clefs of every measure', () => {
    const xml = one(
      measureXml('1', attrs(DIV + '<key><fifths>0</fifths></key>' + clef('G', 2, '<clef-octave-change>-1</clef-octave-change>')) + four) +
        measureXml('2', noteXml() + attrs(clef('F', 4)) + noteXml() + noteXml() + noteXml()),
    );
    const score = build(xml);
    const moved = transposeScore(score, 2);
    expect(moved).not.toBeNull();
    if (moved === null) return;
    expect(moved.parts[0]?.measures[0]?.activeKey.fifths).not.toBe(0);
    const clefs = (s: Score): unknown => s.parts.map((p) => p.measures.map((m) => [m.clef, m.clefChanges]));
    expect(clefs(moved)).toEqual(clefs(score));
  });
});
