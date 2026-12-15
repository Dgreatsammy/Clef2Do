// @vitest-environment happy-dom
// Practice links for library scores in the whole app (D-101): loading, the part mix, notices and link creation.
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
    category: ['Hymn'], key: 'C', keyChanges: false, format: 'MusicXML', parts, partCount,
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

describe('a #library= link on start', () => {
  it('opens that entry with the chosen part at 1.0 and the others at 0.25, no solo', async () => {
    await open('#library=lift-every-voice-and-sing&part=Tenor');
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(fetched.some((u) => u.endsWith('lift.musicxml'))).toBe(true);
    expect(seen.state!.parts).toHaveLength(4);
    expect(gains()).toEqual([0.25, 0.25, 1, 0.25]);
    expect(seen.state!.parts.every((p) => !p.soloed)).toBe(true);
    expect(soloPressed()).toBe(0);
    expect(myPartPressed()).toEqual(['Tenor']);
    expect(notice()).toBeNull();
  });

  it('isolates the part (others 0) once My part is pressed by hand', async () => {
    await open('#library=lift-every-voice-and-sing&part=Tenor');
    const alto = [...container.querySelectorAll<HTMLButtonElement>('.mixer__choices button')].find((b) => b.textContent!.includes('Alto'))!;
    await act(async () => alto.click());
    expect(gains()).toEqual([0, 1, 0, 0]);
    expect(myPartPressed()).toEqual(['Alto']);
  });

  it('plays every part at 1.0 when the link names no part', async () => {
    await open('#library=lift-every-voice-and-sing');
    expect(gains()).toEqual([1, 1, 1, 1]);
    expect(seen.state!.myPart).toBeNull();
    expect(notice()).toBeNull();
  });

  it('plays an individual part at 1.0 in a single-part score', async () => {
    await open('#library=single-voice&part=Soprano');
    expect(seen.state!.parts).toHaveLength(1);
    expect(gains()).toEqual([1]);
  });

  it('finds a part by its unique source name', async () => {
    await open('#library=voice-piano&part=Piano');
    expect(gains()).toEqual([0.25, 1]);
  });

  it('applies the shift', async () => {
    await open('#library=lift-every-voice-and-sing&shift=2');
    expect(container.querySelector<HTMLSelectElement>('.transpose-control select')!.value).toBe('2');
    expect(container.querySelector('.summary, .score-summary, dl')?.textContent ?? container.textContent).toMatch(/\(from /);
  });

  it('does not save the score on this device (D-100)', async () => {
    await open('#library=lift-every-voice-and-sing');
    expect(container.querySelector('.saved__notice')).toBeNull();
  });

  it('shows the notice and opens normally for an unknown or malformed id', async () => {
    for (const hash of ['#library=no-such-score&part=Alto', '#library=NOPE', '#library=%00']) {
      await open(hash);
      if (hash === '#library=no-such-score&part=Alto') {
        expect(notice()).toBe(LINK_UNKNOWN_SCORE_NOTICE);
        expect(container.querySelector('.measures')).toBeNull();
        expect(container.querySelector('input.import__file')).not.toBeNull();
        expect(fetched.some((u) => u.endsWith('.musicxml'))).toBe(false);
      } else {
        expect(notice()).toBeNull();
      }
      act(() => root.unmount());
      root = createRoot(container);
      clearCatalogueCache();
    }
  });

  it('hides the notice once another score is imported', async () => {
    await open('#library=no-such-score');
    expect(notice()).toBe(LINK_UNKNOWN_SCORE_NOTICE);
    const input = container.querySelector<HTMLInputElement>('input.import__file')!;
    Object.defineProperty(input, 'files', { value: [new File([SATB_XML], 'mine.musicxml')], configurable: true });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await settle();
    expect(notice()).toBeNull();
  });

  it('shows the part notice and plays all parts for an unknown part', async () => {
    await open('#library=lift-every-voice-and-sing&part=Kazoo');
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(notice()).toBe(LINK_UNKNOWN_PART_NOTICE);
    expect(gains()).toEqual([1, 1, 1, 1]);
  });

  it('does not guess between parts with the same name', async () => {
    await open('#library=two-pianos&part=Piano');
    expect(notice()).toBe(LINK_UNKNOWN_PART_NOTICE);
    expect(gains()).toEqual([1, 1]);
  });

  it('ignores a bad shift and still opens the score', async () => {
    await open('#library=lift-every-voice-and-sing&shift=99');
    expect(container.querySelector<HTMLSelectElement>('.transpose-control select')!.value).toBe('0');
  });

  it('shows the internet message when the score cannot be fetched', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    await open('#library=lift-every-voice-and-sing');
    expect(notice()).toMatch(/needs internet the first time/);
    expect(container.querySelector('.measures')).toBeNull();
  });

  it('lets a known sample win when the fragment names both', async () => {
    await open('#sample=alleluia&library=lift-every-voice-and-sing&part=Alto');
    expect(fetched.some((u) => u.endsWith('.musicxml'))).toBe(false); // the sample, not the library score, was loaded
    expect(seen.state!.parts).toHaveLength(4);
    expect(gains().filter((g) => g === 1)).toHaveLength(1);
  });
});

describe('creating a link', () => {
  async function copied(): Promise<string> {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await act(async () => buttonByText('Copy link')!.click());
    await settle();
    return (writeText.mock.calls[0] as unknown as [string])[0];
  }

  it('offers a library link with the id, the My part voice and the shift', async () => {
    await open('#library=lift-every-voice-and-sing&part=Tenor&shift=2');
    const url = await copied();
    expect(url.slice(url.indexOf('#'))).toBe('#library=lift-every-voice-and-sing&shift=2&part=Tenor');
  });

  it('follows a My part chosen by hand', async () => {
    await open('#library=lift-every-voice-and-sing');
    const bass = [...container.querySelectorAll<HTMLButtonElement>('.mixer__choices button')].find((b) => b.textContent!.includes('Bass'))!;
    await act(async () => bass.click());
    const url = await copied();
    expect(url.slice(url.indexOf('#'))).toBe('#library=lift-every-voice-and-sing&part=Bass');
  });

  it('offers a library score loaded from the library panel', async () => {
    await open('');
    await act(async () => container.querySelector('.guide__summary')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const details = container.querySelector<HTMLDetailsElement>('details.guide')!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event('toggle', { bubbles: true })); });
    await settle();
    await act(async () => container.querySelector<HTMLButtonElement>('button.library__load')!.click());
    await settle();
    expect(buttonByText('Copy link')).toBeDefined();
    const url = await copied();
    expect(url).toMatch(/#library=[a-z-]+$/);
  });

  it('omits the part and says so when the chosen part cannot be named', async () => {
    await open('#library=two-pianos');
    const first = [...container.querySelectorAll<HTMLButtonElement>('.mixer__choices button')].filter((b) => b.textContent!.includes('Piano'))[0]!;
    await act(async () => first.click());
    const url = await copied();
    expect(url.slice(url.indexOf('#'))).toBe('#library=two-pianos');
    expect(container.querySelector('.share-controls__message')!.textContent).toMatch(/does not include your part choice/);
  });

  it('offers no link for an imported file', async () => {
    await open('');
    const input = container.querySelector<HTMLInputElement>('input.import__file')!;
    const file = new File([SATB_XML], 'mine.musicxml');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await settle();
    expect(container.querySelector('.measures')).not.toBeNull();
    expect(buttonByText('Copy link')).toBeUndefined();
    expect(buttonByText('Share score (.musicxml)')).toBeDefined();
  });

  it('offers no link after a library score is replaced by an imported file', async () => {
    await open('#library=lift-every-voice-and-sing');
    expect(buttonByText('Copy link')).toBeDefined();
    const input = container.querySelector<HTMLInputElement>('input.import__file')!;
    Object.defineProperty(input, 'files', { value: [new File([SATB_XML], 'mine.musicxml')], configurable: true });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await settle();
    expect(buttonByText('Copy link')).toBeUndefined();
  });
});
