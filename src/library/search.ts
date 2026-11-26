// Local search over the library catalogue. Pure functions: no network, no state.
import type { LibraryEntry } from './libraryTypes.ts';

function stripMarks(text: string): string {
  return text.replace(/[\u0300-\u036f]/g, '');
}

function squash(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Lowercase, drop accents ("Könige" becomes "konige") and turn punctuation into single spaces. */
export function normalise(text: string): string {
  return squash(stripMarks(text.normalize('NFD')));
}

/** Like `normalise`, but writes German umlauts the way people type them without them: "Könige" becomes "koenige". */
export function normaliseGerman(text: string): string {
  return squash(stripMarks(text.normalize('NFD').replace(/([aouAOU])\u0308/g, '$1e')));
}

function searchable(entry: LibraryEntry): string[] {
  return [entry.title, ...entry.altTitles, entry.composer, entry.lyricist ?? '', entry.tune ?? '', ...entry.category];
}

function haystack(entry: LibraryEntry): string {
  const fields = searchable(entry);
  return `${fields.map(normalise).join(' ')} ${fields.map(normaliseGerman).join(' ')}`;
}

/**
 * Entries where every word of the query appears in the title, an alternative title, the composer, the lyricist,
 * the tune or a category. An empty query returns everything in catalogue order. Entries whose title starts with
 * the query come first; otherwise catalogue order is kept.
 */
export function searchCatalogue(entries: readonly LibraryEntry[], query: string): LibraryEntry[] {
  const tokens = normalise(query).split(' ').filter((t) => t !== '');
  if (tokens.length === 0) return [...entries];
  const plain = normalise(query);
  const german = normaliseGerman(query);
  const matches = entries.filter((entry) => {
    const text = haystack(entry);
    return tokens.every((token) => text.includes(token)) || german.split(' ').every((token) => text.includes(token));
  });
  const prefixed = (entry: LibraryEntry): boolean => {
    const title = [normalise(entry.title), normaliseGerman(entry.title)];
    return title.some((t) => t.startsWith(plain) || t.startsWith(german));
  };
  return [...matches.filter(prefixed), ...matches.filter((entry) => !prefixed(entry))];
}
