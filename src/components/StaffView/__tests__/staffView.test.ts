// @vitest-environment happy-dom
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadSampleScore } from '../../../import/pipeline.ts';
import type { Score } from '../../../music/types.ts';
import StaffView from '../StaffView.tsx';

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

async function alleluia(): Promise<Score> {
  const r = await loadSampleScore('alleluia');
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}

const show = (props: Parameters<typeof StaffView>[0]): void => act(() => root.render(createElement(StaffView, props)));

describe('StaffView', () => {
  it('draws clefs, key and time signatures, notes, rests and barlines for Alleluia', async () => {
    show({ score: await alleluia(), width: 900 });
    expect(container.querySelector('.staff-systems')?.getAttribute('aria-label')).toBe('Staff notation');
    expect(container.querySelectorAll('.staff-clef').length).toBeGreaterThanOrEqual(4);
    expect(container.querySelector('.staff-key-signature')?.getAttribute('data-count')).toBe('1');
    expect(container.querySelector('.staff-time-signature')?.getAttribute('data-beats')).toBe('4');
    expect(container.querySelectorAll('.staff-note').length).toBeGreaterThan(40);
    expect(container.querySelectorAll('.staff-rest').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.staff-barline').length).toBeGreaterThan(4);
    expect(container.querySelectorAll('.staff-bracket').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.staff-lyric').length).toBeGreaterThan(10);
    expect(container.querySelectorAll('.staff-stem').length).toBeGreaterThan(20);
  });
  it('labels every measure and carries measure and beat indices', async () => {
    const score = await alleluia();
    show({ score, width: 900 });
    const measures = [...container.querySelectorAll('.staff-measure')];
    expect(measures).toHaveLength(score.parts[0]!.measures.length);
    measures.forEach((m, i) => {
      expect(m.getAttribute('data-measure-index')).toBe(String(i));
      expect(m.getAttribute('aria-label')).toBe(`Measure ${m.getAttribute('data-measure-number')}`);
    });
    const n = container.querySelector('.staff-measure[data-measure-index="1"] .staff-note')!;
    expect(n.getAttribute('data-measure-index')).toBe('1');
    expect(n.getAttribute('data-beat-index')).toBe('0');
  });
  it('marks the notes of the playing beat and follows the position', async () => {
    const score = await alleluia();
    show({ score, width: 900, position: { measureIndex: 1, beatIndex: 2 } });
    const now = [...container.querySelectorAll('[aria-current="true"]')];
    expect(now.length).toBeGreaterThan(0);
    expect(now.every((e) => e.getAttribute('data-measure-index') === '1')).toBe(true);
    expect(now.some((e) => e.getAttribute('data-beat-index') === '2')).toBe(true);
    expect(container.querySelector('.staff-measure[data-measure-index="1"]')?.getAttribute('data-playing')).toBe('true');
    show({ score, width: 900, position: { measureIndex: 2, beatIndex: 0 } });
    const next = [...container.querySelectorAll('[aria-current="true"]')];
    expect(next.every((e) => e.getAttribute('data-measure-index') === '2')).toBe(true);
    show({ score, width: 900, position: null });
    expect(container.querySelectorAll('[aria-current="true"]')).toHaveLength(0);
  });
  it('draws only the selected parts and wraps to more systems when narrow', async () => {
    const score = await alleluia();
    show({ score, width: 900, partIndices: [0] });
    expect(container.querySelectorAll('.staff-lines')).toHaveLength(container.querySelectorAll('.staff-system').length);
    expect(container.querySelector('.staff-bracket')).toBeNull();
    const wide = container.querySelectorAll('.staff-system').length;
    show({ score, width: 300, partIndices: [0] });
    expect(container.querySelectorAll('.staff-system').length).toBeGreaterThan(wide);
  });
});

describe('StaffView keyboard and approximation notes (review follow-ups)', () => {
  it('picks a measure with Enter or Space on the focused measure and makes it a tab stop', async () => {
    const picked: number[] = [];
    show({ score: await alleluia(), width: 900, onMeasureSelect: (i) => picked.push(i) });
    const m = container.querySelector('.staff-measure[data-measure-index="2"]') as SVGGElement;
    expect(m.getAttribute('tabindex')).toBe('0');
    act(() => void m.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    act(() => void m.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })));
    act(() => void m.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true })));
    expect(picked).toEqual([2, 2]);
  });
  it('has no tab stops when nothing is selectable', async () => {
    show({ score: await alleluia(), width: 900 });
    expect(container.querySelector('.staff-measure')?.hasAttribute('tabindex')).toBe(false);
    expect(container.querySelector('.staff-view__note')).toBeNull();
  });
  it('says so when the score has tuplets', async () => {
    const score = { ...(await alleluia()), skippedNotes: { graceNotes: 0, cueNotes: 0, tuplets: 3 } };
    show({ score, width: 900 });
    expect(container.querySelector('.staff-view__note')?.textContent).toContain('3 notes and rests are in a tuplet');
  });
});
