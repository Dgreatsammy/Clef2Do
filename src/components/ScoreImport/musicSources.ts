// Text for the "Find music to practise" guide (D-056, amended by D-091). Nothing here is fetched by the app.
// Library scores live in src/library.

/** The file extensions the importer accepts (src/import/readFile.ts). A test keeps this in step with it. */
export const SUPPORTED_EXTENSIONS = ['.mxl', '.musicxml', '.xml'] as const;

/** The exact import button label, shared with the guide so the guide always names the real control. */
export const IMPORT_LABEL = 'Browse files';

export const IMPORT_STEPS: readonly string[] = [
  'Get a MusicXML or MXL file: pick one from the Music Practice Library below, or download or export one.',
  `Select “${IMPORT_LABEL}” in Import a score and choose the file. You can also drop it on that box.`,
  'Begin practising.',
];

export interface OtherPlace {
  id: string;
  name: string;
  url: string;
  note: string;
}

/**
 * Websites where people often find MusicXML. Clef2Do has not checked them or what they offer (D-091), and says so.
 * Names only: no long web addresses are shown to the reader.
 */
export const OTHER_PLACES: readonly OtherPlace[] = [
  {
    id: 'musescore',
    name: 'MuseScore.com',
    url: 'https://musescore.com/',
    note: 'A large score-sharing site. Some scores let you download MusicXML.',
  },
  {
    id: 'cpdl',
    name: 'CPDL',
    url: 'https://www.cpdl.org/',
    note: 'The Choral Public Domain Library. Many choral pieces; look for the MusicXML or MXL download.',
  },
  {
    id: 'imslp',
    name: 'IMSLP',
    url: 'https://imslp.org/',
    note: 'The Petrucci Music Library. Mostly PDFs; a few scores have MusicXML.',
  },
];

export const OTHER_PLACES_NOTE =
  'External websites that Clef2Do has not checked. Licences vary, so check each score. A PDF will not work here; choose a MusicXML or MXL download.';
