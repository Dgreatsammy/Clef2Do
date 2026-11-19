// @vitest-environment happy-dom
// DOM of the fermata, barline, ending and navigation markings (D-055): drawn in the compact style only, kept
// when the style is switched, and never part of the compact text.
import { afterAll, describe, expect, it } from 'vitest';
import { loadSampleScore } from '../../../import/pipeline.ts';
import { compactRowText } from '../../../presentation/compactNotation.ts';
import { fixtureView, mountScoreView, viewOf } from '../../../presentation/__tests__/compactFixtures.ts';
import { barline, direction, fermata, four, q, restOf, viewOfBodies } from '../../../presentation/__tests__/markingsFixtures.ts';
import type { ScoreView } from '../../../presentation/scoreViewModel.ts';

const NEW_MARKUP = /fermata(?!s)|measure__marks|measure__volta|data-bar-|class="mark|mark__|measure--fermata|<svg/;

/** A score with every marking. */
function everything(): ScoreView {
  const bar = (inner: string, loc = 'right'): string => barline(inner, loc);
  return viewOfBodies([
    bar('<bar-style>heavy-light</bar-style><repeat direction="forward"/>', 'left') + direction('<segno/>', 'segno="s"') + four(fermata('upright')),
    bar('<ending number="1" type="start"/>', 'left') + q(fermata('inverted')) + q() + q() + q() + bar('<bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward" times="3"/>'),
    bar('<ending number="2" type="start"/>', 'left') + restOf(fermata('upright')) + bar('<bar-style>light-light</bar-style><ending number="2" type="stop"/>'),
    four() + direction('<words>D.S. al Coda</words>', 'dalsegno="s"') + direction('<words>To Coda</words>', 'tocoda="c"'),
    direction('<coda/>', 'coda="c"') + four() + bar('<bar-style>light-heavy</bar-style>'),
  ]);
}

const html = (view: ScoreView, style: 'standard' | 'compact'): string => {
  const m = mountScoreView(view, style);
  const out = m.container.innerHTML;
  m.unmount();
  return out;
};

describe('standard style draws none of the markings', () => {
  it('the bundled samples and a fully marked score have no marking markup', async () => {
    for (const name of ['alleluia', 'evening-song']) {
      const r = await loadSampleScore(name);
      if (!r.ok) throw new Error(r.error.message);
      expect(html(viewOf(r.value), 'standard')).not.toMatch(NEW_MARKUP);
    }
    const marked = html(everything(), 'standard');
    expect(marked).not.toMatch(NEW_MARKUP);
  });

  it('the samples show no marking notice in either style', async () => {
    for (const name of ['alleluia', 'evening-song']) {
      const r = await loadSampleScore(name);
      if (!r.ok) throw new Error(r.error.message);
      const v = viewOf(r.value);
      expect(v.notices.map((n) => n.kind)).not.toContain('fermatas');
      expect(v.notices.map((n) => n.kind)).not.toContain('navigation');
      expect(v.notices.map((n) => n.kind)).not.toContain('repeats');
    }
  });

  it('the playback notices appear in both styles for a marked score, as the only visible change', () => {
    const v = everything();
    for (const style of ['standard', 'compact'] as const) {
      const out = html(v, style);
      expect(out).toContain('does not hold them');
      // Repeats and navigation are followed since D-062; the notices say so instead of "not followed".
      expect(out).toContain('Playback follows them');
      expect(out).toContain('Playback follows the jumps they give');
    }
  });
});

describe('compact style draws the markings', () => {
  const m = mountScoreView(everything(), 'compact');
  const root = m.container;
  const measures = [...root.querySelectorAll('li.measure')];

  it('draws fermata glyphs above and below, with screen-reader text', () => {
    expect(root.querySelectorAll('svg.fermata--above')).toHaveLength(2);
    expect(root.querySelectorAll('svg.fermata--below')).toHaveLength(1);
    expect(root.querySelectorAll('svg.fermata[aria-hidden="true"]')).toHaveLength(3);
    const text = [...root.querySelectorAll('.sr-only')].map((e) => e.textContent);
    expect(text.filter((t) => t === 'fermata above')).toHaveLength(2);
    expect(text.filter((t) => t === 'fermata below')).toHaveLength(1);
    // The rest's fermata is on the rest token.
    expect(measures[2]?.querySelector('.note--rest svg.fermata--above')).not.toBeNull();
  });

  it('reserves the fermata strip for every beat of the measure', () => {
    expect(measures[0]?.classList.contains('measure--fermata-above')).toBe(true);
    expect(measures[1]?.classList.contains('measure--fermata-below')).toBe(true);
    expect(measures[3]?.className).toBe('measure');
  });

  it('classifies the bars per edge', () => {
    const edges = measures.map((li) => [li.getAttribute('data-bar-left'), li.getAttribute('data-bar-right')]);
    expect(edges).toEqual([
      ['repeat-start', 'none'],
      ['none', 'repeat-end'],
      ['none', 'double'],
      [null, null],
      ['none', 'final'],
    ]);
  });

  it('shows the repeat count, the volta labels and the navigation labels with their resolution', () => {
    expect(measures[1]?.querySelector('.mark--bar')?.textContent).toContain('3×');
    expect(measures[1]?.querySelector('.measure__volta-label')?.textContent).toBe('1.');
    expect(measures[2]?.querySelector('.measure__volta-label')?.textContent).toBe('2.');
    expect(measures[3]?.querySelector('.measure__volta')).toBeNull();
    expect(measures[0]?.querySelector('.mark--segno')?.textContent).toContain('Segno');
    const ds = measures[3]?.querySelector('.mark--dalsegno');
    expect(ds?.textContent).toContain('D.S. al Coda');
    expect(ds?.textContent).toContain('segno at measure 1');
    expect(ds?.querySelector('svg.mark__arrow')).not.toBeNull();
    expect(ds?.getAttribute('title')).toContain('→ segno at measure 1');
    expect(ds?.classList.contains('mark--start')).toBe(false);
    expect(measures[3]?.querySelector('.mark--tocoda')?.getAttribute('title')).toContain('→ coda at measure 5');
    expect(measures[4]?.querySelector('.mark--coda')?.textContent).toContain('Coda');
  });

  it('shows "destination not identified" and draws no link when the file gives none', () => {
    const v = viewOfBodies([four(), four() + direction('<words>D.S. al Fine</words>')]);
    const mm = mountScoreView(v, 'compact');
    const label = mm.container.querySelector('.mark--dalsegno');
    expect(label?.textContent).toContain('destination not identified');
    expect(label?.getAttribute('title')).toContain('destination not identified');
    expect(label?.textContent).not.toContain('→');
    expect(label?.querySelector('svg.mark__arrow')).toBeNull();
    mm.unmount();
  });

  it('keeps the compact text free of every marking', () => {
    const plain = viewOfBodies([four(), four(), four(), four(), four()]);
    const marked = everything();
    marked.measures.forEach((measure, i) => {
      const a = compactRowText(measure.rows[0]?.cells ?? []);
      // Measures 2 and 3 of the marked score hold other notes; compare the text shape: no marking words in it.
      expect(a).not.toMatch(/D\.S|Coda|Segno|fermata|3×|×|𝄐|[⌒]/i);
      if (i !== 1 && i !== 2) expect(a).toBe(compactRowText(plain.measures[i]?.rows[0]?.cells ?? []));
    });
  });

  it('prints every marking: nothing is hidden by inline style', () => {
    expect(root.innerHTML).not.toMatch(/display:\s*none|\shidden[=\s>]/);
  });

  afterAll(() => m.unmount());
});

describe('switching the style', () => {
  it('keeps the same view data and the markings appear and disappear', () => {
    const view = everything();
    const bars = view.measures.map((x) => x.bars);
    const marks = view.measures.map((x) => x.marks);
    const first = view.measures[0]?.rows[0]?.cells[0]?.items[0];
    const a = html(view, 'standard');
    const b = html(view, 'compact');
    const c = html(view, 'standard');
    expect(a).not.toMatch(NEW_MARKUP);
    expect(b).toMatch(NEW_MARKUP);
    expect(c.replace(/_r_\d+_/g, '_r_X_')).toBe(a.replace(/_r_\d+_/g, '_r_X_'));
    view.measures.forEach((x, i) => {
      expect(x.bars).toBe(bars[i]);
      expect(x.marks).toBe(marks[i]);
    });
    expect(view.measures[0]?.rows[0]?.cells[0]?.items[0]).toBe(first);
    expect(first?.fermata).toBe('above');
  });

  it('a plain compact score has no marking markup', () => {
    const v = fixtureView([[['C4:2', 'D4:2', 'E4:2', 'F4:2']]]);
    expect(html(v, 'compact')).not.toMatch(NEW_MARKUP);
  });
});
