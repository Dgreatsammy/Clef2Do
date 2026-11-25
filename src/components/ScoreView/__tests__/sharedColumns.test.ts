// @vitest-environment happy-dom
// Standard style (D-076): the scroll box of a measure carries the beat count, so the stylesheet can lay every part
// row on one shared column grid. Compact style keeps its own column template and gets no such property.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadSampleScore } from '../../../import/pipeline.ts';
import { solfaForScore } from '../../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../../presentation/conventions.ts';
import { buildScoreView } from '../../../presentation/scoreViewModel.ts';
import MeasureBlock from '../MeasureBlock.tsx';
import type { NotationStyle } from '../../../presentation/compactNotation.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(notation: NotationStyle): Promise<HTMLElement> {
  const result = await loadSampleScore('alleluia');
  if (!result.ok) throw new Error(result.error.message);
  const view = buildScoreView(result.value, solfaForScore(result.value), DEFAULT_CONVENTIONS);
  const measure = view.measures[0];
  if (measure === undefined) throw new Error('no measure');
  act(() => root.render(createElement('ol', null, createElement(MeasureBlock, { measure, activeBeat: null, notation }))));
  const scroll = container.querySelector<HTMLElement>('.measure__scroll');
  if (scroll === null) throw new Error('no scroll box');
  return scroll;
}

describe('shared beat columns (D-076)', () => {
  it('standard: the scroll box carries --beats, equal to the cells of its widest row', async () => {
    const scroll = await render('standard');
    const widest = Math.max(...[...scroll.querySelectorAll('.row__cells')].map((cells) => cells.children.length));
    expect(widest).toBeGreaterThan(0);
    expect(scroll.style.getPropertyValue('--beats')).toBe(String(widest));
  });

  it('compact: the scroll box gets no --beats and each row keeps its own template', async () => {
    const scroll = await render('compact');
    expect(scroll.style.getPropertyValue('--beats')).toBe('');
    expect(container.querySelector<HTMLElement>('.row__cells')?.style.gridTemplateColumns).not.toBe('');
  });
});
