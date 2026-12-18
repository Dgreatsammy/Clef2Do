// @vitest-environment happy-dom
// Races between a practice link that is still loading and something the user does (D-101, D-106):
// the newest request always wins, a stale import is never acted on, and a microphone melody is not replaced unasked.
import { createElement, act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml, singlePart, restXml } from '../import/__tests__/musicXmlBuilders.ts';
import { FakeIndexedDb } from '../state/__tests__/fakeIndexedDb.ts';
import { DB_NAME, META_STORE } from '../state/savedScores.ts';
import { clearCatalogueCache } from '../library/libraryClient.ts';
import { LINK_UNKNOWN_SCORE_NOTICE } from '../share/practiceLink.ts';
import { IMPORT_STATS_STORAGE_KEY } from '../state/importStats.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A file whose name is held does not finish importing until the test releases it.
const held = vi.hoisted(() => ({ gates: new Map<string, Promise<void>>(), calls: [] as string[] }));
vi.mock('../import/pipeline.ts', async () => {
  const actual = await vi.importActual<typeof import('../import/pipeline.ts')>('../import/pipeline.ts');
  return {
    ...actual,
    runImportPipeline: async (file: File) => {
      held.calls.push(file.name);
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

/** Makes the fetch of one library file wait; the returned function lets it finish. */
function holdFetch(file: string): () => void {
  let release = (): void => {};
  fetchHolds.set(file, new Promise<void>((resolve) => { release = resolve; }));
  return release;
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
async function goTo(route: string): Promise<void> {
  window.location.hash = route;
  await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
  await settle();
}
async function chooseFile(name: string, text = SINGLE_XML): Promise<void> {
  const input = container.querySelector<HTMLInputElement>('input.import__file')!;
  Object.defineProperty(input, 'files', { value: [new File([text], name)], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await settle();
}
const confirmBox = (): HTMLElement | null => container.querySelector('[data-testid="link-confirm"]');
const replaceBox = (): HTMLElement | null => container.querySelector('[data-testid="replace-confirm"]');
const loaded = (): string | null => container.querySelector('[data-testid="current-score"] strong')?.textContent ?? null;
const buttonByText = (t: string): HTMLButtonElement | undefined => [...container.querySelectorAll('button')].find((b) => b.textContent === t);
const buttonByLabel = (l: string): HTMLButtonElement | undefined => [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === l);
const practiseText = (): string => container.querySelector('[data-page="practise"] .score')?.textContent ?? '';
const count = (file: string): number => fetched.filter((u) => u.endsWith(file)).length;
const page = (): string | null => container.querySelector<HTMLElement>('[data-page]:not([hidden])')?.getAttribute('data-page') ?? null;
async function click(el: HTMLElement | undefined): Promise<void> {
  expect(el).toBeDefined();
  await act(async () => el!.click());
  await settle();
}
const LINK_LIFT = '#library=lift-every-voice-and-sing';
const LINK_SINGLE = '#library=single-voice';

describe('1. a link that is still loading never overrides what the user did meanwhile', () => {
  it('(a) a file the user imports during the link fetch wins; the link does nothing', async () => {
    const release = holdFetch('lift.musicxml');
    await open('#/practise');
    await pasteLink(LINK_LIFT);
    expect(count('lift.musicxml')).toBe(1);
    await chooseFile(MINE);
    expect(loaded()).toBe(MINE);
    release();
    await settle();
    expect(loaded()).toBe(MINE);
    expect(container.querySelector('.link-notice')).toBeNull();
  });

  it('(a2) the same when the link was on the start page', async () => {
    const release = holdFetch('lift.musicxml');
    await open(LINK_LIFT);
    await chooseFile(MINE);
    release();
    await settle();
    expect(loaded()).toBe(MINE);
  });

  it('(b) a Find a Score load during the link fetch wins too', async () => {
    const release = holdFetch('lift.musicxml');
    await open('#/practise');
    await pasteLink(LINK_LIFT);
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    expect(loaded()).toBe('Single Voice.musicxml');
    release();
    await settle();
    expect(loaded()).toBe('Single Voice.musicxml');
  });

  it('(b2) opening a saved score during the link fetch wins too', async () => {
    await open('#/practise');
    await chooseFile(MINE); // saved on this device
    const release = holdFetch('lift.musicxml');
    await pasteLink(LINK_LIFT); // asks first: a score is loaded
    await click(buttonByText('Load'));
    expect(count('lift.musicxml')).toBe(1);
    await click(buttonByLabel(`Open saved score ${MINE}`));
    release();
    await settle();
    expect(loaded()).toBe(MINE);
  });

  it('(b3) a sample picked during the link fetch wins too', async () => {
    const release = holdFetch('lift.musicxml');
    await open('#/practise');
    await pasteLink(LINK_LIFT);
    await click(container.querySelector<HTMLButtonElement>('.import__sample-list button') ?? undefined);
    const sample = loaded();
    expect(sample).not.toBeNull();
    release();
    await settle();
    expect(loaded()).toBe(sample);
  });

  it('(c) two links in quick succession: the later one pasted wins even when the earlier fetch finishes last', async () => {
    const release = holdFetch('lift.musicxml');
    await open('#/help');
    await pasteLink(LINK_LIFT);
    await pasteLink(LINK_SINGLE);
    expect(loaded()).toBe('Single Voice.musicxml');
    release();
    await settle();
    expect(loaded()).toBe('Single Voice.musicxml');
  });

  it('(c2, pinning) a later link whose own fetch is the slow one still wins over an earlier link that finished first', async () => {
    const release = holdFetch('single.musicxml');
    await open('#/help');
    await pasteLink(LINK_LIFT);
    expect(loaded()).toMatch(/^Lift Every Voice/);
    await pasteLink(LINK_SINGLE); // asks first: a score is loaded
    await click(buttonByText('Load'));
    release();
    await settle();
    expect(loaded()).toBe('Single Voice.musicxml');
  });

  it('(d) a link pasted while the user\'s own import is still loading asks first, and Cancel keeps the import', async () => {
    const release = holdImport(MINE);
    await open('#/practise');
    await chooseFile(MINE); // still loading
    await pasteLink(LINK_SINGLE);
    expect(confirmBox()).not.toBeNull();
    expect(confirmBox()!.textContent).toContain('loading');
    expect(count('single.musicxml')).toBe(0);
    await click(buttonByText('Cancel'));
    release();
    await settle();
    expect(loaded()).toBe(MINE);
    expect(count('single.musicxml')).toBe(0);
  });

  it('(d2) the same for a sample link', async () => {
    const release = holdImport(MINE);
    await open('#/practise');
    await chooseFile(MINE);
    await pasteLink('#sample=alleluia');
    expect(confirmBox()).not.toBeNull();
    release();
    await settle();
    expect(loaded()).toBe(MINE);
  });

  it('(e) Back to an earlier link hash asks again; the same hash twice is one link', async () => {
    await open('#/help');
    await pasteLink(LINK_SINGLE);
    await pasteLink(LINK_LIFT);
    expect(confirmBox()).not.toBeNull();
    await pasteLink(LINK_LIFT); // the same hash again, with no route in between
    expect(container.querySelectorAll('[data-testid="link-confirm"]')).toHaveLength(1);
    await click(buttonByText('Load'));
    expect(count('lift.musicxml')).toBe(1);
    // "Back" to the first link
    await pasteLink(LINK_SINGLE);
    expect(confirmBox()).not.toBeNull();
    await click(buttonByText('Load'));
    expect(loaded()).toBe('Single Voice.musicxml');
    // a route in between makes the same link new again
    await goTo('#/find');
    await pasteLink(LINK_SINGLE);
    expect(confirmBox()).not.toBeNull();
  });

  it('(f) StrictMode: a first-load practice link is applied once', async () => {
    strict = true;
    await open(LINK_LIFT);
    expect(count('lift.musicxml')).toBe(1);
    expect(count('catalogue.json')).toBe(1);
    expect(loaded()).toMatch(/^Lift Every Voice/);
  });

  it('(f2) StrictMode: a link pasted into an open tab is applied once', async () => {
    strict = true;
    await open('#/help');
    await pasteLink(LINK_LIFT);
    expect(count('lift.musicxml')).toBe(1);
    expect(loaded()).toMatch(/^Lift Every Voice/);
  });
});

describe('2b. a Find press whose file is still being fetched is superseded by anything newer (D-106)', () => {
  it('a link pasted during the fetch applies; the stale press then does nothing and does not navigate', async () => {
    const release = holdFetch('lift.musicxml');
    await open('#/find');
    await click(buttonByLabel('Load Lift Every Voice and Sing into Clef2Do')); // fetch held
    await pasteLink(LINK_SINGLE); // no score yet, so it applies directly
    expect(loaded()).toBe('Single Voice.musicxml');
    await goTo('#/find'); // the stale press must not pull the user back to Practise
    release();
    await settle();
    expect(loaded()).toBe('Single Voice.musicxml');
    expect(page()).toBe('find');
  });

  it('a sample picked during the fetch stays', async () => {
    const release = holdFetch('lift.musicxml');
    await open('#/find');
    await click(buttonByLabel('Load Lift Every Voice and Sing into Clef2Do'));
    await goTo('#/practise');
    await click(container.querySelector<HTMLButtonElement>('.import__sample-list button') ?? undefined);
    const sample = loaded();
    expect(sample).not.toBeNull();
    await goTo('#/find');
    release();
    await settle();
    expect(loaded()).toBe(sample);
    expect(page()).toBe('find');
  });

  it('a file chosen during the fetch stays', async () => {
    const release = holdFetch('lift.musicxml');
    await open('#/find');
    await click(buttonByLabel('Load Lift Every Voice and Sing into Clef2Do'));
    await goTo('#/practise');
    await chooseFile(MINE);
    expect(loaded()).toBe(MINE);
    await goTo('#/find');
    release();
    await settle();
    expect(loaded()).toBe(MINE);
    expect(page()).toBe('find');
  });
});

describe('2c. starting any load withdraws a link confirm that is waiting', () => {
  it('a sample picked while the Load/Cancel question is open removes it', async () => {
    await open('#/practise');
    await chooseFile(MINE);
    await pasteLink(LINK_SINGLE);
    expect(confirmBox()).not.toBeNull();
    await click(container.querySelector<HTMLButtonElement>('.import__sample-list button') ?? undefined);
    expect(confirmBox()).toBeNull();
  });

  it('a Find press removes it too', async () => {
    await open('#/practise');
    await chooseFile(MINE);
    await pasteLink(LINK_SINGLE);
    expect(confirmBox()).not.toBeNull();
    await goTo('#/find');
    await click(buttonByLabel('Load Lift Every Voice and Sing into Clef2Do'));
    expect(confirmBox()).toBeNull();
  });
});

describe('2. a stale import is not acted on', () => {
  it('is not saved on this device when something newer took over', async () => {
    const release = holdImport(MINE);
    await open('#/practise');
    await chooseFile(MINE); // loading, held
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do')); // newer: takes over and opens Practise
    expect(loaded()).toBe('Single Voice.musicxml');
    release();
    await settle();
    expect(loaded()).toBe('Single Voice.musicxml');
    const db = (globalThis as unknown as { indexedDB: FakeIndexedDb }).indexedDB;
    expect(db.records(DB_NAME, META_STORE).size).toBe(0);
  });

  it('a library load that lost to a newer one does not take the user to Practise', async () => {
    const release = holdImport('Single Voice.musicxml');
    await open('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do')); // loading, held
    await click(buttonByLabel('Load Lift Every Voice and Sing into Clef2Do')); // newer, finishes first and opens Practise
    expect(page()).toBe('practise');
    expect(loaded()).toMatch(/^Lift Every Voice/);
    await goTo('#/find');
    release(); // the older one finishes now: the score on screen is a different one
    await settle();
    expect(page()).toBe('find');
    expect(loaded()).toMatch(/^Lift Every Voice/);
  });
});

describe('1b. imports that finish out of order: the newest request wins', () => {
  const BROKEN = 'not a score';
  const NEWER = 'Single Voice.musicxml';
  const newerFromFind = async (): Promise<void> => {
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
  };
  it('two imports in succession, the older finishing last: the newer stays', async () => {
    const release = holdImport('Older.musicxml');
    await open('#/practise');
    await chooseFile('Older.musicxml', SATB_XML); // loading, held; four parts, so a wrong winner shows
    await newerFromFind(); // the file picker is disabled while loading; Find a Score is not
    expect(loaded()).toBe(NEWER);
    release();
    await settle();
    expect(loaded()).toBe(NEWER);
    expect(practiseText()).not.toContain('Alto'); // the label alone is not proof: the score itself must be the newer, single-part one
  });

  it('an older import that fails after a newer success does not replace it or show its error', async () => {
    const release = holdImport('Older.musicxml');
    await open('#/practise');
    await chooseFile('Older.musicxml', BROKEN); // loading, held, will fail
    await newerFromFind();
    release();
    await settle();
    expect(loaded()).toBe(NEWER);
    expect(container.querySelector('.import__error')).toBeNull();
  });

  it('a failed import after a valid score keeps the score and names the failed file', async () => {
    await open('#/practise');
    await chooseFile('Good.musicxml');
    await chooseFile('Broken.musicxml', BROKEN);
    expect(loaded()).toBe('Good.musicxml');
    expect(container.querySelector('.import__error')?.textContent).toContain('Broken.musicxml');
  });
});

describe('10. replacing a score that cannot be recovered asks first', () => {
  async function loadMelody(): Promise<void> {
    await open('#/practise');
    await click(container.querySelector<HTMLButtonElement>('.melody-entry > button') ?? undefined);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    await click(container.querySelector<HTMLButtonElement>('[data-testid="use-melody"]') ?? undefined);
    expect(loaded()).toBe('sung-melody.musicxml');
  }

  it('a microphone melody: Load asks, Cancel keeps it', async () => {
    await loadMelody();
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    expect(replaceBox()).not.toBeNull();
    expect(replaceBox()!.textContent).toContain('microphone');
    expect(page()).toBe('find');
    await click([...replaceBox()!.querySelectorAll('button')].find((b) => b.textContent === 'Cancel'));
    expect(replaceBox()).toBeNull();
    expect(loaded()).toBe('sung-melody.musicxml');
    expect(page()).toBe('find');
  });

  it('a microphone melody: Load replaces it and opens Practise', async () => {
    await loadMelody();
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    await click([...replaceBox()!.querySelectorAll('button')].find((b) => b.textContent === 'Load'));
    expect(loaded()).toBe('Single Voice.musicxml');
    expect(page()).toBe('practise');
    expect(replaceBox()).toBeNull();
  });

  it('a file the user picked is recoverable: one press replaces it, no question', async () => {
    await open('#/practise');
    await chooseFile(MINE);
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    expect(replaceBox()).toBeNull();
    expect(loaded()).toBe('Single Voice.musicxml');
  });

  it('leaving the page withdraws the question; nothing is loaded', async () => {
    await loadMelody();
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    await goTo('#/help');
    await goTo('#/find');
    expect(replaceBox()).toBeNull();
    expect(loaded()).toBe('sung-melody.musicxml');
  });
});

describe('6. an unknown sample name shows the notice that an unknown library id shows', () => {
  it('on start', async () => {
    await open('#sample=no-such-sample');
    expect(container.querySelector('.link-notice')?.textContent).toBe(LINK_UNKNOWN_SCORE_NOTICE);
    expect(loaded()).toBeNull();
  });
  it('in an open tab, and a malformed name stays silent', async () => {
    await open('#/help');
    await pasteLink('#sample=NO%20SUCH');
    expect(container.querySelector('.link-notice')).toBeNull();
    await pasteLink('#sample=no-such-sample');
    expect(page()).toBe('practise');
    expect(container.querySelector('.link-notice')?.textContent).toBe(LINK_UNKNOWN_SCORE_NOTICE);
  });
  it('a known sample with a hash over the length limit routes Home and does not load', async () => {
    await open(`#sample=alleluia&x=${'y'.repeat(500)}`);
    expect(page()).toBe('home');
    expect(loaded()).toBeNull();
  });
});

describe('7. ids are unique while Home and Practise are both mounted', () => {
  it('has no duplicate id', async () => {
    await open('#/practise');
    await goTo('#/'); // Practise stays mounted but hidden
    await click(buttonByText('Quick start'));
    const ids = [...container.querySelectorAll('[id]')].map((e) => e.id);
    expect(container.querySelectorAll('[data-testid="onboarding"]').length).toBeGreaterThan(1);
    expect(ids.length).toBeGreaterThan(5);
    expect(new Set(ids).size).toBe(ids.length);
    // every aria reference points at exactly one element
    for (const el of container.querySelectorAll('[aria-labelledby],[aria-controls],[aria-describedby]')) {
      for (const attr of ['aria-labelledby', 'aria-controls', 'aria-describedby']) {
        for (const id of (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)) {
          const found = container.querySelectorAll(`[id="${id}"]`).length;
          // aria-controls may name a panel that is not rendered while it is closed; it must never name two.
          if (attr === 'aria-controls') expect(found, `${attr}=${id}`).toBeLessThanOrEqual(1);
          else expect(found, `${attr}=${id}`).toBe(1);
        }
      }
    }
  });
});

describe('9. the Quick start button always shows the guide', () => {
  it('on Practise with the guide already open it moves focus to the guide heading', async () => {
    await open('#/practise');
    const heading = container.querySelector<HTMLElement>('[data-page="practise"] [data-testid="onboarding"] h2')!;
    expect(heading).not.toBeNull();
    const scrolled = vi.fn();
    heading.scrollIntoView = scrolled;
    await click(buttonByText('Quick start'));
    expect(document.activeElement).toBe(heading);
    expect(scrolled).toHaveBeenCalledTimes(1);
  });
});

describe('11. every route that replaces the score asks first while a microphone melody is on screen (D-106 (11))', () => {
  const SUNG = 'sung-melody.musicxml';
  const BROKEN_TEXT = 'not a score';
  const savedCount = (): number => (globalThis as unknown as { indexedDB: FakeIndexedDb }).indexedDB.records(DB_NAME, META_STORE).size;
  const importsOf = (name: string): number => held.calls.filter((n) => n === name).length;
  const anyBox = (): HTMLElement | null => replaceBox() ?? confirmBox();
  const answer = async (label: 'Load' | 'Cancel'): Promise<void> => {
    await click([...anyBox()!.querySelectorAll('button')].find((b) => b.textContent === label));
  };
  const sampleButton = (): HTMLButtonElement | undefined => container.querySelector<HTMLButtonElement>('.import__sample-list button') ?? undefined;
  async function singMelody(): Promise<void> {
    if (container.querySelector('[data-testid="use-melody"]') === null) {
      await click(container.querySelector<HTMLButtonElement>('.melody-entry > button') ?? undefined);
      await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    }
    await click(container.querySelector<HTMLButtonElement>('[data-testid="use-melody"]') ?? undefined);
  }
  /** The melody on screen; returns what Cancel must leave exactly as it is. */
  async function melodyOnScreen(): Promise<{ text: string; stats: string | null }> {
    await open('#/practise');
    await singMelody();
    expect(loaded()).toBe(SUNG);
    return { text: practiseText(), stats: localStorage.getItem(IMPORT_STATS_STORAGE_KEY) };
  }
  const untouched = (before: { text: string; stats: string | null }, errorShown = false): void => {
    expect(anyBox()).toBeNull();
    expect(loaded()).toBe(SUNG);
    expect(practiseText()).toBe(before.text);
    expect(localStorage.getItem(IMPORT_STATS_STORAGE_KEY)).toBe(before.stats);
    if (!errorShown) expect(container.querySelector('.import__error')).toBeNull();
  };

  it('file picker (also drop and folder, which call the same function): Cancel keeps the melody; Load replaces it and saves the file', async () => {
    const before = await melodyOnScreen();
    await chooseFile(MINE, SATB_XML);
    expect(replaceBox()?.textContent).toContain('microphone');
    expect(importsOf(MINE)).toBe(0);
    await answer('Cancel');
    untouched(before);
    expect(importsOf(MINE)).toBe(0);
    expect(savedCount()).toBe(0);
    await chooseFile(MINE, SATB_XML);
    await answer('Load');
    expect(loaded()).toBe(MINE);
    expect(practiseText()).toContain('Alto');
    expect(savedCount()).toBe(1);
  });

  it('Try this file again: Cancel starts no import; Load imports again', async () => {
    const before = await melodyOnScreen();
    await chooseFile('Broken.musicxml', BROKEN_TEXT);
    await answer('Load'); // the first press asks too; the failed import leaves the melody on screen
    expect(importsOf('Broken.musicxml')).toBe(1);
    const afterFailure = { ...before, stats: localStorage.getItem(IMPORT_STATS_STORAGE_KEY) };
    await click(buttonByText('Try this file again'));
    expect(replaceBox()).not.toBeNull();
    await answer('Cancel');
    untouched({ ...afterFailure, text: before.text }, true);
    expect(importsOf('Broken.musicxml')).toBe(1);
    await click(buttonByText('Try this file again'));
    await answer('Load');
    expect(importsOf('Broken.musicxml')).toBe(2);
  });

  it('saved score: Cancel does not open it; Load does', async () => {
    await open('#/practise');
    await chooseFile(MINE, SATB_XML); // not from the microphone: no question, and it is saved
    expect(savedCount()).toBe(1);
    await singMelody(); // replaces a recoverable score: no question
    expect(replaceBox()).toBeNull();
    const before = { text: practiseText(), stats: localStorage.getItem(IMPORT_STATS_STORAGE_KEY) };
    expect(loaded()).toBe(SUNG);
    await click(buttonByLabel(`Open saved score ${MINE}`));
    expect(replaceBox()).not.toBeNull();
    await answer('Cancel');
    untouched(before);
    expect(importsOf(MINE)).toBe(1);
    await click(buttonByLabel(`Open saved score ${MINE}`));
    await answer('Load');
    expect(loaded()).toBe(MINE);
    expect(importsOf(MINE)).toBe(2);
  });

  it('built-in sample: Cancel keeps the melody; Load replaces it', async () => {
    const before = await melodyOnScreen();
    await click(sampleButton());
    expect(replaceBox()).not.toBeNull();
    await answer('Cancel');
    untouched(before);
    await click(sampleButton());
    await answer('Load');
    expect(loaded()).not.toBe(SUNG);
    expect(loaded()).not.toBeNull();
  });

  it('a practice link on the first load needs no question: a fresh page has no melody yet', async () => {
    await open('#sample=alleluia');
    expect(anyBox()).toBeNull();
    expect(loaded()).not.toBeNull();
  });

  it('a practice link into an open tab: one prompt (not two) that names the melody; Cancel keeps it; Load replaces it', async () => {
    const before = await melodyOnScreen();
    await pasteLink(LINK_SINGLE);
    expect(container.querySelectorAll('.link-confirm')).toHaveLength(1);
    expect(confirmBox()?.textContent).toContain('microphone');
    expect(replaceBox()).toBeNull();
    await answer('Cancel');
    untouched(before);
    expect(count('single.musicxml')).toBe(0);
    await goTo('#/help');
    await pasteLink(LINK_SINGLE);
    expect(container.querySelectorAll('.link-confirm')).toHaveLength(1);
    await answer('Load');
    expect(loaded()).toBe('Single Voice.musicxml');
  });

  it('Find a Score: Cancel keeps the melody and stays on the page; Load replaces it', async () => {
    const before = await melodyOnScreen();
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    expect(replaceBox()).not.toBeNull();
    await answer('Cancel');
    untouched(before);
    expect(importsOf('Single Voice.musicxml')).toBe(0);
    expect(page()).toBe('find');
    expect(container.textContent).not.toContain('Loading Single Voice');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    await answer('Load');
    expect(loaded()).toBe('Single Voice.musicxml');
  });

  async function searchHymns(text: string): Promise<void> {
    const search = container.querySelector<HTMLInputElement>('[data-page="hymns"] input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, text);
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  const hymnButtons = (): HTMLButtonElement[] => [...container.querySelectorAll<HTMLButtonElement>('[data-page="hymns"] .catalogue__open button')];

  it('Hymns: Cancel keeps the melody; Load replaces it', async () => {
    realPublic = true;
    const before = await melodyOnScreen();
    await goTo('#/hymns');
    await searchHymns('Lift Every Voice');
    await click(hymnButtons()[0]);
    expect(replaceBox()).not.toBeNull();
    await answer('Cancel');
    untouched(before);
    expect(importsOf('Lift Every Voice and Sing.mxl')).toBe(0);
    expect(hymnButtons()[0]!.textContent).not.toBe('Opening…');
    await click(hymnButtons()[0]);
    await answer('Load');
    expect(loaded()).toBe('Lift Every Voice and Sing.mxl');
  });

  it('a new microphone recording replacing an older melody asks too; Cancel keeps the older one', async () => {
    const before = await melodyOnScreen();
    await singMelody();
    expect(replaceBox()).not.toBeNull();
    await answer('Cancel');
    untouched(before);
    expect(importsOf(SUNG)).toBe(1);
    await singMelody();
    await answer('Load');
    expect(importsOf(SUNG)).toBe(2);
  });

  it('a melody that is still loading counts as unrecoverable: a Find press asks, and Cancel lets it finish', async () => {
    await open('#/practise');
    const release = holdImport(SUNG);
    await singMelody(); // loading, held
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    expect(replaceBox()?.textContent).toContain('still loading');
    await answer('Cancel');
    release();
    await settle();
    expect(loaded()).toBe(SUNG);
    expect(importsOf('Single Voice.musicxml')).toBe(0);
  });

  it('a score that did not come from the microphone: no question on any route, one press', async () => {
    await open('#/practise');
    await chooseFile(MINE);
    await chooseFile('Other.musicxml', SATB_XML);
    expect(anyBox()).toBeNull();
    expect(loaded()).toBe('Other.musicxml');
    await click(buttonByLabel(`Open saved score ${MINE}`));
    expect(anyBox()).toBeNull();
    expect(loaded()).toBe(MINE);
    await click(sampleButton());
    expect(anyBox()).toBeNull();
    expect(loaded()).not.toBe(MINE);
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    expect(anyBox()).toBeNull();
    expect(loaded()).toBe('Single Voice.musicxml');
    await pasteLink(LINK_LIFT); // a link into an open tab asks for any score, as before; it does not mention a microphone
    expect(confirmBox()).not.toBeNull();
    expect(confirmBox()!.textContent).not.toContain('microphone');
  });

  it('the question is accessible: a labelled group with a status line, 44 px buttons, focus moved to it, not printed', async () => {
    await melodyOnScreen();
    await chooseFile(MINE);
    const box = replaceBox()!;
    expect(box.getAttribute('role')).toBe('group');
    expect(box.getAttribute('aria-label')).not.toBeNull();
    expect(box.querySelector('[role="status"]')).not.toBeNull();
    expect(box.classList.contains('no-print')).toBe(true);
    expect(document.activeElement).toBe(box);
    expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Load', 'Cancel']);
    expect(box.querySelectorAll('button.import__button')).toHaveLength(2); // min-height 44px in App.css
  });
});

describe('12. a superseded press does not clear the current press\'s busy state', () => {
  it('Find: A held, B held; A superseded and released: B still Loading; B released: cleared', async () => {
    const releaseA = holdFetch('lift.musicxml');
    const releaseB = holdFetch('single.musicxml');
    await open('#/find');
    await click(buttonByLabel('Load Lift Every Voice and Sing into Clef2Do'));
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    expect(container.querySelector('.library__action')?.textContent).toBe('Loading Single Voice…');
    releaseA();
    await settle();
    expect(container.querySelector('.library__action')?.textContent).toBe('Loading Single Voice…');
    expect(buttonByLabel('Load Single Voice into Clef2Do')?.textContent).toBe('Loading…');
    releaseB();
    await settle();
    expect(loaded()).toBe('Single Voice.musicxml'); // B applied and opened Practise; the Find page then starts idle
    expect(page()).toBe('practise');
    await goTo('#/find');
    expect(container.querySelector('.library__action')?.textContent).toBe('');
    expect(buttonByLabel('Load Single Voice into Clef2Do')?.textContent).toBe('Load into Clef2Do');
  });

  it('Hymns: the same', async () => {
    realPublic = true;
    const gates = [0, 1].map(() => {
      let release = (): void => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      return { gate, release };
    });
    await open('#/hymns');
    const buttons = hymnButtons();
    expect(buttons.length).toBeGreaterThan(1);
    scoreGates.push(gates[0]!.gate, gates[1]!.gate);
    await click(buttons[0]);
    await click(buttons[1]);
    expect(hymnButtons()[1]!.textContent).toBe('Opening…');
    gates[0]!.release();
    await settle();
    expect(hymnButtons()[1]!.textContent).toBe('Opening…');
    gates[1]!.release();
    await settle();
    expect(page()).toBe('practise');
    expect(loaded()).not.toBeNull();
    await goTo('#/hymns');
    expect(hymnButtons().some((b) => b.textContent === 'Opening…')).toBe(false);
  });
  function hymnButtons(): HTMLButtonElement[] {
    return [...container.querySelectorAll<HTMLButtonElement>('[data-page="hymns"] .catalogue__open button')];
  }
});

describe('13. a question is withdrawn when a newer load supersedes it', () => {
  async function melodyThenAsk(): Promise<void> {
    await open('#/practise');
    await click(container.querySelector<HTMLButtonElement>('.melody-entry > button') ?? undefined);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    await click(container.querySelector<HTMLButtonElement>('[data-testid="use-melody"]') ?? undefined);
  }
  const loadButton = (box: HTMLElement): HTMLButtonElement => [...box.querySelectorAll('button')].find((b) => b.textContent === 'Load')!;

  it('the microphone question goes when a newer link applies; a retained Load does nothing', async () => {
    await melodyThenAsk();
    await chooseFile(MINE, SATB_XML);
    const stale = loadButton(replaceBox()!);
    await goTo('#/practise');
    window.location.hash = '#sample=alleluia';
    // a newer load: a link into the tab asks too (the melody is still there), and its Load takes a newer ticket
    await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await settle();
    expect(replaceBox()).toBeNull(); // replaced by the link question: one question at a time
    await act(async () => stale.click());
    await settle();
    expect(importsOf(MINE)).toBe(0);
    expect(loaded()).toBe('sung-melody.musicxml');
  });

  it('the link question goes when the user starts another load; a retained Load does nothing', async () => {
    await open('#/practise');
    await chooseFile(MINE);
    await pasteLink(LINK_SINGLE);
    const stale = loadButton(confirmBox()!);
    await click(container.querySelector<HTMLButtonElement>('.import__sample-list button') ?? undefined);
    expect(confirmBox()).toBeNull();
    const sample = loaded();
    await act(async () => stale.click());
    await settle();
    expect(loaded()).toBe(sample);
    expect(count('single.musicxml')).toBe(0);
  });

  it('a Find question goes when a link applies to a screen with no score; its Load does nothing', async () => {
    await melodyThenAsk();
    await goTo('#/find');
    await click(buttonByLabel('Load Single Voice into Clef2Do'));
    const stale = loadButton(replaceBox()!);
    await goTo('#/practise');
    expect(replaceBox()).toBeNull();
    await act(async () => stale.click());
    await settle();
    expect(loaded()).toBe('sung-melody.musicxml');
  });

  function importsOf(name: string): number {
    return held.calls.filter((n) => n === name).length;
  }
});
