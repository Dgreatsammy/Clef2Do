// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HymnCatalogue from '../HymnCatalogue.tsx';
import { NOT_SATB_LABEL, NO_SCORE_LABEL, SATB_LABEL } from '../HymnCatalogue.tsx';
import { clearCatalogueCache } from '../../../library/libraryClient.ts';
import { SUBMISSIONS_STORAGE_KEY } from '../../../catalogue/submissions.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
interface NodeCrypto {
  createHash: (name: string) => { update: (s: string) => { digest: (enc: string) => string } };
}
const fsSpec = 'node:fs';
const cryptoSpec = 'node:crypto';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const nodeCrypto = (await import(/* @vite-ignore */ cryptoSpec)) as NodeCrypto;
const root = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../../..`;
const read = (p: string): string => fs.readFileSync(`${root}/public/${p}`, 'utf8');
const css = read('../src/App.css').replace(/\/\*[\s\S]*?\*\//g, '');

type Json = Record<string, unknown>;
let container: HTMLElement;
let reactRoot: Root;
let imported: { file: File; id: string | undefined }[];
let scoreOverride: string | null;
let libraryOverride: ((json: { entries: Record<string, unknown>[] }) => void) | null;
let indexOverride: ((json: { hymns: Json[] }) => void) | null;
let loadResult: boolean;
let fetched: string[];

function serve(url: string): Promise<Response> {
  fetched.push(url);
  if (url.endsWith('catalogue/index.json') || url.endsWith('catalogue/manifest.json')) {
    const index = JSON.parse(read('catalogue/index.json')) as { hymns: Json[] };
    indexOverride?.(index);
    const indexText = JSON.stringify(index);
    if (url.endsWith('index.json')) return Promise.resolve(new Response(indexOverride === null ? read('catalogue/index.json') : indexText));
    const manifest = JSON.parse(read('catalogue/manifest.json')) as { index: { sha256: string } };
    if (indexOverride !== null) manifest.index.sha256 = nodeCrypto.createHash('sha256').update(indexText).digest('hex');
    return Promise.resolve(new Response(JSON.stringify(manifest)));
  }
  const detail = /catalogue\/(hymns\/[^/]+\.json)$/.exec(url)?.[1];
  if (detail !== undefined) return Promise.resolve(new Response(read(`catalogue/${detail}`)));
  if (url.endsWith('library/catalogue.json')) {
    const json = JSON.parse(read('library/catalogue.json')) as { entries: Record<string, unknown>[] };
    libraryOverride?.(json);
    return Promise.resolve(new Response(JSON.stringify(json)));
  }
  const file = /library\/([a-z-]+-[0-9a-f]{8}\.(?:musicxml|mxl))$/.exec(url)?.[1];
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
const titles = (): string[] => Array.from(container.querySelectorAll('.catalogue__card h3')).map((e) => e.textContent ?? '');
const status = (): string => container.querySelector('.catalogue > p[role="status"]')?.textContent ?? '';
const openButtons = (): HTMLButtonElement[] => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((b) => /^(Open score|Open this tune|Practise SATB): /.test(b.getAttribute('aria-label') ?? ''));
const buttonNamed = (text: string): HTMLButtonElement | undefined => Array.from(container.querySelectorAll('button')).find((b) => b.textContent === text);
const chip = (text: RegExp): HTMLButtonElement => Array.from(container.querySelectorAll<HTMLButtonElement>('.catalogue__chip')).find((b) => text.test(b.textContent ?? ''))!;
const detailFetches = (): string[] => fetched.filter((u) => /catalogue\/hymns\//.test(u));
async function setField(label: string, value: string): Promise<void> {
  const l = Array.from(container.querySelectorAll('form label')).find((x) => x.textContent?.startsWith(label)) as HTMLLabelElement;
  const el = container.querySelector(`#${CSS.escape(l.htmlFor)}`) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
async function click(el: Element | undefined): Promise<void> {
  if (el === undefined) throw new Error('nothing to click');
  await act(async () => { (el as HTMLElement).click(); });
}

beforeEach(() => {
  clearCatalogueCache();
  localStorage.clear();
  imported = [];
  fetched = [];
  scoreOverride = null;
  libraryOverride = null;
  indexOverride = null;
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

describe('HymnCatalogue', () => {
  it('has a labelled search, labelled filter groups and a live result count', async () => {
    await mount();
    const input = search();
    expect(container.querySelector(`label[for="${input.id}"]`)?.textContent).toBe('Search the hymn catalogue');
    expect(input.getAttribute('aria-describedby')).toBeTruthy();
    expect(container.querySelector('[role="group"][aria-label="Filter by topic"]')).not.toBeNull();
    expect(container.querySelector('[role="group"][aria-label="Filter by metre"]')).not.toBeNull();
    expect(container.querySelector('.catalogue > p[role="status"]')).not.toBeNull();
    expect(status()).toBe('9 hymns found');
    await type('christmas');
    expect(status()).toBe('4 hymns found');
    await type('zzzz');
    expect(status()).toBe('0 hymns found');
    expect(container.querySelector('.library__empty')?.textContent).toContain('you can request it below');
  });

  it('says the catalogue is growing and incomplete, never that it is the CAC hymnbook', async () => {
    await mount();
    const note = container.querySelector('[data-testid="catalogue-growing"]')?.textContent ?? '';
    expect(note).toContain('9 hymns available; more coming.');
    expect(note).toContain('not the complete CAC hymnbook');
    expect(note).toContain('CAC hymn numbers will appear here once the verified list is added');
    expect(container.textContent).not.toMatch(/demonstration|Sample A|Sample B/i);
  });

  it('searches by title, tune, metre and topic, and by accents and case', async () => {
    await mount();
    const found = async (q: string): Promise<string[]> => {
      await type(q);
      return titles();
    };
    expect(await found('amaz')).toEqual(['Amazing Grace']);
    expect(await found('NEW BRITAIN')).toEqual(['Amazing Grace']);
    expect(await found('hephzibah')).toEqual(['Amazing Grace']);
    for (const q of ['8.6.8.6', '8686', 'CM']) expect(await found(q)).toEqual(['Amazing Grace']);
    expect(await found('christmas')).toHaveLength(4);
    expect(await found('stïlle')).toEqual(['Silent Night']);
    expect(await found('5')).toEqual([]);
  });

  it('filters with topic and metre chips, and clears them', async () => {
    await mount();
    await click(chip(/^Christmas/));
    expect(chip(/^Christmas/).getAttribute('aria-pressed')).toBe('true');
    expect(status()).toBe('4 hymns found');
    await click(chip(/8\.6\.8\.6 \(CM\)/));
    expect(status()).toBe('0 hymns found');
    await click(chip(/^Christmas/));
    expect(titles()).toEqual(['Amazing Grace']);
    await click(buttonNamed('Clear search and filters'));
    expect(status()).toBe('9 hymns found');
  });

  it('lists the tunes of one hymn and fetches no detail file until Details is pressed', async () => {
    await mount();
    await type('Amazing Grace');
    const card = container.querySelector('.catalogue__card') as HTMLElement;
    expect(card.textContent).toContain('3 tunes');
    for (const name of ['New Britain', 'Hephzibah', 'Arlington']) expect(card.textContent).toContain(name);
    expect(detailFetches()).toEqual([]);
    await click(card.querySelector('.catalogue__more') as HTMLElement);
    await settle();
    expect(detailFetches()).toHaveLength(1);
    expect(card.textContent).toContain('Text rights: Rights not yet established');
    expect(card.textContent).toContain('Score (');
    await click(card.querySelector('.catalogue__more') as HTMLElement);
    expect(card.textContent).not.toContain('Text rights:');
  });

  it('shows a first line only for hymns whose rights allow it, with the licence notice, after Details', async () => {
    await mount();
    await type('thousand tongues');
    const card = container.querySelector('.catalogue__card') as HTMLElement;
    expect(card.textContent).not.toContain('First line');
    await click(card.querySelector('.catalogue__more') as HTMLElement);
    await settle();
    expect(card.textContent).toContain('First line: All-gracious Master, glorious God');
    expect(card.textContent).toContain('© 2020 C. Michael Pilato. License: CC-BY-3.0');
    const link = card.querySelector('a[href="https://creativecommons.org/licenses/by/3.0/"]');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.getAttribute('target')).toBe('_blank');
    await type('Silent Night');
    await click(container.querySelector('.catalogue__more') as HTMLElement);
    await settle();
    expect(container.querySelector('.catalogue__card')?.textContent).not.toContain('First line');
  });

  it('opens the score of the tune the user picks, through the existing library path, with the library id', async () => {
    indexOverride = (json) => {
      const grace = json.hymns.find((h) => h.id === 'amazing-grace') as { tu: { i: string; s?: [string, string] }[] };
      const heph = grace.tu.find((t) => t.i === 'hephzibah')!;
      heph.s = ['silent-night', JSON.stringify(json).length > 0 ? read('library/catalogue.json').match(/"id": "silent-night"[\s\S]*?"sha256": "([0-9a-f]{12})/)![1]! : ''];
    };
    await mount();
    await type('Amazing Grace');
    expect(openButtons()).toHaveLength(2);
    const names = openButtons().map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Open this tune: Amazing Grace, tune New Britain', 'Open this tune: Amazing Grace, tune Hephzibah']);
    await click(openButtons()[0]);
    await settle();
    expect(imported.map((i) => i.id)).toEqual(['amazing-grace']);
    expect(imported[0]!.file.name).toBe('Amazing Grace.musicxml');
    await click(openButtons()[1]);
    await settle();
    expect(imported.map((i) => i.id)).toEqual(['amazing-grace', 'silent-night']);
  });

  it('refuses a score whose bytes do not match the library checksum, and says so', async () => {
    scoreOverride = '<score-partwise/>';
    await mount();
    await type('Amazing Grace');
    await click(openButtons()[0]);
    await settle();
    expect(imported).toEqual([]);
    expect(container.querySelector('.catalogue__card [role="alert"]')?.textContent).toMatch(/not what Clef2Do expected/);
  });

  it('applies the rights gate to the index: a hymn without a shippable code, or with unknown text rights and no score, is not shown', async () => {
    indexOverride = (json) => {
      json.hymns.push({ id: 'bad-unknown', t: 'Unknown Rights Hymn', r: 'unknown', h: '0'.repeat(16) });
      json.hymns.push({ id: 'bad-unk-noscore', t: 'Unassessed Hymn', r: 'unk', h: '1'.repeat(16) });
      json.hymns.push({ id: 'ok-restricted', t: 'Restricted Hymn', r: 'rst', h: '2'.repeat(16) });
    };
    await mount();
    expect(status()).toBe('10 hymns found');
    await type('Unknown Rights');
    expect(titles()).toEqual([]);
    await type('Unassessed');
    expect(titles()).toEqual([]);
    await type('Restricted Hymn');
    expect(titles()).toEqual(['Restricted Hymn']);
    expect(openButtons()).toHaveLength(0);
    expect(container.querySelector('.catalogue__card')?.textContent).toContain('Listed only. Nothing can be opened.');
    expect(container.querySelector('.catalogue__score-status')?.textContent).toBe(NO_SCORE_LABEL);
  });

  it('says on the card that rights rest on the score file\'s source and that a metre is not confirmed', async () => {
    await mount();
    const textOf = async (q: string): Promise<string> => {
      await type(q);
      return (container.querySelector('.catalogue__card') as HTMLElement).textContent ?? '';
    };
    const stated = 'as stated by the score file’s source; not independently verified';
    for (const q of ['At Calvary', 'Lift Every Voice', 'Where You Lead']) {
      const t = await textOf(q);
      expect(t, q).toContain(`Words: public domain (${stated}).`);
    }
    expect(await textOf('thousand tongues')).toContain(`Words: shared under a licence (${stated}).`);
    const grace = await textOf('Amazing Grace');
    expect(grace).toContain('Metre: 8.6.8.6 (CM) (not confirmed)');
    expect(grace).not.toContain(stated);
    expect(await textOf('Silent Night')).not.toContain('not confirmed');
  });

  it('gives every button whose visible text is a label an accessible name that contains that text (WCAG 2.5.3)', async () => {
    await mount();
    for (const q of ['Amazing Grace', 'Lift Every Voice', 'At Calvary']) {
      await type(q);
      for (const b of Array.from(container.querySelectorAll<HTMLButtonElement>('.catalogue__card button'))) {
        const label = b.getAttribute('aria-label');
        if (label !== null) expect(label.toLowerCase(), label).toContain((b.textContent ?? '').trim().toLowerCase().replace(/^hide details$/, 'hide details'));
      }
    }
  });

  it('gives every button and input an accessible name', async () => {
    await mount();
    await type('Amazing Grace');
    for (const el of Array.from(container.querySelectorAll('button, input, select, textarea'))) {
      const label = el.getAttribute('aria-label') ?? (el.id !== '' ? container.querySelector(`label[for="${el.id}"]`)?.textContent : null) ?? el.closest('label')?.textContent ?? el.textContent ?? '';
      expect(label.trim().length, el.outerHTML.slice(0, 80)).toBeGreaterThan(0);
    }
  });

  it('shows a plain message and a retry when the catalogue cannot be loaded, and nothing else changes', async () => {
    await mount((url) => (url.endsWith('catalogue/index.json') ? Promise.resolve(new Response('no', { status: 500 })) : serve(url)));
    expect(container.querySelector('.library__error')?.textContent).toContain('The hymn catalogue could not be loaded');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('input[type="search"]')).toBeNull();
    expect(buttonNamed('Try again')).toBeDefined();
  });

  it('refuses an index that does not match its manifest hash', async () => {
    await mount((url) => (url.endsWith('catalogue/index.json') ? Promise.resolve(new Response(read('catalogue/index.json').replace('Amazing Grace', 'Amazing Grade'))) : serve(url)));
    expect(container.querySelector('.library__error')?.textContent).toContain('not valid');
    expect(container.querySelector('input[type="search"]')).toBeNull();
  });
});

describe('tunes without a score', () => {
  it('lists them as "score not yet available" with a request button, and the button fills the request form without sending anything', async () => {
    await mount();
    await type('Amazing Grace');
    const card = container.querySelector('.catalogue__card') as HTMLElement;
    const rows = Array.from(card.querySelectorAll('.catalogue__tunes > li'));
    expect(rows.map((r) => r.querySelector('span')?.textContent)).toEqual([
      expect.not.stringContaining('not yet available'),
      expect.stringContaining('Hephzibah · score not yet available'),
      expect.stringContaining('Arlington · score not yet available'),
    ]);
    const ask = Array.from(card.querySelectorAll<HTMLButtonElement>('button')).filter((b) => b.textContent === 'Request this score');
    expect(ask.map((b) => b.getAttribute('aria-label'))).toEqual(['Request this score: Amazing Grace, tune Hephzibah', 'Request this score: Amazing Grace, tune Arlington']);
    const details = container.querySelector('details#request-a-hymn') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await click(ask[1]);
    expect(details.open).toBe(true);
    const value = (label: string): string => {
      const l = Array.from(container.querySelectorAll('form label')).find((x) => x.textContent?.startsWith(label)) as HTMLLabelElement;
      return (container.querySelector(`#${CSS.escape(l.htmlFor)}`) as HTMLInputElement).value;
    };
    expect(value('Hymn title')).toBe('Amazing Grace');
    expect(value('Tune name')).toBe('Arlington');
    expect(value('Metre')).toBe('8.6.8.6');
    expect(localStorage.getItem(SUBMISSIONS_STORAGE_KEY)).toBeNull();
    expect(detailFetches()).toEqual([]);
  });

  it('keeps what the person has typed when a request button is pressed, and lets them choose', async () => {
    await mount();
    await type('Amazing Grace');
    const ask = (): HTMLButtonElement[] => Array.from(container.querySelectorAll<HTMLButtonElement>('.catalogue__card button')).filter((b) => b.textContent === 'Request this score');
    const value = (label: string): string => {
      const l = Array.from(container.querySelectorAll('form label')).find((x) => x.textContent?.startsWith(label)) as HTMLLabelElement;
      return (container.querySelector(`#${CSS.escape(l.htmlFor)}`) as HTMLInputElement).value;
    };
    // A request that was only pre-filled, and not edited, is replaced by the next one without a question.
    await click(ask()[0]);
    expect(value('Tune name')).toBe('Hephzibah');
    await click(ask()[1]);
    expect(value('Tune name')).toBe('Arlington');
    expect(container.querySelector('.catalogue__pending')).toBeNull();
    // Typed input is kept, and the person is asked.
    await setField('Hymn title', 'My own draft');
    await click(ask()[0]);
    expect(value('Hymn title')).toBe('My own draft');
    expect(value('Tune name')).toBe('Arlington');
    expect(container.querySelector('.catalogue__pending')?.textContent).toContain('Replace it with “Amazing Grace”, tune Hephzibah');
    await click(buttonNamed('Keep my draft'));
    expect(container.querySelector('.catalogue__pending')).toBeNull();
    expect(value('Hymn title')).toBe('My own draft');
    await click(ask()[0]);
    await click(buttonNamed('Replace my draft'));
    expect(value('Hymn title')).toBe('Amazing Grace');
    expect(value('Tune name')).toBe('Hephzibah');
    expect(container.querySelector('.catalogue__pending')).toBeNull();
  });

  it('offers no request for a hymn that is only listed (restricted rights): no "not yet available", no button', async () => {
    indexOverride = (json) => {
      json.hymns.push({ id: 'ok-restricted', t: 'Restricted Hymn', r: 'rst', h: '2'.repeat(16), tu: [{ i: 'rt', n: 'Restricted Tune' }] });
    };
    await mount();
    await type('Restricted Hymn');
    const card = container.querySelector('.catalogue__card') as HTMLElement;
    expect(card.textContent).toContain('Restricted Tune');
    expect(card.textContent).toContain('Listed only. Nothing can be opened.');
    expect(card.textContent).not.toContain('not yet available');
    expect(buttonNamed('Request this score')).toBeUndefined();
  });
});

describe('request or submit a hymn', () => {
  async function fill(): Promise<void> {
    await setField('Hymn number', '12a');
    await setField('Hymn title', 'Zzyzx request');
    await setField('Tune name', 'Zzyzx tune');
    await setField('Metre', 'LM');
    await setField('Topic', 'Peace');
    await setField('Where the words', 'Hymnal, page 4');
    await setField('Rights statement', 'public-domain');
    await setField('Your name', 'Ada Singer');
    await setField('Email or other contact', 'ada@example.test');
  }
  const consent = (): HTMLInputElement => container.querySelector('.catalogue__consent input') as HTMLInputElement;
  const submit = async (): Promise<void> => {
    await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  };
  const stored = (): { items: { title: string; status: string; rights: string; name: string }[] } => JSON.parse(localStorage.getItem(SUBMISSIONS_STORAGE_KEY) ?? '{"items":[]}');

  it('needs a rights statement and the consent box, then saves locally, keeps the request out of the results and survives a remount', async () => {
    await mount();
    await setField('Hymn title', 'Zzyzx request');
    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Choose a rights statement');
    await setField('Rights statement', 'unsure');
    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Tick the box');
    expect(stored().items).toEqual([]);
    await click(consent());
    await submit();
    expect(container.textContent).toContain('Saved on this device. It has not been sent.');
    expect(stored().items[0]).toMatchObject({ title: 'Zzyzx request', status: 'saved', rights: 'unsure' });
    await type('Zzyzx');
    expect(titles()).toEqual([]);
    act(() => reactRoot.unmount());
    reactRoot = createRoot(container);
    await mount();
    const row = container.querySelector('[data-testid="submission"]')!;
    expect(row.textContent).toContain('Zzyzx request');
    expect(row.textContent).toContain('Saved on this device only');
    expect(row.textContent).toContain('Rights: I am not sure');
    expect(container.textContent).not.toMatch(/accepted|approved/i);
  });

  it('warns next to the issue button that the free text goes into a public issue, and shows a record with missing fields without "undefined"', async () => {
    localStorage.setItem(SUBMISSIONS_STORAGE_KEY, JSON.stringify({ version: 1, items: [{ id: 'p1', createdAt: 'x', updatedAt: 'x', rights: 'unsure', title: 'Sparse record' }] }));
    await mount();
    const row = container.querySelector('[data-testid="submission"]') as HTMLElement;
    expect(row.textContent).toContain('Sparse record');
    const link = row.querySelector('a.catalogue__link') as HTMLAnchorElement;
    const warning = container.querySelector('[data-testid="issue-warning"]') as HTMLElement;
    expect(warning.textContent).toMatch(/public/);
    expect(warning.textContent).toMatch(/notes about the words/);
    expect(link.getAttribute('aria-describedby')).toBe(warning.id);
    expect(decodeURIComponent(link.href)).not.toMatch(/undefined/);
    expect(link.getAttribute('aria-label')?.startsWith(link.textContent ?? '')).toBe(true);
  });

  it('says so, and keeps the record, when a delete cannot be written', async () => {
    await mount();
    await setField('Hymn title', 'Zzyzx request');
    await setField('Rights statement', 'unsure');
    await click(consent());
    await submit();
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    try {
      await click(container.querySelector('button[aria-label="Delete Zzyzx request"]') as HTMLElement);
      await click(container.querySelector('button[aria-label="Confirm: delete Zzyzx request from this device"]') as HTMLElement);
    } finally {
      spy.mockRestore();
    }
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Not deleted');
    expect(container.textContent).not.toContain('Deleted from this device.');
    expect(container.querySelector('[data-testid="submission"]')?.textContent).toContain('Zzyzx request');
    expect(stored().items).toHaveLength(1);
  });

  it('edits, exports and deletes (with a second step), and never says a request was received', async () => {
    const created: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { created.push(b); return 'blob:x'; }, revokeObjectURL: () => undefined }));
    await mount();
    await fill();
    await click(consent());
    await submit();
    await click(container.querySelector('button[aria-label="Edit Zzyzx request"]') as HTMLElement);
    expect(buttonNamed('Save changes')).toBeDefined();
    await setField('Hymn title', 'Zzyzx request (edited)');
    await click(consent());
    await submit();
    expect(stored().items).toHaveLength(1);
    expect(stored().items[0]!.title).toBe('Zzyzx request (edited)');
    await click(container.querySelector('button[aria-label^="Export Zzyzx"]') as HTMLElement);
    expect(created).toHaveLength(1);
    const file = JSON.parse(await created[0]!.text()) as { format: string; submissions: { title: string; name: string; rightsLabel: string }[] };
    expect(file.format).toBe('clef2do-hymn-submissions');
    expect(file.submissions[0]).toMatchObject({ title: 'Zzyzx request (edited)', name: 'Ada Singer', rightsLabel: 'Public domain' });
    expect(stored().items[0]!.status).toBe('exported');
    expect(container.querySelector('[data-testid="submission"]')?.textContent).toContain('We cannot tell whether it was sent or received');
    const link = container.querySelector('a.catalogue__link') as HTMLAnchorElement;
    const url = new URL(link.href);
    expect(url.origin + url.pathname).toBe('https://github.com/Dgreatsammy/Clef2Do/issues/new');
    expect(url.searchParams.get('body')).toContain('Zzyzx tune');
    expect(url.searchParams.get('body')).not.toContain('Ada Singer');
    expect(url.searchParams.get('body')).not.toContain('ada@example.test');
    await click(container.querySelector('button[aria-label="Delete Zzyzx request (edited)"]') as HTMLElement);
    expect(stored().items).toHaveLength(1);
    await click(buttonNamed('Keep it'));
    expect(stored().items).toHaveLength(1);
    await click(container.querySelector('button[aria-label="Delete Zzyzx request (edited)"]') as HTMLElement);
    await click(container.querySelector('button[aria-label^="Confirm: delete"]') as HTMLElement);
    expect(stored().items).toEqual([]);
  });
});

describe('SATB labelling (D-106)', () => {
  const statusOf = async (query: string): Promise<{ label: string; action: string | null; satb: string | null }> => {
    await type(query);
    const card = container.querySelector('.catalogue__card') as HTMLElement;
    return {
      label: card.querySelector('.catalogue__score-status')?.textContent ?? '',
      action: card.querySelector('.catalogue__open button, .catalogue__tunes button')?.textContent ?? null,
      satb: card.querySelector('.catalogue__score-status')?.getAttribute('data-satb') ?? null,
    };
  };

  it('labels Lift Every Voice and Sing as SATB with a Practise SATB action, and nothing else as SATB', async () => {
    await mount();
    expect(await statusOf('Lift Every Voice')).toEqual({ label: SATB_LABEL, action: 'Practise SATB', satb: 'yes' });
    await type('');
    const all: string[] = [];
    for (const card of Array.from(container.querySelectorAll('.catalogue__card'))) {
      if (card.querySelector('[data-satb="yes"]') !== null) all.push(card.querySelector('h3')?.textContent ?? '');
    }
    expect(all).toEqual(['Lift Every Voice and Sing']);
  });

  it('labels a piano arrangement as playable but not SATB, with an Open score action', async () => {
    await mount();
    // Amazing Grace has three tunes, so the button names the choice; a hymn with one tune says "Open score".
    expect(await statusOf('Amazing Grace')).toEqual({ label: NOT_SATB_LABEL, action: 'Open this tune', satb: 'no' });
  });

  it('says No score available, and offers no action, for a hymn without a verified score', async () => {
    indexOverride = (json) => {
      json.hymns.push({ id: 'plain', t: 'Plain Hymn', r: 'pd', h: '3'.repeat(16), m: '8.8.8.8' });
    };
    await mount();
    expect(await statusOf('Plain Hymn')).toEqual({ label: NO_SCORE_LABEL, action: null, satb: 'none' });
    expect(container.textContent).toContain('No playable score yet.');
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
    expect(await statusOf('Amazing Grace')).toMatchObject({ label: SATB_LABEL });
    expect(openButtons()[0]!.getAttribute('aria-label')).toBe('Open this tune: Amazing Grace, tune New Britain, SATB');
  });

  it('keeps the button busy until the app has finished the load', async () => {
    loadResult = false;
    await mount();
    await type('Amazing Grace');
    await click(openButtons()[0]);
    await settle();
    expect(imported).toHaveLength(1);
    expect(openButtons()[0]!.disabled).toBe(false);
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
  it('makes filter chips, tune rows and the submission controls 44 px high, and wraps them', () => {
    expect(css).toMatch(/\.catalogue__chip \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.catalogue__chips \{[^}]*flex-wrap: wrap;/);
    expect(css).toMatch(/\.catalogue__tunes > li \{[^}]*flex-wrap: wrap;[^}]*min-height: 44px;|\.catalogue__tunes > li \{[^}]*min-height: 44px;[^}]*flex-wrap: wrap;/);
    expect(css).toMatch(/\.catalogue__choice \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.catalogue__actions \{[^}]*flex-wrap: wrap;/);
  });
});
