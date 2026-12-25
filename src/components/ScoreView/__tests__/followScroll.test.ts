// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followDelta, followScrollPaused, followSystem, FOLLOW_SETTLE_MS, FOLLOW_USER_PAUSE_MS, noteUserScroll, pauseFollowScroll, resetFollowScroll, userScrolledRecently, viewportZone, wantedBox } from '../followScroll.ts';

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
