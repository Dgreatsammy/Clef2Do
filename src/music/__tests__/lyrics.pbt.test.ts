// Feature: score-model-import, Property 5: Lyric extractor count invariant
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { extractLyrics } from '../lyrics.ts';
import type { LyricSyllable, NoteEvent } from '../types.ts';

const lyricArb: fc.Arbitrary<LyricSyllable> = fc.record({
  text: fc.string({ maxLength: 10 }),
  syllabic: fc.constantFrom('begin', 'middle', 'end', 'single' as const),
  verse: fc.integer({ min: 1, max: 9 }),
});

const noteArb: fc.Arbitrary<NoteEvent> = fc.record({
  kind: fc.constant('note' as const),
  pitch: fc.constant({ step: 'C' as const, alter: 0, octave: 4 }),
  durationTicks: fc.integer({ min: 1, max: 100 }),
  durationType: fc.constant('quarter' as const),
  dotCount: fc.constant(0 as const),
  tieStart: fc.boolean(),
  tieStop: fc.boolean(),
  lyrics: fc.array(lyricArb, { minLength: 0, maxLength: 9 }),
});

describe('Property 5: Lyric extractor count invariant', () => {
  it('returns exactly N entries in input order', () => {
    fc.assert(
      fc.property(noteArb, (note) => {
        const out = extractLyrics(note);
        expect(out).toHaveLength(note.lyrics.length);
        out.forEach((o, i) => {
          const src = note.lyrics[i] as LyricSyllable;
          expect(o.syllabic).toBe(src.syllabic);
          expect(o.verse).toBe(src.verse);
          expect(o.text.startsWith(src.text)).toBe(true);
        });
      }),
      { numRuns: 200 },
    );
  });
});
