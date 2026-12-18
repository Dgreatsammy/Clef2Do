// @vitest-environment happy-dom
// DOM of the four-measures-per-system layout of the compact view (D-095).
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_CATALOGUE } from '../../../import/samples/catalogue.ts';
import { loadSampleScore } from '../../../import/pipeline.ts';
import { PAGE_SHOWN_EVENT } from '../systems.ts';
import { fixtureView, mountScoreView, viewOf } from '../../../presentation/__tests__/compactFixtures.ts';

describe('compact view systems (D-095)', () => {
  it('holds at most four measures per system, every measure once, in order', async () => {
    const r = await loadSampleScore('alleluia');
    if (!r.ok) throw new Error(r.error.message);
    const view = viewOf(r.value);
    const m = mountScoreView(view, null, { systems: true });
    const systems = [...m.container.querySelectorAll('.measures > ol.system')];
    expect(systems.length).toBe(Math.ceil(view.measures.length / 4));
    const numbers: (string | null | undefined)[] = [];
    systems.forEach((system, i) => {
      const items = [...system.querySelectorAll(':scope > li.measure')];
      expect(items.length).toBeLessThanOrEqual(4);
      if (i < systems.length - 1) expect(items).toHaveLength(4);
      items.forEach((li) => numbers.push(li.querySelector('.measure__number')?.textContent));
    });
    expect(numbers).toEqual(view.measures.map((x) => String(x.number)));
    // Every measure keeps its rows and their accessible names.
    for (const li of m.container.querySelectorAll('li.measure')) {
      expect(li.querySelectorAll('.row[aria-label]').length).toBe(view.measures[0]?.rows.length);
    }
    m.unmount();
  });

  it.each(SAMPLE_CATALOGUE.map((e) => e.name))('every measure of %s publishes its width variables, and the last system may be short', async (name) => {
    const r = await loadSampleScore(name);
    if (!r.ok) throw new Error(r.error.message);
    const view = viewOf(r.value);
    const m = mountScoreView(view, null, { systems: true });
    const items = [...m.container.querySelectorAll<HTMLElement>('.system > li.measure')];
    expect(items).toHaveLength(view.measures.length);
    for (const li of items) {
      expect(li.style.getPropertyValue('--measure-min')).toMatch(/^calc\(/);
      expect(Number(li.style.getPropertyValue('--measure-grow'))).toBeGreaterThanOrEqual(1);
    }
    // A pickup is the first of the four measures of the first system (a score with a pickup has measure number 0).
    const first = m.container.querySelector('.system')?.children.length ?? 0;
    expect(first).toBe(Math.min(4, view.measures.length));
    m.unmount();
  });
});

describe('combined Staff and sol-fa view keeps the flat list (D-095)', () => {
  it.each(SAMPLE_CATALOGUE.map((e) => e.name))('renders %s as ol.measures > li.measure with no system and no width variables', async (name) => {
    const r = await loadSampleScore(name);
    if (!r.ok) throw new Error(r.error.message);
    const view = viewOf(r.value);
    const m = mountScoreView(view);
    const list = m.container.querySelector('.measures');
    expect(list?.tagName).toBe('OL');
    expect(list?.className).toBe('measures');
    expect(list?.getAttribute('role')).toBe('list');
    expect(m.container.querySelector('.system, .measures--systems, [data-system-start]')).toBeNull();
    const children = [...(list?.children ?? [])];
    expect(children).toHaveLength(view.measures.length);
    for (const li of children) {
      expect(li.tagName).toBe('LI');
      expect(li.classList.contains('measure')).toBe(true);
      expect(li.getAttribute('style')).toBeNull();
    }
    m.unmount();
  });
});

describe('a pickup counts as one of the first four measures (D-095)', () => {
  it('groups a synthetic score with a short first measure and nine measures as 4 + 4 + 1', () => {
    const full = ['C4:2', 'D4:2', 'E4:2', 'F4:2'];
    const events = [['C4:2'], ...Array.from({ length: 7 }, () => full), ['C4:2', 'D4:2', 'E4:2']];
    const view = fixtureView([events]);
    expect(view.measures).toHaveLength(9);
    const m = mountScoreView(view, null, { systems: true });
    const sizes = [...m.container.querySelectorAll('.system')].map((s) => s.children.length);
    expect(sizes).toEqual([4, 4, 1]);
    expect(m.container.querySelector('.system')?.firstElementChild?.querySelector('.measure__number')?.textContent).toBe(String(view.measures[0]?.number));
    m.unmount();
  });
});

describe('data-overflow follows the measured width of a system (D-095)', () => {
  const original = { scroll: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth'), client: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth') };
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const [name, d] of [['scrollWidth', original.scroll], ['clientWidth', original.client]] as const) {
      if (d === undefined) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
      else Object.defineProperty(HTMLElement.prototype, name, d);
    }
  });

  it('sets the attribute on a system wider than its box and removes it when the box widens (the CSS hides labels only without it)', async () => {
    let widths = { scroll: 1000, client: 800 };
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => widths.scroll });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => widths.client });
    const callbacks: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { callbacks.push(cb); } observe(): void {} disconnect(): void {} });
    const r = await loadSampleScore('alleluia');
    if (!r.ok) throw new Error(r.error.message);
    const m = mountScoreView(viewOf(r.value), null, { systems: true });
    const systems = [...m.container.querySelectorAll('.system')];
    expect(systems.length).toBeGreaterThan(1);
    expect(systems.every((s) => s.hasAttribute('data-overflow'))).toBe(true);
    expect(systems.every((s) => s.getAttribute('tabindex') === '0')).toBe(true);
    const first = systems[0]!;
    const numbers = [...first.querySelectorAll('.measure__number')].map((n) => n.textContent);
    expect(first.getAttribute('aria-label')).toBe(`Measures ${numbers[0]} to ${numbers[numbers.length - 1]}, scrolls sideways`);
    widths = { scroll: 800, client: 800 };
    callbacks.forEach((cb) => cb());
    expect(systems.some((s) => s.hasAttribute('data-overflow'))).toBe(false);
    expect(systems.some((s) => s.hasAttribute('tabindex') || s.hasAttribute('aria-label'))).toBe(false);
    // happy-dom does not apply the stylesheet, so the label rule itself is covered by compactCss.test.ts.
    m.unmount();
  });

  it('has no system to observe in the flat combined view', async () => {
    const observed: Element[] = [];
    vi.stubGlobal('ResizeObserver', class { observe(el: Element): void { observed.push(el); } disconnect(): void {} });
    const r = await loadSampleScore('alleluia');
    if (!r.ok) throw new Error(r.error.message);
    const m = mountScoreView(viewOf(r.value));
    expect(observed.some((el) => el.classList.contains('system'))).toBe(false);
    m.unmount();
  });
});

describe('print always uses four per line, also on a phone (D-095)', () => {
  const original = { client: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'), rect: HTMLElement.prototype.getBoundingClientRect };
  afterEach(() => {
    vi.unstubAllGlobals();
    if (original.client === undefined) delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    else Object.defineProperty(HTMLElement.prototype, 'clientWidth', original.client);
    HTMLElement.prototype.getBoundingClientRect = original.rect;
  });

  /** A phone: the phone query matches, the print query can be flipped; measured widths cut the systems as 1,1,2,1,1,... */
  async function mountPhone(): Promise<{ starts: () => number[]; printQuery: { matches: boolean; fire: () => void }; unmount: () => void }> {
    const printQuery = { matches: false, listeners: new Set<() => void>(), fire(): void { for (const l of this.listeners) l(); } };
    vi.stubGlobal('matchMedia', (query: string) => {
      if (query === 'print') {
        return { get matches() { return printQuery.matches; }, addEventListener: (_: string, l: () => void) => printQuery.listeners.add(l), removeEventListener: (_: string, l: () => void) => printQuery.listeners.delete(l) };
      }
      return { matches: query.startsWith('screen and (max-width'), addEventListener: () => {}, removeEventListener: () => {} };
    });
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 });
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement): DOMRect {
      const all = [...document.querySelectorAll('.system > .measure')];
      const i = all.indexOf(this);
      const width = i === 2 || i === 3 ? 140 : 200;
      return { width } as DOMRect;
    };
    const r = await loadSampleScore('alleluia');
    if (!r.ok) throw new Error(r.error.message);
    const m = mountScoreView(viewOf(r.value), null, { systems: true });
    return { starts: () => [...m.container.querySelectorAll('.system')].map((s) => Number(s.getAttribute('data-system-start'))), printQuery, unmount: m.unmount };
  }

  it('beforeprint regroups to 0,4,8,... and afterprint restores the phone cut', async () => {
    const m = await mountPhone();
    const phoneCut = m.starts();
    expect(phoneCut.slice(0, 4)).toEqual([0, 1, 2, 4]);
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    const printed = m.starts();
    expect(printed.every((start, i) => start === i * 4)).toBe(true);
    act(() => { window.dispatchEvent(new Event('afterprint')); });
    expect(m.starts()).toEqual(phoneCut);
    m.unmount();
  });

  it('beforeprint takes effect synchronously, inside the event dispatch', async () => {
    const m = await mountPhone();
    let during: number[] = [];
    window.addEventListener('beforeprint', () => { during = m.starts(); }, { once: true });
    // Registered after ScoreView's listener, so it sees the DOM after the reset, with no act() flush in between.
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(during.every((start, i) => start === i * 4)).toBe(true);
    m.unmount();
  });

  it('the print media query changing does the same', async () => {
    const m = await mountPhone();
    const phoneCut = m.starts();
    act(() => { m.printQuery.matches = true; m.printQuery.fire(); });
    expect(m.starts().every((start, i) => start === i * 4)).toBe(true);
    act(() => { m.printQuery.matches = false; m.printQuery.fire(); });
    expect(m.starts()).toEqual(phoneCut);
    m.unmount();
  });

  it('afterprint while the print query still matches waits for the query to flip false', async () => {
    const m = await mountPhone();
    const phoneCut = m.starts();
    act(() => { m.printQuery.matches = true; window.dispatchEvent(new Event('beforeprint')); });
    act(() => { window.dispatchEvent(new Event('afterprint')); });
    expect(m.starts().every((start, i) => start === i * 4)).toBe(true);
    act(() => { m.printQuery.matches = false; m.printQuery.fire(); });
    expect(m.starts()).toEqual(phoneCut);
    m.unmount();
  });

  it('the query flipping false before afterprint restores the phone cut and afterprint is harmless', async () => {
    const m = await mountPhone();
    const phoneCut = m.starts();
    act(() => { m.printQuery.matches = true; window.dispatchEvent(new Event('beforeprint')); });
    act(() => { m.printQuery.matches = false; m.printQuery.fire(); });
    expect(m.starts()).toEqual(phoneCut);
    act(() => { window.dispatchEvent(new Event('afterprint')); });
    expect(m.starts()).toEqual(phoneCut);
    m.unmount();
  });

  it('a key press while the print query still matches does not leave print early', async () => {
    const m = await mountPhone();
    const phoneCut = m.starts();
    act(() => { m.printQuery.matches = true; window.dispatchEvent(new Event('beforeprint')); });
    act(() => { window.dispatchEvent(new Event('keydown')); });
    expect(m.starts().every((start, i) => start === i * 4)).toBe(true);
    act(() => { m.printQuery.matches = false; m.printQuery.fire(); });
    expect(m.starts()).toEqual(phoneCut);
    m.unmount();
  });

  it('a print that never reports its end is left at the next key press', async () => {
    const m = await mountPhone();
    const phoneCut = m.starts();
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    act(() => { window.dispatchEvent(new Event('keydown')); });
    expect(m.starts()).toEqual(phoneCut);
    m.unmount();
  });
});

describe('scrolling system labels (D-095)', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('names a one-measure system "Measure X, scrolls sideways"', async () => {
    const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    const client = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 1000 });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 });
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
    try {
      const events = [['C4:2', 'D4:2', 'E4:2', 'F4:2'], ['C4:2', 'D4:2', 'E4:2', 'F4:2'], ['C4:2', 'D4:2', 'E4:2', 'F4:2'], ['C4:2', 'D4:2', 'E4:2', 'F4:2'], ['C4:2', 'D4:2', 'E4:2', 'F4:2']];
      const view = fixtureView([events]);
      const m = mountScoreView(view, null, { systems: true });
      const systems = [...m.container.querySelectorAll('.system')];
      expect(systems).toHaveLength(2);
      expect(systems[1]?.getAttribute('aria-label')).toBe(`Measure ${view.measures[4]?.number}, scrolls sideways`);
      expect(systems[0]?.getAttribute('aria-label')).toMatch(/^Measures \d+ to \d+, scrolls sideways$/);
      m.unmount();
    } finally {
      for (const [name, d] of [['scrollWidth', scroll], ['clientWidth', client]] as const) {
        if (d === undefined) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
        else Object.defineProperty(HTMLElement.prototype, name, d);
      }
    }
  });
});

describe('a page that is not shown reports width 0 and is not measured (D-106)', () => {
  const original = { client: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'), rect: HTMLElement.prototype.getBoundingClientRect };
  afterEach(() => {
    vi.unstubAllGlobals();
    if (original.client === undefined) delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    else Object.defineProperty(HTMLElement.prototype, 'clientWidth', original.client);
    HTMLElement.prototype.getBoundingClientRect = original.rect;
  });

  async function mountPhone(width: { now: number }): Promise<{ starts: () => number[]; resize: () => void; unmount: () => void }> {
    const resizeCallbacks: (() => void)[] = [];
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.startsWith('screen and (max-width'), addEventListener: () => {}, removeEventListener: () => {} }));
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { resizeCallbacks.push(cb); } observe(): void {} disconnect(): void {} });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width.now });
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement): DOMRect {
      const i = [...document.querySelectorAll('.system > .measure')].indexOf(this);
      return { width: i === 2 || i === 3 ? 140 : 200 } as DOMRect;
    };
    const r = await loadSampleScore('alleluia');
    if (!r.ok) throw new Error(r.error.message);
    const m = mountScoreView(viewOf(r.value), null, { systems: true });
    return {
      starts: () => [...m.container.querySelectorAll('.system')].map((sys) => Number(sys.getAttribute('data-system-start'))),
      resize: () => act(() => { for (const cb of resizeCallbacks) cb(); }),
      unmount: m.unmount,
    };
  }

  it('keeps the earlier cut while hidden, on a resize report and on the page-shown signal', async () => {
    const width = { now: 300 };
    const m = await mountPhone(width);
    const cut = m.starts();
    expect(cut.slice(0, 4)).toEqual([0, 1, 2, 4]);
    width.now = 0;
    m.resize();
    act(() => { window.dispatchEvent(new Event(PAGE_SHOWN_EVENT)); });
    expect(m.starts()).toEqual(cut);
    m.unmount();
  });

  it('refits when the page is shown again after mounting while hidden', async () => {
    const width = { now: 0 };
    const m = await mountPhone(width);
    expect(m.starts().every((start, i) => start === i * 4)).toBe(true); // no phone cut yet: nothing was measured
    width.now = 300;
    act(() => { window.dispatchEvent(new Event(PAGE_SHOWN_EVENT)); });
    expect(m.starts().slice(0, 4)).toEqual([0, 1, 2, 4]);
    m.unmount();
  });
});
