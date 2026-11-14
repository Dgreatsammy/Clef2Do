// Lookahead scheduler (tech.md §5; playback spec Req 3). No Web Audio: the clock, the note sink
// and the timer are injected, so it is testable with a fake clock.
//
// A short timer wakes the scheduler every `interval` seconds. Each run schedules every note that
// starts inside the next `lookahead` seconds of the audio clock; no note is triggered by a timer.
//
// Timing model. `anchors` map clock time to score beat piecewise-linearly: each anchor says
// "at `time` the score was at `beat`, advancing at `bpm`". An anchor is added when playback starts,
// when the tempo changes (at the scheduling frontier, so notes already scheduled keep their times
// and the position does not jump) and when a loop wraps. The position is always read from these
// anchors and the clock, never counted by the timer.
import type {
  BeatPosition,
  LoopRange,
  PlaybackPosition,
  Scheduler,
  SchedulerOptions,
  Timeline,
  TimelineNote,
} from './types.ts';

const EPSILON = 1e-9;
export const MIN_TEMPO = 30;
export const MAX_TEMPO = 240;

interface Anchor {
  time: number;
  beat: number;
  bpm: number;
}

type Status = 'stopped' | 'playing' | 'paused';

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Index of the first note whose startBeat is at or after `beat` (notes are sorted by startBeat). */
function lowerBound(notes: TimelineNote[], beat: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const note = notes[mid];
    if (note !== undefined && note.startBeat < beat) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** The beat cell containing `beat`. Beat starts are sorted by startBeat. */
function cellAt(timeline: Timeline, beat: number): BeatPosition {
  const starts = timeline.beatStarts;
  let low = 0;
  let high = starts.length - 1;
  let found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const entry = starts[mid];
    if (entry !== undefined && entry.startBeat <= beat + EPSILON) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  const entry = starts[found];
  return entry === undefined ? { measureIndex: 0, beatIndex: 0 } : { measureIndex: entry.measureIndex, beatIndex: entry.beatIndex };
}

export function createScheduler(options: SchedulerOptions): Scheduler {
  const { timeline, clock, sink, setTimer, clearTimer, onBeat, onEnd } = options;
  const lookahead = options.lookahead ?? 0.1;
  const intervalMs = (options.interval ?? 0.025) * 1000;
  const startDelay = options.startDelay ?? 0.05;

  let bpm = clamp(options.tempo ?? 80, MIN_TEMPO, MAX_TEMPO);
  let loop: LoopRange | null = null;
  let status: Status = 'stopped';
  let timer: unknown = null;
  let timerActive = false;

  let anchors: Anchor[] = [];
  /** Next beat to schedule and the clock time it sounds at. */
  let cursor = 0;
  let cursorTime = 0;
  /** Clock time at which a non-looping playback reaches the end, or null while still scheduling. */
  let endTime: number | null = null;
  let heldBeat = 0;
  let lastCell: BeatPosition | null = null;

  function region(): { start: number; end: number } {
    const count = timeline.measureStartBeats.length;
    if (loop === null || count === 0) return { start: 0, end: timeline.totalBeats };
    const first = clamp(Math.floor(loop.startMeasure), 0, count - 1);
    const last = clamp(Math.floor(loop.endMeasure), first, count - 1);
    return {
      start: timeline.measureStartBeats[first] ?? 0,
      end: timeline.measureStartBeats[last + 1] ?? timeline.totalBeats,
    };
  }

  function beatAt(time: number): number {
    let anchor = anchors[0];
    for (const candidate of anchors) {
      if (candidate.time <= time) anchor = candidate;
      else break;
    }
    if (anchor === undefined) return heldBeat;
    const beat = anchor.beat + Math.max(0, time - anchor.time) * (anchor.bpm / 60);
    return Math.min(beat, region().end);
  }

  function positionAt(beat: number): PlaybackPosition {
    return { beat, ...cellAt(timeline, beat) };
  }

  /** Schedules one note, cut at `limit` (the end of the region) and starting at `from` if already begun. */
  function emit(partIndex: number, note: TimelineNote, from: number, limit: number): void {
    const startBeat = Math.max(note.startBeat, from);
    const endBeat = Math.min(note.startBeat + note.lengthBeats, limit);
    if (endBeat - startBeat <= EPSILON) return;
    const secondsPerBeat = 60 / bpm;
    sink.schedule({
      partIndex,
      frequency: note.frequency,
      startTime: cursorTime + (startBeat - cursor) * secondsPerBeat,
      duration: (endBeat - startBeat) * secondsPerBeat,
    });
  }

  /** At a pass start (play, seek, loop wrap), sound the remainder of notes already under way. */
  function emitHeldNotes(limit: number): void {
    for (const part of timeline.parts) {
      for (const note of part.notes) {
        if (note.startBeat >= cursor - EPSILON) break;
        if (note.startBeat + note.lengthBeats > cursor + EPSILON) emit(part.partIndex, note, cursor, limit);
      }
    }
  }

  function fillWindow(): void {
    const horizon = clock.now() + lookahead;
    const { start, end } = region();
    while (endTime === null && cursorTime < horizon) {
      if (cursor >= end - EPSILON) {
        if (loop === null || end - start <= EPSILON) {
          endTime = cursorTime;
          break;
        }
        cursor = start;
        anchors.push({ time: cursorTime, beat: start, bpm });
        emitHeldNotes(end);
        continue;
      }
      const secondsPerBeat = 60 / bpm;
      const windowEnd = Math.min(end, cursor + (horizon - cursorTime) / secondsPerBeat);
      for (const part of timeline.parts) {
        for (let i = lowerBound(part.notes, cursor - EPSILON); i < part.notes.length; i++) {
          const note = part.notes[i];
          if (note === undefined || note.startBeat >= windowEnd - EPSILON) break;
          emit(part.partIndex, note, cursor, end);
        }
      }
      cursorTime += (windowEnd - cursor) * secondsPerBeat;
      cursor = windowEnd;
    }
  }

  function dropOldAnchors(now: number): void {
    let keep = 0;
    anchors.forEach((a, i) => {
      if (a.time <= now) keep = i;
    });
    if (keep > 0) anchors = anchors.slice(keep);
  }

  function reportCell(cell: BeatPosition | null): void {
    if (cell === null) {
      if (lastCell !== null) {
        lastCell = null;
        onBeat?.(null);
      }
      return;
    }
    if (lastCell === null || lastCell.measureIndex !== cell.measureIndex || lastCell.beatIndex !== cell.beatIndex) {
      lastCell = cell;
      onBeat?.(cell);
    }
  }

  function tick(): void {
    timerActive = false;
    if (status !== 'playing') return;
    const now = clock.now();
    if (endTime !== null && now >= endTime) {
      finish();
      return;
    }
    fillWindow();
    dropOldAnchors(now);
    // Before the first note sounds the position is still the start; report the cell at the clock time.
    reportCell(cellAt(timeline, beatAt(now)));
    if (status === 'playing') arm();
  }

  function arm(): void {
    if (timerActive) return;
    timerActive = true;
    timer = setTimer(tick, intervalMs);
  }

  function disarm(): void {
    if (timerActive) clearTimer(timer);
    timerActive = false;
    timer = null;
  }

  /** Starts a pass at `beat`: anchors the clock, schedules the first window and starts the timer. */
  function begin(beat: number): void {
    sink.cancelAll();
    disarm();
    const now = clock.now();
    status = 'playing';
    endTime = null;
    cursor = beat;
    cursorTime = now + startDelay;
    anchors = [{ time: cursorTime, beat, bpm }];
    emitHeldNotes(region().end);
    fillWindow();
    reportCell(cellAt(timeline, beat));
    arm();
  }

  function finish(): void {
    disarm();
    sink.cancelAll();
    status = 'stopped';
    heldBeat = region().start;
    anchors = [];
    lastCell = null;
    onBeat?.(null);
    onEnd?.();
  }

  function startBeatFor(requested: number | undefined): number {
    const { start, end } = region();
    if (requested === undefined) return start;
    if (requested < start - EPSILON || requested >= end - EPSILON) return start;
    return requested;
  }

  return {
    play(fromBeat?: number): void {
      if (timeline.totalBeats <= 0) return;
      if (status === 'playing') {
        if (fromBeat !== undefined) begin(startBeatFor(fromBeat));
        return;
      }
      if (fromBeat !== undefined) begin(startBeatFor(fromBeat));
      else begin(status === 'paused' ? startBeatFor(heldBeat) : region().start);
    },

    pause(): void {
      if (status !== 'playing') return;
      heldBeat = beatAt(clock.now());
      disarm();
      sink.cancelAll();
      status = 'paused';
      anchors = [];
    },

    stop(): void {
      const wasActive = status !== 'stopped';
      disarm();
      sink.cancelAll();
      status = 'stopped';
      anchors = [];
      heldBeat = region().start;
      if (wasActive || lastCell !== null) {
        lastCell = null;
        onBeat?.(null);
      }
    },

    setTempo(next: number): void {
      const value = clamp(next, MIN_TEMPO, MAX_TEMPO);
      if (status === 'playing' && value !== bpm) {
        // Run the window first so the frontier is ahead of the clock. The new tempo starts at the
        // frontier: notes already scheduled keep their times and the position does not jump.
        fillWindow();
        bpm = value;
        if (endTime === null) anchors.push({ time: cursorTime, beat: cursor, bpm });
        return;
      }
      bpm = value;
    },

    setLoop(range: LoopRange | null): void {
      if (status === 'playing') {
        const here = beatAt(clock.now());
        loop = range;
        const { start, end } = region();
        begin(here >= start - EPSILON && here < end - EPSILON ? here : start);
        return;
      }
      loop = range;
      const { start, end } = region();
      heldBeat = status === 'paused' && heldBeat >= start - EPSILON && heldBeat < end - EPSILON ? heldBeat : start;
    },

    getPosition(): PlaybackPosition {
      if (status === 'playing') return positionAt(beatAt(clock.now()));
      return positionAt(heldBeat);
    },

    isPlaying(): boolean {
      return status === 'playing';
    },
  };
}
