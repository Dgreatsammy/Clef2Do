import { describe, it, expect } from 'vitest';
import { createScheduler } from '../scheduler.ts';
import type { BeatPosition, LoopRange, ScheduledNote, Scheduler, Timeline } from '../types.ts';

function near(a: number, b: number, tolerance = 1e-6): void {
  expect(Math.abs(a - b)).toBeLessThan(tolerance);
}

/** A fake clock with manually advanced one-shot timers. */
function createHarness(timeline: Timeline, options: { tempo?: number } = {}): {
  scheduler: Scheduler;
  scheduled: ScheduledNote[];
  beats: (BeatPosition | null)[];
  state: { cancels: number; ends: number };
  advance: (seconds: number) => void;
  now: () => number;
  pendingTimers: () => number;
} {
  let time = 100;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const scheduled: ScheduledNote[] = [];
  const beats: (BeatPosition | null)[] = [];
  const state = { cancels: 0, ends: 0 };
  const scheduler = createScheduler({
    timeline,
    clock: { now: () => time },
    sink: {
      schedule: (note) => {
        scheduled.push(note);
      },
      cancelAll: () => {
        state.cancels += 1;
      },
    },
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: time + ms / 1000, fn });
      return id;
    },
    clearTimer: (handle) => {
      if (typeof handle === 'number') timers.delete(handle);
    },
    tempo: options.tempo ?? 120,
    onBeat: (p) => {
      beats.push(p);
    },
    onEnd: () => {
      state.ends += 1;
    },
  });
  function advance(seconds: number): void {
    const target = time + seconds;
    for (;;) {
      let nextKey: number | null = null;
      let nextAt = Infinity;
      for (const [key, timer] of timers) {
        if (timer.at < nextAt) {
          nextAt = timer.at;
          nextKey = key;
        }
      }
      if (nextKey === null || nextAt > target + 1e-12) break;
      const timer = timers.get(nextKey);
      timers.delete(nextKey);
      time = Math.max(time, nextAt);
      timer?.fn();
    }
    time = target;
  }
  return { scheduler, scheduled, beats, state, advance, now: () => time, pendingTimers: () => timers.size };
}

/** Two 4-beat measures, one part; a note per beat, measure 2 ends with a 2-beat note starting on beat 7. */
function timelineOf(measures: number, notePerBeat = true): Timeline {
  const notes = [];
  const beatStarts = [];
  const measureStartBeats = [];
  for (let m = 0; m < measures; m++) {
    measureStartBeats.push(m * 4);
    for (let b = 0; b < 4; b++) {
      beatStarts.push({ measureIndex: m, beatIndex: b, startBeat: m * 4 + b });
      if (notePerBeat) {
        notes.push({ startBeat: m * 4 + b, lengthBeats: 1, frequency: 100 + m * 4 + b, measureIndex: m, beatIndex: b });
      }
    }
  }
  return { parts: [{ partIndex: 0, notes }], measureStartBeats, totalBeats: measures * 4, beatStarts };
}

describe('scheduler: lookahead', () => {
  it('schedules only notes inside the lookahead window, with exact audio times', () => {
    // 120 bpm: 0.5 s per beat. Start delay 0.05 -> first note at 100.05.
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play();
    expect(h.scheduled).toHaveLength(1);
    near(h.scheduled[0]?.startTime ?? 0, 100.05);
    near(h.scheduled[0]?.duration ?? 0, 0.5);
    expect(h.scheduled[0]?.frequency).toBe(100);
    h.advance(0.5);
    // Window reaches clock + 0.1 = 100.6, so notes at 100.05 and 100.55 are scheduled; not 101.05.
    expect(h.scheduled.map((n) => Math.round(n.startTime * 100) / 100)).toEqual([100.05, 100.55]);
  });

  it('keeps scheduling ahead as the clock advances, once per note', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play();
    h.advance(3.9);
    expect(h.scheduled).toHaveLength(8);
    const times = h.scheduled.map((n) => n.startTime);
    for (let i = 1; i < times.length; i++) near((times[i] ?? 0) - (times[i - 1] ?? 0), 0.5);
  });

  it('uses a timer to wake up, not to trigger notes', () => {
    const h = createHarness(timelineOf(1), { tempo: 120 });
    h.scheduler.play();
    expect(h.pendingTimers()).toBe(1);
    h.scheduler.pause();
    expect(h.pendingTimers()).toBe(0);
  });
});

describe('scheduler: position and beats', () => {
  it('computes the position from the clock', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play();
    h.advance(0.05 + 1.25);
    const p = h.scheduler.getPosition();
    near(p.beat, 2.5);
    expect(p).toMatchObject({ measureIndex: 0, beatIndex: 2 });
    h.advance(1.5);
    expect(h.scheduler.getPosition()).toMatchObject({ measureIndex: 1, beatIndex: 1 });
  });

  it('fires onBeat once per beat cell change', () => {
    const h = createHarness(timelineOf(1), { tempo: 120 });
    h.scheduler.play();
    h.advance(1.9);
    expect(h.beats).toEqual([
      { measureIndex: 0, beatIndex: 0 },
      { measureIndex: 0, beatIndex: 1 },
      { measureIndex: 0, beatIndex: 2 },
      { measureIndex: 0, beatIndex: 3 },
    ]);
  });
});

describe('scheduler: end of score', () => {
  it('stops at the end when not looping and reports it', () => {
    const h = createHarness(timelineOf(1), { tempo: 120 });
    h.scheduler.play();
    h.advance(3);
    expect(h.scheduled).toHaveLength(4);
    expect(h.state.ends).toBe(1);
    expect(h.scheduler.isPlaying()).toBe(false);
    expect(h.beats[h.beats.length - 1]).toBeNull();
    expect(h.scheduler.getPosition().beat).toBe(0);
    expect(h.pendingTimers()).toBe(0);
  });
});

describe('scheduler: pause and stop', () => {
  it('keeps the position on pause and resumes from it', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play();
    h.advance(0.05 + 2.25);
    const cancelsBefore = h.state.cancels;
    h.scheduler.pause();
    expect(h.state.cancels).toBeGreaterThan(cancelsBefore);
    const held = h.scheduler.getPosition();
    near(held.beat, 4.5);
    h.advance(10);
    near(h.scheduler.getPosition().beat, 4.5);
    expect(h.pendingTimers()).toBe(0);

    const countBefore = h.scheduled.length;
    h.scheduler.play();
    // The note that was sounding (beat 4, half played) resumes first, then the next beats follow.
    const first = h.scheduled[countBefore];
    near(first?.duration ?? 0, 0.25);
    expect(first?.frequency).toBe(104);
    h.advance(0.05 + 0.3);
    near(h.scheduler.getPosition().beat, 4.5 + 0.3 / 0.5, 1e-6);
  });

  it('returns to the start on stop and cancels sounding notes', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play();
    h.advance(2);
    const before = h.state.cancels;
    h.scheduler.stop();
    expect(h.state.cancels).toBeGreaterThan(before);
    expect(h.scheduler.getPosition()).toMatchObject({ beat: 0, measureIndex: 0, beatIndex: 0 });
    expect(h.beats[h.beats.length - 1]).toBeNull();
    const count = h.scheduled.length;
    h.advance(5);
    expect(h.scheduled).toHaveLength(count);
  });

  it('returns to the start of the loop range on stop', () => {
    const h = createHarness(timelineOf(3), { tempo: 120 });
    h.scheduler.setLoop({ startMeasure: 1, endMeasure: 2 });
    h.scheduler.play();
    h.advance(1);
    h.scheduler.stop();
    expect(h.scheduler.getPosition()).toMatchObject({ beat: 4, measureIndex: 1, beatIndex: 0 });
    h.scheduler.play();
    expect(h.scheduled[h.scheduled.length - 1]?.frequency).toBe(104);
  });
});

describe('scheduler: tempo', () => {
  it('changes tempo without a jump in position', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play();
    h.advance(0.05 + 1.0); // beat 2.0
    const before = h.scheduler.getPosition().beat;
    near(before, 2.0);
    h.scheduler.setTempo(60);
    near(h.scheduler.getPosition().beat, before);
    // The new tempo applies from the scheduling frontier (<= one lookahead later).
    h.advance(0.5);
    const mid = h.scheduler.getPosition().beat;
    expect(mid).toBeGreaterThan(before);
    expect(mid).toBeLessThan(before + 1.0);
    // Once past the frontier, exactly one beat per second.
    const a = h.scheduler.getPosition().beat;
    h.advance(1);
    near(h.scheduler.getPosition().beat - a, 1);
  });

  it('spaces notes after the change at the new tempo and never re-schedules earlier ones', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play();
    h.advance(1.05);
    h.scheduler.setTempo(60);
    h.advance(5);
    const starts = h.scheduled.map((n) => n.startTime);
    expect(h.scheduled).toHaveLength(8);
    const freqs = h.scheduled.map((n) => n.frequency);
    expect(freqs).toEqual([100, 101, 102, 103, 104, 105, 106, 107]);
    // Gap between the last two notes is a full second.
    near((starts[7] ?? 0) - (starts[6] ?? 0), 1);
    near((starts[1] ?? 0) - (starts[0] ?? 0), 0.5);
    near(h.scheduled[7]?.duration ?? 0, 1);
  });

  it('takes the tempo while stopped', () => {
    const h = createHarness(timelineOf(1), { tempo: 120 });
    h.scheduler.setTempo(60);
    h.scheduler.play();
    near(h.scheduled[0]?.duration ?? 0, 1);
  });

  it('clamps tempo to 30-240', () => {
    const h = createHarness(timelineOf(1), { tempo: 120 });
    h.scheduler.setTempo(1000);
    h.scheduler.play();
    near(h.scheduled[0]?.duration ?? 0, 0.25);
  });
});

describe('scheduler: looping', () => {
  it('wraps seamlessly: the first note of the next pass follows the last exactly', () => {
    const h = createHarness(timelineOf(3), { tempo: 120 });
    h.scheduler.setLoop({ startMeasure: 1, endMeasure: 1 });
    h.scheduler.play();
    h.advance(5);
    const freqs = h.scheduled.map((n) => n.frequency);
    expect(freqs.slice(0, 9)).toEqual([104, 105, 106, 107, 104, 105, 106, 107, 104]);
    const starts = h.scheduled.map((n) => n.startTime);
    for (let i = 1; i < starts.length; i++) near((starts[i] ?? 0) - (starts[i - 1] ?? 0), 0.5);
    expect(h.state.ends).toBe(0);
    expect(h.scheduler.isPlaying()).toBe(true);
    const beat = h.scheduler.getPosition().beat;
    expect(beat).toBeGreaterThanOrEqual(4);
    expect(beat).toBeLessThan(8);
  });

  it('plays a multi-measure range and keeps the position inside it', () => {
    const h = createHarness(timelineOf(4), { tempo: 240 });
    h.scheduler.setLoop({ startMeasure: 1, endMeasure: 2 });
    h.scheduler.play();
    for (let i = 0; i < 40; i++) {
      h.advance(0.1);
      const p = h.scheduler.getPosition();
      expect(p.beat).toBeGreaterThanOrEqual(4 - 1e-9);
      expect(p.beat).toBeLessThanOrEqual(12 + 1e-9);
      expect(p.measureIndex === 1 || p.measureIndex === 2).toBe(true);
    }
  });

  it('cuts a note that overlaps the loop end and sounds it again from the loop start of the next pass', () => {
    const t = timelineOf(2, false);
    // One 3-beat note starting on beat 3 (crosses the end of measure 0, beat 4).
    t.parts[0]?.notes.push({ startBeat: 3, lengthBeats: 3, frequency: 300, measureIndex: 0, beatIndex: 3 });
    const h = createHarness(t, { tempo: 120 });
    h.scheduler.setLoop({ startMeasure: 0, endMeasure: 0 });
    h.scheduler.play(3);
    h.advance(0.5);
    expect(h.scheduled[0]?.duration).toBe(0.5); // cut at beat 4, not 1.5 s
    for (const n of h.scheduled) expect(n.duration).toBeLessThanOrEqual(0.5 + 1e-9);
  });

  it('does not play a note that starts before the range, only the part inside', () => {
    const t = timelineOf(2, false);
    t.parts[0]?.notes.push({ startBeat: 2, lengthBeats: 4, frequency: 300, measureIndex: 0, beatIndex: 2 });
    const h = createHarness(t, { tempo: 120 });
    h.scheduler.setLoop({ startMeasure: 1, endMeasure: 1 });
    h.scheduler.play();
    // Beats 4-6 of the held note: 2 beats = 1 s, starting immediately.
    expect(h.scheduled).toHaveLength(1);
    near(h.scheduled[0]?.duration ?? 0, 1);
    near(h.scheduled[0]?.startTime ?? 0, 100.05);
  });

  it('switching the loop on while playing keeps playing inside the range', () => {
    const h = createHarness(timelineOf(3), { tempo: 240 });
    h.scheduler.play();
    h.advance(0.05 + 0.25); // beat 1
    const range: LoopRange = { startMeasure: 1, endMeasure: 1 };
    h.scheduler.setLoop(range);
    h.advance(3);
    expect(h.scheduler.isPlaying()).toBe(true);
    const p = h.scheduler.getPosition();
    expect(p.measureIndex).toBe(1);
    h.scheduler.setLoop(null);
    h.advance(10);
    expect(h.state.ends).toBe(1);
  });

  it('clamps an out-of-range loop to the score', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.setLoop({ startMeasure: 1, endMeasure: 9 });
    h.scheduler.play();
    expect(h.scheduled[0]?.frequency).toBe(104);
  });
});

describe('scheduler: play from a beat', () => {
  it('starts at the requested beat', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play(5);
    expect(h.scheduled[0]?.frequency).toBe(105);
    expect(h.beats[0]).toEqual({ measureIndex: 1, beatIndex: 1 });
  });

  it('does nothing for an empty timeline', () => {
    const h = createHarness({ parts: [], measureStartBeats: [], totalBeats: 0, beatStarts: [] });
    h.scheduler.play();
    expect(h.scheduler.isPlaying()).toBe(false);
    expect(h.pendingTimers()).toBe(0);
  });
});
