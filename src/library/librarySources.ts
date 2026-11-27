// The hand-curated list behind public/library/catalogue.json (D-088, D-091). Everything else in the catalogue
// (composer, lyricist, arranger, rights, key, parts, size, hash) is read from the file itself by the generator,
// so it cannot drift. Each file is copied byte for byte from a public GitHub repository at a pinned commit.
// A file is listed only when its own rights text and the repository's statement agree and allow redistribution.
// docs/music-library-sources.md records the evidence and the sources that were looked at and left out.

export interface LibraryOrigin {
  name: string;
  repoUrl: string;
  /** Full commit SHA the files were copied from. */
  commit: string;
}

export const LIBRARY_ORIGINS = {
  music21: {
    name: 'music21 corpus',
    repoUrl: 'https://github.com/cuthbertLab/music21',
    commit: '40e95ae567fe8b8e35317447dc74d5cdbb2fb83d',
  },
  worship: {
    name: 'Worship Music by C. Michael Pilato',
    repoUrl: 'https://github.com/cmpilato/worship-music',
    commit: 'b09635b8887afab8a01936d22ddb1e9341f7b654',
  },
  opentiles: {
    name: 'OpenTiles catalogue',
    repoUrl: 'https://github.com/KunalGehlot/OpenTiles',
    commit: '29c35d29d8edd6bcc0406af753fe93acfd341f79',
  },
} as const satisfies Record<string, LibraryOrigin>;

export type LibraryOriginId = keyof typeof LIBRARY_ORIGINS;

export const CC0 = { licence: 'CC0 1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' } as const;
export const CC_BY_3 = { licence: 'CC BY 3.0', licenceUrl: 'https://creativecommons.org/licenses/by/3.0/' } as const;
export const PUBLIC_DOMAIN = { licence: 'Public domain', licenceUrl: 'https://creativecommons.org/publicdomain/mark/1.0/' } as const;

export interface LibrarySourceItem {
  /** Lower case ASCII words joined by hyphens. */
  id: string;
  title: string;
  altTitles: string[];
  /** Hymn tune name, for hymn tunes. Null when unknown. */
  tune: string | null;
  category: string[];
  origin: LibraryOriginId;
  /** Path inside the repository at the origin's commit. */
  path: string;
  licence: string;
  licenceUrl: string;
  /** The rights text inside the file, with white space collapsed. The generator refuses a file that differs. */
  fileRights: string;
}

export const LIBRARY_SOURCES: readonly LibrarySourceItem[] = [
  {
    id: 'lift-every-voice-and-sing',
    title: 'Lift Every Voice and Sing',
    altTitles: ['Black national anthem'],
    tune: null,
    category: ['Hymn', 'Anthem'],
    origin: 'music21',
    path: 'music21/corpus/johnson_j_r/lift_every_voice.mxl',
    licence: 'Public domain (encoding CC0 1.0)',
    licenceUrl: CC0.licenceUrl,
    fileRights: 'Public Domain (Encoding by MSAC: CC0)',
  },
  {
    id: 'at-calvary',
    title: 'At Calvary',
    altTitles: ['Mercy there was great and grace was free'],
    tune: null,
    category: ['Hymn'],
    origin: 'worship',
    path: 'At_Calvary_I_Am_Free/At_Calvary_(I_Am_Free).musicxml',
    ...PUBLIC_DOMAIN,
    fileRights: 'Public Domain',
  },
  {
    id: 'for-a-thousand-tongues',
    title: 'For a Thousand Tongues',
    altTitles: ['O for a thousand tongues to sing'],
    tune: null,
    category: ['Hymn'],
    origin: 'worship',
    path: 'For_a_Thousand_Tongues/For_a_Thousand_Tongues.musicxml',
    ...CC_BY_3,
    fileRights: '© 2020 C. Michael Pilato. License: CC-BY-3.0',
  },
  {
    id: 'where-you-lead',
    title: 'Where You Lead',
    altTitles: [],
    tune: null,
    category: ['Hymn'],
    origin: 'worship',
    path: 'Where_You_Lead/Where_You_Lead.musicxml',
    ...PUBLIC_DOMAIN,
    fileRights: 'Public Domain',
  },
  {
    id: 'amazing-grace',
    title: 'Amazing Grace',
    altTitles: ['New Britain'],
    tune: 'NEW BRITAIN',
    category: ['Hymn'],
    origin: 'opentiles',
    path: 'catalogue/pieces/amazing-grace/score.musicxml',
    ...CC0,
    fileRights: 'CC0 1.0: no rights reserved',
  },
  {
    id: 'silent-night',
    title: 'Silent Night',
    altTitles: ['Stille Nacht'],
    tune: 'STILLE NACHT',
    category: ['Christmas', 'Carol'],
    origin: 'opentiles',
    path: 'catalogue/pieces/silent-night/score.musicxml',
    ...CC0,
    fileRights: 'CC0 1.0: no rights reserved',
  },
  {
    id: 'good-king-wenceslas',
    title: 'Good King Wenceslas',
    altTitles: ['Tempus adest floridum'],
    tune: 'TEMPUS ADEST FLORIDUM',
    category: ['Christmas', 'Carol'],
    origin: 'opentiles',
    path: 'catalogue/pieces/good-king-wenceslas/score.musicxml',
    ...CC0,
    fileRights: 'CC0 1.0: no rights reserved',
  },
  {
    id: 'deck-the-halls',
    title: 'Deck the Halls',
    altTitles: ['Deck the hall'],
    tune: null,
    category: ['Christmas', 'Carol'],
    origin: 'opentiles',
    path: 'catalogue/pieces/deck-the-halls/score.musicxml',
    ...CC0,
    fileRights: 'CC0 1.0: no rights reserved',
  },
  {
    id: 'we-wish-you-a-merry-christmas',
    title: 'We Wish You a Merry Christmas',
    altTitles: [],
    tune: null,
    category: ['Christmas', 'Carol'],
    origin: 'opentiles',
    path: 'catalogue/pieces/we-wish-you-a-merry-christmas/score.musicxml',
    ...CC0,
    fileRights: 'CC0 1.0: no rights reserved',
  },
];

function encodedPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function permalinkFor(origin: LibraryOriginId, path: string): string {
  const { repoUrl, commit } = LIBRARY_ORIGINS[origin];
  return `${repoUrl}/blob/${commit}/${encodedPath(path)}`;
}
