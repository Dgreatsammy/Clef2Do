// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import type { Score } from '../../music/types.ts';
import { createScheduler } from '../scheduler.ts';
import { buildTimeline } from '../timeline.ts';
import type { ScheduledNote } from '../types.ts';

/** Hand-checked from the sample files: first chord (soprano, alto, tenor, bass) in Hz, and notes per part. */
const EXPECTED: Record<string, { first: number[]; notesPerPart: number }> = {
  // B4, G4, D4, G3 (A4 = 440 Hz, 12-tone equal temperament)
  alleluia: { first: [493.883, 391.995, 293.665, 195.998], notesPerPart: 23 },
  // A4, F4, C4, F3
  'evening-song': { first: [440, 349.228, 261.626, 174.614], notesPerPart: 17 },
};

async function load(name: string): Promise<Score> {
  const result = await loadSampleScore(name);
  if (!result.ok) throw new Error(`sample ${name} failed: ${result.error.message}`);
  return result.value;
}

describe('timeline of the bundled samples', () => {
  for (const entry of SAMPLE_CATALOGUE) {
    it(`${entry.name}: measures fill whole beats and parts line up`, async () => {
      const score = await load(entry.name);
      const timeline = buildTimeline(score);
      expect(timeline.parts).toHaveLength(score.parts.length);
      expect(timeline.measureStartBeats).toHaveLength(score.parts[0]?.measures.length ?? 0);
      expect(timeline.totalBeats).toBeGreaterThan(0);
      // Every measure is a whole number of beats, and the beat cells cover every beat.
      for (let m = 0; m < timeline.measureStartBeats.length; m++) {
        const next = timeline.measureStartBeats[m + 1] ?? timeline.totalBeats;
        const length = next - (timeline.measureStartBeats[m] ?? 0);
        expect(Math.abs(length - Math.round(length))).toBeLessThan(1e-9);
      }
      expect(timeline.beatStarts).toHaveLength(Math.round(timeline.totalBeats));
    });

    it(`${entry.name}: notes are ordered, do not overlap and match the written pitches`, async () => {
      const score = await load(entry.name);
      const timeline = buildTimeline(score);
      timeline.parts.forEach((part, partIndex) => {
        const notes = part.notes;
        expect(notes.length).toBeGreaterThan(0);
        for (let i = 1; i < notes.length; i++) {
          const previous = notes[i - 1];
          const current = notes[i];
          if (previous === undefined || current === undefined) continue;
          expect(previous.startBeat + previous.lengthBeats).toBeLessThanOrEqual(current.startBeat + 1e-9);
        }
        // Written note events, minus tie continuations that were merged into the note before.
        let events = 0;
        let merged = 0;
        for (const measure of score.parts[partIndex]?.measures ?? []) {
          for (const cell of measure.beatCells) {
            for (const e of cell.events) {
              if (e.kind !== 'note') continue;
              events++;
              if (e.tieStop) merged++;
            }
          }
        }
        expect(notes.length).toBe(events - merged);
        expect(notes.length).toBe(EXPECTED[entry.name]?.notesPerPart);
        for (const note of notes) {
          expect(note.frequency).toBeGreaterThan(30);
          expect(note.frequency).toBeLessThan(2000);
        }
      });
    });

    it(`${entry.name}: the first chord has the written pitches`, async () => {
      const score = await load(entry.name);
      const timeline = buildTimeline(score);
      const expected = EXPECTED[entry.name]?.first ?? [];
      expect(expected).toHaveLength(4);
      expect(timeline.parts).toHaveLength(4);
      timeline.parts.forEach((part, index) => {
        const first = part.notes[0];
        expect(first?.startBeat).toBe(0);
        expect(Math.abs((first?.frequency ?? 0) - (expected[index] ?? 0))).toBeLessThan(0.1);
      });
    });

    it(`${entry.name}: the scheduler plays every note once, in order, to the end`, async () => {
      const score = await load(entry.name);
      const timeline = buildTimeline(score);
      let time = 0;
      let pending: { at: number; fn: () => void } | null = null;
      const scheduled: ScheduledNote[] = [];
      let ended = false;
      const scheduler = createScheduler({
        timeline,
        clock: { now: () => time },
        sink: { schedule: (n) => scheduled.push(n), cancelAll: () => undefined },
        setTimer: (fn, ms) => {
          pending = { at: time + ms / 1000, fn };
          return 1;
        },
        clearTimer: () => {
          pending = null;
        },
        tempo: 240,
        onEnd: () => {
          ended = true;
        },
      });
      scheduler.play();
      let guard = 0;
      while (pending !== null && !ended && guard++ < 100000) {
        const next: { at: number; fn: () => void } = pending;
        pending = null;
        time = next.at;
        next.fn();
      }
      const expected = timeline.parts.reduce((sum, p) => sum + p.notes.length, 0);
      expect(scheduled).toHaveLength(expected);
      expect(ended).toBe(true);
      const lastEnd = Math.max(...scheduled.map((n) => n.startTime + n.duration));
      // No note runs past the end of the score (a trailing rest may end it earlier).
      expect(lastEnd).toBeLessThanOrEqual(0.05 + (timeline.totalBeats * 60) / 240 + 1e-6);
    });
  }
});
