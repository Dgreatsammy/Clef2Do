// Score -> timeline of sounding notes (playback spec Req 1; D-036 items 2-4). Pure: no DOM or Web Audio.
import { cellStarter, unitsPerBeat } from '../music/rhythm/timeSignature.ts';
import { midiNumber } from '../music/midi.ts';
import { samePitch, toneContinuesTie, tonesOf } from '../music/ties.ts';
import type { Measure, NoteEvent, Pitch, Score, ScoreEvent } from '../music/types.ts';
import { soundingOffset } from '../music/types.ts';
import { playOrderOf } from './playOrder.ts';
import type { BeatStart, PartTimeline, Timeline, TimelineNote, TimelineOptions } from './types.ts';

/** Beats shorter than this are treated as zero when trimming short implicit measures. */
const EPSILON = 1e-9;

export { midiNumber };

/** 12-tone equal temperament, A4 (MIDI 69) = 440 Hz. */
export function frequencyOf(pitch: Pitch, transposeSemitones: number): number {
  return 440 * Math.pow(2, (midiNumber(pitch) - 69 + transposeSemitones) / 12);
}

/**
 * Ticks to displayed beats (D-036 item 1): one beat is (4 / beatType) quarters in simple time and
 * three times that in compound time, so beats = ticks * beatType / (divisions * 4) or / (divisions * 12).
 * The numerator and denominator are integers; the single division at the end is the only rounding.
 */
function ticksToBeats(ticks: number, measure: Measure): number {
  const quarterFactor = 4 * unitsPerBeat(measure.timeSignature);
  return (ticks * measure.timeSignature.beatType) / (measure.divisionsPerQuarter * quarterFactor);
}

/**
 * Displayed beats before beat cell `index` starts. The cells of an additive meter differ in length (3+2/8 has cells of 3 and
 * 2 eighths), so the cell number is not a beat count there; in every other meter it is (D5).
 */
function cellStartBeat(measure: Measure, index: number): number {
  const ts = measure.timeSignature;
  return ts.additive === undefined ? index : cellStarter(ts)(index) / unitsPerBeat(ts);
}

/** Beats the measure occupies: its cell count, or the real content length for a short implicit measure. */
function measureLengthBeats(measure: Measure): number {
  // The measure's own length in displayed beats; for an additive meter that is not its number of cells.
  const nominal = measure.timeSignature.additive === undefined ? measure.beatCells.length : measure.timeSignature.beats / unitsPerBeat(measure.timeSignature);
  if (!measure.isImplicit && measure.irregular === undefined && measure.senzaMisura !== true) return nominal;
  let ticks = 0;
  for (const cell of measure.beatCells) for (const event of cell.events) ticks += event.durationTicks;
  const written = ticksToBeats(ticks, measure);
  // A bar read as written (D-090) lasts exactly what its notes add up to, longer or shorter than its time signature.
  if (measure.irregular !== undefined || measure.senzaMisura === true) return written;
  return Math.min(nominal, written);
}

export function buildTimeline(score: Score, options: TimelineOptions = {}): Timeline {
  const userTranspose = options.transposeSemitones ?? 0;
  const measureCount = score.parts.reduce((max, p) => Math.max(max, p.measures.length), 0);

  // Measure lengths are the longest across parts, so every part shares one measure grid.
  const measureLengths: number[] = [];
  for (let m = 0; m < measureCount; m++) {
    let length = 0;
    for (const part of score.parts) {
      const measure = part.measures[m];
      if (measure !== undefined) length = Math.max(length, measureLengthBeats(measure));
    }
    measureLengths.push(length);
  }

  // The measures sound in play order (D-062): the written order unless repeats or navigation say
  // otherwise. Each slot is one pass over a measure; a repeated measure has several slots.
  const { order, navigated } = playOrderOf(score);
  const slotStarts: number[] = [];
  const firstStart: Array<number | undefined> = [];
  let total = 0;
  for (const m of order) {
    slotStarts.push(total);
    if (firstStart[m] === undefined) firstStart[m] = total;
    total += measureLengths[m] ?? 0;
  }
  // A measure that is never played (after a Fine, or skipped by an ending) points at the previous one.
  const measureStartBeats: number[] = [];
  for (let m = 0; m < measureCount; m++) {
    const start = firstStart[m] ?? measureStartBeats[m - 1] ?? 0;
    measureStartBeats.push(start);
  }

  const beatStarts: BeatStart[] = [];
  order.forEach((m, slot) => {
    const start = slotStarts[slot] ?? 0;
    const length = measureLengths[m] ?? 0;
    // The part with the most beat cells in this measure: a bar read as written can be longer in one part (D-090).
    let source: Measure | undefined;
    for (const p of score.parts) {
      const candidate = p.measures[m];
      if (candidate !== undefined && (source === undefined || candidate.beatCells.length > source.beatCells.length)) source = candidate;
    }
    if (source === undefined) return;
    for (const cell of source.beatCells) {
      const cellStart = cellStartBeat(source, cell.beatIndex);
      if (cellStart < length - EPSILON) {
        beatStarts.push({ measureIndex: m, beatIndex: cell.beatIndex, startBeat: start + cellStart });
      }
    }
  });

  const parts: PartTimeline[] = score.parts.map((part, partIndex) => {
    // Written pitch + the part's own transposition (D-050) + the user's shift, added exactly once here.
    const transpose = userTranspose + soundingOffset(part);
    const notes: TimelineNote[] = [];
    // The notes that a following tieStop may extend, each with the pitch it has to match (one per tied tone).
    let open: OpenTie[] = [];
    // The event before the current one in this part, across barlines (for continuesTie).
    let previous: ScoreEvent | null = null;

    for (const [slot, measureIndex] of order.entries()) {
      const measure = part.measures[measureIndex];
      if (measure === undefined) continue;
      const measureStart = slotStarts[slot] ?? 0;
      let ticks = 0;
      for (const cell of measure.beatCells) {
        for (const event of cell.events) {
          const startBeat = measureStart + ticksToBeats(ticks, measure);
          const lengthBeats = ticksToBeats(event.durationTicks, measure);
          ticks += event.durationTicks;
          if (event.kind !== 'note') {
            // A rest breaks any open tie chain. Unresolved time (D-044) also breaks it and plays
            // nothing, because what the voice does there is unknown; the view reports it as such.
            open = [];
            previous = event;
            continue;
          }
          // The view shows "tied" by the same rule (music/ties.ts), so display and playback agree.
          open = placeNote(notes, open, previous, event, startBeat, lengthBeats, measureIndex, cell.beatIndex, transpose);
          previous = event;
        }
      }
    }
    markRepeats(notes);
    return { partIndex, notes };
  });

  const timeline: Timeline = { parts, measureStartBeats, totalBeats: total, beatStarts };
  // Only a score that navigates carries the order; a plain one keeps the exact shape it always had.
  if (navigated) {
    timeline.playOrder = order;
    timeline.slotStartBeats = slotStarts;
  }
  return timeline;
}

/** Flags each note that is followed at once by a note of the same pitch in the part (a repeated note). */
function markRepeats(notes: TimelineNote[]): void {
  const tolerance = 1e-9;
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    if (note === undefined) continue;
    const end = note.startBeat + note.lengthBeats;
    for (let j = i + 1; j < notes.length; j++) {
      const other = notes[j];
      if (other === undefined || other.startBeat > end + tolerance) break;
      if (Math.abs(other.startBeat - end) <= tolerance && other.frequency === note.frequency) {
        note.repeatsNext = true;
        break;
      }
    }
  }
}

interface OpenTie {
  note: TimelineNote;
  pitch: Pitch;
}

/**
 * Adds one timeline note for each tone of the event (D-048; a single note has one tone), in file
 * order, or extends the open tied note a tone continues (D-036 item 3). Returns the next open ties.
 */
function placeNote(
  notes: TimelineNote[],
  open: OpenTie[],
  previous: ScoreEvent | null,
  event: NoteEvent,
  startBeat: number,
  lengthBeats: number,
  measureIndex: number,
  beatIndex: number,
  transpose: number,
): OpenTie[] {
  const next: OpenTie[] = [];
  const used = new Set<OpenTie>();
  for (const tone of tonesOf(event)) {
    const joined = toneContinuesTie(previous, tone)
      ? open.find((o) => !used.has(o) && samePitch(o.pitch, tone.pitch))
      : undefined;
    let target: TimelineNote;
    if (joined !== undefined) {
      used.add(joined);
      target = joined.note;
      target.lengthBeats += lengthBeats;
    } else {
      target = { startBeat, lengthBeats, frequency: frequencyOf(tone.pitch, transpose), measureIndex, beatIndex };
      notes.push(target);
    }
    if (tone.tieStart) next.push({ note: target, pitch: tone.pitch });
  }
  return next;
}
