// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HymnCatalogue from '../HymnCatalogue.tsx';
import { NOT_SATB_LABEL, NO_SCORE_LABEL, SATB_LABEL } from '../HymnCatalogue.tsx';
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
let libraryOverride: ((json: { entries: Record<string, unknown>[] }) => void) | null;
let loadResult: boolean;

function serve(url: string): Promise<Response> {
  if (url.endsWith('catalogue/cac-catalogue.json')) return Promise.resolve(new Response(read('catalogue/cac-catalogue.json')));
  if (url.endsWith('library/catalogue.json')) {
    const json = JSON.parse(read('library/catalogue.json')) as { entries: Record<string, unknown>[] };
    libraryOverride?.(json);
    return Promise.resolve(new Response(JSON.stringify(json)));
  }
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
    reactRoot.render(createElement(HymnCatalogue, { beginLoad: () => ({ isCurrent: () => true, load: async (file: File, id: string) => { imported.push({ file, id }); return loadResult; } }) }));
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
const titles = (): string[] => Array.from(container.querySelectorAll('.catalogue__card h3')).map((e) => e.textContent ?? '');
const status = (): string => container.querySelector('.catalogue > p[role="status"]')?.textContent ?? '';
const openButtons = (): HTMLButtonElement[] => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((b) => /^(Open score|Practise SATB): /.test(b.getAttribute('aria-label') ?? ''));

beforeEach(() => {
  clearCatalogueCache();
  localStorage.clear();
  imported = [];
  scoreOverride = null;
  libraryOverride = null;
  loadResult = true;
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
    expect(text).toContain('Open score');
    expect(container.querySelector('.catalogue__score-status')?.textContent).toBe(NOT_SATB_LABEL);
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

describe('SATB labelling (D-106)', () => {
  const statusOf = async (query: string): Promise<{ label: string; action: string | null; satb: string | null }> => {
    await type(query);
    const card = container.querySelector('.catalogue__card') as HTMLElement;
    return {
      label: card.querySelector('.catalogue__score-status')?.textContent ?? '',
      action: card.querySelector('.catalogue__open button')?.textContent ?? null,
      satb: card.querySelector('.catalogue__score-status')?.getAttribute('data-satb') ?? null,
    };
  };

  it('labels Lift Every Voice and Sing as SATB with a Practise SATB action, and nothing else as SATB', async () => {
    await mount();
    expect(await statusOf('Lift Every Voice')).toEqual({ label: SATB_LABEL, action: 'Practise SATB', satb: 'yes' });
    await type('');
    await act(async () => { container.querySelector<HTMLButtonElement>('.catalogue > button.import__button')?.click(); });
    const all: string[] = [];
    for (let i = 0; i < 6; i++) {
      await act(async () => { Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.startsWith('Show more'))?.click(); });
    }
    for (const card of Array.from(container.querySelectorAll('.catalogue__card'))) {
      if (card.querySelector('[data-satb="yes"]') !== null) all.push(card.querySelector('h3')?.textContent ?? '');
    }
    expect(all).toEqual(['Lift Every Voice and Sing']);
  });

  it('labels a piano arrangement as playable but not SATB, with an Open score action', async () => {
    await mount();
    expect(await statusOf('Amazing Grace')).toEqual({ label: NOT_SATB_LABEL, action: 'Open score', satb: 'no' });
  });

  it('says No score available, and offers no action, for a hymn without a verified score', async () => {
    await mount();
    for (const q of ['Demonstration hymn, rights unknown', 'Demonstration hymn, restricted']) {
      expect(await statusOf(q)).toEqual({ label: NO_SCORE_LABEL, action: null, satb: 'none' });
    }
  });

  it('never labels a two-part score SATB, even when its part names say Soprano and Alto', async () => {
    libraryOverride = (json) => {
      const lift = json.entries.find((e) => e.id === 'lift-every-voice-and-sing');
      if (lift === undefined) throw new Error('fixture entry missing');
      Object.assign(lift, { parts: 'Soprano, Alto', partCount: 2, satb: false });
    };
    await mount();
    expect(await statusOf('Lift Every Voice')).toEqual({ label: NOT_SATB_LABEL, action: 'Open score', satb: 'no' });
    expect(container.textContent).not.toContain('Practise SATB');
  });

  it('follows the data, not the part names: an entry marked satb is labelled SATB', async () => {
    libraryOverride = (json) => {
      const grace = json.entries.find((e) => e.id === 'amazing-grace');
      if (grace === undefined) throw new Error('fixture entry missing');
      Object.assign(grace, { parts: 'Soprano, Alto, Tenor, Bass', partCount: 4, satb: true });
    };
    await mount();
    expect(await statusOf('Amazing Grace')).toMatchObject({ label: SATB_LABEL, action: 'Practise SATB' });
  });

  it('keeps the button busy until the app has finished the load, and keeps the rights gates (no Open for unknown rights)', async () => {
    loadResult = false;
    await mount();
    await type('Amazing Grace');
    await act(async () => { openButtons()[0]!.click(); });
    await settle();
    expect(imported).toHaveLength(1);
    expect(openButtons()[0]!.disabled).toBe(false);
    await type('Demonstration hymn, rights unknown');
    expect(openButtons()).toHaveLength(0);
  });

  it('shows a refused hymn score with the previous score named, and no reload of the catalogue', async () => {
    await mount();
    await act(async () => {
      reactRoot.render(createElement(HymnCatalogue, {
        beginLoad: () => ({ isCurrent: () => true, load: async () => false }),
        currentLabel: 'Earlier.mxl',
        importFailure: { libraryId: 'amazing-grace', fileLabel: 'Amazing Grace.musicxml', message: 'Damaged.', guidance: 'Export again.' },
      }));
    });
    const box = container.querySelector('[data-testid="hymn-import-failure"]') as HTMLElement;
    expect(box.getAttribute('role')).toBe('alert');
    expect(box.textContent).toContain('The score still loaded is “Earlier.mxl”. It was not changed.');
    expect(container.querySelector('[data-testid="replace-hint"]')?.textContent).toContain('Earlier.mxl');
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
