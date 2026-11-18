// @vitest-environment happy-dom
// Compact rests: `_` plus the duration symbols, one token in the cell where the rest starts (D-053, D-054).
import { afterEach, describe, expect, it } from 'vitest';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { ATTRS, measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import { compactBeatTokens, compactRowText } from '../compactNotation.ts';
import type { ScoreView } from '../scoreViewModel.ts';
import { fixtureView, mountScoreView, viewOf } from './compactFixtures.ts';

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
});

const rows = (view: ScoreView): string[] => view.measures.map((m) => compactRowText(m.rows[0]?.cells ?? []));

describe('the six rest durations (divisions 2: 1 tick = half a crotchet)', () => {
  // [ticks, expected token, filler to complete the 8-tick 4/4 measure]
  const CASES: [number, string, string[]][] = [
    [1, '_.', ['C4:1', 'C4:6']],
    [2, '_:', ['C4:6']],
    [3, '_:.', ['C4:5']],
    [4, '_:-', ['C4:4']],
    [6, '_:-:', ['C4:2']],
    [8, '_:-:-', []],
  ];
  for (const [ticks, token, filler] of CASES) {
    it(`${ticks / 2} crotchets is ${token}`, () => {
      const view = fixtureView([[[`_:${ticks}`, ...filler]]]);
      const tokens = view.measures[0]?.rows[0]?.cells.flatMap(compactBeatTokens) ?? [];
      expect(tokens[0]?.kind).toBe('rest');
      expect(tokens[0] && tokens[0].letter + tokens[0].duration).toBe(token);
      expect(tokens[0]?.supported).toBe(true);
    });
  }

  it('a duration the rules do not define keeps the bracket fallback: _(5)', () => {
    // 6/4 measure = 12 ticks: a 5-crotchet rest (10 ticks) then a crotchet.
    const view = fixtureView([[['_:10', 'C4:2']]], { beats: 6 });
    expect(rows(view)).toEqual(['_(5)d:']);
    const token = compactBeatTokens(view.measures[0]?.rows[0]?.cells[0] ?? { beatIndex: 0, kind: 'empty', items: [], separator: '' })[0];
    expect(token?.supported).toBe(false);
  });
});

describe('rest positions', () => {
  it('prelude: a whole-bar rest from a real Score is one token _:-:-, and the held beats draw nothing', () => {
    const view = fixtureView([[['_:8'], ['C4:8']]]);
    expect(rows(view)).toEqual(['_:-:-', 'd:-:-']);
    const cells = view.measures[0]?.rows[0]?.cells ?? [];
    expect(cells.map((c) => c.kind)).toEqual(['rest', 'rest', 'rest', 'rest']);
    expect(cells.map((c) => compactBeatTokens(c).length)).toEqual([1, 0, 0, 0]);
  });

  it('a rest between notes sits at the beat where it starts', () => {
    const view = fixtureView([[['C4:2', '_:4', 'E4:2']]]);
    expect(rows(view)).toEqual(['d:_:-m:']);
    const cells = view.measures[0]?.rows[0]?.cells ?? [];
    expect(cells.map((c) => compactBeatTokens(c).map((t) => t.letter + t.duration).join(''))).toEqual(['d:', '_:-', '', 'm:']);
  });

  it('a 3-crotchet and a 4-crotchet rest produce exactly one token each', () => {
    const view = fixtureView([[['C4:2', '_:6'], ['_:8']]]);
    const tokens = view.measures.flatMap((m) => m.rows[0]?.cells.flatMap(compactBeatTokens) ?? []);
    expect(tokens.map((t) => t.letter + t.duration)).toEqual(['d:', '_:-:', '_:-:-']);
  });

  it('unresolved time keeps ? and is distinct from a rest', () => {
    const body = measureXml(
      '1',
      ATTRS +
        '<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>' +
        '<backup><duration>16</duration></backup>' +
        '<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type></note>' +
        '<forward><duration>8</duration></forward>',
    );
    const view = viewOf(buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano Alto'), parts: partXml('P1', body) }))));
    const text = compactRowText(view.measures[0]?.rows[1]?.cells ?? []);
    expect(text).toContain('?');
    expect(text).not.toContain('_');
  });
});

describe('rests in the DOM', () => {
  it('a long rest draws one token in the cell where it starts; held cells draw nothing', () => {
    const view = fixtureView([[['C4:2', '_:6']]]);
    const mounted = mountScoreView(view, 'compact');
    unmount = mounted.unmount;
    const cells = [...mounted.container.querySelectorAll('li.beat')];
    expect(cells.length).toBe(4);
    expect(cells.map((c) => c.querySelectorAll('.note').length)).toEqual([1, 1, 0, 0]);
    const restToken = cells[1]?.querySelector('.note--rest .note__text');
    expect(restToken?.textContent).toBe('_:-:');
    // The rest token is in the second beat cell (index 1), the cell where the rest starts.
    expect(cells[1]?.classList.contains('beat--rest')).toBe(true);
    expect([...mounted.container.querySelectorAll('.note__text')].map((n) => n.textContent).join('')).toBe('d:_:-:');
    expect(mounted.container.querySelectorAll('.note--rest').length).toBe(1);
    // The held cells say "rest" for screen readers only.
    expect(cells[2]?.textContent).toBe('rest');
    expect(cells[3]?.textContent).toBe('rest');
    expect(cells[1]?.querySelector('.sr-only')?.textContent).toBe('rest, 3 crotchets');
  });

  it('a rest is not an unresolved marker or an empty cell in the DOM', () => {
    const view = fixtureView([[['_:8']]]);
    const mounted = mountScoreView(view, 'compact');
    unmount = mounted.unmount;
    expect(mounted.container.querySelector('.beat__unresolved')).toBeNull();
    expect(mounted.container.querySelector('.note--rest')).not.toBeNull();
    expect(mounted.container.querySelector('.beat--empty')).toBeNull();
  });
});
