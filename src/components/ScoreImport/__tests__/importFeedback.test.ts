// @vitest-environment happy-dom
// The import panel shows the step of a long import and, only when the import recovered from something, a warning.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ImportPanel from '../ImportPanel.tsx';
import type { ImportState } from '../../../state/importState.ts';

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

function render(status: ImportState['status'], extra: { progress?: string | null; warnings?: string[] } = {}): void {
  act(() => {
    root.render(
      createElement(ImportPanel, {
        status,
        source: { kind: 'file', label: 'song.musicxml' },
        error: null,
        hasScore: status === 'loaded',
        onImportFile: () => undefined,
        onImportSample: () => undefined,
        ...extra,
      }),
    );
  });
}
const statusText = (): string => (container.querySelector('.import__status')?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('progress while importing', () => {
  it('shows the step beside "Loading…" in the live region, with an accessible indeterminate progress bar', () => {
    render('loading', { progress: 'Reading the parts (3 of 12)…' });
    expect(statusText()).toBe('Loading song.musicxml… Reading the parts (3 of 12)…');
    const bar = container.querySelector('progress');
    expect(bar?.getAttribute('aria-label')).toBe('Importing the score');
    expect(bar?.hasAttribute('value')).toBe(false);
    expect(container.querySelector('.import__status')?.getAttribute('aria-live')).toBe('polite');
  });

  it('hides the changing count from the live region, so the phase is announced once', () => {
    render('loading', { progress: 'Reading the parts (3 of 12)…' });
    const live = container.querySelector('.import__status p') as HTMLElement;
    const spoken = Array.from(live.childNodes)
      .filter((n) => !(n instanceof HTMLElement && n.getAttribute('aria-hidden') === 'true'))
      .map((n) => n.textContent)
      .join('');
    expect(spoken).toBe('Loading song.musicxml… Reading the parts…');
    expect(live.querySelector('[aria-hidden="true"]')?.textContent).toBe(' (3 of 12)');
    // Another part: the spoken text is the same, only the hidden count moves.
    render('loading', { progress: 'Reading the parts (4 of 12)…' });
    expect((container.querySelector('.import__status p') as HTMLElement).textContent).toBe('Loading song.musicxml… Reading the parts (4 of 12)…');
  });

  it('shows no bar and no step when nothing is loading', () => {
    render('loaded', { progress: 'stale' });
    expect(container.querySelector('progress')).toBeNull();
    expect(statusText()).toBe('Loaded song.musicxml.');
  });
});

describe('the encoding warning', () => {
  const text = 'This file declares a text encoding that this browser cannot read ("x"). It was read as UTF-8, so some accented letters may look wrong.';

  it('is shown after a score that needed it, as plain text outside the error box', () => {
    render('loaded', { warnings: [text] });
    const warning = container.querySelector('[data-testid="import-warning"]');
    expect(warning?.textContent).toBe(text);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('is absent for a score that decoded correctly', () => {
    render('loaded');
    expect(container.querySelector('[data-testid="import-warning"]')).toBeNull();
    render('loaded', { warnings: [] });
    expect(container.querySelector('[data-testid="import-warning"]')).toBeNull();
  });

  it('is hidden while another import is loading', () => {
    render('loading', { warnings: [text] });
    expect(container.querySelector('[data-testid="import-warning"]')).toBeNull();
  });
});
