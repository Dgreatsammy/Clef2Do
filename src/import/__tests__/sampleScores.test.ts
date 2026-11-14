// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { loadSampleScore } from '../pipeline.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { SAMPLE_CATALOGUE } from '../samples/catalogue.ts';
import { SAMPLE_SCORES } from '../samples/index.ts';
import type { RawLyric } from '../types.ts';
import type { NoteEvent, Score } from '../../music/types.ts';

const EXPECTED: Record<string, { fifths: number; beats: number; beatType: number }> = {
  alleluia: { fifths: 1, beats: 4, beatType: 4 },
  'evening-song': { fifths: -1, beats: 3, beatType: 4 },
};

/** Returns a problem description, or null when begin, middle (zero or more), end and single sequencing is valid. */
function syllabicProblem(sequence: { syllabic: RawLyric['syllabic']; verse: number }[]): string | null {
  const open = new Map<number, boolean>();
  for (const { syllabic, verse } of sequence) {
    const isOpen = open.get(verse) === true;
    if (syllabic === 'begin' || syllabic === 'single') {
      if (isOpen) return `${syllabic} inside an open word in verse ${verse}`;
      open.set(verse, syllabic === 'begin');
    } else {
      if (!isOpen) return `${syllabic} without begin in verse ${verse}`;
      open.set(verse, syllabic === 'middle');
    }
  }
  for (const [verse, isOpen] of open) if (isOpen) return `unterminated word in verse ${verse}`;
  return null;
}

describe('syllabicProblem (checker self-test)', () => {
  const seq = (...s: RawLyric['syllabic'][]): { syllabic: RawLyric['syllabic']; verse: number }[] => s.map((syllabic) => ({ syllabic, verse: 1 }));
  it('accepts valid and rejects invalid sequences', () => {
    expect(syllabicProblem(seq('begin', 'middle', 'end', 'single'))).toBeNull();
    expect(syllabicProblem(seq('begin', 'single'))).not.toBeNull();
    expect(syllabicProblem(seq('begin', 'begin', 'end'))).not.toBeNull();
    expect(syllabicProblem(seq('middle', 'end'))).not.toBeNull();
    expect(syllabicProblem(seq('begin', 'middle'))).not.toBeNull();
    expect(syllabicProblem(seq('end'))).not.toBeNull();
  });
});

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

    it('has exactly 8 measures in every part', async () => {
      const score = await load(entry.name);
      expect(score.parts.map((p) => p.measures.length)).toEqual([8, 8, 8, 8]);
    });

    it('has the exact key (major) and time signature in every measure', async () => {
      const score = await load(entry.name);
      const want = EXPECTED[entry.name];
      expect(want).toBeDefined();
      for (const part of score.parts) {
        for (const m of part.measures) {
          expect(m.activeKey).toEqual({ fifths: want?.fifths, mode: 'major' });
          expect(m.timeSignature.beats).toBe(want?.beats);
          expect(m.timeSignature.beatType).toBe(want?.beatType);
        }
      }
    });

    it('has a <type> on every note and rest (raw parser output)', () => {
      const raw = parseMusicXml(SAMPLE_SCORES[entry.name] ?? '');
      expect(raw.parts).toHaveLength(4);
      let count = 0;
      for (const part of raw.parts) {
        for (const m of part.measures) {
          for (const ev of m.events) {
            count += 1;
            expect(ev.durationType).not.toBeNull();
          }
        }
      }
      expect(count).toBeGreaterThan(0);
    });

    it('has valid lyric syllabic sequences per part and verse (raw parser output)', () => {
      const raw = parseMusicXml(SAMPLE_SCORES[entry.name] ?? '');
      for (const part of raw.parts) {
        const seq: { syllabic: RawLyric['syllabic']; verse: number }[] = [];
        for (const m of part.measures) {
          for (const ev of m.events) if (ev.kind === 'note') seq.push(...ev.lyrics);
        }
        expect(seq.length).toBeGreaterThan(0);
        expect(syllabicProblem(seq)).toBeNull();
      }
    });

    it('contains no backup, forward or chord elements in the XML text', () => {
      const text = SAMPLE_SCORES[entry.name] ?? '';
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toMatch(/<\s*(backup|forward|chord)\b/);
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
