// Opens the browser print dialog for the score (D-015, D-037 item 3).
// For a single part, the other parts' rows are marked hidden only while printing; the marks are
// removed on 'afterprint' and again after window.print() returns, so the screen is never changed
// once the dialog closes (transpose-print Req 3.4). The print stylesheet reads the marks.

const PART_ATTRIBUTE = 'data-part-id';
const HIDE_ATTRIBUTE = 'data-print-hide';
/** Fallback for browsers where print() returns before the dialog closes and 'afterprint' is late. */
const CLEAR_FALLBACK_MS = 1000;

function markRows(root: ParentNode, partId: string | null): void {
  if (partId === null) return;
  for (const row of root.querySelectorAll<HTMLElement>(`[${PART_ATTRIBUTE}]`)) {
    if (row.getAttribute(PART_ATTRIBUTE) !== partId) row.setAttribute(HIDE_ATTRIBUTE, 'true');
  }
}

function clearRows(root: ParentNode): void {
  for (const row of root.querySelectorAll<HTMLElement>(`[${HIDE_ATTRIBUTE}]`)) {
    row.removeAttribute(HIDE_ATTRIBUTE);
  }
}

/** Prints the whole score (`partId` null) or one part. `root` defaults to the document. */
export function printScore(partId: string | null, root: ParentNode = document): void {
  markRows(root, partId);
  const clear = (): void => {
    window.removeEventListener('afterprint', clear);
    clearRows(root);
  };
  window.addEventListener('afterprint', clear);
  try {
    window.print();
  } finally {
    // Blocking browsers have already fired 'afterprint'; others get a short grace period.
    if (partId === null) clear();
    else window.setTimeout(clear, CLEAR_FALLBACK_MS);
  }
}
