// Data for the "Find music to practise" guide (D-056). Every entry says what Clef2Do actually checked.
// Nothing here is fetched by the app: these are links the user opens in a browser. Library scores live in src/library.

/** The file extensions the importer accepts (src/import/readFile.ts). A test keeps this in step with it. */
export const SUPPORTED_EXTENSIONS = ['.mxl', '.musicxml', '.xml'] as const;

/** The exact import control label, shared with ImportPanel so the guide always names the real control. */
export const IMPORT_LABEL = 'Choose a MusicXML file';

export interface ScoreSource {
  id: string;
  name: string;
  url: string;
  linkText: string;
  what: string;
  download: string;
  licence: string;
  /** True only when Clef2Do opened real files from this source and imported them. */
  verified: boolean;
  /** Starts with "Checked by Clef2Do:" if and only if verified. */
  status: string;
}

export const OPENSCORE_HOME_URL = 'https://fourscoreandmore.org/openscore/';
export const MUSICXML_EXAMPLES_URL = 'https://www.musicxml.com/music-in-musicxml/example-set/';
export const MUSESCORE_URL = 'https://musescore.org/';

export const SCORE_SOURCES: readonly ScoreSource[] = [
  {
    id: 'openscore-home',
    name: 'OpenScore',
    url: OPENSCORE_HOME_URL,
    linkText: 'OpenScore home page (fourscoreandmore.org)',
    what: 'The project that publishes the OpenScore scores, which are released under the CC0 licence. Scores are available one at a time.',
    download: 'We have not checked which download formats this page offers.',
    licence: 'OpenScore scores are CC0 (checked for the Lieder collection).',
    verified: false,
    status: 'Not checked yet: we could not open this page when this guide was written.',
  },
  {
    id: 'musicxml-examples',
    name: 'Official MusicXML examples',
    url: MUSICXML_EXAMPLES_URL,
    linkText: 'Official MusicXML example files on musicxml.com',
    what: 'Small example files made to test and to learn about MusicXML. They are not songs to sing.',
    download: 'We have not checked which file formats or licence this page uses.',
    licence: 'Not checked.',
    verified: false,
    status: 'Not checked yet: we could not open this page when this guide was written.',
  },
  {
    id: 'musescore',
    name: 'MuseScore',
    url: MUSESCORE_URL,
    linkText: 'MuseScore website (musescore.org)',
    what: 'Free notation software. You can write a score, or open one you already have, then export it.',
    download:
      'Use its export option and choose MusicXML (.musicxml) or compressed MusicXML (.mxl). Files exported by MuseScore versions 2, 3 and 4 have opened in Clef2Do.',
    licence: 'Your own scores are yours. Check the licence of any score made by someone else.',
    verified: false,
    status: 'Not checked yet: we could not open this site when this guide was written. The export advice comes from files made by MuseScore that Clef2Do opened.',
  },
];

export const IMPORT_STEPS: readonly string[] = [
  'Open one of the recommended score collections.',
  'Select a score.',
  'Download its MusicXML, XML or MXL file.',
  'Return to Clef2Do.',
  `Select “${IMPORT_LABEL}” in Import a score.`,
  'Choose the downloaded file.',
  'Begin practising.',
];
