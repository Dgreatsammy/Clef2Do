// Opens the browser print dialog for the score (D-015, D-037 item 3).
//
// Design: for a single part, the rows of the other parts get `data-print-hide`. The attribute has
// NO effect on screen: only a rule inside `@media print` (printStyles.css) reads it. Marks are
// therefore never timed. They are replaced at the start of every print (so "All parts" clears any
// earlier marks), removed on 'afterprint', and, as a safety net for browsers that skip
// 'afterprint', removed on the next pointerdown or keydown after print() returned (which also runs
// before a browser-menu or Ctrl+P print). A mark can only matter while a print preview is open, so
// there is no timing race to lose.

const PART_ATTRIBUTE = 'data-part-id';
const HIDE_ATTRIBUTE = 'data-print-hide';

/** The few element operations needed; satisfied by DOM elements. */
export interface MarkableRow {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export interface PrintRoot {
  querySelectorAll(selector: string): Iterable<MarkableRow>;
}

/** Browser services used by printScore; injectable so tests need no DOM. */
export interface PrintEnvironment {
  root: PrintRoot;
  print(): void;
  addListener(type: string, listener: () => void): void;
  removeListener(type: string, listener: () => void): void;
}

const SAFETY_EVENTS = ['pointerdown', 'keydown'];

function browserEnvironment(): PrintEnvironment {
  return {
    root: document,
    // beforeprint is dispatched first so the sol-fa view regroups to four per line before the browser lays out the
    // page, even where window.print() does not fire it (or is stubbed). Browsers that do fire it simply repeat it,
    // which is harmless. The listener in ScoreView is the real mechanism; this call only covers the app's own button.
    print: () => {
      window.dispatchEvent(new Event('beforeprint'))
      window.print()
    },
    addListener: (type, listener) => window.addEventListener(type, listener),
    removeListener: (type, listener) => window.removeEventListener(type, listener),
  };
}

let clearActive: (() => void) | null = null;

function markRows(root: PrintRoot, partId: string): void {
  for (const row of root.querySelectorAll(`[${PART_ATTRIBUTE}]`)) {
    if (row.getAttribute(PART_ATTRIBUTE) !== partId) row.setAttribute(HIDE_ATTRIBUTE, 'true');
  }
}

function clearRows(root: PrintRoot): void {
  for (const row of root.querySelectorAll(`[${HIDE_ATTRIBUTE}]`)) row.removeAttribute(HIDE_ATTRIBUTE);
}

/** Removes any print marks left by the last printScore call. Safe to call at any time. */
export function clearPrintMarks(): void {
  clearActive?.();
}

/** Prints the whole score (`partId` null) or one part. */
export function printScore(partId: string | null, env: PrintEnvironment = browserEnvironment()): void {
  clearPrintMarks();
  if (partId === null) {
    env.print();
    return;
  }

  let cleared = false;
  const clear = (): void => {
    if (cleared) return;
    cleared = true;
    env.removeListener('afterprint', clear);
    for (const type of SAFETY_EVENTS) env.removeListener(type, clear);
    clearRows(env.root);
    if (clearActive === clear) clearActive = null;
  };
  clearActive = clear;
  markRows(env.root, partId);
  env.addListener('afterprint', clear);
  try {
    env.print();
  } finally {
    // Registered after print() returns so the click that started printing cannot clear the marks.
    if (!cleared) for (const type of SAFETY_EVENTS) env.addListener(type, clear);
  }
}
