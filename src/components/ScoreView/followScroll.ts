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
    if (keyScrollsPage(event.key, event.target)) mark();
  });
  window.addEventListener(
    'pointerdown',
    (event) => {
      const wasAutoscroll = dragging === 'autoscroll';
      dragging = wasAutoscroll ? 'none' : onPageScrollbar(event) ? 'scrollbar' : event.button === 1 ? 'autoscroll' : 'none';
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
    passive,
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

/**
 * Brings the system `element` (and, when they fit together, the `next` one) into the safe zone if it is not in it. Does nothing while
 * the singer is scrolling by hand, or while an earlier follow scroll settles.
 */
export function followSystem(element: Element, next: Element | null = null, now: number = Date.now()): void {
  watchUserScroll();
  if (typeof element.getBoundingClientRect !== 'function' || typeof window.scrollBy !== 'function') return;
  const zone = viewportZone();
  const own = element.getBoundingClientRect();
  const box = wantedBox(own, next === null ? null : next.getBoundingClientRect(), zone);
  const inView = box.top >= zone.top && box.bottom <= zone.bottom;
  if (followScrollPaused(own.top >= zone.top && own.bottom <= zone.bottom)) return;
  if (inView || userScrolledRecently(now) || now < settledAt) return;
  const delta = followDelta(box, zone);
  if (delta === null) return;
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  settledAt = now + (reduced ? 0 : FOLLOW_SETTLE_MS);
  window.scrollBy({ top: delta, left: 0, behavior: reduced ? 'auto' : 'smooth' });
}
