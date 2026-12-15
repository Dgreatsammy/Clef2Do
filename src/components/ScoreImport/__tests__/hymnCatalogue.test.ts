// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FindMusicGuide from '../FindMusicGuide.tsx';
import HymnCatalogue from '../HymnCatalogue.tsx';
import { clearCatalogueCache } from '../../../library/libraryClient.ts';
import { REQUESTS_STORAGE_KEY } from '../../../catalogue/requests.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const root = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../../..`;
const read = (p: string): string => fs.readFileSync(`${root}/public/${p}`, 'utf8');
const css = read('../src/App.css').replace(/\/\*[\s\S]*?\*\//g, '');

let container: HTMLElement;
let reactRoot: Root;
let imported: { file: File; id: string | undefined }[];
let scoreOverride: string | null;

function serve(url: string): Promise<Response> {
  if (url.endsWith('catalogue/cac-catalogue.json')) return Promise.resolve(new Response(read('catalogue/cac-catalogue.json')));
  if (url.endsWith('library/catalogue.json')) return Promise.resolve(new Response(read('library/catalogue.json')));
  const file = /library\/(amazing-grace-[0-9a-f]{8}\.musicxml)$/.exec(url)?.[1];
  if (file !== undefined) return Promise.resolve(new Response(scoreOverride ?? read(`library/${file}`)));
  return Promise.resolve(new Response('missing', { status: 404 }));
}

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

async function mount(fetchImpl: (url: string) => Promise<Response> = serve): Promise<void> {
  vi.stubGlobal('fetch', vi.fn(fetchImpl));
  await act(async () => {
    reactRoot.render(createElement(HymnCatalogue, { onImportFile: (file: File, id?: string) => imported.push({ file, id }) }));
  });
  await settle();
}

function search(): HTMLInputElement {
  const el = container.querySelector('input[type="search"]');
  if (!(el instanceof HTMLInputElement)) throw new Error('no search input');
  return el;
}
async function type(value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search(), value);
    search().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function choose(value: string): Promise<void> {
  const select = container.querySelector('select') as HTMLSelectElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const titles = (): string[] => Array.from(container.querySelectorAll('.catalogue__card h4')).map((e) => e.textContent ?? '');
const status = (): string => container.querySelector('.catalogue > p[role="status"]')?.textContent ?? '';
const openButtons = (): HTMLButtonElement[] => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((b) => /^Open .* in Clef2Do$/.test(b.getAttribute('aria-label') ?? ''));

beforeEach(() => {
  clearCatalogueCache();
  localStorage.clear();
  imported = [];
  scoreOverride = null;
  container = document.createElement('div');
  document.body.appendChild(container);
  reactRoot = createRoot(container);
});
afterEach(() => {
  act(() => reactRoot.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('HymnCatalogue (preview)', () => {
  it('has a labelled search, a labelled edition select and a live result count', async () => {
    await mount();
    const input = search();
    expect(container.querySelector(`label[for="${input.id}"]`)?.textContent).toBe('Search the hymn catalogue');
    expect(input.getAttribute('aria-describedby')).toBeTruthy();
    const select = container.querySelector('select') as HTMLSelectElement;
    expect(container.querySelector(`label[for="${select.id}"]`)?.textContent).toBe('Edition');
    expect(container.querySelector('.catalogue > p[role="status"]')).not.toBeNull();
    expect(status()).toBe('11 hymns found');
    await type('christmas');
    expect(status()).toBe('4 hymns found');
    await type('zzzz');
    expect(status()).toBe('0 hymns found');
  });

  it('says it is demonstration data, in the intro, on demo hymns and on every edition line', async () => {
    await mount();
    expect(container.textContent).toContain('demonstration data');
    await type('number 5');
    expect(titles()).toEqual(['Amazing Grace', 'Silent Night']);
    const lines = Array.from(container.querySelectorAll('.catalogue__card li')).map((l) => l.textContent ?? '');
    expect(lines.some((l) => l.includes('Sample edition — demonstration data, not a real hymnbook, No. 5') && l.includes('(match)'))).toBe(true);
    expect(lines.some((l) => l.includes('Second sample edition — demonstration data, not a real hymnbook, No. 5'))).toBe(true);
    expect(lines.filter((l) => l.includes(', No. ')).every((l) => l.includes('Demonstration data'))).toBe(true);
    await type('demonstration hymn');
    expect(container.querySelectorAll('.catalogue__demo').length).toBeGreaterThan(0);
  });

  it('filters by edition and shows hymns, tunes, metre and rights in words', async () => {
    await mount();
    await choose('demo-edition-b');
    expect(titles()[0]).toBe('Deck the Halls');
    await choose('');
    await type('Amazing Grace');
    const card = container.querySelector('.catalogue__card') as HTMLElement;
    expect(card.textContent).toContain('Metre: 8.6.8.6 (not confirmed)');
    expect(card.textContent).toContain('New Britain (primary, per a secondary source)');
    expect(card.textContent).toContain('Hephzibah (alternative');
    expect(card.textContent).toContain('Text rights: Rights not yet established');
    expect(card.textContent).toContain('Score rights: Shared under CC0 1.0');
  });

  it('shows a first line only for hymns whose rights allow it, with the licence notice', async () => {
    await mount();
    await type('thousand tongues');
    const card = container.querySelector('.catalogue__card') as HTMLElement;
    expect(card.textContent).toContain('First line: All-gracious Master, glorious God');
    expect(card.textContent).toContain('© 2020 C. Michael Pilato. License: CC-BY-3.0');
    const link = card.querySelector('a[href="https://creativecommons.org/licenses/by/3.0/"]');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(card.textContent).toContain('as stated by the score file’s source; not independently verified');
    await type('Silent Night');
    expect(container.querySelector('.catalogue__card')?.textContent).not.toContain('First line');
  });

  it('opens a playable result through the existing library path, with the library id', async () => {
    await mount();
    await type('Amazing Grace');
    expect(openButtons()).toHaveLength(1);
    const text = container.querySelector('.catalogue__open')?.textContent ?? '';
    expect(text).toContain('Playable score available');
    await act(async () => { openButtons()[0]!.click(); });
    await settle();
    expect(imported).toHaveLength(1);
    expect(imported[0]!.id).toBe('amazing-grace');
    expect(imported[0]!.file.name).toBe('Amazing Grace.musicxml');
  });

  it('refuses a score whose bytes do not match the library checksum, and says so', async () => {
    scoreOverride = '<score-partwise/>';
    await mount();
    await type('Amazing Grace');
    await act(async () => { openButtons()[0]!.click(); });
    await settle();
    expect(imported).toEqual([]);
    expect(container.querySelector('.catalogue__card [role="alert"]')?.textContent).toMatch(/not what Clef2Do expected/);
  });

  it('shows no Open button for unknown or restricted rights, and says why', async () => {
    await mount();
    for (const q of ['Demonstration hymn, rights unknown', 'Demonstration hymn, restricted']) {
      await type(q);
      expect(titles()).toEqual([q]);
      expect(openButtons()).toHaveLength(0);
      expect(container.querySelector('.catalogue__card')?.textContent).toContain('Listed only. Nothing can be opened.');
    }
    await type('Deck the Halls');
    expect(openButtons()).toHaveLength(1);
  });

  it('gives every button and input an accessible name', async () => {
    await mount();
    await type('Amazing Grace');
    for (const el of Array.from(container.querySelectorAll('button, input, select, textarea'))) {
      const label = el.getAttribute('aria-label') ?? (el.id !== '' ? container.querySelector(`label[for="${el.id}"]`)?.textContent : null) ?? el.textContent ?? '';
      expect(label.trim().length, el.outerHTML.slice(0, 80)).toBeGreaterThan(0);
    }
  });

  it('shows a plain message and a retry when the catalogue cannot be loaded, and nothing else changes', async () => {
    await mount((url) => (url.endsWith('cac-catalogue.json') ? Promise.resolve(new Response('no', { status: 500 })) : serve(url)));
    expect(container.querySelector('.library__error')?.textContent).toContain('The hymn catalogue could not be loaded');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('input[type="search"]')).toBeNull();
    expect(container.querySelector('button')?.textContent).toBe('Try again');
  });

  it('saves a request locally, keeps it out of the results and shows it after a remount', async () => {
    await mount();
    const form = container.querySelector('form') as HTMLFormElement;
    const field = (label: string): HTMLInputElement => container.querySelector(`#${CSS.escape((Array.from(form.querySelectorAll('label')).find((l) => l.textContent === label) as HTMLLabelElement).htmlFor)}`) as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field('Hymn title'), 'Zzyzx request');
      field('Hymn title').dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(container.textContent).toContain('Saved on this device. It has not been sent.');
    const stored = JSON.parse(localStorage.getItem(REQUESTS_STORAGE_KEY) ?? '[]') as { requestedTitle: string; moderationStatus: string }[];
    expect(stored[0]).toMatchObject({ requestedTitle: 'Zzyzx request', moderationStatus: 'submitted' });
    await type('Zzyzx');
    expect(titles()).toEqual([]);
    expect(container.querySelector('a[href="https://tally.so/r/4a7O8r"]')).not.toBeNull();
    act(() => reactRoot.unmount());
    reactRoot = createRoot(container);
    await mount();
    expect(container.textContent).toContain('Zzyzx request');
  });
});

describe('inside the Find music guide', () => {
  it('adds a Hymn catalogue (preview) section and keeps the Music Practice Library section', async () => {
    vi.stubGlobal('fetch', vi.fn(serve));
    await act(async () => {
      reactRoot.render(createElement(FindMusicGuide, { open: true, onToggle: () => {}, onUserToggle: () => {}, onGoToImport: () => {}, onImportFile: () => {} }));
    });
    await settle();
    const headings = Array.from(container.querySelectorAll('h3')).map((h) => h.textContent);
    expect(headings).toContain('Hymn catalogue (preview)');
    expect(headings).toContain('Music Practice Library');
    expect(container.textContent).toContain('Search the Music Practice Library');
    expect(container.textContent).toContain('Search the hymn catalogue');
  });
});

describe('catalogue CSS contract (no page overflow at 360 px, 44 px targets)', () => {
  it('uses a one-column shrinkable grid and wrapping cards', () => {
    expect(css).toMatch(/\.catalogue__results \{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\);/);
    expect(css).toMatch(/\.catalogue__card \{[^}]*min-width: 0;[^}]*overflow-wrap: anywhere;/);
    expect(css).toMatch(/\.catalogue \{[^}]*min-width: 0;/);
    expect(css).toMatch(/\.catalogue__form \{[^}]*min-width: 0;/);
  });
  it('keeps fields and buttons at least 44 px high and the Open button inside its card', () => {
    expect(css).toMatch(/\.library__input \{[^}]*min-height: 44px;[^}]*width: 100%;|\.library__input \{[^}]*width: 100%;[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.import__button \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.library__load \{[^}]*max-width: 100%;/);
    expect(css).toMatch(/\.catalogue__open \{[^}]*flex-wrap: wrap;/);
  });
});
