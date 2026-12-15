// @vitest-environment happy-dom
// Regression (pilot hardening P1-1): a failed library load left its red alert on screen after a later
// successful load from another source (sample, file or library). Each source kept its own error state.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ImportPanel from '../ImportPanel.tsx';
import { clearCatalogueCache } from '../../../library/libraryClient.ts';
import { importReducer, initialImportState } from '../../../state/importState.ts';
import type { ImportSource, ImportState } from '../../../state/importState.ts';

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

function panel(over: Partial<{ status: ImportState['status']; error: ImportState['error']; source: ImportSource | null; shown: ImportSource | null }>) {
  return createElement(ImportPanel, {
    status: over.status ?? 'idle',
    source: over.source ?? null,
    error: over.error ?? null,
    hasScore: over.shown != null,
    shownSource: over.shown ?? null,
    onImportFile: () => {},
    onImportSample: () => {},
  } as never);
}

async function render(over: Parameters<typeof panel>[0]): Promise<void> {
  await act(async () => {
    root.render(panel(over));
  });
  await settle();
}

const alerts = (): string[] => Array.from(container.querySelectorAll('[role="alert"]')).map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim());
const loadButton = (): HTMLButtonElement => container.querySelector('button.library__load') as HTMLButtonElement;

async function failLibraryLoad(): Promise<void> {
  online = false;
  await act(async () => {
    loadButton().click();
  });
  await settle();
}

/** A score is already on screen and the guide is still open, as after a library load (D-088). */
async function withScoreShown(shown: ImportSource): Promise<void> {
  await render({});
  await act(async () => {
    loadButton().click();
  });
  await settle();
  await render({ status: 'loaded', source: shown, shown });
}

describe('a library failure that a later successful load makes obsolete', () => {
  it('is shown while it is still relevant', async () => {
    await render({});
    await failLibraryLoad();
    expect(alerts()).toEqual([LIBRARY_FAILURE]);
    // Unrelated re-render with the same score on screen: still shown.
    await render({});
    expect(alerts()).toEqual([LIBRARY_FAILURE]);
  });

  it('is cleared when a sample loads afterwards', async () => {
    await withScoreShown(src('Christbaum.mxl'));
    await failLibraryLoad();
    expect(alerts()).toEqual([LIBRARY_FAILURE]);
    await render({ status: 'loaded', source: src('Alleluia (sample)', 'sample'), shown: src('Alleluia (sample)', 'sample') });
    expect(alerts()).toEqual([]);
  });

  it('is cleared when a file import succeeds afterwards', async () => {
    await withScoreShown(src('first.musicxml'));
    await failLibraryLoad();
    expect(alerts()).toEqual([LIBRARY_FAILURE]);
    await render({ status: 'loaded', source: src('second.musicxml'), shown: src('second.musicxml') });
    expect(alerts()).toEqual([]);
  });

  it('is kept while a later import is only loading or has itself failed', async () => {
    const shown = src('first.musicxml');
    await withScoreShown(shown);
    await failLibraryLoad();
    await render({ status: 'loading', source: src('next.musicxml'), shown });
    expect(alerts()).toEqual([LIBRARY_FAILURE]);
    await render({
      status: 'error',
      source: src('next.musicxml'),
      shown,
      error: { code: 'XML_MALFORMED', message: 'The file is not well-formed XML.', guidance: 'Export it again.' },
    });
    expect(alerts()).toHaveLength(2);
    expect(alerts()[0]).toContain('The file is not well-formed XML.');
    expect(alerts()[1]).toBe(LIBRARY_FAILURE);
  });

  it('does not come back after the library retries and succeeds', async () => {
    await render({});
    await failLibraryLoad();
    online = true;
    await act(async () => {
      loadButton().click();
    });
    await settle();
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
