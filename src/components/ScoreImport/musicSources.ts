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
