// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { validateXml } from '../validateXml.ts';

describe('validateXml', () => {
  it('(a) returns a score-partwise document unchanged', () => {
    const xml = '<?xml version="1.0"?>\n<score-partwise version="4.0"><part-list/></score-partwise>';
    expect(validateXml(xml)).toBe(xml);
  });

  it('(b) another root element -> XML_NOT_MUSICXML', () => {
    expect(caught(() => validateXml('<html><body/></html>'))).toMatchObject({ code: 'XML_NOT_MUSICXML' });
  });

  it('(c) malformed XML -> XML_MALFORMED', () => {
    expect(caught(() => validateXml('<score-partwise><part></score-partwise>'))).toMatchObject({ code: 'XML_MALFORMED' });
    expect(caught(() => validateXml('not xml at all'))).toMatchObject({ code: 'XML_MALFORMED' });
  });

  it('(d) score-timewise -> XML_TIMEWISE_UNSUPPORTED', () => {
    expect(caught(() => validateXml('<score-timewise><part-list/></score-timewise>'))).toMatchObject({ code: 'XML_TIMEWISE_UNSUPPORTED' });
  });

  it('(e) empty or whitespace-only input -> XML_MALFORMED', () => {
    expect(caught(() => validateXml(''))).toMatchObject({ code: 'XML_MALFORMED' });
    expect(caught(() => validateXml('  \n\t '))).toMatchObject({ code: 'XML_MALFORMED' });
  });

  it('(f) accepts a BOM-prefixed document that is otherwise valid', () => {
    const xml = '\uFEFF<score-partwise><part-list/></score-partwise>';
    expect(validateXml(xml)).toBe(xml);
  });

  it('(g) accepts a DOCTYPE before the root', () => {
    const xml = '<?xml version="1.0"?><!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd"><score-partwise><part-list/></score-partwise>';
    expect(validateXml(xml)).toBe(xml);
  });

  it('(h) accepts a leading comment before the root', () => {
    const xml = '<?xml version="1.0"?><!-- exported by test --><score-partwise><part-list/></score-partwise>';
    expect(validateXml(xml)).toBe(xml);
  });
});
