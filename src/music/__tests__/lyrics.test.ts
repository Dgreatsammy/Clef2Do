import { describe, it, expect } from 'vitest';
import { extractLyrics } from '../lyrics.ts';
import type { LyricSyllable, NoteEvent } from '../types.ts';

function note(lyrics: LyricSyllable[]): NoteEvent {
  return {
    kind: 'note',
    pitch: { step: 'C', alter: 0, octave: 4 },
    durationTicks: 1,
    durationType: 'quarter',
    dotCount: 0,
    tieStart: false,
    tieStop: false,
    lyrics,
  };
}

describe('extractLyrics', () => {
  it('returns [] when there are no lyrics', () => {
    expect(extractLyrics(note([]))).toEqual([]);
  });

  it('appends a hyphen to begin', () => {
    expect(extractLyrics(note([{ text: 'Al', syllabic: 'begin', verse: 1 }]))).toEqual([
      { text: 'Al-', syllabic: 'begin', verse: 1 },
    ]);
  });

  it('appends a hyphen to middle', () => {
    expect(extractLyrics(note([{ text: 'le', syllabic: 'middle', verse: 1 }]))).toEqual([
      { text: 'le-', syllabic: 'middle', verse: 1 },
    ]);
  });

  it('leaves end verbatim', () => {
    expect(extractLyrics(note([{ text: 'ia', syllabic: 'end', verse: 1 }]))).toEqual([
      { text: 'ia', syllabic: 'end', verse: 1 },
    ]);
  });

  it('leaves single verbatim', () => {
    expect(extractLyrics(note([{ text: 'Lord', syllabic: 'single', verse: 1 }]))).toEqual([
      { text: 'Lord', syllabic: 'single', verse: 1 },
    ]);
  });

  it('appends a hyphen even when the text already ends with one', () => {
    expect(extractLyrics(note([{ text: 'Al-', syllabic: 'begin', verse: 1 }]))[0]?.text).toBe('Al--');
  });

  it('keeps two verses in input order', () => {
    const result = extractLyrics(
      note([
        { text: 'Glo', syllabic: 'begin', verse: 1 },
        { text: 'Pra', syllabic: 'begin', verse: 2 },
      ]),
    );
    expect(result).toHaveLength(2);
    expect(result.map((l) => l.verse)).toEqual([1, 2]);
    expect(result.map((l) => l.text)).toEqual(['Glo-', 'Pra-']);
  });

  it('keeps entries that share a verse number, in order', () => {
    const result = extractLyrics(
      note([
        { text: 'a', syllabic: 'single', verse: 1 },
        { text: 'b', syllabic: 'single', verse: 1 },
      ]),
    );
    expect(result.map((l) => l.text)).toEqual(['a', 'b']);
  });

  it('does not modify the input note', () => {
    const n = note([{ text: 'Al', syllabic: 'begin', verse: 1 }]);
    extractLyrics(n);
    expect(n.lyrics[0]?.text).toBe('Al');
  });
});
