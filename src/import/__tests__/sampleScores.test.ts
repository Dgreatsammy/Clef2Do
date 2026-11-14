// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { loadSampleScore } from '../pipeline.ts';
import { SAMPLE_CATALOGUE } from '../samples/catalogue.ts';
import type { NoteEvent, Score } from '../../music/types.ts';

const EXPECTED_VOICES = ['Soprano', 'Alto', 'Tenor', 'Bass'];

async function load(name: string): Promise<Score> {
  const result = await loadSampleScore(name);
  if (!result.ok) throw new Error(`${name} failed: ${result.error.code} ${result.error.message}`);
  return result.value;
}

describe('sample catalogue', () => {
  it('lists the two samples with display names', () => {
    expect(SAMPLE_CATALOGUE).toEqual([
      { name: 'alleluia', displayName: 'Alleluia (sample)' },
      { name: 'evening-song', displayName: 'Evening Song (sample)' },
    ]);
  });
});

for (const entry of SAMPLE_CATALOGUE) {
  describe(`sample score: ${entry.name}`, () => {
    it('imports successfully with a title', async () => {
      const result = await loadSampleScore(entry.name);
      expect(result.ok).toBe(true);
      const score = await load(entry.name);
      expect(score.title).toBe(entry.displayName);
    });

    it('has exactly four parts, Soprano, Alto, Tenor, Bass, in order', async () => {
      const score = await load(entry.name);
      expect(score.parts).toHaveLength(4);
      expect(score.parts.map((p) => p.voice)).toEqual(EXPECTED_VOICES);
      expect(score.parts.map((p) => p.name)).toEqual(EXPECTED_VOICES);
    });

    it('has at least 8 measures, equal in every part', async () => {
      const score = await load(entry.name);
      const counts = score.parts.map((p) => p.measures.length);
      expect(counts[0]).toBeGreaterThanOrEqual(8);
      expect(counts).toEqual([counts[0], counts[0], counts[0], counts[0]]);
    });

    it('has a valid key and a C major default before the first key', async () => {
      const score = await load(entry.name);
      for (const part of score.parts) {
        for (const m of part.measures) {
          expect(m.activeKey.fifths).toBeGreaterThanOrEqual(-7);
          expect(m.activeKey.fifths).toBeLessThanOrEqual(7);
          expect(['major', 'minor', 'unknown']).toContain(m.activeKey.mode);
        }
        // The samples declare the key in measure 1, so no measure precedes it.
        expect(part.measures[0]?.activeKey.mode).toBe('major');
      }
    });

    it('fills every measure exactly, with no implicit measures', async () => {
      const score = await load(entry.name);
      for (const part of score.parts) {
        for (const m of part.measures) {
          expect(m.isImplicit).toBe(false);
          let ticks = 0;
          for (const cell of m.beatCells) {
            if (cell.isContinuation) continue;
            for (const ev of cell.events) ticks += ev.durationTicks;
          }
          // ticks === beats * divisions * 4 / beatType, compared by cross-multiplication
          expect(ticks * m.timeSignature.beatType).toBe(
            m.timeSignature.beats * m.divisionsPerQuarter * 4,
          );
        }
      }
    });

    it('has one voice per part with no chords: at most one event starts per cell', async () => {
      const score = await load(entry.name);
      for (const part of score.parts) {
        for (const m of part.measures) {
          for (const cell of m.beatCells) {
            expect(cell.events.length).toBeLessThanOrEqual(1);
          }
        }
      }
    });

    it('carries lyrics on every note in every part', async () => {
      const score = await load(entry.name);
      for (const part of score.parts) {
        const notes: NoteEvent[] = [];
        for (const m of part.measures) {
          for (const cell of m.beatCells) {
            for (const ev of cell.events) if (ev.kind === 'note') notes.push(ev);
          }
        }
        expect(notes.length).toBeGreaterThan(0);
        for (const note of notes) expect(note.lyrics.length).toBeGreaterThanOrEqual(1);
        const first = notes[0]?.lyrics[0];
        expect(first?.text.length).toBeGreaterThan(0);
      }
    });

    it('contains at least one rest and one dotted note', async () => {
      const score = await load(entry.name);
      const events = score.parts.flatMap((p) =>
        p.measures.flatMap((m) => m.beatCells.flatMap((c) => c.events)),
      );
      expect(events.some((e) => e.kind === 'rest')).toBe(true);
      expect(events.some((e) => e.kind === 'note' && e.dotCount > 0)).toBe(true);
    });

    it('has the same lyric text in every part', async () => {
      const score = await load(entry.name);
      const lyricsOf = (i: number): string[] =>
        (score.parts[i]?.measures ?? []).flatMap((m) =>
          m.beatCells.flatMap((c) =>
            c.events.flatMap((e) => (e.kind === 'note' ? e.lyrics.map((l) => l.text) : [])),
          ),
        );
      for (let i = 1; i < 4; i++) expect(lyricsOf(i)).toEqual(lyricsOf(0));
    });
  });
}
