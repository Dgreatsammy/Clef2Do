// Lyric extractor (task 6.5; Req 13). Pure; no DOM.
import type { LyricSyllable, NoteEvent } from './types.ts';

/**
 * Returns one entry per input lyric, in input order. begin/middle syllables get a trailing
 * hyphen (always, even if the text already ends with one); end/single are verbatim.
 */
export function extractLyrics(note: NoteEvent): LyricSyllable[] {
  return note.lyrics.map((l) => ({
    text: l.syllabic === 'begin' || l.syllabic === 'middle' ? `${l.text}-` : l.text,
    syllabic: l.syllabic,
    verse: l.verse,
    ...(l.line === undefined ? {} : { line: l.line }),
    ...(l.name === undefined ? {} : { name: l.name }),
  }));
}
