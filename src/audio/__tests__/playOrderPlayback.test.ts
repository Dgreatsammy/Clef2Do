// @vitest-environment happy-dom
// Playback of a navigated score (D-062): the timeline unrolls the play order, and the scheduler's
// highlight position, notes and loop stay consistent through the jumps.
import { describe, expect, it } from 'vitest';
import { barline, direction, four, scoreFromXml, scoreOf } from '../../presentation/__tests__/markingsFixtures.ts';
import { createScheduler } from '../scheduler.ts';
import { buildTimeline } from '../timeline.ts';
import type { BeatPosition, LoopRange, ScheduledNote, Timeline } from '../types.ts';

const fwd = (): string => barline('<bar-style>heavy-light</bar-style><repeat direction="forward"/>', 'left') + four();
const back = (): string => four() + barline('<bar-style>light-heavy</bar-style><repeat direction="backward"/>');
const words = (text: string, sound: string): string => direction(`<words>${text}</words>`, sound);
const timelineOf = (bodies: string[]): Timeline => buildTimeline(scoreFromXml(scoreOf(bodies)));

function harness(timeline: Timeline, loop: LoopRange | null = null) {
  let time = 100;
  let id = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const scheduled: ScheduledNote[] = [];
  const beats: Array<BeatPosition | null> = [];
  let ends = 0;
  const scheduler = createScheduler({
    timeline,
    clock: { now: () => time },
    sink: { schedule: (n) => void scheduled.push(n), cancelAll: () => undefined },
    setTimer: (fn, ms) => {
      const key = id++;
      timers.set(key, { at: time + ms / 1000, fn });
      return key;
    },
    clearTimer: (h) => void (typeof h === 'number' && timers.delete(h)),
    tempo: 120,
    onBeat: (p) => void beats.push(p),
    onEnd: () => void (ends += 1),
  });
  if (loop !== null) scheduler.setLoop(loop);
  const advance = (seconds: number): void => {
    const target = time + seconds;
    for (;;) {
      let key: number | null = null;
      let at = Infinity;
      for (const [k, t] of timers) if (t.at < at) [key, at] = [k, t.at];
      if (key === null || at > target + 1e-12) break;
      const t = timers.get(key);
      timers.delete(key);
      time = Math.max(time, at);
      t?.fn();
    }
    time = target;
  };
  return { scheduler, scheduled, beats, advance, ends: () => ends };
}

describe('timeline of a navigated score', () => {
  it('a score with no markings keeps exactly the shape it had (no order fields)', () => {
    const t = timelineOf([four(), four()]);
    expect(Object.keys(t).sort()).toEqual(['beatStarts', 'measureStartBeats', 'parts', 'totalBeats']);
  });

  it('unrolls a repeat: notes, beat cells, measure starts and the order', () => {
    const t = timelineOf([four(), fwd(), back(), four()]);
    expect(t.playOrder).toEqual([0, 1, 2, 1, 2, 3]);
    expect(t.slotStartBeats).toEqual([0, 4, 8, 12, 16, 20]);
    expect(t.totalBeats).toBe(24);
    expect(t.measureStartBeats).toEqual([0, 4, 8, 20]);
    const notes = t.parts[0]?.notes ?? [];
    expect(notes.map((n) => n.startBeat)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    expect(notes.map((n) => n.measureIndex)).toEqual([0, 1, 2, 1, 2, 3].flatMap((m) => [m, m, m, m]));
    expect(t.beatStarts.map((b) => [b.measureIndex, b.beatIndex])).toEqual(
      [0, 1, 2, 1, 2, 3].flatMap((m) => [0, 1, 2, 3].map((b) => [m, b])),
    );
    expect(t.beatStarts.map((b) => b.startBeat)).toEqual(Array.from({ length: 24 }, (_, i) => i));
  });

  it('D.S. al Fine: the measure after the D.S. is never played and points at the one before it', () => {
    const t = timelineOf([
      four(),
      direction('<segno/>', 'segno="s"') + four(),
      four() + words('Fine', 'fine="yes"'),
      four() + words('D.S. al Fine', 'dalsegno="s"'),
      four(),
    ]);
    expect(t.playOrder).toEqual([0, 1, 2, 3, 1, 2]);
    expect(t.measureStartBeats).toEqual([0, 4, 8, 12, 12]);
    expect(t.totalBeats).toBe(24);
  });

  it('a measure never played points at the one before it', () => {
    const t = timelineOf([four(), four() + words('Fine', 'fine="yes"'), four(), four() + words('D.C. al Fine', 'dacapo="yes"')]);
    expect(t.playOrder).toEqual([0, 1, 2, 3, 0, 1]);
    expect(t.measureStartBeats).toEqual([0, 4, 8, 12]);
  });
});

describe('scheduler on a navigated score', () => {
  it('the highlight follows the play order, one cell at a time, then ends', () => {
    const t = timelineOf([fwd(), back(), four()]);
    const h = harness(t);
    h.scheduler.play();
    h.advance(20);
    const seen = h.beats.filter((b): b is BeatPosition => b !== null).map((b) => [b.measureIndex, b.beatIndex]);
    expect(seen).toEqual([0, 1, 0, 1, 2].flatMap((m) => [0, 1, 2, 3].map((b) => [m, b])));
    expect(h.beats[h.beats.length - 1]).toBeNull();
    expect(h.ends()).toBe(1);
  });

  it('position, measure and beat agree after a jump', () => {
    const t = timelineOf([fwd(), back(), four()]);
    const h = harness(t);
    h.scheduler.play();
    // 120 bpm: 2 s per measure after the 0.05 s start delay. 4.5 s in is the middle of the 3rd slot (measure 0 again).
    h.advance(4.55);
    const p = h.scheduler.getPosition();
    expect(p.measureIndex).toBe(0);
    expect(p.beatIndex).toBe(1);
    expect(Math.floor(p.beat)).toBe(9);
  });

  it('the notes scheduled in time order carry the repeated measures', () => {
    const t = timelineOf([fwd(), back()]);
    const h = harness(t);
    h.scheduler.play();
    h.advance(10);
    expect(h.scheduled).toHaveLength(16);
    const times = h.scheduled.map((n) => n.startTime);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('play(fromBeat) in the second pass starts there', () => {
    const t = timelineOf([fwd(), back(), four()]);
    const h = harness(t);
    h.scheduler.play(10);
    expect(h.beats[0]).toEqual({ measureIndex: 0, beatIndex: 2 });
    expect(h.scheduler.getPosition().measureIndex).toBe(0);
  });

  it('a loop is one pass through its range', () => {
    const t = timelineOf([four(), fwd(), back(), four()]);
    // Measure 2 (index 1) alone: slot 1 only, beats 4 to 8; it wraps without playing measure 1 or 2.
    const h = harness(t, { startMeasure: 1, endMeasure: 1 });
    h.scheduler.play();
    h.advance(9);
    const cells = h.beats.filter((b): b is BeatPosition => b !== null).map((b) => b.measureIndex);
    expect(new Set(cells)).toEqual(new Set([1]));
    expect(h.ends()).toBe(0);
  });

  it('a loop over measures 1 to 2 plays the section once per wrap, ignoring the repeat inside it', () => {
    const t = timelineOf([fwd(), back(), four()]);
    const h = harness(t, { startMeasure: 0, endMeasure: 1 });
    h.scheduler.play();
    h.advance(9);
    const cells = h.beats.filter((b): b is BeatPosition => b !== null).map((b) => b.measureIndex);
    expect(new Set(cells)).toEqual(new Set([0, 1]));
  });

  describe('a loop over an alternate ending', () => {
    const ending = (numbers: string, close: string): string =>
      barline(`<ending number="${numbers}" type="start"/>`, 'left') + four() + barline(close);
    const t = timelineOf([
      fwd(),
      ending('1', '<ending number="1" type="stop"/><repeat direction="backward"/>'),
      ending('2', '<ending number="2" type="stop"/>'),
      four(),
    ]);
    const measuresOf = (loop: LoopRange): number[] => {
      const h = harness(t, loop);
      h.scheduler.play();
      h.advance(9);
      return [...new Set(h.beats.filter((b): b is BeatPosition => b !== null).map((b) => b.measureIndex))].sort();
    };

    it('has the expected order: the second ending only sounds on pass 2', () => {
      expect(t.playOrder).toEqual([0, 1, 0, 2, 3]);
    });

    it('a loop on the second ending alone loops that pass-2 slot, not the whole score', () => {
      expect(measuresOf({ startMeasure: 2, endMeasure: 2 })).toEqual([2]);
    });

    it('a loop from the first ending to the second runs from the first pass of measure 2 to the second ending', () => {
      // Slots 1 to 3: measure 2 (first ending), measure 1 (repeat) and the second ending.
      expect(measuresOf({ startMeasure: 1, endMeasure: 2 })).toEqual([0, 1, 2]);
    });

    it('a loop on the first ending alone plays only the first pass of it', () => {
      expect(measuresOf({ startMeasure: 1, endMeasure: 1 })).toEqual([1]);
    });
  });
});
