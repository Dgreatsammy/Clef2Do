// @vitest-environment happy-dom
// L2: an import that was replaced by a newer one must not clear the progress text of the newer import when it ends.
import { createElement, act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml, singlePart, restXml } from '../import/__tests__/musicXmlBuilders.ts';
import { FakeIndexedDb } from '../state/__tests__/fakeIndexedDb.ts';
import { clearCatalogueCache } from '../library/libraryClient.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A file whose name is held does not finish importing until the test releases it.
const held = vi.hoisted(() => ({ gates: new Map<string, Promise<void>>(), calls: [] as string[] }));
vi.mock('../import/pipeline.ts', async () => {
  const actual = await vi.importActual<typeof import('../import/pipeline.ts')>('../import/pipeline.ts');
  return {
    ...actual,
    runImportPipeline: async (file: File, options?: { onProgress?: (text: string) => void }) => {
      held.calls.push(file.name);
      options?.onProgress?.(`Step of ${file.name}`);
      const gate = held.gates.get(file.name);
      if (gate !== undefined) await gate;
      return actual.runImportPipeline(file);
    },
  };
});
// A stand-in for the recorder: one button hands the app a "sung" melody, as the real recorder does.
vi.mock('../components/MelodyRecorder/MelodyRecorder.tsx', async () => {
  const { createElement: h } = await import('react');
  const b = await import('../import/__tests__/musicXmlBuilders.ts');
  const xml = b.singlePart(b.measureXml('1', b.ATTRS + b.noteXml() + b.noteXml() + b.noteXml() + b.restXml()));
  return {
    default: (props: { onUseMelody: (file: File) => void }) =>
      h('button', { type: 'button', 'data-testid': 'use-melody', onClick: () => props.onUseMelody(new File([xml], 'sung-melody.musicxml')) }, 'Use melody'),
  };
});
const { default: App } = await import('../App.tsx');

const bar = measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + restXml());
const SATB_XML = scoreXml({
  list: ['Soprano', 'Alto', 'Tenor', 'Bass'].map((n, i) => scorePartXml(`P${i + 1}`, n)).join(''),
  parts: [1, 2, 3, 4].map((i) => partXml(`P${i}`, bar)).join(''),
});
const SINGLE_XML = singlePart(bar);
const FILES: Record<string, string> = { 'lift.musicxml': SATB_XML, 'single.musicxml': SINGLE_XML };
const MINE = 'Mine.musicxml';

let container: HTMLElement;
let root: Root;
let fetched: string[];
const fetchHolds = new Map<string, Promise<void>>();

async function sha(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function entry(id: string, title: string, file: string, parts: string, partCount: number) {
  return {
    id, title, altTitles: [], composer: 'A', lyricist: null, arranger: null, translator: null, tune: null,
    category: ['Hymn'], key: 'C', keyChanges: false, format: 'MusicXML', parts, partCount, satb: parts === 'Soprano, Alto, Tenor, Bass',
    file, bytes: FILES[file]!.length, sha256: await sha(FILES[file]!), fileRights: 'CC0',
    source: { name: 'Test', repoUrl: 'https://example.test/r', commit: 'a'.repeat(40), path: 'a.musicxml', permalink: 'https://example.test/p', licence: 'CC0 1.0', licenceUrl: 'https://example.test/c', attribution: 'Test.' },
  };
}

/** Makes the import of a file with this name wait; the returned function lets it finish. */
function holdImport(name: string): () => void {
  let release = (): void => {};
  held.gates.set(name, new Promise<void>((resolve) => { release = resolve; }));
  return release;
}

// The Hymns tests read the real catalogue and score files from public/; each library file fetch then waits for the
// next gate in scoreGates, if there is one.
const fsSpec = 'node:fs';
const nodeFs = (await import(/* @vite-ignore */ fsSpec)) as { readFileSync: (path: string) => Uint8Array };
const publicDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../public`;
let realPublic = false;
const scoreGates: Promise<void>[] = [];

let strict = false;
beforeEach(async () => {
  held.calls.length = 0;
  realPublic = false;
  scoreGates.length = 0;
  localStorage.clear();
  Object.defineProperty(globalThis, 'indexedDB', { value: new FakeIndexedDb(), configurable: true, writable: true });
  fetched = [];
  fetchHolds.clear();
  held.gates.clear();
  const entries = [
    await entry('lift-every-voice-and-sing', 'Lift Every Voice and Sing', 'lift.musicxml', 'Soprano, Alto, Tenor, Bass', 4),
    await entry('single-voice', 'Single Voice', 'single.musicxml', 'Soprano', 1),
  ];
  const catalogue = JSON.stringify({ version: 1, generatedBy: 'test', count: entries.length, totalBytes: 1, entries });
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    const name = url.split('/').pop()!;
    if (realPublic) {
      const gate = url.includes('/library/') && name !== 'catalogue.json' ? scoreGates.shift() : undefined;
      if (gate !== undefined) await gate;
      const path = url.includes('/catalogue/') ? `catalogue/${name}` : `library/${name}`;
      return new Response(nodeFs.readFileSync(`${publicDir}/${path}`) as unknown as BodyInit);
    }
    const hold = fetchHolds.get(name);
    if (hold !== undefined) await hold;
    return name === 'catalogue.json' ? new Response(catalogue) : FILES[name] ? new Response(FILES[name]) : new Response('', { status: 404 });
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  strict = false;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  window.location.hash = '';
  vi.unstubAllGlobals();
  clearCatalogueCache();
  delete (globalThis as { indexedDB?: unknown }).indexedDB;
});

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 12)); });
}
async function open(hash: string): Promise<void> {
  window.location.hash = hash;
  await act(async () => root.render(strict ? createElement(StrictMode, null, createElement(App)) : createElement(App)));
  await settle();
}
async function pasteLink(hash: string): Promise<void> {
  window.location.hash = hash;
  await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
  await settle();
}
async function chooseFile(name: string, text = SINGLE_XML): Promise<void> {
  const input = container.querySelector<HTMLInputElement>('input.import__file')!;
  Object.defineProperty(input, 'files', { value: [new File([text], name)], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await settle();
}
const buttonByText = (t: string): HTMLButtonElement | undefined => [...container.querySelectorAll('button')].find((b) => b.textContent === t);
async function click(el: HTMLElement | undefined): Promise<void> {
  expect(el).toBeDefined();
  await act(async () => el!.click());
  await settle();
}

const LINK_SINGLE = '#library=single-voice';

describe('the progress of a replaced import', () => {
  it('is not cleared when the older import ends while the newer one is still running', async () => {
    const releaseOld = holdImport(MINE);
    const releaseNew = holdImport('Single Voice.musicxml');
    await open('#/practise');
    await chooseFile(MINE); // still loading
    await pasteLink(LINK_SINGLE);
    await click(buttonByText('Load')); // replaces it
    const status = (): string => container.querySelector('.import__status')?.textContent ?? '';
    expect(status()).toContain('Step of Single Voice.musicxml');
    releaseOld(); // the replaced import ends first
    await settle();
    expect(status()).toContain('Step of Single Voice.musicxml');
    releaseNew();
    await settle();
    expect(status()).not.toContain('Step of');
  });
});
