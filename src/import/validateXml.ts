// Stage 3: MusicXML document validation (task 3.3; Req 4). No network or external resources.
import { ImportError } from './errors.ts';
import { hasParserError } from './xmlDom.ts';

/**
 * Most elements a document may hold. A document is read into the browser's DOM, which costs several hundred
 * bytes per element, so a very dense file can use gigabytes of memory long before the 50 MB size limit. The
 * largest orchestral scores of the test corpus have well under a million elements.
 */
export const MAX_ELEMENTS = 2_500_000;

/** Counts the `<` characters of a document, which is its elements, closing tags, comments and declarations (an upper bound of its elements). */
function countMarkup(xml: string): number {
  let n = 0;
  for (let at = xml.indexOf('<'); at >= 0; at = xml.indexOf('<', at + 1)) n += 1;
  return n;
}

/**
 * Parses and validates a MusicXML document once and returns its DOM, so that the later stages read the same document
 * instead of parsing the text again (a large score is parsed once, not two or three times).
 */
export function validateXmlDocument(xml: string): Document {
  if (xml.trim() === '') {
    throw new ImportError('XML_MALFORMED', 'The document is empty.');
  }
  // Before the DOM is built: a closing tag, a comment or a declaration counts too, so this is at most twice the elements.
  if (xml.length > 4_000_000 && countMarkup(xml) > 2 * MAX_ELEMENTS) {
    throw new ImportError(
      'FILE_TOO_LARGE',
      'This score is too dense to open on a device: it holds more than 5 million tags (about 2.5 million elements). Export fewer parts or a shorter section, then import it again.',
    );
  }
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const root = doc.documentElement as Element | null;
  if (root === null || hasParserError(doc)) {
    throw new ImportError('XML_MALFORMED', 'The file is not well-formed XML. It may be damaged or incomplete.');
  }
  if (root.localName === 'score-timewise') {
    throw new ImportError(
      'XML_TIMEWISE_UNSUPPORTED',
      'This MusicXML file uses the timewise layout (score-timewise), which is not supported. Please export a partwise file.',
    );
  }
  if (root.localName !== 'score-partwise') {
    throw new ImportError('XML_NOT_MUSICXML', 'This file is XML but not a MusicXML score (no score-partwise root element).');
  }
  return doc;
}

export function validateXml(xml: string): string {
  validateXmlDocument(xml);
  return xml;
}
