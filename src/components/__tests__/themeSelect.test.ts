// @vitest-environment happy-dom
// The phone form of the theme control (a <select>) and its CSS contract. The radio group stays for tablet and desktop.
import { createElement, act } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ThemeControl from '../ThemeControl.tsx';
import { THEME_IDS, THEME_LABELS, THEME_STORAGE_KEY, useTheme } from '../../state/themePreference.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const appCss = fs
  .readFileSync(`${(import.meta as ImportMeta & { dirname: string }).dirname}/../../App.css`, 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

function Harness(): ReactElement {
  const [theme, setTheme] = useTheme();
  return createElement(ThemeControl, { value: theme, onChange: setTheme });
}

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(Harness)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const select = (): HTMLSelectElement => container.querySelector('select')!;
const radios = (): HTMLInputElement[] => [...container.querySelectorAll<HTMLInputElement>('input[type=radio]')];
const checked = (): string[] => radios().filter((r) => r.checked).map((r) => r.value);

describe('theme select (phone form)', () => {
  it('has the same values and labels, in the same order, as the radio group', () => {
    const options = [...select().options];
    expect(options.map((o) => o.value)).toEqual(radios().map((r) => r.value));
    expect(options.map((o) => o.value)).toEqual([...THEME_IDS]);
    expect(options.map((o) => o.textContent)).toEqual(THEME_IDS.map((id) => THEME_LABELS[id]));
    expect(options.map((o) => o.textContent)).toEqual([...container.querySelectorAll('label.theme-control__option')].map((l) => l.textContent));
  });

  it('is labelled "Theme"', () => {
    const labelId = select().getAttribute('aria-labelledby')!;
    expect(container.querySelector(`[id="${labelId}"]`)?.textContent).toBe('Theme');
  });

  it('changing the select applies and persists the theme and updates the radio group', () => {
    expect(select().value).toBe('default');
    act(() => {
      select().value = 'halloween';
      select().dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('halloween');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('halloween');
    expect(checked()).toEqual(['halloween']);
    expect(select().value).toBe('halloween');
  });

  it('choosing a radio updates the select and returns to the standard theme without an attribute', () => {
    act(() => radios()[2]!.click());
    expect(document.documentElement.getAttribute('data-theme')).toBe('halloween');
    expect(select().value).toBe('halloween');
    act(() => radios()[0]!.click());
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(select().value).toBe('default');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('default');
  });

  it('is not printed', () => {
    expect(container.querySelector('.theme-select')?.classList.contains('no-print')).toBe(true);
  });
});

describe('theme select CSS contract', () => {
  /** Top-level rules outside any media query, then the body of the phone media query. */
  const phoneStart = appCss.indexOf('@media (max-width: 39.99rem) {', appCss.indexOf('.theme-select {'));
  const phoneBlock = ((): string => {
    let depth = 0;
    for (let i = appCss.indexOf('{', phoneStart); i < appCss.length; i++) {
      if (appCss[i] === '{') depth++;
      else if (appCss[i] === '}' && --depth === 0) return appCss.slice(phoneStart, i + 1);
    }
    throw new Error('unterminated phone block');
  })();
  const outside = appCss.replace(phoneBlock, '');
  const body = (css: string, selector: string): string => {
    const m = new RegExp(`(?:^|\\n)\\s*${selector.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css);
    if (m === null) throw new Error(`no rule for ${selector}`);
    return m[1] ?? '';
  };

  it('the select form is hidden by default', () => {
    expect(body(outside, '.theme-select')).toMatch(/display:\s*none/);
  });
  it('at the phone breakpoint it is shown and the radio group is hidden', () => {
    expect(body(phoneBlock, '.theme-select')).toMatch(/display:\s*flex/);
    expect(body(phoneBlock, '.tools--appearance')).toMatch(/display:\s*none/);
  });
  it('the radio group is not hidden outside the phone breakpoint', () => {
    expect(outside).not.toMatch(/\.tools--appearance\s*\{[^}]*display:\s*none/);
  });
  it('the select is at least 44 px tall and keeps a visible focus outline', () => {
    const select = body(phoneBlock, '.theme-select__select');
    expect(select).toMatch(/min-height:\s*44px/);
    expect(select).not.toMatch(/outline:\s*(none|0)/);
    expect(body(phoneBlock, '.theme-select__select:focus-visible')).toMatch(/outline:\s*3px solid var\(--focus\)/);
  });
  it('uses no literal colours', () => {
    expect(phoneBlock + body(outside, '.theme-select')).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });
});
