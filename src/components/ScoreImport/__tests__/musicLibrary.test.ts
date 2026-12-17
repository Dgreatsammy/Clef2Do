// @vitest-environment happy-dom
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MusicLibrary, { PAGE_SIZE } from '../MusicLibrary.tsx';
import { clearCatalogueCache } from '../../../library/libraryClient.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BYTES: Uint8Array<ArrayBuffer> = new Uint8Array([80, 75, 3, 4, 1, 2, 3, 4, 5]);

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

function entry(id: string, title: string, sha: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    title,
    altTitles: [],
    composer: 'Peter Cornelius',
    lyricist: 'Goethe',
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
    file: `${id}-${sha.slice(0, 8)}.mxl`,
    bytes: BYTES.length,
    sha256: sha,
    fileRights: 'CC0',
    source: {
      name: 'OpenScore Lieder',
      repoUrl: 'https://example.test/repo',
      commit: 'a'.repeat(40),
      path: 'scores/a/b.mxl',
      permalink: 'https://example.test/blob/file',
      licence: 'CC0 1.0',
      licenceUrl: 'https://example.test/cc0',
      attribution: 'Attribution text for the score.',
    },
    ...over,
  };
}

let container: HTMLElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;
let imported: File[];
let goodSha = '';

function catalogueJson(sha: string, extra: Record<string, unknown>[] = []): string {
  const entries = [
    entry('christbaum', 'Christbaum', sha),
    entry('winter', 'Der Winter', sha, { composer: 'Corona Schröter', category: ['Seasons'], lyricist: null }),
    ...extra,
  ];
  return JSON.stringify({ version: 1, generatedBy: 'test', count: entries.length, totalBytes: 1, entries });
}

function respond(catalogue: string, score: Uint8Array<ArrayBuffer> | 'missing' = BYTES): (url: string) => Promise<Response> {
  return (url: string) => {
    if (url.endsWith('library/catalogue.json')) return Promise.resolve(new Response(catalogue));
    if (score === 'missing') return Promise.resolve(new Response('no', { status: 404 }));
    return Promise.resolve(new Response(score));
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

async function mount(impl: (url: string) => Promise<Response>, props: Partial<Parameters<typeof MusicLibrary>[0]> = {}): Promise<void> {
  fetchMock = vi.fn(impl);
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => {
    root.render(createElement(MusicLibrary, { beginLoad: () => ({ isCurrent: () => true, load: async (f: File) => { imported.push(f); return true; } }), ...props }));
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
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(search(), value);
    search().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const titles = (): string[] => Array.from(container.querySelectorAll('ul.library__results .library__title')).map((e) => e.textContent ?? '');
const count = (): string => container.querySelector('.library__count')?.textContent ?? '';
const loadButton = (i = 0): HTMLButtonElement => container.querySelectorAll<HTMLButtonElement>('button.library__load')[i] as HTMLButtonElement;

beforeEach(async () => {
  clearCatalogueCache();
  goodSha = await sha256(BYTES);
  imported = [];
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('MusicLibrary', () => {
  it('lists each score as one li card holding only its title and Load button (D-106)', async () => {
    await mount(respond(catalogueJson(goodSha)));
    const list = container.querySelector('ul.library__results');
    expect(list?.getAttribute('role')).toBe('list');
    const cards = Array.from(list?.children ?? []);
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect(card.tagName).toBe('LI');
      expect(card.classList.contains('library__card')).toBe(true);
      expect(card.querySelector('.library__title')).not.toBeNull();
      expect(card.querySelectorAll('button.library__load')).toHaveLength(1);
      expect(card.querySelector('details')).toBeNull();
      expect(card.querySelector('.library__meta')).toBeNull();
    }
  });

  it('keeps the title before the Load button inside a card, with no other text', async () => {
    await mount(respond(catalogueJson(goodSha)));
    const card = container.querySelector('.library__card') as HTMLElement;
    expect(Array.from(card.children).map((e) => e.className)).toEqual(['library__title', 'import__button library__load']);
    expect(card.textContent).toBe('ChristbaumLoad into Clef2Do');
  });

  it('has a labelled search input, helper text and a live count', async () => {
    await mount(respond(catalogueJson(goodSha)));
    const input = search();
    const label = container.querySelector(`label[for="${input.id}"]`);
    expect(label?.textContent).toBe('Search the Music Practice Library');
    expect(input.getAttribute('aria-describedby')).toBeTruthy();
    expect(container.querySelector(`#${CSS.escape(input.getAttribute('aria-describedby') ?? '')}`)?.textContent).toContain('composer');
    expect(container.querySelector('[role="status"].library__count')).not.toBeNull();
    expect(count()).toBe('2 scores found');
  });

  it('narrows results locally and updates the count, with diacritics ignored', async () => {
    await mount(respond(catalogueJson(goodSha)));
    await type('schroter');
    expect(titles()).toEqual(['Der Winter']);
    expect(count()).toBe('1 score found');
    await type('christmas');
    expect(titles()).toEqual(['Christbaum']);
    await type('');
    expect(titles()).toEqual(['Christbaum', 'Der Winter']);
  });

  it('shows a no-results message and a zero count', async () => {
    await mount(respond(catalogueJson(goodSha)));
    await type('zzzz');
    expect(count()).toBe('0 scores found');
    expect(container.textContent).toContain('No scores match');
    expect(container.querySelector('button.library__load')).toBeNull();
  });

  it('shows a tidy message and no search box when the library holds no scores', async () => {
    await mount(respond(JSON.stringify({ version: 1, generatedBy: 'test', count: 0, totalBytes: 0, entries: [] })));
    expect(container.querySelector('input[type="search"]')).toBeNull();
    expect(container.textContent).toContain('No scores are in the library right now');
    expect(container.textContent).toContain('Browse files');
  });

  it('fetches the catalogue once and never fetches on keystrokes or a score before selection', async () => {
    await mount(respond(catalogueJson(goodSha)));
    for (const q of ['c', 'ch', 'chr', 'chri', '']) await type(q);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/library\/catalogue\.json$/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('lists source, licence and attribution once, in a collapsed Sources and licences section at the bottom', async () => {
    await mount(respond(catalogueJson(goodSha)));
    const details = container.querySelector('details.library__sources') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('Sources and licences');
    expect(container.querySelector('.library')?.lastElementChild).toBe(details);
    const items = details.querySelectorAll('li.library__source');
    expect(items).toHaveLength(2);
    expect(details.textContent).toContain('OpenScore Lieder');
    expect(details.textContent).toContain('CC0 1.0');
    expect(details.textContent).toContain('Attribution text for the score.');
    expect(details.textContent).toContain('a'.repeat(40));
    const link = Array.from(details.querySelectorAll('a')).find((a) => a.textContent === 'View original file');
    expect(link?.getAttribute('href')).toBe('https://example.test/blob/file');
    expect(link?.rel).toContain('noopener');
    expect(details.textContent).not.toContain('https://');
  });

  it('keeps every score in the sources list while a search narrows the results', async () => {
    await mount(respond(catalogueJson(goodSha)));
    await type('schroter');
    expect(titles()).toEqual(['Der Winter']);
    expect(container.querySelectorAll('li.library__source')).toHaveLength(2);
  });

  it('loads the chosen score through onLoad as a .mxl File with the exact bytes', async () => {
    await mount(respond(catalogueJson(goodSha)));
    expect(loadButton().getAttribute('aria-label')).toBe('Load Christbaum into Clef2Do');
    await act(async () => {
      loadButton().click();
    });
    await settle();
    expect(imported).toHaveLength(1);
    const file = imported[0] as File;
    expect(file.name).toBe('Christbaum.mxl');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(BYTES);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(`christbaum-${goodSha.slice(0, 8)}.mxl`);
  });

  it('shows an inline alert when the score cannot be loaded', async () => {
    await mount(respond(catalogueJson(goodSha), 'missing'));
    await act(async () => {
      loadButton().click();
    });
    await settle();
    expect(imported).toHaveLength(0);
    const alert = container.querySelector('li.library__card [role="alert"]');
    expect(alert?.textContent).toBe('Could not load this score. It needs internet the first time. Check your connection and try again.');
    expect(loadButton().disabled).toBe(false);
  });

  it('rejects a file whose SHA-256 does not match', async () => {
    await mount(respond(catalogueJson(goodSha), new Uint8Array([9, 9, 9])));
    await act(async () => {
      loadButton().click();
    });
    await settle();
    expect(imported).toHaveLength(0);
    expect(container.querySelector('li.library__card [role="alert"]')?.textContent).toContain('not what Clef2Do expected');
  });

  it('disables only the clicked button while loading', async () => {
    let release: (r: Response) => void = () => {};
    const base = respond(catalogueJson(goodSha));
    await mount((url) => (url.endsWith('.mxl') ? new Promise<Response>((r) => { release = r; }) : base(url)));
    await act(async () => {
      loadButton(0).click();
    });
    expect(loadButton(0).disabled).toBe(true);
    expect(loadButton(1).disabled).toBe(false);
    expect(container.querySelector('.library__action')?.textContent).toContain('Loading Christbaum');
    await act(async () => {
      release(new Response(BYTES));
    });
    await settle();
    expect(imported).toHaveLength(1);
  });

  it('shows the first page and a Show more button', async () => {
    const many = Array.from({ length: 10 }, (_, i) => entry(`extra${i}`, `Extra ${i}`, goodSha));
    await mount(respond(catalogueJson(goodSha, many)));
    expect(titles()).toHaveLength(PAGE_SIZE);
    expect(count()).toBe('12 scores found');
    const more = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.startsWith('Show more'));
    await act(async () => {
      more?.click();
    });
    expect(titles()).toHaveLength(12);
  });

  it('shows an alert with Try again when the catalogue cannot be loaded', async () => {
    await mount(() => Promise.reject(new TypeError('offline')));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Could not load the music library');
    expect(container.querySelectorAll('li.library__card')).toHaveLength(0);
    fetchMock = vi.fn(respond(catalogueJson(goodSha)));
    vi.stubGlobal('fetch', fetchMock);
    const retry = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Try again');
    await act(async () => {
      retry?.click();
    });
    await settle();
    expect(titles()).toHaveLength(2);
  });
});

describe('Find a Score load behaviour (D-106)', () => {
  it('loads nothing until a Load button is pressed', async () => {
    await mount(respond(catalogueJson(goodSha)));
    expect(imported).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('warns that a load replaces the score on screen only when one is loaded', async () => {
    await mount(respond(catalogueJson(goodSha)));
    expect(container.querySelector('[data-testid="replace-hint"]')).toBeNull();
    await act(async () => {
      root.render(createElement(MusicLibrary, { beginLoad: () => ({ isCurrent: () => true, load: async () => true }), currentLabel: 'My song.mxl' }));
    });
    expect(container.querySelector('[data-testid="replace-hint"]')?.textContent).toContain('My song.mxl');
  });

  it('shows an importer refusal with the previous score named, and retries the same entry', async () => {
    const failure = { libraryId: 'christbaum', fileLabel: 'Christbaum.mxl', message: 'The file is damaged.', guidance: 'Export it again.' };
    await mount(respond(catalogueJson(goodSha)), { importFailure: failure, currentLabel: 'Earlier.mxl' });
    const box = container.querySelector('[data-testid="library-import-failure"]') as HTMLElement;
    expect(box.getAttribute('role')).toBe('alert');
    expect(box.textContent).toContain('“Christbaum.mxl” was not loaded.');
    expect(box.textContent).toContain('The score still loaded is “Earlier.mxl”. It was not changed.');
    const retry = Array.from(box.querySelectorAll('button')).find((b) => b.textContent === 'Try again');
    await act(async () => {
      retry?.click();
    });
    await settle();
    expect(imported).toHaveLength(1);
    expect(imported[0]?.name).toBe('Christbaum.mxl');
  });

  it('does not say a load worked when the app refuses the file', async () => {
    await mount(respond(catalogueJson(goodSha)), { beginLoad: () => ({ isCurrent: () => true, load: async () => false }) });
    await act(async () => {
      loadButton().click();
    });
    await settle();
    expect(container.querySelector('.library__action')?.textContent).toBe('');
    expect(loadButton().disabled).toBe(false);
  });
});
