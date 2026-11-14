// Test-only MusicXML string builders. Not imported by production code.

export function noteXml(extra = '', step = 'C', duration = 4, type = 'quarter'): string {
  return `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration><type>${type}</type>${extra}</note>`;
}

export function restXml(extra = '', duration = 4, type = 'quarter'): string {
  return `<note><rest/><duration>${duration}</duration><type>${type}</type>${extra}</note>`;
}

export const ATTRS = '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';

export function measureXml(number: string | null, body: string, extraAttrs = ''): string {
  const n = number === null ? '' : ` number="${number}"`;
  return `<measure${n}${extraAttrs}>${body}</measure>`;
}

export function partXml(id: string, measures: string): string {
  return `<part id="${id}">${measures}</part>`;
}

export function scorePartXml(id: string, name = '', abbr = ''): string {
  return `<score-part id="${id}">${name === '' ? '' : `<part-name>${name}</part-name>`}${abbr === '' ? '' : `<part-abbreviation>${abbr}</part-abbreviation>`}</score-part>`;
}

export function scoreXml(options: { head?: string; list: string; parts: string }): string {
  return `<?xml version="1.0"?><score-partwise version="4.0">${options.head ?? ''}<part-list>${options.list}</part-list>${options.parts}</score-partwise>`;
}

/** One part "P1" (name "Soprano") whose measures are given as pre-built XML. */
export function singlePart(measures: string, head = ''): string {
  return scoreXml({ head, list: scorePartXml('P1', 'Soprano', 'S.'), parts: partXml('P1', measures) });
}

/** One measure of 4 quarter notes with the standard attributes. */
export function simpleMeasure(number: string | null = '1', withAttrs = true): string {
  return measureXml(number, (withAttrs ? ATTRS : '') + noteXml() + noteXml() + noteXml() + noteXml());
}
