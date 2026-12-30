// @vitest-environment happy-dom
// The meter drawn at the start of the staff (D5): ordinary meters are drawn exactly as before, an additive meter as
// written ("3+2" over 8), and a composite meter (3/4 + 2/8) as its pairs, each stacked, with a plus between them.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import { layoutForPixels, layoutScore } from '../layoutScore.ts';

const eighths = (n: number): string => Array.from({ length: n }, () => '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type></note>').join('');
const meter = (inner: string): string => `<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time>${inner}</time><clef><sign>G</sign><line>2</line></clef></attributes>`;
const pair = (b: string | number, t: number): string => `<beats>${b}</beats><beat-type>${t}</beat-type>`;
const build = (inner: string, bar: string, bars = 2) =>
  buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', Array.from({ length: bars }, (_, i) => measureXml(String(i + 1), (i === 0 ? meter(inner) : '') + bar)).join('')) })));
const digest = (l: unknown): string => createHash('sha1').update(JSON.stringify(l)).digest('hex').slice(0, 12);
const timeOf = (s: ReturnType<typeof build>, width = 120) => layoutScore(s, { width }).systems[0]?.measures[0]?.staves[0]?.prefix.time;

describe('ordinary meters are drawn exactly as before', () => {
  // Digests of the whole layout (every position of every symbol) produced by the implementation before this change,
  // at a width of 120 and of 60 staff spaces. Common time is written 4/4 and cut time 2/2: the symbols are not drawn.
  const BEFORE: [string, string, number, string, string][] = [
    ['4/4', pair(4, 4), 8, '722c0e078200', '4ff6247043c1'],
    ['3/4', pair(3, 4), 6, '11da9483a0f7', '1153dab987a6'],
    ['6/8', pair(6, 8), 6, '6d20ceed948c', '255a6c68c85a'],
    ['2/2', pair(2, 2), 8, '7f7e8dd4a009', '5731a8e0c083'],
    ['common time', '<beats>4</beats><beat-type>4</beat-type>', 8, '722c0e078200', '4ff6247043c1'],
    ['cut time', pair(2, 2), 8, '7f7e8dd4a009', '5731a8e0c083'],
    ['5/8', pair(5, 8), 5, 'c567e0ae4903', 'c60f28362312'],
    ['7/8', pair(7, 8), 7, 'a4d43d2a8fc6', 'fc1abec2e037'],
  ];
  it.each(BEFORE)('%s', (_name, inner, eighthCount, wide, narrow) => {
    const s = build(inner, eighths(eighthCount));
    expect(digest(layoutScore(s, { width: 120 }))).toBe(wide);
    expect(digest(layoutScore(s, { width: 60 }))).toBe(narrow);
    expect(timeOf(s)).toMatchObject({ beats: expect.any(Number) });
    expect(timeOf(s)?.pairs).toBeUndefined();
    expect(timeOf(s)?.numerator).toBeUndefined();
  });
});

describe('additive and composite meters are drawn as written', () => {
  it('3+2/8 is "3+2" over 8, as before', () => {
    const t = timeOf(build(pair('3+2', 8), eighths(5)));
    expect(t).toMatchObject({ beats: 5, beatType: 8, numerator: '3+2' });
    expect(t?.pairs).toBeUndefined();
  });

  it('3/4 + 2/8 is two stacked pairs with a plus between them, not 8/8', () => {
    const t = timeOf(build(pair(3, 4) + pair(2, 8), eighths(8)));
    expect(t?.pairs?.map((p) => [p.numerator, p.beatType])).toEqual([['3', 4], ['2', 8]]);
    expect(t?.pluses).toHaveLength(1);
    expect(t?.pairs?.[0]?.x).toBeLessThan(t?.pluses?.[0] as number);
    expect(t?.pluses?.[0]).toBeLessThan(t?.pairs?.[1]?.x as number);
    expect(t).toMatchObject({ beats: 8, beatType: 8 });
  });

  it('keeps an additive pair inside a composite meter as written', () => {
    const t = timeOf(build(pair('3+2', 8) + pair(3, 4), eighths(11)));
    expect(t?.pairs?.map((p) => [p.numerator, p.beatType])).toEqual([['3+2', 8], ['3', 4]]);
  });

  it('fits a composite meter at 360 px wide, where the same bar written as 8/8 also fits', () => {
    const { layout, sp } = layoutForPixels(build(pair(3, 4) + pair(2, 8), eighths(8), 3), 360);
    expect(layout.width).toBeLessThanOrEqual(360 / sp + 1e-6);
    expect(sp).toBeGreaterThan(5.5);
  });
});
