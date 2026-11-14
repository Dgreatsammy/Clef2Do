// Small DOM helpers shared by the import stages. They walk the tree by localName
// instead of using getElementsByTagNameNS('*', ...), so they behave the same in
// browsers and in the happy-dom test environment.

/** First descendant element (depth-first, document order) with the given localName. */
export function findDescendant(node: Node, localName: string): Element | null {
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    if (el.localName === localName) return el;
    const found = findDescendant(el, localName);
    if (found !== null) return found;
  }
  return null;
}

/** True when a DOMParser result is (or contains) a parser-error report. */
export function hasParserError(doc: Document): boolean {
  const root = doc.documentElement as Element | null;
  if (root === null || root.localName === 'parsererror') return true;
  return findDescendant(root, 'parsererror') !== null;
}
