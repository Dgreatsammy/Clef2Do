// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followDeltaX, followSystem, FOLLOW_SETTLE_MS, FOLLOW_USER_PAUSE_MS, isCatchUp, keyScrollsElement, noteUserScroll, planSideways, resetFollowScroll } from '../followScroll.ts';
import type { SideContainer } from '../followScroll.ts';

// A 300 px wide box showing 0..300 of a 1000 px wide system (max scroll 700).
const view = (scrollLeft = 0, maxScroll = 700): SideContainer => ({ left: 0, right: 300, scrollLeft, maxScroll });

describe('followDeltaX (sideways follow of one container)', () => {
  it('does not scroll while the sounding notes and the lookahead fit', () => {
    expect(followDeltaX({ left: 20, right: 120 }, view())).toBeNull();
    expect(followDeltaX({ left: 100, right: 200 }, view())).toBeNull(); // 200 + 20% of 300 = 260 <= 300
  });
  it('never scrolls when everything fits (nothing to scroll)', () => {
    expect(followDeltaX({ left: 250, right: 290 }, view(0, 0))).toBeNull();
  });
  it('scrolls once the notes come within the lookahead of the right edge, to put them near the left', () => {
    // right 250 + 20% of 300 > 300: scroll so the left edge (170) lands at 10% of the width (30)
    expect(followDeltaX({ left: 170, right: 250 }, view())).toBe(140);
  });
  it('scrolls to reveal notes that are already past the right edge', () => {
    expect(followDeltaX({ left: 400, right: 480 }, view())).toBe(370);
  });
  it('goes back for a repeat or loop: the notes are left of the view', () => {
    expect(followDeltaX({ left: -500, right: -420 }, view(600))).toBe(-530); // the notes land 30 px (10%) from the left edge
    expect(followDeltaX({ left: -500, right: -420 }, view(300))).toBe(-300); // clamped to 0
  });
  it('does not move past the ends of the scroll range, and ignores moves below the minimum', () => {
    expect(followDeltaX({ left: 280, right: 330 }, view(700))).toBeNull(); // already at the end
    expect(followDeltaX({ left: 4, right: 60 }, view(3))).toBeNull(); // would move back by 3 px
  });
  it('puts a note wider than the box at the left edge, so its start is in view', () => {
    expect(followDeltaX({ left: 200, right: 520 }, view())).toBe(192);
  });
  it('urgent mode (still settling) only moves for notes that are cut off, without lookahead', () => {
    expect(followDeltaX({ left: 170, right: 250 }, view(), true)).toBeNull();
    expect(followDeltaX({ left: 250, right: 340 }, view(), true)).not.toBeNull();
    expect(followDeltaX({ left: -40, right: 40 }, view(100), true)).not.toBeNull();
  });
  it('isCatchUp: notes partly outside the view', () => {
    expect(isCatchUp({ left: 10, right: 100 }, { left: 0, right: 300 })).toBe(false);
    expect(isCatchUp({ left: 250, right: 340 }, { left: 0, right: 300 })).toBe(true);
    expect(isCatchUp({ left: -5, right: 40 }, { left: 0, right: 300 })).toBe(true);
  });
});

describe('planSideways (a wide measure inside a scrolling system)', () => {
  it('judges the outer container with the notes where the inner scroll puts them', () => {
    const inner: SideContainer = { left: 0, right: 300, scrollLeft: 0, maxScroll: 100 };
    const outer: SideContainer = { left: 0, right: 300, scrollLeft: 0, maxScroll: 800 };
    // notes at 230..290: the inner scroll takes 100 off (clamped), leaving 130..190, which the outer view takes as is
    expect(planSideways({ left: 230, right: 290 }, [inner, outer])).toEqual([100, null]);
    expect(planSideways({ left: 520, right: 600 }, [{ ...inner, maxScroll: 0 }, outer])).toEqual([null, 490]);
  });
  it('urgent flags apply per container', () => {
    const box = view();
    expect(planSideways({ left: 170, right: 250 }, [box, box], [true, false])[0]).toBeNull();
  });
});

describe('keyScrollsElement', () => {
  it('counts arrow keys on a focused container that scrolls sideways, not on other elements', () => {
    const scroller = document.createElement('div');
    Object.defineProperty(scroller, 'scrollWidth', { value: 900 });
    Object.defineProperty(scroller, 'clientWidth', { value: 300 });
    const plain = document.createElement('button');
    expect(keyScrollsElement('ArrowRight', scroller)).toBe(true);
    expect(keyScrollsElement('ArrowRight', plain)).toBe(false);
    expect(keyScrollsElement('a', scroller)).toBe(false);
    expect(keyScrollsElement('ArrowRight', document.body)).toBe(false);
  });
});

describe('followSystem: sideways and vertical together', () => {
  interface Fake { el: HTMLElement; scrollTo: ReturnType<typeof vi.fn> }
  let scrollBy: ReturnType<typeof vi.fn>;
  let reduced = false;
  const box = (left: number, right: number, top = 0, bottom = 100): DOMRect => ({ left, right, top, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

  /** A system element holding sounding notes at `span`, inside a scroll container showing 0..300 of 1000 px. */
  function build(span: [number, number], systemTop = 100, scrollLeft = 0): { system: HTMLElement; container: Fake } {
    const container = document.createElement('div');
    container.style.overflowX = 'auto';
    const scrollTo = vi.fn();
    Object.assign(container, { scrollTo, scrollLeft });
    Object.defineProperty(container, 'scrollWidth', { value: 1000 });
    Object.defineProperty(container, 'clientWidth', { value: 300 });
    container.getBoundingClientRect = () => box(0, 300, systemTop, systemTop + 200);
    const system = document.createElement('div');
    system.getBoundingClientRect = () => box(0, 1000, systemTop, systemTop + 200);
    const note = document.createElement('li');
    note.className = 'beat beat--active';
    note.getBoundingClientRect = () => box(span[0], span[1], systemTop, systemTop + 40);
    system.append(note);
    container.append(system);
    document.body.append(container);
    return { system, container: { el: container, scrollTo } };
  }

  beforeEach(() => {
    resetFollowScroll();
    reduced = false;
    scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('innerWidth', 360);
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce') }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('scrolls the container (not the page) when the notes near its right edge, and the page not at all when the system is in view', () => {
    const { system, container } = build([170, 250]);
    followSystem(system, null, 1000);
    expect(container.scrollTo).toHaveBeenCalledWith({ left: 140, behavior: 'smooth' });
    expect(scrollBy).not.toHaveBeenCalled();
  });
  it('does nothing when the notes and their lookahead are in view', () => {
    const { system, container } = build([20, 100]);
    followSystem(system, null, 1000);
    expect(container.scrollTo).not.toHaveBeenCalled();
    expect(scrollBy).not.toHaveBeenCalled();
  });
  it('moves both axes together, once, when the next system is below the view and the notes near the edge', () => {
    const { system, container } = build([170, 250], 700);
    followSystem(system, null, 1000);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy.mock.calls[0]?.[0]).toMatchObject({ left: 0, behavior: 'smooth' });
    expect(container.scrollTo).toHaveBeenCalledTimes(1);
  });
  it('does not start another movement while it settles; notes that are cut off are caught up at once, instantly', () => {
    const { system, container } = build([170, 250]);
    followSystem(system, null, 1000);
    followSystem(system, null, 1000 + FOLLOW_SETTLE_MS - 1); // the same notes mid-scroll: ignored
    expect(container.scrollTo).toHaveBeenCalledTimes(1);
    const cut = build([280, 380]);
    followSystem(cut.system, null, 2000);
    followSystem(cut.system, null, 2100); // within the lock, but the notes are cut off by the edge
    expect(cut.container.scrollTo).toHaveBeenCalledTimes(2);
    expect(cut.container.scrollTo).toHaveBeenLastCalledWith({ left: expect.any(Number), behavior: 'auto' });
    followSystem(system, null, 1000 + FOLLOW_SETTLE_MS + 1);
    expect(container.scrollTo).toHaveBeenCalledTimes(2);
  });
  it('a sideways move does not hold back a vertical one', () => {
    const a = build([170, 250]);
    followSystem(a.system, null, 1000);
    const b = build([20, 100], 700);
    followSystem(b.system, null, 1100);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });
  it('goes back for a loop: the notes are left of the view of a scrolled container', () => {
    const { system, container } = build([-400, -330], 100, 500);
    followSystem(system, null, 1000);
    expect(container.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: expect.any(Number) }));
    const left = (container.scrollTo.mock.calls[0]?.[0] as { left: number }).left;
    expect(left).toBeLessThan(500);
  });
  it('is instant with reduced motion', () => {
    reduced = true;
    const { system, container } = build([170, 250]);
    followSystem(system, null, 1000);
    expect(container.scrollTo).toHaveBeenCalledWith({ left: 140, behavior: 'auto' });
  });
  it('stays off while the singer scrolled by hand, on either axis, then resumes', () => {
    const { system, container } = build([170, 250]);
    noteUserScroll(5000);
    followSystem(system, null, 5100);
    expect(container.scrollTo).not.toHaveBeenCalled();
    followSystem(system, null, 5000 + FOLLOW_USER_PAUSE_MS + 1);
    expect(container.scrollTo).toHaveBeenCalledTimes(1);
  });
  it('sideways-only (the sol-fa view under the staff view) never scrolls the page', () => {
    const { system, container } = build([170, 250], 900);
    followSystem(system, null, 1000, { sidewaysOnly: true });
    expect(scrollBy).not.toHaveBeenCalled();
    expect(container.scrollTo).toHaveBeenCalledTimes(1);
  });
  it('ignores a system with no sounding notes', () => {
    const { system, container } = build([170, 250]);
    system.querySelector('li')?.classList.remove('beat--active');
    followSystem(system, null, 1000);
    expect(container.scrollTo).not.toHaveBeenCalled();
  });
});
