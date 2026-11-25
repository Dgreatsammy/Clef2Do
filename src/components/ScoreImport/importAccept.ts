// Phone pickers (Android DocumentsUI, iOS Files) often filter by MIME type, and neither system knows
// .mxl or .musicxml, so such files arrive as application/octet-stream or application/zip and a list of
// only extensions and MusicXML MIME types can grey them out (D-075). The generic types below keep them
// selectable; readFile.ts still decides by file extension after selection.
// PDFs are listed so that pickers which enforce `accept` still let a user choose one and see the
// conversion guidance (D-041). Their content is never read.
export const ACCEPT = [
  '.mxl',
  '.musicxml',
  '.xml',
  'application/vnd.recordare.musicxml+xml',
  'application/vnd.recordare.musicxml',
  'application/xml',
  'text/xml',
  'application/octet-stream',
  'application/zip',
  'application/x-zip-compressed',
  '.pdf',
  'application/pdf',
].join(',')
