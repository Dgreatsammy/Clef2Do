// The notes of one playing pass, exactly as the lookahead scheduler hands them to the note sink (scheduler.ts `emit`),
// computed ahead of time so that the recorded-choir planner can look at a whole part (it chooses runs of notes).
// A test compares this list with a real scheduler run on library scores, so the two cannot drift apart unnoticed.
import { pyRound } from './baseline.ts';
import { regionOf } from '../scheduler.ts';
import { createTimeMap } from '../tempoMap.ts';
import type { TimeMap } from '../tempoMap.ts';
import type { LoopRange, Timeline } from '../types.ts';

const EPSILON = 1e-9;
/** Same constant as scheduler.ts (D-094): seconds cut from a note that is followed by the same pitch. */
const REPEAT_GAP = 0.07;

export interface PassNote {
  /** Index of the note in `timeline.parts[part].notes`. */
  readonly index: number;
  /** Seconds from the start of the pass (the pass begins at `fromBeat`). */
  readonly start: number;
  readonly duration: number;
  readonly frequency: number;
  /** Rounded MIDI note number, as the baseline renderer takes it. */
  readonly midi: number;
  /** Seconds of the written note that had already gone when the pass began (a note under way at the start), else 0. */
  readonly cut: number;
}

export interface PassPlan {
  /** Per part (index = part index). */
  readonly parts: readonly (readonly PassNote[])[];
  readonly bpm: number;
  /** Beats to seconds for this pass: the score's tempo map scaled by `bpm` (the same map the scheduler uses, D-111). */
  readonly map: TimeMap;
  readonly regionStart: number;
  readonly regionEnd: number;
  readonly fromBeat: number;
  /** Seconds from the pass start to the end of the region. */
  readonly seconds: number;
}

export const midiOfFrequency = (frequency: number): number => pyRound(69 + 12 * Math.log2(frequency / 440));

/** Where a Play or a seek starts: `want` when it lies inside the loop region or score, else the start (scheduler `startBeatFor`). */
export function passStart(timeline: Timeline, loop: LoopRange | null, want: number | undefined): { start: number; end: number; from: number } {
  const { start, end } = regionOf(timeline, loop);
  const from = want === undefined || want < start - EPSILON || want >= end - EPSILON ? start : want;
  return { start, end, from };
}

export function planPass(timeline: Timeline, bpm: number, loop: LoopRange | null, want: number | undefined): PassPlan {
  const { start, end, from } = passStart(timeline, loop, want);
  const map = createTimeMap(timeline.tempoMap, bpm);
  const parts = timeline.parts.map((part) => {
    const notes: PassNote[] = [];
    part.notes.forEach((note, index) => {
      const noteEnd = note.startBeat + note.lengthBeats;
      // Notes under way at the pass start are sounded from there (emitHeldNotes); later notes start at their own beat.
      if (note.startBeat >= end - EPSILON) return;
      if (note.startBeat < from - EPSILON && !(noteEnd > from + EPSILON)) return;
      const startBeat = Math.max(note.startBeat, from);
      const endBeat = Math.min(noteEnd, end);
      if (endBeat - startBeat <= EPSILON) return;
      let duration = map.seconds(startBeat, endBeat);
      if (note.repeatsNext === true && endBeat >= noteEnd - EPSILON) duration -= Math.min(REPEAT_GAP, duration * 0.35);
      notes.push({ index, start: map.seconds(from, startBeat), duration, frequency: note.frequency, midi: midiOfFrequency(note.frequency), cut: map.seconds(note.startBeat, startBeat) });
    });
    return notes;
  });
  return { parts, bpm, map, regionStart: start, regionEnd: end, fromBeat: from, seconds: map.seconds(from, end) };
}

/** Seconds from the start of a pass to `beat`. A constant tempo keeps the expression the plan has always used. */
export function passOffset(pass: PassPlan, beat: number): number {
  return pass.map.constant ? ((beat - pass.fromBeat) * 60) / pass.bpm : pass.map.seconds(pass.fromBeat, beat);
}
