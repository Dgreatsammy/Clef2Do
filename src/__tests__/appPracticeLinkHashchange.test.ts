// @vitest-environment happy-dom
// A practice link pasted into an already open tab (hashchange): applied like on first load, never over a loaded score without asking (D-101, D-106).
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { partGains } from '../audio/mix.ts';
import type { PlaybackState } from '../state/playbackState.ts';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml, singlePart, restXml } from '../import/__tests__/musicXmlBuilders.ts';
import { FakeIndexedDb } from '../state/__tests__/fakeIndexedDb.ts';
import { clearCatalogueCache } from '../library/libraryClient.ts';
import { LINK_UNKNOWN_PART_NOTICE, LINK_UNKNOWN_SCORE_NOTICE } from '../share/practiceLink.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Records the playback state the real controls receive, so the test can compute partGains on it.
const seen = vi.hoisted(() => ({ state: null as PlaybackState | null }));
vi.mock('../components/PlaybackControls/PlaybackControls.tsx', async () => {
  const actual = await vi.importActual<typeof import('../components/PlaybackControls/PlaybackControls.tsx')>('../components/PlaybackControls/PlaybackControls.tsx');
  const { createElement: h } = await import('react');
  return {
    default: (props: Parameters<typeof actual.default>[0]) => {
      seen.state = props.state;
      return h(actual.default, props);
    },
  };
});
// App is imported after the mock is registered.
const { default: App } = await import('../App.tsx');

const bar = (attrs: boolean) => measureXml('1', (attrs ? ATTRS : '') + noteXml() + noteXml() + noteXml() + restXml());
const SATB_XML = scoreXml({
  list: ['Soprano', 'Alto', 'Tenor', 'Bass'].map((n, i) => scorePartXml(`P${i + 1}`, n)).join(''),
  parts: [1, 2, 3, 4].map((i) => partXml(`P${i}`, bar(true))).join(''),
});
const PIANOS_XML = scoreXml({
  list: scorePartXml('P1', 'Piano') + scorePartXml('P2', 'Piano'),
  parts: partXml('P1', bar(true)) + partXml('P2', bar(true)),
});
const VOICE_PIANO_XML = scoreXml({
  list: scorePartXml('P1', 'Voice') + scorePartXml('P2', 'Piano'),
  parts: partXml('P1', bar(true)) + partXml('P2', bar(true)),
});
const SINGLE_XML = singlePart(bar(true));
const FILES: Record<string, string> = {
  'lift.musicxml': SATB_XML, 'pianos.musicxml': PIANOS_XML, 'vp.musicxml': VOICE_PIANO_XML, 'single.musicxml': SINGLE_XML,
};

let container: HTMLElement;
let root: Root;
let fetched: string[];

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

beforeEach(async () => {
  localStorage.clear();
  Object.defineProperty(globalThis, 'indexedDB', { value: new FakeIndexedDb(), configurable: true, writable: true });
  seen.state = null;
  fetched = [];
  const entries = [
    await entry('lift-every-voice-and-sing', 'Lift Every Voice and Sing', 'lift.musicxml', 'Soprano, Alto, Tenor, Bass', 4),
    await entry('two-pianos', 'Two Pianos', 'pianos.musicxml', 'Piano x2', 2),
    await entry('voice-piano', 'Voice and Piano', 'vp.musicxml', 'Voice, Piano', 2),
    await entry('single-voice', 'Single Voice', 'single.musicxml', 'Soprano', 1),
  ];
  const catalogue = JSON.stringify({ version: 1, generatedBy: 'test', count: entries.length, totalBytes: 1, entries });
  vi.stubGlobal('fetch', (url: string) => {
    fetched.push(url);
    const name = url.split('/').pop()!;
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
  for (let i = 0; i < 25; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); });
}
async function open(hash: string): Promise<void> {
  window.location.hash = hash;
  await act(async () => root.render(createElement(App)));
  await settle();
}
const gains = (): number[] => partGains(seen.state!.parts, seen.state!.myPart);
const myPartPressed = (): string[] =>
  [...container.querySelectorAll('.mixer__choices button[aria-pressed="true"]')].map((b) => (b.textContent ?? '').replace('✓', '').trim());
const soloPressed = (): number => container.querySelectorAll('.mixer button[aria-label^="Solo"][aria-pressed="true"]').length;
const notice = (): string | null => container.querySelector('.link-notice')?.textContent ?? null;
const buttonByText = (t: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === t);

async function pasteLink(hash: string): Promise<void> {
  window.location.hash = hash;
  await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
  await settle();
}
const confirmBox = (): HTMLElement | null => container.querySelector('[data-testid="link-confirm"]');
const loaded = (): string | null => container.querySelector('[data-testid="current-score"] strong')?.textContent ?? null;
const liftFetches = (): number => fetched.filter((u) => u.endsWith('lift.musicxml')).length;

describe('a practice link pasted into an open tab', () => {
  it('loads it directly when no score is loaded, with the part mix, once', async () => {
    await open('#/help');
    await pasteLink('#library=lift-every-voice-and-sing&part=Tenor');
    expect(confirmBox()).toBeNull();
    expect(liftFetches()).toBe(1);
    expect(gains()).toEqual([0.25, 0.25, 1, 0.25]);
    expect(myPartPressed()).toEqual(['Tenor']);
    expect(container.querySelector<HTMLElement>('[data-page="practise"]')!.hidden).toBe(false);
  });

  it('loads a sample link directly when no score is loaded', async () => {
    await open('#/find');
    await pasteLink('#sample=alleluia&part=Alto');
    expect(loaded()).not.toBeNull();
    expect(myPartPressed()).toEqual(['Alto']);
  });

  it('asks before replacing a loaded score; Cancel keeps it', async () => {
    await open('#library=single-voice');
    const before = loaded();
    expect(before).not.toBeNull();
    await pasteLink('#library=lift-every-voice-and-sing&part=Tenor');
    const box = confirmBox()!;
    expect(box.textContent).toContain(before!);
    expect(box.querySelector('[role="status"]')).not.toBeNull();
    expect(liftFetches()).toBe(0);
    await act(async () => buttonByText('Cancel')!.click());
    await settle();
    expect(confirmBox()).toBeNull();
    expect(loaded()).toBe(before);
    expect(liftFetches()).toBe(0);
  });

  it('asks before replacing a loaded score; Load replaces it and applies the part mix', async () => {
    await open('#library=single-voice');
    await pasteLink('#library=lift-every-voice-and-sing&part=Tenor');
    expect(loaded()).toBe('Single Voice.musicxml');
    await act(async () => buttonByText('Load')!.click());
    await settle();
    expect(confirmBox()).toBeNull();
    expect(loaded()).toMatch(/^Lift Every Voice/);
    expect(liftFetches()).toBe(1);
    expect(gains()).toEqual([0.25, 0.25, 1, 0.25]);
    expect(myPartPressed()).toEqual(['Tenor']);
  });

  it('keeps the previous score when the confirmed link cannot be loaded', async () => {
    await open('#library=single-voice');
    await pasteLink('#library=no-such-score');
    await act(async () => buttonByText('Load')!.click());
    await settle();
    expect(loaded()).toBe('Single Voice.musicxml');
    expect(container.querySelector('.link-notice')?.textContent).toBe(LINK_UNKNOWN_SCORE_NOTICE);
  });

  it('shows the existing notice for an unknown id when nothing is loaded, and ignores a malformed link', async () => {
    await open('#/help');
    await pasteLink('#library=NOPE');
    expect(confirmBox()).toBeNull();
    expect(container.querySelector('.link-notice')).toBeNull();
    expect(fetched.some((u) => u.endsWith('.musicxml'))).toBe(false);
    await pasteLink('#library=no-such-score&part=Alto');
    expect(container.querySelector('.link-notice')?.textContent).toBe(LINK_UNKNOWN_SCORE_NOTICE);
  });

  it('does nothing for a route hash', async () => {
    await open('#library=single-voice');
    const before = loaded();
    const scoreFetches = fetched.filter((u) => u.endsWith('.musicxml')).length;
    for (const hash of ['#/find', '#/practise', '#/help', '#/hymns', '#/']) await pasteLink(hash);
    expect(confirmBox()).toBeNull();
    expect(loaded()).toBe(before);
    expect(fetched.filter((u) => u.endsWith('.musicxml')).length).toBe(scoreFetches);
  });

  it('applies a link on start exactly as before, without asking', async () => {
    await open('#library=lift-every-voice-and-sing&part=Tenor');
    expect(confirmBox()).toBeNull();
    expect(liftFetches()).toBe(1);
    expect(gains()).toEqual([0.25, 0.25, 1, 0.25]);
  });
});
