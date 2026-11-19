// @vitest-environment happy-dom
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BackToTop, { BACK_TO_TOP_THRESHOLD } from '../BackToTop.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../..`;

let container: HTMLElement;
let root: Root;
const scrollTo = vi.fn();

function scrollTop(y: number): void {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
}
const button = (): HTMLButtonElement | null => container.querySelector<HTMLButtonElement>('button.back-to-top');

beforeEach(() => {
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  scrollTo.mockClear();
  document.body.innerHTML = '<h1>Title</h1>';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(BackToTop)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('Back to Top (D-063)', () => {
  it('is hidden at the top and appears after scrolling down, then hides again at the top', () => {
    expect(button()).toBeNull();
    scrollTop(BACK_TO_TOP_THRESHOLD);
    expect(button()).toBeNull();
    scrollTop(BACK_TO_TOP_THRESHOLD + 1);
    expect(button()).not.toBeNull();
    scrollTop(0);
    expect(button()).toBeNull();
  });

  it('is a named, keyboard-reachable button that is left out of printing', () => {
    scrollTop(800);
    const b = button();
    expect(b?.getAttribute('aria-label')).toBe('Back to top');
    expect(b?.tagName).toBe('BUTTON');
    expect(b?.getAttribute('type')).toBe('button');
    expect(b?.tabIndex).toBe(0);
    expect(b?.classList.contains('no-print')).toBe(true);
    expect(b?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('scrolls smoothly to the top and moves focus to the page title', () => {
    window.matchMedia = ((q: string) => ({ matches: false, media: q })) as unknown as typeof window.matchMedia;
    scrollTop(900);
    act(() => button()?.click());
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(document.activeElement?.tagName).toBe('H1');
  });

  it('scrolls without animation when the user prefers reduced motion', () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q })) as unknown as typeof window.matchMedia;
    scrollTop(900);
    act(() => button()?.click());
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('is fixed at the bottom left, so it cannot meet the toolbar (right or centred) or the transport bar', () => {
    const css = fs.readFileSync(`${srcDir}/App.css`, 'utf8');
    const block = /\.back-to-top \{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(block).toMatch(/position:\s*fixed/);
    expect(block).toMatch(/left:\s*max\(1rem/);
    expect(block).not.toMatch(/right:/);
    expect(block).toMatch(/z-index:\s*8/); // below the toolbar (9) and the transport bar (10)
    expect(css).toMatch(/@media \(max-width: 39\.99rem\) \{\s*\.app--has-transport \.back-to-top \{\s*bottom:\s*calc\(4\.6rem/);
  });
});
