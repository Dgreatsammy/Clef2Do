// @vitest-environment happy-dom
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SuggestFeature, { SUGGEST_OFFLINE_TEXT } from '../SuggestFeature.tsx';
import { SUGGEST_FEATURE_URL } from '../../share/externalLinks.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The repo has no Node type definitions, so node:fs is loaded dynamically (as compactCss.test.ts does).
interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../..`;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(SuggestFeature)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function link(): HTMLAnchorElement {
  const a = container.querySelector('a');
  if (a === null) throw new Error('no link');
  return a;
}
function setOnline(value: boolean): void {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
}
function click(): boolean {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  act(() => {
    link().dispatchEvent(event);
  });
  return event.defaultPrevented;
}

describe('SuggestFeature', () => {
  it('renders a labelled link to the exact Tally URL, opened safely in a new tab', () => {
    expect(SUGGEST_FEATURE_URL).toBe('https://tally.so/r/4a7O8r');
    const a = link();
    expect(a.getAttribute('href')).toBe('https://tally.so/r/4a7O8r');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    expect(a.textContent).toContain('Feature Requests & Feedback');
    expect(a.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.textContent).toContain(
      'Have an idea, found a problem or want to share your experience? Help us make Clef2Do better.',
    );
    expect(container.querySelector('.no-print')).not.toBeNull();
    expect(container.querySelector('iframe, form, input')).toBeNull();
  });

  it('lets the browser follow the link when online, with no message', () => {
    setOnline(true);
    expect(click()).toBe(false);
    expect(container.querySelector('[role="status"]')?.textContent).toBe('');
  });

  it('blocks navigation and says nothing was sent when offline, then clears on reconnect', () => {
    setOnline(false);
    expect(click()).toBe(true);
    const status = container.querySelector('[role="status"]');
    expect(status?.textContent).toBe(SUGGEST_OFFLINE_TEXT);
    expect(status?.textContent).not.toMatch(/thank|submitted successfully|sent!/i);
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(container.querySelector('[role="status"]')?.textContent).toBe('');
  });

  it('makes no network request on render', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    act(() => root.render(createElement(SuggestFeature)));
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('is placed in the app footer', () => {
    const app = fs.readFileSync(`${srcDir}/App.tsx`, 'utf8');
    const footer = app.slice(app.indexOf('<footer'), app.indexOf('</footer>'));
    expect(footer).toContain('<SuggestFeature />');
  });

  it('keeps the live region rendered while empty so later text is announced', () => {
    const css = fs.readFileSync(`${srcDir}/App.css`, 'utf8');
    const rule = css.slice(css.indexOf('.suggest__status:empty'), css.indexOf('/* ---------- Shared'));
    expect(rule).not.toMatch(/display:\s*none/);
    const status = container.querySelector('[role="status"]');
    expect(status?.getAttribute('aria-live')).toBe('polite');
  });

  it('names the link with the new-tab and internet notice', () => {
    expect(link().querySelector('.sr-only')?.textContent).toBe(' (opens a website in a new tab; needs internet)');
  });
});
