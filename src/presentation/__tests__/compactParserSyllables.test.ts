// The compact parser reads the approved chromatic syllables longest first (D-054).
import { describe, expect, it } from 'vitest';
import { parseCompactNotation } from '../compactNotation.ts';

const parse = (text: string): [string, number, boolean][] => {
  const r = parseCompactNotation(text);
  if (!r.ok) throw new Error(`${r.at}: ${r.reason}`);
  return r.events.map((e) => [e.letter, e.crotchets.num / e.crotchets.den, e.rest]);
};

describe('chromatic syllables', () => {
  it('reads every approved syllable with its duration', () => {
    expect(parse('de:ri:fi:se:le:moh:loh:toh:')).toEqual(
      ['de', 'ri', 'fi', 'se', 'le', 'moh', 'loh', 'toh'].map((s) => [s, 1, false]),
    );
  });

  it('moh: is lowered Mi with 1 crotchet, not m followed by oh', () => {
    expect(parse('moh:')).toEqual([['moh', 1, false]]);
    expect(parse('moh:-')).toEqual([['moh', 2, false]]);
  });

  it('me: is raised Mi with its duration, not m followed by e (D-102)', () => {
    expect(parse('me:')).toEqual([['me', 1, false]]);
    expect(parse('me,:-')).toEqual([['me', 2, false]]);
    expect(parse("m:me.f:me':")).toEqual([['m', 1, false], ['me', 0.5, false], ['f', 1, false], ['me', 1, false]]);
    expect(parse('de:ri:me:fi:se:le:')).toEqual(['de', 'ri', 'me', 'fi', 'se', 'le'].map((s) => [s, 1, false]));
    // 'm' then a stray 'e' is still an error at the 'e'
    expect(parseCompactNotation('m:e:')).toMatchObject({ ok: false, at: 2 });
  });

  it('le: is le, not l followed by e', () => {
    expect(parse('le:')).toEqual([['le', 1, false]]);
    expect(parse('l:')).toEqual([['l', 1, false]]);
  });

  it('loh and toh are read whole', () => {
    expect(parse('loh.toh:.')).toEqual([['loh', 0.5, false], ['toh', 1.5, false]]);
  });

  it('ambiguous runs: s:moh:le.d: and de:d:', () => {
    expect(parse('s:moh:le.d:')).toEqual([['s', 1, false], ['moh', 1, false], ['le', 0.5, false], ['d', 1, false]]);
    expect(parse('de:d:fi.f.')).toEqual([['de', 1, false], ['d', 1, false], ['fi', 0.5, false], ['f', 0.5, false]]);
  });

  it('plain letters, rests and all six durations still parse as before', () => {
    expect(parse('d.r:m:.f:-s:-:l:-:-_:-:-')).toEqual([
      ['d', 0.5, false], ['r', 1, false], ['m', 1.5, false], ['f', 2, false], ['s', 3, false], ['l', 4, false], ['_', 4, true],
    ]);
  });

  it('unknown or unapproved syllables are rejected at their index, never skipped', () => {
    for (const [text, at] of [['ta:', 1], ['ra:', 1], ['so:', 1], ['re:', 1], ['tah:', 1], ['di:', 1], ['d:ta:', 3]] as const) {
      const r = parseCompactNotation(text);
      expect(r.ok, text).toBe(false);
      if (!r.ok) expect(r.at, text).toBe(at);
    }
  });

  it('a syllable with no duration, and a duration with no syllable, are errors', () => {
    expect(parseCompactNotation('moh')).toMatchObject({ ok: false, at: 3 });
    expect(parseCompactNotation('de')).toMatchObject({ ok: false, at: 2 });
    expect(parseCompactNotation(':moh:')).toMatchObject({ ok: false, at: 0 });
  });

  it('unsupported durations keep the bracket fallback after a chromatic syllable', () => {
    expect(parse('toh(5)')).toEqual([['toh', 5, false]]);
  });
});
