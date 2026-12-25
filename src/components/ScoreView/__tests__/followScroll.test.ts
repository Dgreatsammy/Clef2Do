// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followDelta, followScrollPaused, followSystem, FOLLOW_SETTLE_MS, FOLLOW_USER_PAUSE_MS, keyScrollsPage, noteUserScroll, onFollowResume, pauseFollowScroll, resetFollowScroll, userScrolledRecently, viewportZone, wantedBox } from '../followScroll.ts';

describe('follow-scroll pause (D-063)', () => {
  it('does not pause on its own', () => {
    expect(followScrollPaused(false)).toBe(false);
  });

  it('stays paused while the sounding cell is out of view and ends once it is in view', () => {
    pauseFollowScroll();
    expect(followScrollPaused(false)).toBe(true);
    expect(followScrollPaused(false)).toBe(true);
    expect(followScrollPaused(true)).toBe(false);
    expect(followScrollPaused(false)).toBe(false);
  });
});

describe('follow by system (D-108)', () => {
  const zone = { top: 0, bottom: 700 };
  it('does nothing while the system is wholly in the safe zone', () => {
    expect(followDelta({ top: 20, bottom: 420 }, zone)).toBeNull();
    expect(followDelta({ top: 0, bottom: 700 }, zone)).toBeNull();
  });
  it('puts a system that left the zone at the top, with a small margin (down is positive)', () => {
    expect(followDelta({ top: 500, bottom: 900 }, zone)).toBe(492);
    expect(followDelta({ top: -300, bottom: 100 }, zone)).toBe(-308);
  });
  it('ignores moves of a few pixels', () => {
    expect(followDelta({ top: 12, bottom: 800 }, zone)).toBeNull();
  });
  it('also wants the next system when both fit in the zone, and only the system when they do not', () => {
    expect(wantedBox({ top: 0, bottom: 300 }, { top: 320, bottom: 620 }, zone)).toEqual({ top: 0, bottom: 620 });
    expect(wantedBox({ top: 0, bottom: 400 }, { top: 420, bottom: 820 }, zone)).toEqual({ top: 0, bottom: 400 });
    expect(wantedBox({ top: 0, bottom: 400 }, null, zone)).toEqual({ top: 0, bottom: 400 });
  });
});

describe('followSystem in a page', () => {
  const rect = (top: number, bottom: number): DOMRect => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  const el = (top: number, bottom: number): Element => ({ getBoundingClientRect: () => rect(top, bottom) }) as unknown as Element;
  let scrollBy: ReturnType<typeof vi.fn>;
  let reduced = false;
  beforeEach(() => {
    resetFollowScroll();
    reduced = false;
    scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce') }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('scrolls once, smoothly, to a system that is below the zone; none when it is in view', () => {
    followSystem(el(100, 400), null, 1000);
    expect(scrollBy).not.toHaveBeenCalled();
    followSystem(el(650, 1050), null, 1000);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy).toHaveBeenCalledWith({ top: 642, left: 0, behavior: 'smooth' });
  });
  it('does not start another scroll while the first one settles, then follows again', () => {
    followSystem(el(650, 1050), null, 1000);
    followSystem(el(300, 700), null, 1100); // mid-scroll rects: ignored
    followSystem(el(650, 1050), null, 1000 + FOLLOW_SETTLE_MS - 1);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    followSystem(el(650, 1050), null, 1000 + FOLLOW_SETTLE_MS + 1);
    expect(scrollBy).toHaveBeenCalledTimes(2);
  });
  it('uses no smooth scrolling when the user prefers reduced motion', () => {
    reduced = true;
    followSystem(el(650, 1050), null, 1000);
    expect(scrollBy).toHaveBeenCalledWith({ top: 642, left: 0, behavior: 'auto' });
  });
  it('stays off for a few seconds after the singer scrolled by hand, then resumes', () => {
    noteUserScroll(5000);
    expect(userScrolledRecently(5000 + FOLLOW_USER_PAUSE_MS - 1)).toBe(true);
    followSystem(el(650, 1050), null, 5000 + 100);
    expect(scrollBy).not.toHaveBeenCalled();
    followSystem(el(650, 1050), null, 5000 + FOLLOW_USER_PAUSE_MS + 1);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });
  it('real wheel and touch-drag input starts the pause; keys that do not scroll do not', () => {
    followSystem(el(100, 300), null, 1); // installs the listeners
    resetFollowScroll();
    window.dispatchEvent(new Event('keydown'));
    expect(userScrolledRecently()).toBe(false);
    window.dispatchEvent(new Event('wheel'));
    expect(userScrolledRecently()).toBe(true);
    resetFollowScroll();
    window.dispatchEvent(new Event('touchmove'));
    expect(userScrolledRecently()).toBe(true);
  });
  it('keeps the transport bar and the floating toolbar out of the zone', () => {
    vi.stubGlobal('getComputedStyle', () => ({ position: 'fixed' }));
    const bar = { getBoundingClientRect: () => rect(650, 800) };
    vi.spyOn(document, 'querySelector').mockImplementation((s: string) => (s === '.transport' ? (bar as unknown as Element) : null));
    expect(viewportZone()).toEqual({ top: 0, bottom: 642 });
    vi.restoreAllMocks();
  });
});

describe('what counts as a scroll by the singer (review: keys, scrollbar, autoscroll, resume)', () => {
  beforeEach(() => {
    resetFollowScroll();
  });
  afterEach(() => {
    vi.useRealTimers();
    resetFollowScroll();
  });

  it('keys count only when the page itself has them (body, document); a widget keeps its own arrow keys', () => {
    for (const key of ['ArrowUp', 'ArrowDown', ' ', 'PageUp', 'PageDown', 'Home', 'End']) {
      expect(keyScrollsPage(key, document.body)).toBe(true);
      expect(keyScrollsPage(key, document.documentElement)).toBe(true);
      expect(keyScrollsPage(key, document)).toBe(true);
    }
    const toolbarButton = document.createElement('button');
    const slider = document.createElement('div');
    slider.setAttribute('role', 'slider');
    document.body.append(toolbarButton, slider);
    for (const key of ['ArrowUp', 'ArrowDown', ' ', 'Home', 'End']) {
      expect(keyScrollsPage(key, toolbarButton)).toBe(false);
      expect(keyScrollsPage(key, slider)).toBe(false);
    }
    expect(keyScrollsPage('a', document.body)).toBe(false);
    expect(keyScrollsPage('ArrowRight', document.body)).toBe(false);
    toolbarButton.remove();
    slider.remove();
  });

  it('a key press on a widget does not pause following, one on the body does', () => {
    const element = document.createElement('div');
    document.body.append(element);
    Object.defineProperty(window, 'scrollBy', { value: vi.fn(), configurable: true, writable: true });
    element.getBoundingClientRect = () => ({ top: 3000, bottom: 3400, left: 0, right: 0, width: 0, height: 400, x: 0, y: 3000, toJSON: () => ({}) });
    followSystem(element, null, 1000); // installs the listeners (and scrolls once)
    const widget = document.createElement('div');
    document.body.append(widget);
    widget.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(userScrolledRecently()).toBe(false);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    expect(userScrolledRecently()).toBe(true);
    element.remove();
    widget.remove();
  });

  it('a press on the page scrollbar pauses, and the scrolls that follow keep it paused until the page is still', () => {
    const root = document.documentElement;
    Object.defineProperty(root, 'clientWidth', { value: 1265, configurable: true });
    const element = document.createElement('div');
    element.getBoundingClientRect = () => ({ top: 0, bottom: 10, left: 0, right: 0, width: 0, height: 10, x: 0, y: 0, toJSON: () => ({}) });
    followSystem(element, null, 0);
    // A press in the content does nothing.
    root.dispatchEvent(new MouseEvent('pointerdown', { clientX: 400, bubbles: true }));
    expect(userScrolledRecently()).toBe(false);
    // A press right of the content, on the root element, is the scrollbar.
    root.dispatchEvent(new MouseEvent('pointerdown', { clientX: 1270, bubbles: true }));
    expect(userScrolledRecently()).toBe(true);
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('mouseup'));
    // Released: a later scroll (ours) is not taken for the singer's.
    resetFollowScroll();
    window.dispatchEvent(new Event('scroll'));
    expect(userScrolledRecently()).toBe(false);
  });

  it('a middle-button press (autoscroll) pauses; scrolls keep it paused; the next press ends it', () => {
    const element = document.createElement('div');
    element.getBoundingClientRect = () => ({ top: 0, bottom: 10, left: 0, right: 0, width: 0, height: 10, x: 0, y: 0, toJSON: () => ({}) });
    followSystem(element, null, 0);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { button: 1, bubbles: true }));
    expect(userScrolledRecently()).toBe(true);
    resetFollowScroll();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { button: 1, bubbles: true }));
    window.dispatchEvent(new Event('scroll'));
    expect(userScrolledRecently()).toBe(true); // still autoscrolling
    document.body.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true })); // the click that ends it
    resetFollowScroll();
    window.dispatchEvent(new Event('scroll'));
    expect(userScrolledRecently()).toBe(false);
  });

  it('tells the listeners when the pause ends, once, and a newer scroll moves that moment', () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const listener = vi.fn();
    const off = onFollowResume(listener);
    noteUserScroll();
    vi.advanceTimersByTime(FOLLOW_USER_PAUSE_MS - 1000);
    noteUserScroll(); // the singer scrolled again
    vi.advanceTimersByTime(FOLLOW_USER_PAUSE_MS - 500);
    expect(listener).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(userScrolledRecently()).toBe(false);
    off();
    noteUserScroll();
    vi.advanceTimersByTime(FOLLOW_USER_PAUSE_MS + 100);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
