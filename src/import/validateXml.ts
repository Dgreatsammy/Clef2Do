// Stage 3: MusicXML document validation (task 3.3; Req 4). No network or external resources.
import { ImportError } from './errors.ts';

export function validateXml(xml: string): string {
  if (xml.trim() === '') {
    throw new ImportError('XML_MALFORMED', 'The document is empty.');
  }
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const root = doc.documentElement as Element | null;
  if (
    root === null ||
    root.localName === 'parsererror' ||
    doc.getElementsByTagNameNS('*', 'parsererror').length > 0
  ) {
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
  return xml;
}
