// Lookahead scheduler (tech.md §5; playback spec Req 3). No Web Audio: the clock, the note sink
// and the timer are injected, so it is testable with a fake clock.
//
// The highlight (onBeat, getPosition) follows the audio clock and ignores AudioContext.outputLatency,
// so on devices with high output latency (Bluetooth) it can lead what is heard by that latency.
//
// A short timer wakes the scheduler every `interval` seconds. Each run schedules every note that
// starts inside the next `lookahead` seconds of the audio clock; no note is triggered by a timer.
//
// Timing model. `anchors` map clock time to score beat piecewise-linearly: each anchor says
// "at `time` the score was at `beat`, advancing by `map`" (the tempo map, scaled by the tempo control: tempoMap.ts, D-111). An anchor is added when playback starts,
// when the tempo changes (at the scheduling frontier, so notes already scheduled keep their times
// and the position does not jump) and when a loop wraps. The position is always read from these
// anchors and the clock, never counted by the timer.
import { MAX_TEMPO, MIN_TEMPO } from './tempo.ts';
import { createTimeMap, defaultTempoOf } from './tempoMap.ts';
import type { TimeMap } from './tempoMap.ts';
import type {
  BeatPosition,
  LoopRange,
  PlaybackPosition,
  Scheduler,
  ScheduledNote,
  SchedulerOptions,
  Timeline,
  TimelineNote,
} from './types.ts';


const EPSILON = 1e-9;

/** Seconds cut from a note that is followed by the same pitch, so the repeat is heard as a new note (D-094). */
const REPEAT_GAP = 0.07;

interface Anchor {
  time: number;
  beat: number;
  map: TimeMap;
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

/** The beats one pass plays: the whole score, or the loop's measures (shared with the recorded-choir planner). */
export function regionOf(timeline: Timeline, loop: LoopRange | null): { start: number; end: number } {
  const count = timeline.measureStartBeats.length;
  if (loop === null || count === 0) return { start: 0, end: timeline.totalBeats };
  const first = clamp(Math.floor(loop.startMeasure), 0, count - 1);
  const last = clamp(Math.floor(loop.endMeasure), first, count - 1);
  const { playOrder, slotStartBeats } = timeline;
  if (playOrder !== undefined && slotStartBeats !== undefined) {
    // With repeats or navigation (D-062) a measure may sound several times. A loop is one pass
    // through its range: from the first pass of its first measure to the end of the first pass of
    // its last measure after that. A range that is never played loops the whole score.
    const firstSlot = playOrder.indexOf(first);
    let lastSlot = -1;
    for (let i = Math.max(firstSlot, 0); firstSlot >= 0 && i < playOrder.length; i++) {
      if (playOrder[i] === last) {
        lastSlot = i;
        break;
      }
    }
    if (firstSlot < 0 || lastSlot < 0) return { start: 0, end: timeline.totalBeats };
    return { start: slotStartBeats[firstSlot] ?? 0, end: slotStartBeats[lastSlot + 1] ?? timeline.totalBeats };
  }
  return {
    start: timeline.measureStartBeats[first] ?? 0,
    end: timeline.measureStartBeats[last + 1] ?? timeline.totalBeats,
  };
}

export function createScheduler(options: SchedulerOptions): Scheduler {
  const { timeline, clock, sink, setTimer, clearTimer, onBeat, onEnd } = options;
  const lookahead = options.lookahead ?? 0.25;
  const intervalMs = (options.interval ?? 0.025) * 1000;
  const startDelay = options.startDelay ?? 0.05;

  let bpm = clamp(options.tempo ?? defaultTempoOf(timeline.tempoMap), MIN_TEMPO, MAX_TEMPO);
  /** Beats to seconds for the current tempo control: the score's tempo map scaled by it, or the control itself when the score has no map. */
  let map = createTimeMap(timeline.tempoMap, bpm);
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
    return regionOf(timeline, loop);
  }

  function beatAt(time: number): number {
    let anchor = anchors[0];
    for (const candidate of anchors) {
      if (candidate.time <= time) anchor = candidate;
      else break;
    }
    if (anchor === undefined) return heldBeat;
    const beat = anchor.map.beatAfter(anchor.beat, Math.max(0, time - anchor.time));
    return Math.min(beat, region().end);
  }

  function positionAt(beat: number): PlaybackPosition {
    return { beat, ...cellAt(timeline, beat) };
  }

  /** Schedules one note, cut at `limit` (the end of the region) and starting at `from` if already begun. */
  function emit(partIndex: number, note: TimelineNote, noteIndex: number, from: number, limit: number): void {
    const startBeat = Math.max(note.startBeat, from);
    const endBeat = Math.min(note.startBeat + note.lengthBeats, limit);
    if (endBeat - startBeat <= EPSILON) return;
    let startTime = cursorTime + map.seconds(cursor, startBeat);
    let duration = map.seconds(startBeat, endBeat);
    // Seconds cut from the front of the note (a note under way at a pass start, or one that is late); see ScheduledNote.skipped.
    let skipped = map.seconds(note.startBeat, startBeat);
    let gapCut = 0;
    if (note.repeatsNext === true && endBeat >= note.startBeat + note.lengthBeats - EPSILON) {
      gapCut = Math.min(REPEAT_GAP, duration * 0.35);
      duration -= gapCut;
    }
    const whole = duration + skipped;
    // A throttled timer (background tab, busy main thread) can leave the frontier behind the clock.
    // Notes that have already ended are dropped; one that is under way starts now with what is left,
    // so there is no burst of stale notes.
    const now = clock.now();
    if (startTime + duration <= now + EPSILON) return;
    if (startTime < now) {
      duration -= now - startTime;
      skipped += now - startTime;
      startTime = now;
    }
    const out: ScheduledNote = { partIndex, frequency: note.frequency, startTime, duration, noteIndex, skipped };
    if (note.gain !== undefined) {
      // A note joined part-way (a seek, a late start) starts at the level the wedge has reached there.
      const into = whole > 0 ? Math.min(1, skipped / whole) : 0;
      out.gain = note.gainEnd === undefined ? note.gain : note.gain + (note.gainEnd - note.gain) * into;
      if (note.gainEnd !== undefined) out.gainEnd = note.gainEnd;
      if (note.accent !== undefined && skipped <= EPSILON) out.accent = note.accent;
    }
    if (note.legato === true) {
      out.legato = true;
      if (gapCut > 0) out.gapCut = gapCut;
    }
    if (note.staccato === true) out.staccato = true;
    sink.schedule(out);
  }

  /** At a pass start (play, seek, loop wrap), sound the remainder of notes already under way. */
  function emitHeldNotes(limit: number): void {
    for (const part of timeline.parts) {
      for (const [index, note] of part.notes.entries()) {
        if (note.startBeat >= cursor - EPSILON) break;
        if (note.startBeat + note.lengthBeats > cursor + EPSILON) emit(part.partIndex, note, index, cursor, limit);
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
        anchors.push({ time: cursorTime, beat: start, map });
        emitHeldNotes(end);
        continue;
      }
      // A window never crosses a change of tempo, so a window is one steady rate.
      const windowEnd = Math.min(end, cursor + (horizon - cursorTime) / map.secondsPerBeatAt(cursor), map.nextChange(cursor));
      // Guard against an iteration that cannot advance (a tiny remaining horizon swallowed by
      // floating-point precision at a large beat offset): close the window and stop.
      if (windowEnd <= cursor || horizon - cursorTime < EPSILON) {
        cursorTime = horizon;
        break;
      }
      for (const part of timeline.parts) {
        for (let i = lowerBound(part.notes, cursor - EPSILON); i < part.notes.length; i++) {
          const note = part.notes[i];
          if (note === undefined || note.startBeat >= windowEnd - EPSILON) break;
          emit(part.partIndex, note, i, cursor, end);
        }
      }
      cursorTime += map.seconds(cursor, windowEnd);
      cursor = windowEnd;
    }
  }

  /**
   * Whether a change of region can keep playing without a restart. Notes are cut at the region end
   * when they are scheduled, so the pass can continue only if the frontier has not reached either
   * end and no scheduled, still-sounding note reaches past the nearer end (it would be cut wrongly).
   */
  function canKeepPass(here: number, oldEnd: number, newEnd: number): boolean {
    const nearer = Math.min(oldEnd, newEnd);
    if (endTime !== null || cursor >= nearer - EPSILON) return false;
    for (const part of timeline.parts) {
      for (const note of part.notes) {
        if (note.startBeat >= cursor - EPSILON) break;
        const noteEnd = note.startBeat + note.lengthBeats;
        if (noteEnd > here + EPSILON && noteEnd > nearer + EPSILON) return false;
      }
    }
    return true;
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
    anchors = [{ time: cursorTime, beat, map }];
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
        // Accepted trade-off: a note already handed to the sink keeps the duration it was scheduled
        // with, so a note that straddles the change is not stretched. Only notes scheduled later use
        // the new tempo. Run the window first so the frontier is ahead of the clock. The new tempo starts at the
        // frontier: notes already scheduled keep their times and the position does not jump.
        fillWindow();
        bpm = value;
        map = createTimeMap(timeline.tempoMap, bpm);
        if (endTime === null) anchors.push({ time: cursorTime, beat: cursor, map });
        return;
      }
      bpm = value;
      map = createTimeMap(timeline.tempoMap, bpm);
    },

    setLoop(range: LoopRange | null): void {
      if (status === 'playing') {
        const here = beatAt(clock.now());
        const before = region();
        loop = range;
        const { start, end } = region();
        const inside = here >= start - EPSILON && here < end - EPSILON;
        if (inside && canKeepPass(here, before.end, end)) return;
        // Accepted trade-off: otherwise the current pass restarts from the current beat, which
        // re-attacks the note that is sounding (a brief click of a new onset).
        begin(inside ? here : start);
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
