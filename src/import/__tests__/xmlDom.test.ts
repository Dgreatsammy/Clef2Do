// @vitest-environment happy-dom
// Direct tests for the tree-walking helpers. Documents are built by hand so the cases that
// real browsers produce (a parsererror nested below a real root) are covered even though
// happy-dom's DOMParser reports errors differently.
import { describe, expect, it } from 'vitest';
import { findDescendant, hasParserError } from '../xmlDom.ts';

function xml(source: string): Document {
  return new DOMParser().parseFromString(source, 'text/xml');
}

describe('hasParserError', () => {
  it('is false for a well-formed document', () => {
    expect(hasParserError(xml('<score-partwise><part-list/></score-partwise>'))).toBe(false);
  });

  it('is true when the root itself is parsererror', () => {
    expect(hasParserError(xml('<parsererror>bad</parsererror>'))).toBe(true);
  });

  it('is true when parsererror is nested below a real root (Chromium/WebKit shape)', () => {
    expect(hasParserError(xml('<a><b><c/><parsererror>bad</parsererror></b></a>'))).toBe(true);
  });

  it('is true for a namespaced parsererror (Firefox and Chromium use the Mozilla/XHTML namespace)', () => {
    const doc = xml(
      '<score-partwise><parsererror xmlns="http://www.mozilla.org/newlayout/xml/parsererror.xml">bad</parsererror></score-partwise>',
    );
    expect(hasParserError(doc)).toBe(true);
  });

  it('is true for a document with no root element', () => {
    // happy-dom's createDocument(null, null) still adds an <html> root, so remove it explicitly.
    const doc = xml('<a/>');
    doc.removeChild(doc.documentElement);
    expect(doc.documentElement).toBeNull();
    expect(hasParserError(doc)).toBe(true);
  });
});

describe('findDescendant', () => {
  const CONTAINER_NS = 'urn:oasis:names:tc:opendocument:xmlns:container';

  it('matches by localName regardless of namespace', () => {
    const doc = xml(
      `<container xmlns="${CONTAINER_NS}"><rootfiles><rootfile full-path="a.xml"/></rootfiles></container>`,
    );
    expect(findDescendant(doc.documentElement, 'rootfile')?.getAttribute('full-path')).toBe('a.xml');
  });

  it('returns the first match in document order among several', () => {
    const doc = xml(
      `<container xmlns="${CONTAINER_NS}"><rootfiles><rootfile full-path="first.xml"/><rootfile full-path="second.xml"/></rootfiles></container>`,
    );
    expect(findDescendant(doc.documentElement, 'rootfile')?.getAttribute('full-path')).toBe('first.xml');
  });

  it('prefers a deeper match in an earlier subtree over a shallower later one (pre-order)', () => {
    const doc = xml(
      '<container><x><y><rootfile full-path="deep-early.xml"/></y></x><rootfile full-path="shallow-late.xml"/></container>',
    );
    expect(findDescendant(doc.documentElement, 'rootfile')?.getAttribute('full-path')).toBe('deep-early.xml');
  });

  it('does not match the starting node itself', () => {
    const doc = xml('<rootfile full-path="self.xml"/>');
    expect(findDescendant(doc.documentElement, 'rootfile')).toBeNull();
  });

  it('returns null when nothing matches', () => {
    expect(findDescendant(xml('<container><rootfiles/></container>').documentElement, 'rootfile')).toBeNull();
  });
});
