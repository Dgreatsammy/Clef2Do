// Text of the Home page (D-106), kept apart from the component so tests can check it.

export const HOME_PURPOSE =
  'Clef2Do turns a MusicXML score into tonic sol-fa and plays it back, so you can learn your choir part, one part at a time.'

/** What the importer reads today (src/import/readFile.ts). Nothing here claims PDF or photo reading. */
export const HOME_FORMATS: readonly string[] = ['MusicXML (.musicxml, .xml)', 'MXL, compressed MusicXML (.mxl)']
export const HOME_PLANNED = 'PDF and photo reading is planned.'
