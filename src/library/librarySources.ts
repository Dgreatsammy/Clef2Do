// The hand-curated list behind public/library/catalogue.json. Everything else in the catalogue (composer, lyricist,
// arranger, rights, key, parts, size, hash) is read from the file itself by the generator, so it cannot drift.
// Every path is inside OpenScore/Lieder at LIBRARY_COMMIT, whose LICENSE.txt is CC0 1.0.

export const LIBRARY_REPO_NAME = 'OpenScore Lieder';
export const LIBRARY_REPO_URL = 'https://github.com/OpenScore/Lieder';
export const LIBRARY_COMMIT = '38c5db510224d9facdc4b08d741fc788cfb58ea8';
export const LIBRARY_LICENCE = 'CC0 1.0';
export const LIBRARY_LICENCE_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

export interface LibrarySourceItem {
  /** Lower case ASCII words joined by hyphens. */
  id: string;
  title: string;
  altTitles: string[];
  /** Hymn tune name, for hymn tunes. These art songs have none. */
  tune: string | null;
  category: string[];
  /** Path inside the repository at LIBRARY_COMMIT. */
  path: string;
}

/** Empty until FEAT-002 adds hymns and carols with clear redistribution rights (D-091). */
export const LIBRARY_SOURCES: readonly LibrarySourceItem[] = [];

function encodedPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function permalinkFor(path: string): string {
  return `${LIBRARY_REPO_URL}/blob/${LIBRARY_COMMIT}/${encodedPath(path)}`;
}
