// Lets "Back to top" win over the playback follow-scroll (D-063). Without it the next beat would scroll
// the page straight back to the sounding cell. Following resumes once a sounding cell is in view again.
let paused = false;

export function pauseFollowScroll(): void {
  paused = true;
}

/** True while following is paused. A sounding cell that is in view ends the pause. */
export function followScrollPaused(cellInView: boolean): boolean {
  if (paused && cellInView) paused = false;
  return paused;
}

// ---------------------------------------------------------------------------------------------------------------------
// Follow by system (D-108). The unit that follows playback is the whole system the sounding beat is in (all four parts of
// that line), not the single sounding note: the page scrolls only when that system leaves the safe part of the viewport,
// and then once, to put it at the top so the next system is visible below it. Scrolling by hand pauses following for a
// few seconds. The module has no React in it.

/** Milliseconds that following stays off after the singer scrolled by hand (wheel, touch drag or a scrolling key). */
export const FOLLOW_USER_PAUSE_MS = 4000;
/** Milliseconds after a follow scroll during which no new one starts, so a smooth scroll is never interrupted or re-aimed. */
export const FOLLOW_SETTLE_MS = 700;
/** Clear space kept above a system that has been scrolled to the top, in px. */
export const FOLLOW_TOP_MARGIN = 8;
/** Moves smaller than this are not worth a scroll, in px. */
export const FOLLOW_MIN_MOVE = 6;

export interface Zone {
  readonly top: number;
  readonly bottom: number;
}

let userUntil = 0;
let settledAt = 0;
/** Settle lock of each sideways container: a container that moved is left alone (apart from catching up) for FOLLOW_SETTLE_MS. */
let sideSettledAt = new WeakMap<Element, number>();
let watching = false;

const resumeListeners = new Set<() => void>();
let resumeTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Called when the pause after a scroll by hand has ended, so that following picks up at once (not only at the next measure change).
 * The listener should simply follow the current system again; that scrolls only if the system is out of view, once.
 */
export function onFollowResume(listener: () => void): () => void {
  resumeListeners.add(listener);
  return () => {
    resumeListeners.delete(listener);
  };
}

/** Called for a scroll the singer made. */
export function noteUserScroll(now: number = Date.now()): void {
  userUntil = now + FOLLOW_USER_PAUSE_MS;
  if (resumeListeners.size === 0) return;
  clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => {
    resumeTimer = undefined;
    for (const listener of [...resumeListeners]) listener();
  }, FOLLOW_USER_PAUSE_MS + 30);
}

export function userScrolledRecently(now: number = Date.now()): boolean {
  return now < userUntil;
}

/**
 * What the singer is doing that scrolls without wheel, touch or key events: dragging the scrollbar, or the middle-button autoscroll.
 * Recognised from the press that starts it; the scroll events that follow count as the singer's. It ends at the next press or key, at
 * the end of a scrollbar drag, or when the page has been still for DRAG_IDLE_MS (so a scroll of ours is never mistaken for a drag).
 */
let dragging: 'none' | 'scrollbar' | 'autoscroll' = 'none';
let dragSeenAt = 0;
const DRAG_IDLE_MS = 1500;

/** Test helper: forget every pause and lock. */
export function resetFollowScroll(): void {
  userUntil = 0;
  settledAt = 0;
  paused = false;
  dragging = 'none';
  dragSeenAt = 0;
  sideSettledAt = new WeakMap(); // the listeners on window stay (`watching` is not cleared: that would add them a second time)
  clearTimeout(resumeTimer);
  resumeTimer = undefined;
}

/** Keys that scroll the page when nothing has focus (the target is the body): the paging keys as well as the arrows and Space. */
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' ', 'Spacebar']);

/**
 * True when a key press at `target` scrolls the page itself: the target is the body or the document (nothing, or the page, has focus).
 * A key on any other element belongs to that widget (the toolbar's roving focus, a slider, a list) and is not a scroll by the singer.
 */
export function keyScrollsPage(key: string, target: EventTarget | null): boolean {
  if (!SCROLL_KEYS.has(key)) return false;
  const page = typeof document !== 'undefined' && (target === document.body || target === document.documentElement || target === document || target === window);
  return page || target === null;
}

/** True when the press landed on the page's own (vertical) scrollbar: the root element is the target and the x is right of the content. */
function onPageScrollbar(event: MouseEvent): boolean {
  const root = document.documentElement;
  return event.target === root && root.clientWidth > 0 && event.clientX >= root.clientWidth;
}

/** Keys that scroll an element towards its start (left), and towards its end (right), when it has focus. */
const SIDE_KEYS_BACK = new Set(['ArrowLeft', 'Home', 'PageUp']);
const SIDE_KEYS_FORWARD = new Set(['ArrowRight', 'End', 'PageDown']);

/** Form controls and editable elements use these keys to move their caret or value, not to scroll. */
function ownsSideKeys(element: Element): boolean {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)) return true;
  const editable = element.closest('[contenteditable]');
  return (element as HTMLElement).isContentEditable === true || (editable !== null && editable.getAttribute('contenteditable') !== 'false');
}

/**
 * True when a key press at `target` scrolls that element itself sideways: a focused element with overflow-x auto or scroll that is
 * wider inside than out, is not a form control or editable, and can still move in the direction of the key (not already at that end).
 * Which keys a browser sends to a focused container (rather than to the page) is not verified for every browser; a key that the
 * browser gives to the page instead of the container still pauses following, which is the safe side.
 */
export function keyScrollsElement(key: string, target: EventTarget | null): boolean {
  const back = SIDE_KEYS_BACK.has(key);
  if (!back && !SIDE_KEYS_FORWARD.has(key)) return false;
  if (target === null || typeof (target as Element).scrollWidth !== 'number' || typeof (target as Element).closest !== 'function') return false;
  const element = target as Element;
  if (element === document.body || element === document.documentElement || ownsSideKeys(element)) return false;
  const overflowX = getComputedStyle(element).overflowX;
  if (overflowX !== 'auto' && overflowX !== 'scroll') return false;
  const max = element.scrollWidth - element.clientWidth;
  if (max <= 1) return false;
  return back ? element.scrollLeft > 0 : element.scrollLeft < max - 1;
}

/**
 * True when the press landed on the scrollbar of a scroll container (not the page): in the gutter between the padding box
 * (clientWidth/clientHeight) and the border-box edge (offsetWidth/offsetHeight), not on the border and not in the content.
 */
function onElementScrollbar(event: MouseEvent): boolean {
  const target = event.target;
  if (!(target instanceof Element) || target === document.documentElement || target === document.body) return false;
  const box = target.getBoundingClientRect();
  const x = event.clientX - box.left;
  const y = event.clientY - box.top;
  const style = getComputedStyle(target);
  const gutterBottom = target.scrollWidth > target.clientWidth ? (target as HTMLElement).offsetHeight - target.clientHeight - target.clientTop - (parseFloat(style.borderBottomWidth) || 0) : 0;
  const gutterRight = target.scrollHeight > target.clientHeight ? (target as HTMLElement).offsetWidth - target.clientWidth - target.clientLeft - (parseFloat(style.borderRightWidth) || 0) : 0;
  const bottomStart = target.clientTop + target.clientHeight;
  const rightStart = target.clientLeft + target.clientWidth;
  return (gutterBottom > 0 && y >= bottomStart && y < bottomStart + gutterBottom) || (gutterRight > 0 && x >= rightStart && x < rightStart + gutterRight);
}

/**
 * Listens (once, passively) for scrolling by the singer. Our own scrolls do not raise these input events. Scrolls that start without
 * any of these inputs are not guessed at (layout changes and focus moves scroll too), so they never pause following.
 */
function watchUserScroll(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  const mark = (): void => noteUserScroll();
  const passive = { passive: true };
  window.addEventListener('wheel', mark, passive);
  window.addEventListener('touchmove', mark, passive);
  window.addEventListener('keydown', (event) => {
    dragging = 'none';
    if (keyScrollsPage(event.key, event.target) || keyScrollsElement(event.key, event.target)) mark();
  });
  window.addEventListener(
    'pointerdown',
    (event) => {
      const wasAutoscroll = dragging === 'autoscroll';
      dragging = wasAutoscroll ? 'none' : onPageScrollbar(event) || onElementScrollbar(event) ? 'scrollbar' : event.button === 1 ? 'autoscroll' : 'none';
      dragSeenAt = Date.now();
      if (dragging !== 'none') mark();
    },
    passive,
  );
  const release = (): void => {
    if (dragging === 'scrollbar') dragging = 'none';
  };
  for (const name of ['pointerup', 'pointercancel', 'mouseup', 'blur']) window.addEventListener(name, release, passive);
  window.addEventListener(
    'scroll',
    () => {
      if (dragging === 'none') return;
      const now = Date.now();
      if (now - dragSeenAt > DRAG_IDLE_MS) dragging = 'none';
      else mark();
      dragSeenAt = now;
    },
    { passive: true, capture: true }, // capture: a scroll container's own scroll events do not bubble
  );
}

/**
 * What the viewport can show of the score: from its top to the top of whatever is fixed to the bottom (the phone's transport
 * bar, or the floating toolbar), so a system is never counted as visible while it is under them.
 */
export function viewportZone(): Zone {
  const height = window.innerHeight;
  let bottom = height;
  for (const selector of ['.transport', '.float-toolbar']) {
    const element = document.querySelector(selector);
    if (element === null) continue;
    if (getComputedStyle(element).position !== 'fixed') continue;
    const box = element.getBoundingClientRect();
    if (box.height > 0) bottom = Math.min(bottom, box.top - 8);
  }
  return { top: 0, bottom: Math.max(bottom, height * 0.4) };
}

/**
 * How far to scroll (px, positive = down) so the system at `box` is in view, or null when it already is, or when moving would
 * not help. A system that fits goes to the top of the zone; one that is taller than the zone also goes to the top, so that its
 * first parts (Soprano first) are read from the beginning.
 */
export function followDelta(box: { top: number; bottom: number }, zone: Zone): number | null {
  if (box.top >= zone.top && box.bottom <= zone.bottom) return null;
  const delta = box.top - (zone.top + FOLLOW_TOP_MARGIN);
  return Math.abs(delta) < FOLLOW_MIN_MOVE ? null : delta;
}

/**
 * What must be in view for `box` (the playing system) to count as followed: the system itself, and the one after it as well when
 * the two fit in the zone together. Seeing the next system before it starts means the scroll to it happens while the current
 * system is still being read, never after the highlight has already moved into a part of the page that is out of view.
 */
export function wantedBox(box: { top: number; bottom: number }, next: { top: number; bottom: number } | null, zone: Zone): { top: number; bottom: number } {
  if (next === null) return box;
  const both = { top: box.top, bottom: Math.max(box.bottom, next.bottom) };
  return both.bottom - both.top <= zone.bottom - zone.top - FOLLOW_TOP_MARGIN ? both : box;
}

// ---------------------------------------------------------------------------------------------------------------------
// Follow sideways. A system wider than its box scrolls inside its own container (the sol-fa `.system`, a wide measure's
// `.measure__scroll`, the staff view's `.staff-view`), not the page, so the window scroll above never reveals the
// sounding notes. The sounding notes (every highlighted note of every part in the playing system) are the unit that follows.

/** Share of the container's width kept clear to the right of the sounding notes, so the notes about to sound are visible. */
export const FOLLOW_LOOKAHEAD = 0.2;
/** Where the sounding notes are put when the container scrolls: this share of its width from the left edge (so one move buys the longest run before the next). */
export const FOLLOW_ANCHOR = 0.1;
/** Sounding notes closer than this to the left edge (or past it) count as having scrolled out on the left (a loop that went back), in px. */
export const FOLLOW_SIDE_MARGIN = 8;

export interface Span {
  readonly left: number;
  readonly right: number;
}

/** A horizontal scroll container as seen on screen: its visible span, current offset and the largest offset it can reach. */
export interface SideContainer extends Span {
  readonly scrollLeft: number;
  readonly maxScroll: number;
}

/**
 * How far (px, positive = towards the end) one container must scroll so the sounding notes `active` are visible with room
 * to spare on their right, or null when they already are, or when the container cannot move that way. Going back (a repeat, a
 * loop) gives a negative delta. Never scrolls when everything fits (maxScroll is 0).
 */
export function followDeltaX(active: Span, view: SideContainer, urgent = false): number | null {
  const width = view.right - view.left;
  if (width <= 0 || view.maxScroll <= 0) return null;
  // `urgent` (an earlier follow scroll is still settling): move only for notes that are actually cut off, with no lookahead.
  const tooFarRight = urgent ? active.right > view.right + 1 : active.right + width * FOLLOW_LOOKAHEAD > view.right;
  const tooFarLeft = urgent ? active.left < view.left : active.left < view.left + FOLLOW_SIDE_MARGIN;
  if (!tooFarRight && !tooFarLeft) return null;
  // Notes too wide to leave the lookahead (a held note across most of the box) start at the left edge instead: their start stays in view.
  const anchor = active.right - active.left > width * (1 - FOLLOW_LOOKAHEAD - FOLLOW_ANCHOR) ? FOLLOW_SIDE_MARGIN : width * FOLLOW_ANCHOR;
  const wanted = view.scrollLeft + (active.left - (view.left + anchor));
  const delta = Math.min(Math.max(wanted, 0), view.maxScroll) - view.scrollLeft;
  return Math.abs(delta) < FOLLOW_MIN_MOVE ? null : delta;
}

/**
 * The sideways deltas for nested containers, innermost first (a wide measure inside a scrolling system). Scrolling an inner
 * container moves the notes on screen, so the outer one is judged with the notes where they will then be.
 */
export function planSideways(active: Span, containers: readonly SideContainer[], urgent: readonly boolean[] = []): (number | null)[] {
  let left = active.left;
  let right = active.right;
  return containers.map((container, i) => {
    const delta = followDeltaX({ left, right }, container, urgent[i] === true);
    if (delta !== null) {
      left -= delta;
      right -= delta;
    }
    return delta;
  });
}

const ACTIVE_NOTES = '.beat--active, .staff-note--active';

/** The span of every highlighted note under `root` (sol-fa cells and staff notes alike), or null when none is highlighted. */
function activeSpan(root: Element): Span | null {
  if (typeof root.querySelectorAll !== 'function') return null;
  let left = Infinity;
  let right = -Infinity;
  for (const note of root.querySelectorAll(ACTIVE_NOTES)) {
    const box = note.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) continue;
    left = Math.min(left, box.left);
    right = Math.max(right, box.right);
  }
  return left === Infinity ? null : { left, right };
}

/** The elements that scroll sideways around `from`, innermost first: overflow-x auto or scroll, and really wider inside than out. */
function sideContainers(from: Element): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (let node = from.parentElement; node !== null && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const overflowX = getComputedStyle(node).overflowX;
    if ((overflowX === 'auto' || overflowX === 'scroll') && node.scrollWidth > node.clientWidth + 1) found.push(node);
  }
  return found;
}

/** Cuts each container's visible span to its outer container's, so a wide measure inside a scrolling system shows only what the system shows. */
function clipToOuter(spans: SideContainer[]): SideContainer[] {
  const clipped = [...spans];
  for (let i = clipped.length - 2; i >= 0; i--) {
    const inner = clipped[i];
    const outer = clipped[i + 1];
    if (inner !== undefined && outer !== undefined) clipped[i] = { ...inner, left: Math.max(inner.left, outer.left), right: Math.min(inner.right, outer.right) };
  }
  return clipped;
}

/** A container as it is now, its visible span cut to the window (a container wider than the screen shows only part of itself). */
function describeContainer(node: HTMLElement): SideContainer {
  const box = node.getBoundingClientRect();
  return {
    left: Math.max(box.left + node.clientLeft, 0),
    right: Math.min(box.left + node.clientLeft + node.clientWidth, window.innerWidth || Infinity),
    scrollLeft: node.scrollLeft,
    maxScroll: node.scrollWidth - node.clientWidth,
  };
}

/** True when the sounding notes are already (partly) out of the container's view: the move is a catch-up and should not wait for a smooth scroll. */
export function isCatchUp(active: Span, view: Span): boolean {
  return active.left < view.left || active.right > view.right + 1;
}

export interface FollowOptions {
  /** Follow sideways only (the sol-fa view under the staff view, which does the vertical follow). */
  readonly sidewaysOnly?: boolean;
}

/**
 * Brings the playing system `element` (and, when they fit together, the `next` one) into the safe zone, and the sounding notes
 * in it into view inside their sideways scroll containers, when they are not. The two axes are one movement when they are due at
 * the same time (one frame, one settle lock each), and otherwise independent: a sideways move never delays a vertical one. A
 * container (or the page) that has just moved is left alone for FOLLOW_SETTLE_MS, except that notes cut off at its edge are
 * caught up at once. Does nothing while the singer is scrolling by hand, on either axis.
 */
export function followSystem(element: Element, next: Element | null = null, now: number = Date.now(), options: FollowOptions = {}): void {
  watchUserScroll();
  if (typeof element.getBoundingClientRect !== 'function' || typeof window.scrollBy !== 'function') return;
  const sidewaysOnly = options.sidewaysOnly === true;
  const zone = viewportZone();
  const own = element.getBoundingClientRect();
  const box = wantedBox(own, next === null ? null : next.getBoundingClientRect(), zone);
  const inView = box.top >= zone.top && box.bottom <= zone.bottom;
  if (!sidewaysOnly && followScrollPaused(own.top >= zone.top && own.bottom <= zone.bottom)) return;
  if (userScrolledRecently(now)) return;
  const delta = sidewaysOnly || inView || now < settledAt ? null : followDelta(box, zone);
  const active = activeSpan(element);
  const containers = active === null ? [] : sideContainers(element.querySelector(ACTIVE_NOTES) ?? element);
  const views = clipToOuter(containers.map(describeContainer));
  const plan = active === null ? [] : planSideways(active, views, containers.map((node) => now < (sideSettledAt.get(node) ?? 0)));
  if (delta === null && plan.every((d) => d === null)) return;
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lockUntil = now + (reduced ? 0 : FOLLOW_SETTLE_MS);
  if (delta !== null) {
    settledAt = lockUntil;
    window.scrollBy({ top: delta, left: 0, behavior: reduced ? 'auto' : 'smooth' });
  }
  let shift = 0;
  containers.forEach((node, i) => {
    const d = plan[i];
    const view = views[i];
    if (d === null || d === undefined || view === undefined || active === null) return;
    const catchUp = isCatchUp({ left: active.left - shift, right: active.right - shift }, view);
    shift += d;
    sideSettledAt.set(node, lockUntil);
    node.scrollTo({ left: node.scrollLeft + d, behavior: reduced || catchUp ? 'auto' : 'smooth' });
  });
}
