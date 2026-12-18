// @vitest-environment happy-dom
// Regression (pilot hardening P1-1): a failed library load left its red alert on screen after a later
// successful load from another source (sample, file or library). Each source kept its own error state.
// D-106: the library lives on its own page, so the alert belongs to that page visit. It is dropped when another
// load starts, and a new visit (remount) starts clean. The other sources load on the Practise page.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MusicLibrary from '../MusicLibrary.tsx';
import { clearCatalogueCache } from '../../../library/libraryClient.ts';
import { importReducer, initialImportState } from '../../../state/importState.ts';
import type { ImportSource } from '../../../state/importState.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BYTES: Uint8Array<ArrayBuffer> = new Uint8Array([80, 75, 3, 4, 1, 2, 3, 4, 5]);
const LIBRARY_FAILURE = 'Could not load this score. It needs internet the first time. Check your connection and try again.';

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

function catalogue(sha: string): string {
  const entry = {
    id: 'christbaum',
    title: 'Christbaum',
    altTitles: [],
    composer: 'Peter Cornelius',
    lyricist: null,
    arranger: null,
    translator: null,
    tune: null,
    category: ['Christmas'],
    key: '1 sharp',
    keyChanges: false,
    format: 'MXL',
    parts: 'Voice, Piano',
    partCount: 2,
    satb: false,
    file: `christbaum-${sha.slice(0, 8)}.mxl`,
    bytes: BYTES.length,
    sha256: sha,
    fileRights: 'CC0',
    source: {
      name: 'Example',
      repoUrl: 'https://example.test/repo',
      commit: 'a'.repeat(40),
      path: 'a/b.mxl',
      permalink: 'https://example.test/blob/file',
      licence: 'CC0 1.0',
      licenceUrl: 'https://example.test/cc0',
      attribution: 'Attribution.',
    },
  };
  return JSON.stringify({ version: 1, generatedBy: 'test', count: 1, totalBytes: 1, entries: [entry] });
}

let container: HTMLElement;
let root: Root;
let online: boolean;
let sha = '';

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

beforeEach(async () => {
  clearCatalogueCache();
  sha = await sha256(BYTES);
  online = true;
  vi.stubGlobal('fetch', (url: string) => {
    if (url.endsWith('library/catalogue.json')) return Promise.resolve(new Response(catalogue(sha)));
    return online ? Promise.resolve(new Response(BYTES)) : Promise.reject(new TypeError('offline'));
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const src = (label: string, kind: ImportSource['kind'] = 'file'): ImportSource => ({ kind, label });
let loads: File[];

function page() {
  return createElement(MusicLibrary, { beginLoad: () => ({ isCurrent: () => true, load: async (f: File) => { loads.push(f); return true; } }) });
}

async function render(): Promise<void> {
  await act(async () => {
    root.render(page());
  });
  await settle();
}

const alerts = (): string[] => Array.from(container.querySelectorAll('[role="alert"]')).map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim());
const loadButton = (): HTMLButtonElement => container.querySelector('button.library__load') as HTMLButtonElement;

async function pressLoad(): Promise<void> {
  await act(async () => {
    loadButton().click();
  });
  await settle();
}

describe('a library failure that a later successful load makes obsolete', () => {
  it('is shown while it is still relevant', async () => {
    loads = [];
    await render();
    online = false;
    await pressLoad();
    expect(alerts()).toEqual([LIBRARY_FAILURE]);
    // Unrelated re-render: still shown.
    await render();
    expect(alerts()).toEqual([LIBRARY_FAILURE]);
    expect(loads).toHaveLength(0);
  });

  it('does not come back after the library retries and succeeds', async () => {
    loads = [];
    await render();
    online = false;
    await pressLoad();
    online = true;
    await pressLoad();
    expect(alerts()).toEqual([]);
    expect(loads).toHaveLength(1);
  });

  it('is gone on a new visit to the page', async () => {
    loads = [];
    await render();
    online = false;
    await pressLoad();
    expect(alerts()).toEqual([LIBRARY_FAILURE]);
    await act(async () => root.render(createElement('div')));
    await render();
    expect(alerts()).toEqual([]);
  });
});

describe('import state: a failed import followed by a successful load', () => {
  it('clears the file error on success, so no source keeps an obsolete error', () => {
    const failedSource = src('bad.xml');
    let state = importReducer(initialImportState, { type: 'start', requestId: 1, source: failedSource });
    state = importReducer(state, { type: 'failure', requestId: 1, error: { code: 'XML_MALFORMED', message: 'm' } });
    expect(state.error).not.toBeNull();
    const goodSource = src('Amazing Grace');
    state = importReducer(state, { type: 'start', requestId: 2, source: goodSource });
    expect(state.error).toBeNull();
    state = importReducer(state, { type: 'success', requestId: 2, score: {} as never, view: {} as never });
    expect(state.status).toBe('loaded');
    expect(state.error).toBeNull();
    expect(state.loadedSource).toBe(goodSource);
  });
});
