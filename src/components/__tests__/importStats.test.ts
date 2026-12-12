// @vitest-environment happy-dom
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ImportStats, { IMPORT_STATS_NOTICE } from '../ImportStats.tsx';
import { IMPORT_STATS_STORAGE_KEY, recordFileImport } from '../../state/importStats.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(ImportStats)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function open(): void {
  const details = container.querySelector('details') as HTMLDetailsElement;
  act(() => {
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
  });
}

describe('ImportStats panel', () => {
  it('is collapsed, says the numbers stay on the device, and shows the counts when opened', () => {
    recordFileImport('a.mxl', null);
    recordFileImport('b.txt', 'FILE_UNSUPPORTED_EXTENSION');
    expect((container.querySelector('details') as HTMLDetailsElement).open).toBe(false);
    expect(container.textContent).toContain('Import statistics on this device');
    expect(container.textContent).toContain(IMPORT_STATS_NOTICE);
    open();
    expect(container.textContent).toContain('Files tried: 2. Opened: 1. Failed: 1.');
    expect(container.textContent).toContain('FILE_UNSUPPORTED_EXTENSION: 1');
    expect(container.textContent).not.toMatch(/a\.mxl|b\.txt/);
  });

  it('Clear removes the saved counts', () => {
    recordFileImport('a.mxl', null);
    open();
    const clear = [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Clear import statistics');
    expect(clear).toBeDefined();
    expect(clear!.textContent).toBe('Clear');
    act(() => clear!.click());
    expect(localStorage.getItem(IMPORT_STATS_STORAGE_KEY)).toBeNull();
    expect(container.textContent).toContain('Files tried: 0.');
  });
});
