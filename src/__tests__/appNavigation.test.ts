// @vitest-environment happy-dom
// Site navigation in the whole app (D-106): routes, titles, focus, state that survives leaving Practise,
// loading from Find a Score and Hymns, the first-visit guide.
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml, singlePart, restXml } from '../import/__tests__/musicXmlBuilders.ts';
import { FakeIndexedDb } from '../state/__tests__/fakeIndexedDb.ts';
import { clearCatalogueCache } from '../library/libraryClient.ts';
import { IMPORT_STATS_STORAGE_KEY } from '../state/importStats.ts';
import { ONBOARDING_STORAGE_KEY } from '../state/onboardingPreference.ts';
import { ROUTES } from '../routing/routes.ts';
import { HOME_FORMATS, HOME_PLANNED, HOME_PRIVACY } from '../pages/homeContent.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A fake audio engine, so Play and Pause can be observed without Web Audio.
const fake = vi.hoisted(() => ({
  pause: vi.fn(),
  play: vi.fn(() => Promise.resolve()),
}));
vi.mock('../audio/engine.ts', () => {
  const engine = {
    load: vi.fn(),
    play: fake.play,
    pause: fake.pause,
    stop: vi.fn(),
    setTempo: vi.fn(),
    setLoop: vi.fn(),
    setMix: vi.fn(),
    setInstrument: vi.fn(),
    setVowel: vi.fn(),
    onBeat: vi.fn(() => () => undefined),
    onEnd: vi.fn(() => () => undefined),
    dispose: vi.fn(),
  };
  return { createEngine: () => engine };
});
const { default: App } = await import('../App.tsx');

interface NodeFs {
  readFileSync: (path: string) => Uint8Array;
}
const fsSpec = 'node:fs';
const nodeFs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const publicDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../public`;
const readPublic = (p: string): Uint8Array => nodeFs.readFileSync(`${publicDir}/${p}`);

const bar = (attrs: boolean) => measureXml('1', (attrs ? ATTRS : '') + noteXml() + noteXml() + noteXml() + restXml());
const SATB_XML = scoreXml({
  list: ['Soprano', 'Alto', 'Tenor', 'Bass'].map((n, i) => scorePartXml(`P${i + 1}`, n)).join(''),
  parts: [1, 2, 3, 4].map((i) => partXml(`P${i}`, bar(true))).join(''),
});
const PIANOS_XML = scoreXml({
  list: scorePartXml('P1', 'Piano') + scorePartXml('P2', 'Piano'),
  parts: partXml('P1', bar(true)) + partXml('P2', bar(true)),
});
const BROKEN_XML = '<score-partwise><part-list></part-list></score-partwise>';
const FILES: Record<string, string> = {
  'lift.musicxml': SATB_XML,
  'pianos.musicxml': PIANOS_XML,
  'broken.musicxml': BROKEN_XML,
  'single.musicxml': singlePart(bar(true)),
};

let container: HTMLElement;
let root: Root;
let fetched: string[];
let fetchMode: 'synthetic' | 'real';
let holdNextScore: Promise<void> | null = null; // the next library score fetch waits for this

async function sha(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function entry(id: string, title: string, file: string, parts: string, partCount: number, licence = 'CC0 1.0') {
  return {
    id, title, altTitles: [], composer: 'A', lyricist: null, arranger: null, translator: null, tune: null,
    category: ['Hymn'], key: 'C', keyChanges: false, format: 'MusicXML', parts, partCount, satb: parts === 'Soprano, Alto, Tenor, Bass',
    file, bytes: FILES[file]!.length, sha256: await sha(FILES[file]!), fileRights: 'CC0',
    source: { name: 'Test source', repoUrl: 'https://example.test/r', commit: 'a'.repeat(40), path: `${id}.musicxml`, permalink: 'https://example.test/p', licence, licenceUrl: 'https://example.test/c', attribution: `${title}. Credit to Pat Example for the ${licence} file.` },
  };
}

beforeEach(async () => {
  localStorage.clear();
  window.location.hash = '';
  document.title = '';
  Object.defineProperty(globalThis, 'indexedDB', { value: new FakeIndexedDb(), configurable: true, writable: true });
  class FakeContext {
    state = 'running';
    resume = (): Promise<void> => Promise.resolve();
    close = (): Promise<void> => Promise.resolve();
  }
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
  fake.pause.mockClear();
  fake.play.mockClear();
  fetched = [];
  holdNextScore = null;
  fetchMode = 'synthetic';
  const entries = [
    await entry('lift-every-voice-and-sing', 'Lift Every Voice and Sing', 'lift.musicxml', 'Soprano, Alto, Tenor, Bass', 4, 'CC BY 3.0'),
    await entry('two-pianos', 'Two Pianos', 'pianos.musicxml', 'Piano x2', 2),
    await entry('broken', 'Broken Score', 'broken.musicxml', 'Piano', 1),
  ];
  const catalogue = JSON.stringify({ version: 1, generatedBy: 'test', count: entries.length, totalBytes: 1, entries });
  vi.stubGlobal('fetch', (url: string) => {
    fetched.push(url);
    const name = url.split('/').pop()!;
    if (holdNextScore !== null && url.includes('/library/') && name !== 'catalogue.json') {
      const gate = holdNextScore
      holdNextScore = null
      return gate.then(() => new Response(readPublic(`library/${name}`) as unknown as BodyInit))
    }
    if (fetchMode === 'real') {
      const path = url.includes('/catalogue/') ? `catalogue/${url.split('/catalogue/')[1]!}` : `library/${name}`;
      try {
        return Promise.resolve(new Response(readPublic(path) as unknown as BodyInit));
      } catch {
        return Promise.resolve(new Response('', { status: 404 }));
      }
    }
    return Promise.resolve(name === 'catalogue.json' ? new Response(catalogue) : FILES[name] ? new Response(FILES[name]) : new Response('', { status: 404 }));
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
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
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}
async function start(hash = ''): Promise<void> {
  window.location.hash = hash;
  await act(async () => root.render(createElement(App)));
  await settle();
}
/** What a link click, Back or Forward does: the hash changes and the browser reports it. */
async function go(hash: string): Promise<void> {
  window.location.hash = hash;
  await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
  await settle();
}
const pageEl = (name: string): HTMLElement | null => container.querySelector(`[data-page="${name}"]`);
const visiblePages = (): string[] =>
  [...container.querySelectorAll<HTMLElement>('[data-page]')].filter((p) => !p.hidden).map((p) => p.dataset.page!);
const button = (text: string): HTMLButtonElement | undefined => [...container.querySelectorAll('button')].find((b) => b.textContent === text);
const currentScore = (): string | null => container.querySelector('[data-testid="current-score"] strong')?.textContent ?? null;
const myPartPressed = (): string[] =>
  [...container.querySelectorAll('.mixer__choices button[aria-pressed="true"]')].map((b) => (b.textContent ?? '').replace('✓', '').trim());
async function chooseFile(file: File): Promise<void> {
  const input = container.querySelector<HTMLInputElement>('input.import__file')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await settle();
}
async function loadFromFind(title: string): Promise<void> {
  const load = container.querySelector<HTMLButtonElement>(`button[aria-label="Load ${title} into Clef2Do"]`)!;
  await act(async () => load.click());
  await settle();
}
const scoreFetches = (): string[] => fetched.filter((u) => /\.(musicxml|mxl)$/.test(u));
const stats = (): { totals?: { attempted: number; succeeded: number } } =>
  JSON.parse(localStorage.getItem(IMPORT_STATS_STORAGE_KEY) ?? '{}') as { totals?: { attempted: number; succeeded: number } };

describe('routing', () => {
  it('opens Home for an empty or unknown hash', async () => {
    await start('');
    expect(visiblePages()).toEqual(['home']);
    await go('#/nowhere');
    expect(visiblePages()).toEqual(['home']);
  });

  it('shows each page for its route', async () => {
    await start('');
    for (const [hash, page] of [['#/find', 'find'], ['#/hymns', 'hymns'], ['#/help', 'help'], ['#/practise', 'practise'], ['#/', 'home']] as const) {
      await go(hash);
      expect(visiblePages()).toEqual([page]);
    }
  });

  it('follows the hash as Back and Forward change it, and sets the title for each page', async () => {
    await start('');
    const seen: string[] = [];
    for (const hash of ['#/find', '#/hymns', '#/help']) {
      await go(hash);
      seen.push(document.title);
    }
    // Back, Back, Forward arrive as hash changes to earlier and later entries.
    await go('#/hymns');
    expect(visiblePages()).toEqual(['hymns']);
    expect(document.title).toBe('Hymns – Clef2Do');
    await go('#/find');
    expect(document.title).toBe('Find a Score – Clef2Do');
    await go('#/hymns');
    expect(document.title).toBe('Hymns – Clef2Do');
    expect(seen).toEqual(['Find a Score – Clef2Do', 'Hymns – Clef2Do', 'Help – Clef2Do']);
  });

  it('sets the document title from the route table on start', async () => {
    await start('#/help');
    expect(document.title).toBe(ROUTES.find((r) => r.page === 'help')!.title);
  });

  it('moves focus to the page heading on every route change, but not on the first page', async () => {
    await start('');
    expect(document.activeElement?.tagName).not.toBe('H1');
    for (const page of ['find', 'hymns', 'help', 'practise', 'home'] as const) {
      await go(ROUTES.find((r) => r.page === page)!.hash);
      const heading = pageEl(page)!.querySelector('h1')!;
      expect(document.activeElement, page).toBe(heading);
      expect(heading.getAttribute('tabindex')).toBe('-1');
    }
  });

  it('has exactly one h1 on screen on every page', async () => {
    await start('');
    for (const r of ROUTES) {
      await go(r.hash);
      const visible = [...container.querySelectorAll('h1')].filter((h) => h.closest('[hidden]') === null);
      expect(visible, r.page).toHaveLength(1);
    }
  });
});

describe('navigation landmarks', () => {
  it('has a labelled nav with one link per page, and aria-current on the current one only', async () => {
    await start('');
    const nav = container.querySelector('nav[aria-label="Main"]')!;
    expect([...nav.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      ROUTES.map((r) => [r.label, r.hash]),
    );
    for (const r of ROUTES) {
      await go(r.hash);
      const current = [...nav.querySelectorAll('a[aria-current="page"]')].map((a) => a.textContent);
      expect(current, r.page).toEqual([r.label]);
    }
  });

  it('puts a skip link first, which moves focus to the main region without changing the page', async () => {
    await start('#/help');
    const skip = container.querySelector<HTMLAnchorElement>('a.skip-link')!;
    expect(container.querySelector('a, button')).toBe(skip);
    await act(async () => skip.click());
    expect(document.activeElement).toBe(container.querySelector('main#main'));
    expect(visiblePages()).toEqual(['help']);
    expect(window.location.hash).toBe('#/help');
  });

  it('keeps the brand a link to Home and the main region labelled for assistive technology', async () => {
    await start('#/help');
    expect(container.querySelector('a.app__brand')?.getAttribute('href')).toBe('#/');
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelectorAll('nav')).toHaveLength(1);
  });

  it('has 44 px targets for the navigation links in the stylesheet', async () => {
    const css = new TextDecoder().decode(readPublic('../src/site.css'));
    expect(css).toMatch(/\.site-nav__link \{[^}]*min-height: 44px;/);
  });
});

describe('Home', () => {
  it('is short: a purpose, one main action, the formats and three links, with no score list or catalogue', async () => {
    await start('');
    const home = pageEl('home')!;
    expect(home.querySelector('a.home__cta')?.getAttribute('href')).toBe('#/practise');
    expect([...home.querySelectorAll('.home__links a')].map((a) => a.getAttribute('href'))).toEqual(['#/find', '#/hymns', '#/help']);
    expect(home.querySelector('.library__card, .library__results, .catalogue, details, input[type="search"], input[type="file"]')).toBeNull();
    expect(home.textContent).not.toContain('Load into Clef2Do');
    expect(home.querySelectorAll('li').length).toBeLessThanOrEqual(3);
    expect(fetched).toEqual([]); // no catalogue is fetched for the front page
  });

  it('states the accepted formats truthfully and does not claim PDF or photo support', async () => {
    await start('');
    const text = pageEl('home')!.textContent ?? '';
    expect(text).toContain(HOME_FORMATS);
    expect(text).toContain('MusicXML (.musicxml, .xml)');
    expect(text).toContain('(.mxl)');
    expect(text).toContain(HOME_PLANNED);
    expect(text).toContain(HOME_PRIVACY);
    expect(text).not.toMatch(/(accepts?|supports?|reads?|open)[^.]*\b(PDF|photo|image|scan)/i);
  });
});

describe('Practise state survives navigation', () => {
  it('keeps the score, the My part choice and the page content after Practise to Find a Score and back', async () => {
    await start('#/practise');
    await chooseFile(new File([SATB_XML], 'mine.musicxml'));
    expect(container.querySelector('.measures')).not.toBeNull();
    const bass = [...container.querySelectorAll<HTMLButtonElement>('.mixer__choices button')].find((b) => b.textContent!.includes('Bass'))!;
    await act(async () => bass.click());
    expect(myPartPressed()).toEqual(['Bass']);
    expect(stats().totals).toMatchObject({ attempted: 1, succeeded: 1 });

    await go('#/find');
    expect(visiblePages()).toEqual(['find']);
    expect(pageEl('practise')!.hidden).toBe(true);
    await go('#/practise');

    expect(visiblePages()).toEqual(['practise']);
    expect(currentScore()).toBe('mine.musicxml');
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(myPartPressed()).toEqual(['Bass']);
    expect(stats().totals).toMatchObject({ attempted: 1, succeeded: 1 }); // not imported again
  });

  it('pauses playback when leaving Practise, and the controls are hidden with the page', async () => {
    await start('#/practise');
    await chooseFile(new File([SATB_XML], 'mine.musicxml'));
    const transportButton = (): HTMLButtonElement => container.querySelector<HTMLButtonElement>('.transport .pb-button--primary')!;
    expect(transportButton().textContent).toBe('Play');
    await act(async () => transportButton().click());
    await settle();
    expect(fake.play).toHaveBeenCalledTimes(1);
    expect(transportButton().textContent).toBe('Pause');

    await go('#/help');
    expect(fake.pause).toHaveBeenCalledTimes(1);
    expect(pageEl('practise')!.hidden).toBe(true);
    expect(pageEl('practise')!.querySelector('.transport')).not.toBeNull(); // still mounted, so it can resume
    expect(container.querySelector('.app--has-transport')).toBeNull();

    await go('#/practise');
    expect(transportButton().textContent).toBe('Play');
    expect(container.querySelector('.app--has-transport')).not.toBeNull();
  });

  it('does not pause or restart anything when nothing is playing', async () => {
    await start('#/practise');
    await chooseFile(new File([SATB_XML], 'mine.musicxml'));
    await go('#/find');
    await go('#/practise');
    expect(fake.pause).not.toHaveBeenCalled();
    expect(fake.play).not.toHaveBeenCalled();
  });

  it('shows the floating toolbar and transport only on Practise', async () => {
    await start('#/practise');
    await chooseFile(new File([SATB_XML], 'mine.musicxml'));
    for (const hash of ['#/', '#/find', '#/hymns', '#/help']) {
      await go(hash);
      const shown = [...container.querySelectorAll('.transport, .float-toolbar')].filter((el) => el.closest('[hidden]') === null);
      expect(shown, hash).toHaveLength(0);
    }
    await go('#/practise');
    expect([...container.querySelectorAll('.transport')].filter((el) => el.closest('[hidden]') === null)).toHaveLength(1);
  });
});

describe('Find a Score', () => {
  it('loads nothing on its own, and the page shows a count and one Load button per score', async () => {
    await start('#/find');
    expect(container.querySelector('.measures')).toBeNull();
    expect(scoreFetches()).toEqual([]);
    expect(container.querySelector('[data-testid="current-score"]')).toBeNull();
    expect(container.querySelector('.library__count')?.textContent).toBe('3 scores found');
    expect(container.querySelectorAll('button.library__load')).toHaveLength(3);
  });

  it('shows only the title and the Load button on a card', async () => {
    await start('#/find');
    for (const card of container.querySelectorAll('li.library__card')) {
      expect([...card.children].map((c) => c.tagName)).toEqual(['H3', 'BUTTON']);
      expect(card.querySelector('button')?.textContent).toBe('Load into Clef2Do');
    }
    expect(container.querySelector('li.library__card')?.textContent).not.toMatch(/licen|source|key:|category/i);
  });

  it('keeps the credit for a CC BY score in one collapsed Sources and licences section at the bottom', async () => {
    await start('#/find');
    const details = container.querySelector<HTMLDetailsElement>('details.library__sources')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('Sources and licences');
    expect(details.textContent).toContain('CC BY 3.0');
    expect(details.textContent).toContain('Credit to Pat Example');
    expect(container.querySelectorAll('details.library__sources')).toHaveLength(1);
  });

  it('lists the credit of the shipped CC BY score', async () => {
    fetchMode = 'real';
    await start('#/find');
    const text = container.querySelector('details.library__sources')?.textContent ?? '';
    expect(text).toContain('CC BY 3.0');
    expect(text).toContain('Pilato');
  });

  it('loads the chosen score through the existing path, opens Practise with it, and does not save it', async () => {
    await start('#/find');
    await loadFromFind('Lift Every Voice and Sing');
    expect(window.location.hash).toBe('#/practise');
    expect(visiblePages()).toEqual(['practise']);
    expect(document.title).toBe('Practise – Clef2Do');
    expect(currentScore()).toBe('Lift Every Voice and Sing.musicxml');
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(container.querySelectorAll('.mixer__choices button').length).toBeGreaterThanOrEqual(4);
    expect(document.activeElement).toBe(pageEl('practise')!.querySelector('h1'));
    expect(container.querySelector('.saved__notice')).toBeNull();
    expect(button('Copy link')).toBeDefined();
  });

  it('says a load replaces the score on screen, only when there is one', async () => {
    await start('#/find');
    expect(container.querySelector('[data-testid="replace-hint"]')).toBeNull();
    await loadFromFind('Two Pianos');
    await go('#/find');
    expect(container.querySelector('[data-testid="replace-hint"]')?.textContent).toContain('Two Pianos.musicxml');
  });

  it('keeps the previous score and stays on the page when the file is refused, and never counts it as a success', async () => {
    await start('#/find');
    await loadFromFind('Two Pianos');
    await go('#/find');
    await loadFromFind('Broken Score');
    expect(visiblePages()).toEqual(['find']);
    const box = container.querySelector('[data-testid="library-import-failure"]')!;
    expect(box.getAttribute('role')).toBe('alert');
    expect(box.textContent).toContain('“Broken Score.musicxml” was not loaded.');
    expect(box.textContent).toContain('The score still loaded is “Two Pianos.musicxml”. It was not changed.');
    expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Try again']);
    expect(stats().totals).toMatchObject({ attempted: 2, succeeded: 1 });
    await go('#/practise');
    expect(currentScore()).toBe('Two Pianos.musicxml');
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(container.querySelector('.import__error')?.textContent).toContain('Two Pianos.musicxml');
  });

  it('stays on the page, with the existing message, when the file cannot be fetched', async () => {
    await start('#/find');
    await loadFromFind('Two Pianos');
    await go('#/find');
    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('catalogue.json')) return Promise.resolve(new Response(JSON.stringify({ version: 1, generatedBy: 't', count: 0, totalBytes: 0, entries: [] })));
      return Promise.reject(new TypeError('offline'));
    });
    clearCatalogueCache();
    // The catalogue is already on the page; only the file fetch fails.
    await loadFromFind('Lift Every Voice and Sing');
    expect(visiblePages()).toEqual(['find']);
    expect(container.querySelector('li.library__card [role="alert"]')?.textContent).toContain('Could not load this score');
    await go('#/practise');
    expect(currentScore()).toBe('Two Pianos.musicxml');
  });

  it('does not jump to Practise when the user has already moved to another page', async () => {
    await start('#/find');
    let release: (r: Response) => void = () => {};
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string) => (url.endsWith('pianos.musicxml') ? new Promise<Response>((r) => { release = r; }) : original(url)));
    const load = container.querySelector<HTMLButtonElement>('button[aria-label="Load Two Pianos into Clef2Do"]')!;
    await act(async () => load.click());
    await go('#/help');
    await act(async () => { release(new Response(PIANOS_XML)); });
    await settle();
    expect(visiblePages()).toEqual(['help']);
    expect(window.location.hash).toBe('#/help');
  });
});

describe('Hymns', () => {
  it('shows the SATB label only for Lift Every Voice and Sing, and Practise SATB plays it from the Practise page', async () => {
    fetchMode = 'real';
    await start('#/hymns');
    const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, 'Lift Every Voice');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const card = container.querySelector('.catalogue__card')!;
    expect(card.querySelector('.catalogue__score-status')?.textContent).toBe('SATB score (4 parts)');
    const action = card.querySelector<HTMLButtonElement>('.catalogue__open button')!;
    expect(action.textContent).toBe('Practise SATB');
    await act(async () => action.click());
    await settle();
    expect(visiblePages()).toEqual(['practise']);
    expect(currentScore()).toBe('Lift Every Voice and Sing.mxl');
    const choices = [...container.querySelectorAll('.mixer__choices button')].map((b) => (b.textContent ?? '').replace('✓', '').trim());
    for (const voice of ['Soprano', 'Alto', 'Tenor', 'Bass']) expect(choices).toContain(voice);
  });

  it('Practise SATB pressed, then a link pasted while the file is fetched: the link stays and the stale press does not navigate', async () => {
    fetchMode = 'real';
    await start('#/hymns');
    const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, 'Lift Every Voice');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    let release = (): void => {};
    holdNextScore = new Promise<void>((resolve) => { release = resolve; });
    await act(async () => container.querySelector<HTMLButtonElement>('.catalogue__open button')!.click());
    await settle();
    window.location.hash = '#sample=alleluia'; // no score yet, so the link applies directly
    await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await settle();
    const sample = currentScore();
    expect(sample).not.toBeNull();
    expect(sample).not.toBe('Lift Every Voice and Sing.mxl');
    const pageBefore = visiblePages();
    release();
    await settle();
    expect(currentScore()).toBe(sample);
    expect(visiblePages()).toEqual(pageBefore);
  });

  it('lists no demonstration hymn or edition: the user-facing catalogue holds only real hymns and carols', async () => {
    fetchMode = 'real';
    await start('#/hymns');
    const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, 'Demonstration hymn');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('.catalogue__card')).toBeNull();
    expect(container.querySelector('[data-page="hymns"]')?.textContent).not.toMatch(/Sample A|Sample B|demonstration data/i);
    expect(container.querySelector('[data-testid="catalogue-growing"]')?.textContent).toContain('9 hymns available; more coming.');
  });

  it('opens nothing by itself', async () => {
    fetchMode = 'real';
    await start('#/hymns');
    expect(scoreFetches()).toEqual([]);
    expect(container.querySelector('.measures')).toBeNull();
  });
});

describe('practice links', () => {
  it('opens Practise for a sample link and loads it with the chosen part', async () => {
    await start('#sample=alleluia&part=Alto');
    expect(visiblePages()).toEqual(['practise']);
    expect(currentScore()).toBe('Alleluia (sample)');
    expect(myPartPressed()).toEqual(['Alto']);
    expect(window.location.hash).toBe('#sample=alleluia&part=Alto');
  });

  it('does not load a practice link again when the user comes back to Practise', async () => {
    await start('#sample=alleluia&part=Alto');
    await go('#/find');
    await go('#sample=alleluia&part=Alto'); // Back to the link entry
    expect(visiblePages()).toEqual(['practise']);
    expect(stats().totals).toBeUndefined(); // samples are not file imports; nothing was run twice
    expect(myPartPressed()).toEqual(['Alto']);
  });
});

describe('first-visit guide', () => {
  it('shows on a first visit to Home and Practise, and not on Find a Score or Hymns', async () => {
    await start('');
    // Home keeps the guide behind a Quick start button so the front page stays short.
    const toggle = [...pageEl('home')!.querySelectorAll('button')].find((b) => b.textContent === 'Quick start')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(pageEl('home')!.querySelector('[data-testid="onboarding"]')).toBeNull();
    await act(async () => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(pageEl('home')!.querySelector('[data-testid="onboarding"]')).not.toBeNull();
    await go('#/find');
    expect(container.querySelector('[data-testid="onboarding"]')).toBeNull();
    await go('#/practise');
    expect(pageEl('practise')!.querySelector('[data-testid="onboarding"]')).not.toBeNull();
  });

  it('is a non-modal card with three steps, and does not take focus', async () => {
    await start('#/practise');
    const card = container.querySelector<HTMLElement>('[data-testid="onboarding"]')!;
    expect(card.getAttribute('role')).toBeNull();
    expect(card.getAttribute('aria-modal')).toBeNull();
    expect(card.querySelectorAll('ol li')).toHaveLength(3);
    expect(card.contains(document.activeElement)).toBe(false);
  });

  it('stays dismissed for a returning visitor, and can be reopened from Help and from the navigation', async () => {
    await start('#/practise');
    await act(async () => button('Got it, hide this')!.click());
    expect(container.querySelector('[data-testid="onboarding"]')).toBeNull();
    expect(localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBe('dismissed');

    // A later visit: not forced.
    act(() => root.unmount());
    root = createRoot(container);
    await start('');
    expect(container.querySelector('[data-testid="onboarding"]')).toBeNull();
    await go('#/practise');
    expect(container.querySelector('[data-testid="onboarding"]')).toBeNull();

    await go('#/help');
    await act(async () => button('Show the quick start guide')!.click());
    expect(pageEl('help')!.querySelector('[data-testid="onboarding"]')).not.toBeNull();
    expect(localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBeNull();
    await act(async () => button('Got it, hide this')!.click());

    await go('#/find');
    await act(async () => button('Quick start')!.click());
    await settle();
    expect(visiblePages()).toEqual(['home']);
    expect(pageEl('home')!.querySelector('[data-testid="onboarding"]')).not.toBeNull();
  });
});

describe('Help', () => {
  it('has the nine topics, says PDF and photo reading is not available yet, and recognition review is planned', async () => {
    await start('#/help');
    const headings = [...pageEl('help')!.querySelectorAll('h2')].map((h) => h.textContent).filter((t) => /^\d\./.test(t ?? ''));
    expect(headings).toHaveLength(9);
    const text = pageEl('help')!.textContent ?? '';
    expect(text).toContain('Built-in PDF and photo reading is not available yet');
    expect(text).toContain('MuseScore or Audiveris');
    expect(text).toMatch(/Not available yet\. Reading PDFs and photos inside Clef2Do is planned/);
    for (const word of ['moh', 'loh', 'toh', 'de, ri, me, fi, se, le']) expect(text).toContain(word);
  });
});
