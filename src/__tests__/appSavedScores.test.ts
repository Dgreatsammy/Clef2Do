// @vitest-environment happy-dom
// Saved scores in the whole app (D-100), against an in-memory IndexedDB.
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { ATTRS, measureXml, noteXml, restXml, singlePart } from '../import/__tests__/musicXmlBuilders.ts';
import { FakeIndexedDb } from '../state/__tests__/fakeIndexedDb.ts';
import { DB_NAME, META_STORE } from '../state/savedScores.ts';
import { clearCatalogueCache } from '../library/libraryClient.ts';
import { IMPORT_STATS_STORAGE_KEY } from '../state/importStats.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GOOD_XML = singlePart(measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + restXml()));
const realIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

let container: HTMLElement;
let root: Root;
let fake: FakeIndexedDb;

function setIndexedDb(value: unknown): void {
  Object.defineProperty(globalThis, 'indexedDB', { value, configurable: true, writable: true });
}

beforeEach(() => {
  localStorage.clear();
  fake = new FakeIndexedDb();
  setIndexedDb(fake);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
  clearCatalogueCache();
  if (realIndexedDb) Object.defineProperty(globalThis, 'indexedDB', realIndexedDb);
  else delete (globalThis as { indexedDB?: unknown }).indexedDB;
});

async function settle(): Promise<void> {
  for (let i = 0; i < 12; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); });
}

async function render(): Promise<void> {
  await act(async () => root.render(createElement(App)));
  await settle();
}

async function chooseFile(file: File): Promise<void> {
  const input = container.querySelector<HTMLInputElement>('input.import__file')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

const buttonNamed = (name: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);

describe('saved scores in the app', () => {
  it('saves a file after a successful import, shows the status line, and lists it after a reload', async () => {
    await render();
    expect(container.querySelector('.saved')).toBeNull();
    await chooseFile(new File([GOOD_XML], 'Evening.musicxml'));
    expect(container.querySelector('.saved__notice')?.textContent).toContain('Saved on this device.');
    expect(container.querySelector('.import__status')?.getAttribute('aria-live')).toBe('polite');
    expect(fake.records(DB_NAME, META_STORE).size).toBe(1);

    // "Reload": a new app instance over the same database. Nothing opens by itself.
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.textContent).toContain('Saved scores on this device');
    expect(container.querySelector('.measures')).toBeNull();
    const open = buttonNamed('Open saved score Evening.musicxml')!;
    expect(open).toBeDefined();
    await act(async () => open.click());
    await settle();
    expect(container.querySelector('.measures')).not.toBeNull();
  });

  it('saves nothing when the import fails', async () => {
    await render();
    await chooseFile(new File(['<not-musicxml/>'], 'bad.musicxml'));
    expect(container.querySelector('.import__error')).not.toBeNull();
    expect(fake.records(DB_NAME, META_STORE).size).toBe(0);
    expect(container.querySelector('.saved__notice')).toBeNull();
  });

  it('does not save sample loads', async () => {
    await render();
    const sample = [...container.querySelectorAll('.import__sample-list button')][0] as HTMLButtonElement;
    await act(async () => sample.click());
    await settle();
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(fake.records(DB_NAME, META_STORE).size).toBe(0);
  });

  it('the status-line Remove deletes the record', async () => {
    await render();
    await chooseFile(new File([GOOD_XML], 'Evening.musicxml'));
    await act(async () => container.querySelector<HTMLButtonElement>('.saved__notice button')!.click());
    await settle();
    expect(fake.records(DB_NAME, META_STORE).size).toBe(0);
    expect(container.querySelector('.saved__notice')).toBeNull();
  });

  it('on a full device the score still opens and the message is shown', async () => {
    fake.faults.putThrows = new DOMException('full', 'QuotaExceededError');
    await render();
    await chooseFile(new File([GOOD_XML], 'Evening.musicxml'));
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(container.querySelector('.import__error')).toBeNull();
    expect(container.textContent).toContain("Not saved: this device's storage is full");
  });

  it('with IndexedDB missing the import works and the list area has a one-line note', async () => {
    setIndexedDb(undefined);
    await render();
    expect(container.textContent).toContain('Saving scores on this device is not available in this browser.');
    await chooseFile(new File([GOOD_XML], 'Evening.musicxml'));
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(container.querySelector('.saved__notice')).toBeNull();
  });

  it('with IndexedDB throwing on open the import still works', async () => {
    fake.faults.openThrows = new Error('SecurityError');
    await render();
    await chooseFile(new File([GOOD_XML], 'Evening.musicxml'));
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(container.querySelector('.import__error')).toBeNull();
  });

  it('a saved file that fails to import shows the normal error naming it, with a remove option', async () => {
    await render();
    await chooseFile(new File([GOOD_XML], 'Fragile.musicxml'));
    // Damage the stored file in a way that keeps its sha: replace both bytes and hash with a broken file.
    const bad = new TextEncoder().encode('<broken');
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bad)), (b) => b.toString(16).padStart(2, '0')).join('');
    const metas = fake.records(DB_NAME, META_STORE);
    const [oldId, meta] = [...metas.entries()][0] as [string, Record<string, unknown>];
    metas.delete(oldId);
    metas.set(hash, { ...meta, id: hash, sha256: hash, size: bad.byteLength });
    const bytes = fake.records(DB_NAME, 'scoreBytes');
    bytes.delete(oldId);
    bytes.set(hash, bad.buffer);
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    await act(async () => buttonNamed('Open saved score Fragile.musicxml')!.click());
    await settle();
    expect(container.querySelector('.import__error')?.textContent).toContain('Fragile.musicxml');
    const remove = buttonNamed('Remove saved score Fragile.musicxml');
    expect(container.textContent).toContain('Remove it from this device');
    const removeFromError = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Remove it from this device')!;
    expect(remove).toBeDefined();
    await act(async () => removeFromError.click());
    await settle();
    expect(metas.size).toBe(0);
  });

  it('a damaged record is shown as unreadable with a remove button, and does not block the others', async () => {
    await render();
    await chooseFile(new File([GOOD_XML], 'Good.musicxml'));
    await chooseFile(new File([GOOD_XML + '<!-- 2 -->'], 'Other.musicxml'));
    const [firstId] = [...fake.records(DB_NAME, META_STORE).keys()];
    fake.records(DB_NAME, 'scoreBytes').delete(firstId!);
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.textContent).toContain('could not be read');
    expect(buttonNamed('Open saved score Other.musicxml')).toBeDefined();
    const removeBad = buttonNamed('Remove unreadable saved score Good.musicxml')!;
    await act(async () => removeBad.click());
    await settle();
    expect(container.textContent).not.toContain('could not be read');
  });

  it('Remove all empties the list; names are in each button\'s accessible name', async () => {
    await render();
    await chooseFile(new File([GOOD_XML], 'One.musicxml'));
    await chooseFile(new File([GOOD_XML + '<!-- 2 -->'], 'Two.xml'));
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    for (const name of ['One.musicxml', 'Two.xml']) {
      expect(buttonNamed(`Open saved score ${name}`)).toBeDefined();
      expect(buttonNamed(`Remove saved score ${name}`)).toBeDefined();
    }
    expect(container.querySelector('.saved')?.getAttribute('class')).toBe('saved');
    expect(container.querySelector('ul[aria-labelledby="saved-scores-title"]')).not.toBeNull();
    await act(async () => buttonNamed('Remove all saved scores')!.click());
    await settle();
    expect(container.querySelector('.saved')).toBeNull();
    expect(fake.records(DB_NAME, META_STORE).size).toBe(0);
  });

  it('the privacy text is in the import panel', async () => {
    await render();
    expect(container.textContent).toContain('kept only in this browser’s storage');
    expect(container.textContent).toContain('clearing site data also removes them');
  });

  it('with crypto.subtle missing the list shows the not-available line and import still works', async () => {
    vi.stubGlobal('crypto', {});
    await render();
    expect(container.textContent).toContain('Saving scores on this device is not available in this browser.');
    await chooseFile(new File([GOOD_XML], 'Evening.musicxml'));
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(container.querySelector('.saved__notice')).toBeNull();
    // The database was never opened, so it does not exist.
    expect(() => fake.records(DB_NAME, META_STORE)).toThrow('no such store');
  });

  it('does not save a library load, but still counts it in the import stats', async () => {
    const bytes = new TextEncoder().encode(GOOD_XML);
    const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
    const entry = {
      id: 'evening', title: 'Evening', altTitles: [], composer: 'A', lyricist: null, arranger: null, translator: null, tune: null,
      category: ['Hymn'], key: 'C', keyChanges: false, format: 'MusicXML', parts: 'Voice', partCount: 1,
      file: 'evening.musicxml', bytes: bytes.length, sha256: sha, fileRights: 'CC0',
      source: { name: 'Test', repoUrl: 'https://example.test/r', commit: 'a'.repeat(40), path: 'a.musicxml', permalink: 'https://example.test/p', licence: 'CC0 1.0', licenceUrl: 'https://example.test/c', attribution: 'Test.' },
    };
    const catalogue = JSON.stringify({ version: 1, generatedBy: 'test', count: 1, totalBytes: bytes.length, entries: [entry] });
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(url.endsWith('catalogue.json') ? new Response(catalogue) : new Response(bytes)));
    await render();
    await act(async () => container.querySelector('.guide__summary')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const details = container.querySelector<HTMLDetailsElement>('details.guide')!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event('toggle', { bubbles: true })); });
    await settle();
    await act(async () => container.querySelector<HTMLButtonElement>('button.library__load')!.click());
    await settle();
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(fake.records(DB_NAME, META_STORE).size).toBe(0);
    expect(container.querySelector('.saved__notice')).toBeNull();
    const stats = JSON.parse(localStorage.getItem(IMPORT_STATS_STORAGE_KEY) ?? '{}') as { totals?: { attempted: number; succeeded: number } };
    expect(stats.totals).toMatchObject({ attempted: 1, succeeded: 1 });
  });
});
