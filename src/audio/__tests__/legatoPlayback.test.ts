// Playback of a 9/8 hymn shaped like "private test hymn P": an eighth-note pickup, bars of nine eighths,
// one bar read as written that is longer than 9/8 in one voice, and a shorter chorus bar. Expected
// seconds are worked out by hand: at 80 beats per minute one beat (a dotted quarter, 3 eighths) lasts
// 0.75 s, so one eighth lasts 0.25 s.
import { describe, expect, it } from 'vitest';
import type { BeatCell, Measure, NoteEvent, Part, Pitch, Score } from '../../music/types.ts';
import { playNote } from '../synthesiser.ts';
import { playOrganNote } from '../organ.ts';
import { createScheduler } from '../scheduler.ts';
import { buildTimeline } from '../timeline.ts';
import type { ScheduledNote } from '../types.ts';

const EIGHTH = 0.25;
/** Seconds cut from a note followed at once by the same pitch (D-094). */
const REPEAT_GAP = 0.07;

function pitch(step: Pitch['step'], octave: number): Pitch {
  return { step, alter: 0, octave };
}

/** Eighth notes of one pitch, one beat cell per three. divisions = 2, so an eighth is 1 tick. */
function bar(steps: Pitch['step'][], number: string, irregular?: Measure['irregular']): Measure {
  const cells: BeatCell[] = [];
  for (let i = 0; i < steps.length; i += 3) {
    const events: NoteEvent[] = steps.slice(i, i + 3).map((step) => ({
      kind: 'note',
      pitch: pitch(step, 4),
      durationTicks: 1,
      durationType: 'eighth',
      dotCount: 0,
      tieStart: false,
      tieStop: false,
      lyrics: [],
    }));
    cells.push({ beatIndex: i / 3, events, isContinuation: false, originBeatIndex: null, isTieContinuation: false, isRest: false });
  }
  return {
    number,
    isImplicit: false,
    divisionsPerQuarter: 2,
    activeKey: { fifths: 0, mode: 'major' },
    timeSignature: { beats: 9, beatType: 8 },
    beatCells: cells,
    ...(irregular === undefined ? {} : { irregular }),
  };
}

function part(id: string, measures: Measure[]): Part {
  return { id, name: id, voice: null, split: null, measures };
}

// Part A: bar 1 nine eighths; bar 2 twelve eighths (read as written, D-090); bar 3 nine eighths.
// Part B: three bars of nine eighths, so in bar 2 it is three eighths (one beat) shorter than the grid.
const A = part('A', [
  bar(['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C', 'D'], '1'),
  bar(['E', 'F', 'G', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'A', 'B'], '2', { writtenTicks: 12, expectedTicks: 9 }),
  bar(['C', 'C', 'D', 'D', 'E', 'E', 'F', 'F', 'G'], '3'),
]);
const B = part('B', [
  bar(['G', 'G', 'A', 'A', 'B', 'B', 'C', 'C', 'D'], '1'),
  bar(['E', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'], '2'),
  bar(['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C', 'D'], '3'),
]);
const SCORE: Score = { title: null, repeatMeasures: [], parts: [A, B] };

/** Runs the real scheduler over the whole timeline on a fake clock at 80 bpm. */
function schedule(): ScheduledNote[] {
  const timeline = buildTimeline(SCORE);
  let now = 0;
  let ended = false;
  const timers: { at: number; fn: () => void }[] = [];
  const out: ScheduledNote[] = [];
  const scheduler = createScheduler({
    timeline,
    clock: { now: () => now },
    sink: { schedule: (n) => out.push(n), cancelAll: () => undefined },
    setTimer: (fn, ms) => {
      timers.push({ at: now + ms / 1000, fn });
      return timers.length;
    },
    clearTimer: () => undefined,
    tempo: 80,
    startDelay: 0,
    onEnd: () => {
      ended = true;
    },
  });
  scheduler.play();
  while (!ended && timers.length > 0) {
    timers.sort((a, b) => a.at - b.at);
    const next = timers.shift();
    if (next === undefined) break;
    now = next.at;
    next.fn();
  }
  expect(ended).toBe(true);
  return out;
}

describe('scheduled notes of a 9/8 hymn with a bar read as written', () => {
  const notes = schedule();
  const of = (partIndex: number): ScheduledNote[] => notes.filter((n) => n.partIndex === partIndex).sort((a, b) => a.startTime - b.startTime);

  /** Written length of a note: one eighth, less the repeat gap when the next note of the part has the same pitch. */
  const lengthOf = (list: ScheduledNote[], i: number): number => {
    const next = list[i + 1];
    const repeated = next !== undefined && next.frequency === list[i]?.frequency && Math.abs(next.startTime - ((list[i]?.startTime ?? 0) + EIGHTH)) < 1e-9;
    return repeated ? EIGHTH - REPEAT_GAP : EIGHTH;
  };

  it('starts every eighth at its written time on the shared bar grid and lasts one eighth, less a gap before a repeat', () => {
    const a = of(0);
    expect(a).toHaveLength(30);
    // Bar 2 starts after the nine eighths of bar 1 and bar 3 after the twelve of bar 2 (the longest voice sets the grid).
    a.forEach((n, i) => {
      expect(n.startTime).toBeCloseTo(i * EIGHTH, 9);
      expect(n.duration).toBeCloseTo(lengthOf(a, i), 9);
    });
    const b = of(1);
    expect(b).toHaveLength(27);
    b.forEach((n, i) => {
      const barIndex = Math.floor(i / 9);
      const barStart = [0, 9, 21][barIndex] ?? 0;
      expect(n.startTime).toBeCloseTo((barStart + (i % 9)) * EIGHTH, 9);
      expect(n.duration).toBeCloseTo(lengthOf(b, i), 9);
    });
  });

  it('leaves silence only where the shorter voice has written nothing', () => {
    const b = of(1);
    const gaps: { from: number; length: number }[] = [];
    for (let i = 1; i < b.length; i++) {
      const previous = b[i - 1];
      const current = b[i];
      if (previous === undefined || current === undefined) continue;
      const gap = current.startTime - (previous.startTime + previous.duration);
      expect(gap).toBeGreaterThan(-1e-9); // no overlapping retrigger in one voice
      if (gap > 1e-9 && previous.frequency !== current.frequency) gaps.push({ from: previous.startTime + previous.duration, length: gap });
      // Same pitch at once: a short silence separates the two notes, so the repeat is heard.
      if (previous.frequency === current.frequency && gap < 0.5) expect(gap).toBeCloseTo(REPEAT_GAP, 9);
    }
    // One gap: the three eighths (0.75 s) by which bar 2 of part A outlasts part B, after bar 2's ninth eighth.
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.from).toBeCloseTo(18 * EIGHTH, 9);
    expect(gaps[0]?.length).toBeCloseTo(3 * EIGHTH, 9);
  });

  it.each([
    ['default', playNote],
    ['organ', playOrganNote],
  ])('%s voice: the sound of each part never drops through a join of consecutive notes', (_name, voice) => {
    // Record each note's envelope, then add the envelopes of the part. At every join inside a run the sum
    // must stay at the peak, which a fade inside the note length (the earlier behaviour) could not do.
    type Event = { kind: string; value: number; time: number };
    const levelOf = (events: Event[], t: number): number => {
      let previous = { value: 0, time: 0 };
      for (const e of events) {
        if (e.kind === 'set') {
          if (e.time > t) return previous.value;
        } else if (e.time >= t) {
          return previous.value + ((e.value - previous.value) * (t - previous.time)) / (e.time - previous.time);
        }
        previous = { value: e.value, time: e.time };
      }
      return previous.value;
    };
    const envelopes = of(0).map((n) => {
      const events: Event[] = [];
      const param = {
        value: 0,
        setValueAtTime: (value: number, time: number) => events.push({ kind: 'set', value, time }),
        linearRampToValueAtTime: (value: number, time: number) => events.push({ kind: 'ramp', value, time }),
        setTargetAtTime: () => undefined,
      };
      let gainCount = 0;
      const ctx = {
        sampleRate: 48000,
        createGain: () => {
          gainCount += 1;
          const isEnvelope = gainCount === 1;
          return { gain: isEnvelope ? param : { value: 0 }, connect: () => undefined, disconnect: () => undefined };
        },
        createOscillator: () => ({
          type: '',
          frequency: { value: 0 },
          connect: () => undefined,
          disconnect: () => undefined,
          start: () => undefined,
          stop: () => undefined,
          onended: null,
        }),
      };
      voice(ctx as unknown as AudioContext, {} as AudioNode, n.frequency, n.startTime, n.duration);
      return { events, start: n.startTime };
    });
    const peak = Math.max(...envelopes.flatMap((e) => e.events.map((x) => x.value)));
    expect(peak).toBeGreaterThan(0);
    // Every join inside the first 21 eighths (bars 1 and 2 of the run are continuous in part A).
    const notesOfA = of(0);
    for (let join = 1; join < 29; join++) {
      // A repeated pitch is deliberately separated (D-094), so only joins between different pitches are legato.
      if (notesOfA[join - 1]?.frequency === notesOfA[join]?.frequency) continue;
      for (const offset of [0, 0.25, 0.5, 0.75, 1]) {
        const t = join * EIGHTH + offset * 0.01;
        const sum = envelopes.reduce((s, e) => s + levelOf(e.events, t), 0);
        expect(sum).toBeCloseTo(peak, 6);
      }
    }
  });
});
