// @vitest-environment happy-dom
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ThemeControl from '../ThemeControl.tsx';
import ThemeDecoration from '../ThemeDecoration.tsx';
import { THEME_IDS } from '../../state/themePreference.ts';
import type { ThemeId } from '../../state/themePreference.ts';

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

const radios = (): HTMLInputElement[] => [...container.querySelectorAll<HTMLInputElement>('input[type=radio]')];

describe('ThemeControl (D-064)', () => {
  it('offers the standard theme and the four seasonal themes as a labelled radio group', () => {
    act(() => root.render(createElement(ThemeControl, { value: 'default', onChange: () => undefined })));
    expect(container.querySelector('section')?.getAttribute('aria-label')).toBe('Appearance');
    expect(container.querySelector('legend')?.textContent).toBe('Theme');
    expect(radios().map((r) => r.value)).toEqual([...THEME_IDS]);
    expect([...container.querySelectorAll('label')].map((l) => l.textContent)).toEqual([
      'Solfa Studio',
      'Christmas',
      'Halloween',
      'Easter',
      'Holiday',
    ]);
    expect(radios().filter((r) => r.checked).map((r) => r.value)).toEqual(['default']);
    expect(new Set(radios().map((r) => r.name)).size).toBe(1);
  });
  it('marks the current theme and reports a choice', () => {
    const onChange = vi.fn<(t: ThemeId) => void>();
    act(() => root.render(createElement(ThemeControl, { value: 'easter', onChange })));
    expect(radios().filter((r) => r.checked).map((r) => r.value)).toEqual(['easter']);
    act(() => radios()[1]!.click());
    expect(onChange).toHaveBeenCalledWith('christmas');
  });
  it('is not printed', () => {
    act(() => root.render(createElement(ThemeControl, { value: 'default', onChange: () => undefined })));
    expect(container.querySelector('section')?.classList.contains('no-print')).toBe(true);
  });
});

describe('ThemeDecoration (D-064)', () => {
  it('renders nothing for the standard theme', () => {
    act(() => root.render(createElement(ThemeDecoration, { theme: 'default' })));
    expect(container.innerHTML).toBe('');
  });
  it.each(['christmas', 'halloween', 'easter', 'holiday'] as const)('renders a hidden, unprinted strip for %s', (theme) => {
    act(() => root.render(createElement(ThemeDecoration, { theme })));
    const strip = container.firstElementChild!;
    expect(strip.getAttribute('aria-hidden')).toBe('true');
    expect(strip.getAttribute('data-theme-deco')).toBe(theme);
    expect(strip.classList.contains('no-print')).toBe(true);
    expect(strip.children.length).toBe(0);
  });
});
