// Data for the "Find music to practise" guide (D-056). Every entry says what Solfa Studio actually checked.
// Nothing here is bundled or fetched by the app: these are links the user opens in a browser.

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
  /** True only when Solfa Studio opened real files from this source and imported them. */
  verified: boolean;
  /** Starts with "Checked by Solfa Studio:" if and only if verified. */
  status: string;
}

export const OPENSCORE_HOME_URL = 'https://fourscoreandmore.org/openscore/';
export const MUSICXML_EXAMPLES_URL = 'https://www.musicxml.com/music-in-musicxml/example-set/';
export const MUSESCORE_URL = 'https://musescore.org/';
export const LIEDER_REPO_URL = 'https://github.com/OpenScore/Lieder';

export const SCORE_SOURCES: readonly ScoreSource[] = [
  {
    id: 'openscore-lieder',
    name: 'OpenScore Lieder (on GitHub)',
    url: LIEDER_REPO_URL,
    linkText: 'OpenScore Lieder collection on GitHub',
    what: 'About 1,400 songs for one voice with piano, mostly 19th century art songs. Each song has its own folder.',
    download: 'In each song folder, download the file ending in .mxl. That is the MusicXML version.',
    licence: 'CC0: free to use, copy and share, with no conditions.',
    verified: true,
    status:
      'Checked by Solfa Studio: MusicXML (.mxl) downloads, CC0. About 4 in 10 of these files open in Solfa Studio today (627 of 1,462 tested). Songs with a busy piano part may be refused.',
  },
  {
    id: 'openscore-home',
    name: 'OpenScore',
    url: OPENSCORE_HOME_URL,
    linkText: 'OpenScore home page (fourscoreandmore.org)',
    what: 'The project that publishes the OpenScore scores, which are released under the CC0 licence. Scores are available one at a time.',
    download: 'We have not checked which download formats this page offers. Use the GitHub collection above for MusicXML.',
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
      'Use its export option and choose MusicXML (.musicxml) or compressed MusicXML (.mxl). Files exported by MuseScore versions 2, 3 and 4 have opened in Solfa Studio.',
    licence: 'Your own scores are yours. Check the licence of any score made by someone else.',
    verified: false,
    status: 'Not checked yet: we could not open this site when this guide was written. The export advice comes from files made by MuseScore that Solfa Studio opened.',
  },
];

export const LIEDER_COMMIT = '38c5db510224d9facdc4b08d741fc788cfb58ea8';

export interface StarterScore {
  id: string;
  title: string;
  composer: string;
  collection: string;
  time: string;
  measures: number;
  /** Path inside the OpenScore/Lieder repository. */
  path: string;
}

/** CC0, each downloaded from the pinned commit, byte-identical to the tested copy, and imported successfully. */
export const STARTER_SCORES: readonly StarterScore[] = [
  {
    id: 'an-laura',
    title: 'An Laura',
    composer: 'Corona Elisabeth Wilhelmine Schröter',
    collection: '25 Lieder',
    time: '3/4',
    measures: 4,
    path: 'scores/Schröter,_Corona/25_Lieder/03_An_Laura/lc6019054.mxl',
  },
  {
    id: 'der-winter',
    title: 'Der Winter',
    composer: 'Corona Elisabeth Wilhelmine Schröter',
    collection: '25 Lieder',
    time: '2/4',
    measures: 9,
    path: 'scores/Schröter,_Corona/25_Lieder/21_Der_Winter/lc6053913.mxl',
  },
  {
    id: 'an-eine-blume',
    title: 'An eine Blume',
    composer: 'Corona Elisabeth Wilhelmine Schröter',
    collection: '25 Lieder',
    time: '6/8',
    measures: 8,
    path: 'scores/Schröter,_Corona/25_Lieder/22_An_eine_Blume/lc6053984.mxl',
  },
  {
    id: 'mollys-abschied',
    title: 'Mollys Abschied',
    composer: 'Ludwig van Beethoven',
    collection: '8 Lieder, Op.52',
    time: '4/4',
    measures: 11,
    path: 'scores/Beethoven,_Ludwig_van/8_Lieder,_Op.52/5_Mollys_Abschied/lc6491411.mxl',
  },
  {
    id: 'freundin-geburtstag',
    title: 'An einer Freundin Geburtstag',
    composer: 'Corona Elisabeth Wilhelmine Schröter',
    collection: '25 Lieder',
    time: '2/2',
    measures: 9,
    path: 'scores/Schröter,_Corona/25_Lieder/19_An_einer_Freundin_Geburtstag/lc6051638.mxl',
  },
];

function encodedPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function starterDownloadUrl(score: StarterScore): string {
  return `https://raw.githubusercontent.com/OpenScore/Lieder/${LIEDER_COMMIT}/${encodedPath(score.path)}`;
}

export function starterViewUrl(score: StarterScore): string {
  return `https://github.com/OpenScore/Lieder/blob/${LIEDER_COMMIT}/${encodedPath(score.path)}`;
}

export function starterFileName(score: StarterScore): string {
  return score.path.slice(score.path.lastIndexOf('/') + 1);
}

export const IMPORT_STEPS: readonly string[] = [
  'Open one of the recommended score collections.',
  'Select a score.',
  'Download its MusicXML, XML or MXL file.',
  'Return to Solfa Studio.',
  `Select “${IMPORT_LABEL}” in Import a score.`,
  'Choose the downloaded file.',
  'Begin practising.',
];
