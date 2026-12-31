// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followSystem, keyScrollsElement, resetFollowScroll, userScrolledRecently } from '../followScroll.ts';

const box = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

interface Dims { scrollWidth?: number; clientWidth?: number; scrollHeight?: number; clientHeight?: number; offsetWidth?: number; offsetHeight?: number; clientTop?: number; clientLeft?: number; scrollLeft?: number }

/** An element with stubbed geometry (happy-dom does no layout). */
function stub(tag: string, overflowX: string, dims: Dims, rect = box(0, 0, 300, 100)): HTMLElement {
  const element = document.createElement(tag);
  element.style.overflowX = overflowX;
  for (const [name, value] of Object.entries(dims)) Object.defineProperty(element, name, { value, configurable: true, writable: true });
  element.getBoundingClientRect = () => rect;
  document.body.append(element);
  return element;
}

/** A 300 px wide, 100 px tall container, 900 px of content, with a 15 px horizontal scrollbar under its 85 px client box. */
const scroller = (overflowX = 'auto', scrollLeft = 0, tag = 'div'): HTMLElement =>
  stub(tag, overflowX, { scrollWidth: 900, clientWidth: 300, scrollHeight: 85, clientHeight: 85, offsetWidth: 300, offsetHeight: 100, clientTop: 0, clientLeft: 0, scrollLeft });

const keydown = (target: Element | Window, key: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
};
const press = (target: Element, clientX: number, clientY: number, button = 0): void => {
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX, clientY, button }));
};

describe('keyScrollsElement (D-108)', () => {
  afterEach(() => document.body.replaceChildren());

  it('counts a key on a focused container with overflow-x auto or scroll that can still move that way', () => {
    expect(keyScrollsElement('ArrowRight', scroller('auto'))).toBe(true);
    expect(keyScrollsElement('ArrowRight', scroller('scroll'))).toBe(true);
    expect(keyScrollsElement('ArrowLeft', scroller('auto', 100))).toBe(true);
  });
  it('ignores a container that is wider inside than out but does not scroll (overflow-x visible, hidden or clip)', () => {
    for (const overflow of ['visible', 'hidden', 'clip']) expect(keyScrollsElement('ArrowRight', scroller(overflow))).toBe(false);
  });
  it('ignores a key that cannot move the container: Left, Home, PageUp at the start; Right, End, PageDown at the end', () => {
    for (const key of ['ArrowLeft', 'Home', 'PageUp']) expect(keyScrollsElement(key, scroller('auto', 0))).toBe(false);
    for (const key of ['ArrowRight', 'End', 'PageDown']) expect(keyScrollsElement(key, scroller('auto', 600))).toBe(false);
    for (const key of ['ArrowRight', 'End', 'PageDown']) expect(keyScrollsElement(key, scroller('auto', 0))).toBe(true);
    for (const key of ['ArrowLeft', 'Home', 'PageUp']) expect(keyScrollsElement(key, scroller('auto', 600))).toBe(true);
  });
  it('ignores form controls and editable elements even when their content overflows', () => {
    for (const tag of ['input', 'textarea', 'select']) expect(keyScrollsElement('ArrowRight', scroller('auto', 0, tag))).toBe(false);
    const editable = scroller('auto');
    editable.setAttribute('contenteditable', 'true');
    expect(keyScrollsElement('ArrowRight', editable)).toBe(false);
  });
  it('ignores other keys, the body and elements that do not overflow', () => {
    expect(keyScrollsElement('a', scroller())).toBe(false);
    expect(keyScrollsElement('ArrowUp', scroller())).toBe(false);
    expect(keyScrollsElement('ArrowRight', document.body)).toBe(false);
    expect(keyScrollsElement('ArrowRight', null)).toBe(false);
    expect(keyScrollsElement('ArrowRight', stub('div', 'auto', { scrollWidth: 300, clientWidth: 300 }))).toBe(false);
  });
});

describe('the singer scrolling a container by hand pauses following (real events)', () => {
  beforeEach(() => {
    resetFollowScroll();
    vi.stubGlobal('scrollBy', vi.fn());
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('innerWidth', 360);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    // The first call registers the window listeners (once, for the whole module).
    followSystem({ getBoundingClientRect: () => box(0, 0, 100, 100) } as unknown as Element, null, 1000);
    resetFollowScroll();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    resetFollowScroll();
  });

  it('a scrolling key on a focused, scrollable container pauses; the same key on an unrelated element does not', () => {
    const container = scroller();
    keydown(container, 'ArrowRight');
    expect(userScrolledRecently()).toBe(true);
    resetFollowScroll();
    const button = stub('button', 'visible', { scrollWidth: 50, clientWidth: 50 });
    keydown(button, 'ArrowRight');
    expect(userScrolledRecently()).toBe(false);
    keydown(stub('input', 'auto', { scrollWidth: 900, clientWidth: 300 }), 'ArrowRight');
    expect(userScrolledRecently()).toBe(false);
    keydown(scroller('auto', 0), 'ArrowLeft'); // already at the start: nothing moves
    expect(userScrolledRecently()).toBe(false);
  });

  it('a press on the scrollbar of a container pauses; a press in its content or on its border does not', () => {
    const container = scroller();
    press(container, 150, 92); // the 15 px gutter under the client box (y 85..100)
    expect(userScrolledRecently()).toBe(true);
    resetFollowScroll();
    press(container, 150, 40); // content
    expect(userScrolledRecently()).toBe(false);
    const bordered = stub('div', 'auto', { scrollWidth: 900, clientWidth: 300, scrollHeight: 83, clientHeight: 83, offsetWidth: 302, offsetHeight: 100, clientTop: 1, clientLeft: 1 }, box(0, 0, 302, 100));
    bordered.style.borderBottom = '1px solid black';
    press(bordered, 150, 99.5); // on the bottom border, below the 15 px gutter that ends at y 99
    expect(userScrolledRecently()).toBe(false);
    press(bordered, 150, 90); // in the gutter
    expect(userScrolledRecently()).toBe(true);
  });

  it('a press on a container that has an overlay scrollbar (no gutter) or nothing to scroll does not pause', () => {
    press(stub('div', 'auto', { scrollWidth: 900, clientWidth: 300, scrollHeight: 100, clientHeight: 100, offsetWidth: 300, offsetHeight: 100 }), 150, 99);
    expect(userScrolledRecently()).toBe(false);
    press(stub('div', 'auto', { scrollWidth: 300, clientWidth: 300, scrollHeight: 85, clientHeight: 85, offsetWidth: 300, offsetHeight: 100 }), 150, 92);
    expect(userScrolledRecently()).toBe(false);
  });

  it('a press at a vertical scrollbar on the right pauses', () => {
    const tall = stub('div', 'auto', { scrollWidth: 285, clientWidth: 285, scrollHeight: 900, clientHeight: 100, offsetWidth: 300, offsetHeight: 100, clientTop: 0, clientLeft: 0 });
    press(tall, 292, 50);
    expect(userScrolledRecently()).toBe(true);
  });

  it('Stop then Play inside the settle window does not leave a container locked', () => {
    const container = stub('div', 'auto', { scrollWidth: 1000, clientWidth: 300, scrollLeft: 0 }, box(0, 100, 300, 200));
    const scrollTo = vi.fn();
    Object.assign(container, { scrollTo });
    const system = document.createElement('div');
    system.getBoundingClientRect = () => box(0, 100, 1000, 200);
    const note = document.createElement('li');
    note.className = 'beat beat--active';
    note.getBoundingClientRect = () => box(170, 100, 80, 40);
    system.append(note);
    container.append(system);
    followSystem(system, null, 1000);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    followSystem(system, null, 1100); // locked
    expect(scrollTo).toHaveBeenCalledTimes(1);
    resetFollowScroll(); // what Stop then Play must reach
    followSystem(system, null, 1200);
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });
});
