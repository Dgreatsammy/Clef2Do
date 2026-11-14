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
  /** Moves the clock forward without running the timers in between, then runs the ones that are due. */
  jump: (seconds: number) => void;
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
  function jump(seconds: number): void {
    time += seconds;
    advance(0);
  }
  return { scheduler, scheduled, beats, state, advance, jump, now: () => time, pendingTimers: () => timers.size };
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

  it('cuts a note that overlaps the loop end and sounds it again in the next pass', () => {
    const t = timelineOf(2, false);
    // One 3-beat note starting on beat 3 (crosses the end of measure 0, beat 4).
    t.parts[0]?.notes.push({ startBeat: 3, lengthBeats: 3, frequency: 300, measureIndex: 0, beatIndex: 3 });
    const h = createHarness(t, { tempo: 120 });
    h.scheduler.setLoop({ startMeasure: 0, endMeasure: 0 });
    h.scheduler.play(3);
    // First pass: starts at 100.05 and is cut at beat 4, after 0.5 s (not the 1.5 s it is written).
    near(h.scheduled[0]?.startTime ?? 0, 100.05);
    near(h.scheduled[0]?.duration ?? 0, 0.5);
    h.advance(2.2);
    // The pass wraps at 100.55; the note starts again on beat 3 of the next pass, at 100.55 + 1.5.
    expect(h.scheduled.length).toBeGreaterThanOrEqual(2);
    const second = h.scheduled[1];
    expect(second?.frequency).toBe(300);
    near(second?.startTime ?? 0, 102.05);
    near(second?.duration ?? 0, 0.5);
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

describe('scheduler: robustness at large offsets and awkward tempos', () => {
  it('terminates when seeking near the end of a 4000-beat timeline (tempo 237)', () => {
    const h = createHarness(timelineOf(1000), { tempo: 237 });
    h.scheduler.play(3996);
    h.advance(5);
    expect(h.state.ends).toBe(1);
    expect(h.scheduler.isPlaying()).toBe(false);
    expect(h.scheduled.map((n) => n.frequency)).toEqual([4096, 4097, 4098, 4099]);
    const secondsPerBeat = 60 / 237;
    for (let i = 1; i < h.scheduled.length; i++) {
      near((h.scheduled[i]?.startTime ?? 0) - (h.scheduled[i - 1]?.startTime ?? 0), secondsPerBeat);
    }
    for (const n of h.scheduled) near(n.duration, secondsPerBeat);
  });

  it('terminates when seeking near the end at tempo 31 and plays every remaining note once', () => {
    const h = createHarness(timelineOf(1000), { tempo: 31 });
    h.scheduler.play(3997.5);
    h.advance(10);
    expect(h.state.ends).toBe(1);
    // Half of note 3997 remains, then 3998 and 3999.
    expect(h.scheduled.map((n) => n.frequency)).toEqual([4097, 4098, 4099]);
    near(h.scheduled[0]?.duration ?? 0, 0.5 * (60 / 31));
  });

  it('keeps looping at a large offset with awkward tempos and stays inside the range', () => {
    for (const tempo of [237, 31]) {
      const h = createHarness(timelineOf(1000), { tempo });
      h.scheduler.setLoop({ startMeasure: 998, endMeasure: 999 });
      h.scheduler.play();
      for (let i = 0; i < 200; i++) {
        h.advance(0.07);
        const beat = h.scheduler.getPosition().beat;
        expect(beat).toBeGreaterThanOrEqual(3992 - 1e-6);
        expect(beat).toBeLessThanOrEqual(4000 + 1e-6);
      }
      expect(h.scheduler.isPlaying()).toBe(true);
      const secondsPerBeat = 60 / tempo;
      for (let i = 1; i < h.scheduled.length; i++) {
        near((h.scheduled[i]?.startTime ?? 0) - (h.scheduled[i - 1]?.startTime ?? 0), secondsPerBeat, 1e-6);
      }
      expect(h.scheduled[0]?.frequency).toBe(4092);
      expect(h.scheduled.length).toBeGreaterThan(5);
    }
  });

  it('does not stall when the remaining horizon is below floating-point resolution', () => {
    const h = createHarness(timelineOf(1000), { tempo: 237 });
    h.scheduler.play(3999.99999);
    h.advance(1);
    expect(h.state.ends).toBe(1);
  });
});

describe('scheduler: late timers', () => {
  it('drops notes that have already ended and starts one under way with what is left', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play();
    h.advance(0.1);
    const before = h.scheduled.length;
    h.jump(1); // the timer was throttled: the clock is now 101.1
    const now = h.now();
    const late = h.scheduled.slice(before);
    expect(late.length).toBeGreaterThan(0);
    for (const n of late) {
      expect(n.startTime + n.duration).toBeGreaterThan(now);
      expect(n.startTime).toBeGreaterThanOrEqual(now - 1e-9);
    }
    // The note on beat 2 (101.05 to 101.55) is under way: it starts now with 0.45 s left.
    expect(late[0]?.frequency).toBe(102);
    near(late[0]?.startTime ?? 0, now);
    near(late[0]?.duration ?? 0, 0.45);
    // The position follows the clock, not the timer: 1.05 s after the first note, 2.1 beats in.
    near(h.scheduler.getPosition().beat, 2.1, 1e-6);
    h.advance(3);
    expect(h.state.ends).toBe(1);
  });

  it('does not burst stale notes in a loop after a long stall', () => {
    const h = createHarness(timelineOf(1), { tempo: 240 });
    h.scheduler.setLoop({ startMeasure: 0, endMeasure: 0 });
    h.scheduler.play();
    h.advance(0.1);
    const before = h.scheduled.length;
    h.jump(30);
    const now = h.now();
    for (const n of h.scheduled.slice(before)) expect(n.startTime + n.duration).toBeGreaterThan(now);
    expect(h.scheduled.length - before).toBeLessThanOrEqual(2);
    const beat = h.scheduler.getPosition().beat;
    expect(beat).toBeGreaterThanOrEqual(0);
    expect(beat).toBeLessThanOrEqual(4);
  });
});

describe('scheduler: accepted trade-offs', () => {
  it('a note already scheduled keeps its duration across a tempo change', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.play();
    h.advance(0.3);
    const first = h.scheduled[0];
    const count = h.scheduled.length;
    const cancels = h.state.cancels;
    h.scheduler.setTempo(60);
    expect(h.state.cancels).toBe(cancels); // nothing is cancelled or rescheduled
    expect(h.scheduled[0]).toBe(first);
    near(first?.duration ?? 0, 0.5);
    expect(h.scheduled.length).toBeGreaterThanOrEqual(count);
  });

  it('a tempo change across a loop wrap keeps the loop seamless and the position inside the range', () => {
    const h = createHarness(timelineOf(2), { tempo: 120 });
    h.scheduler.setLoop({ startMeasure: 0, endMeasure: 0 });
    h.scheduler.play();
    h.advance(1.4); // clock 101.4, frontier about 101.65 (beat 3.2); the wrap is still ahead
    h.scheduler.setTempo(60);
    let previous = h.scheduler.getPosition().beat;
    let wraps = 0;
    for (let i = 0; i < 160; i++) {
      h.advance(0.05);
      const beat = h.scheduler.getPosition().beat;
      expect(beat).toBeGreaterThanOrEqual(0);
      expect(beat).toBeLessThanOrEqual(4 + 1e-9);
      if (beat < previous - 1) wraps++;
      else expect(beat).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = beat;
    }
    expect(wraps).toBeGreaterThanOrEqual(1);
    // Notes scheduled after the change are one second apart (60 bpm), with no gap at the wrap.
    const tail = h.scheduled.slice(-4);
    for (let i = 1; i < tail.length; i++) near((tail[i]?.startTime ?? 0) - (tail[i - 1]?.startTime ?? 0), 1, 1e-6);
    expect(h.state.ends).toBe(0);
  });

  it('turning the loop on restarts the current pass when a sounding note reaches past the range end', () => {
    const t = timelineOf(2, false);
    t.parts[0]?.notes.push({ startBeat: 1, lengthBeats: 6, frequency: 300, measureIndex: 0, beatIndex: 1 });
    const h = createHarness(t, { tempo: 120 });
    h.scheduler.play();
    h.advance(0.5); // beat about 0.9; the long note is already scheduled in full
    expect(h.scheduled).toHaveLength(1);
    near(h.scheduled[0]?.duration ?? 0, 3);
    const cancels = h.state.cancels;
    h.scheduler.setLoop({ startMeasure: 0, endMeasure: 0 });
    // The pass restarts from the current beat: the old note is cancelled and sounds again, cut at beat 4.
    expect(h.state.cancels).toBeGreaterThan(cancels);
    const again = h.scheduled[h.scheduled.length - 1];
    expect(again?.frequency).toBe(300);
    expect(again?.duration).toBeLessThanOrEqual(1.5 + 1e-9);
    expect(h.scheduler.isPlaying()).toBe(true);
  });

  it('turning the loop on or off keeps the pass (no cancel, no repeated notes) when nothing reaches past the range end', () => {
    const h = createHarness(timelineOf(3), { tempo: 120 });
    h.scheduler.play();
    h.advance(0.5);
    const cancels = h.state.cancels;
    h.scheduler.setLoop({ startMeasure: 0, endMeasure: 1 });
    expect(h.state.cancels).toBe(cancels);
    h.advance(6);
    h.scheduler.setLoop(null);
    expect(h.state.cancels).toBe(cancels);
    h.advance(1);
    // One continuous sequence of beats, half a second apart: nothing was played twice or skipped.
    const starts = h.scheduled.map((n) => n.startTime);
    for (let i = 1; i < starts.length; i++) near((starts[i] ?? 0) - (starts[i - 1] ?? 0), 0.5, 1e-6);
    const freqs = h.scheduled.map((n) => n.frequency);
    expect(freqs.slice(0, 10)).toEqual([100, 101, 102, 103, 104, 105, 106, 107, 100, 101]);
  });
});

describe('scheduler: pause then setLoop', () => {
  it('keeps the paused position when it is inside the new range', () => {
    const h = createHarness(timelineOf(3), { tempo: 120 });
    h.scheduler.play();
    h.advance(0.05 + 2.25); // beat 4.5
    h.scheduler.pause();
    h.scheduler.setLoop({ startMeasure: 1, endMeasure: 2 });
    near(h.scheduler.getPosition().beat, 4.5);
    const count = h.scheduled.length;
    h.scheduler.play();
    expect(h.scheduled[count]?.frequency).toBe(104); // the half-played note resumes
    near(h.scheduled[count]?.duration ?? 0, 0.25);
  });

  it('returns to the start of the new range when the paused position is outside it', () => {
    const h = createHarness(timelineOf(3), { tempo: 120 });
    h.scheduler.play();
    h.advance(0.05 + 0.75); // beat 1.5
    h.scheduler.pause();
    h.scheduler.setLoop({ startMeasure: 1, endMeasure: 2 });
    expect(h.scheduler.getPosition()).toMatchObject({ beat: 4, measureIndex: 1, beatIndex: 0 });
    const count = h.scheduled.length;
    h.scheduler.play();
    expect(h.scheduled[count]?.frequency).toBe(104);
    near(h.scheduled[count]?.duration ?? 0, 0.5);
  });
});
