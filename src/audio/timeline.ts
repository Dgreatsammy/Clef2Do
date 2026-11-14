// Score -> timeline of sounding notes (playback spec Req 1; D-036 items 2-4). Pure: no DOM or Web Audio.
import { classifyTimeSignature } from '../music/rhythm/timeSignature.ts';
import type { Measure, NoteEvent, Pitch, Score } from '../music/types.ts';
import type { BeatStart, PartTimeline, Timeline, TimelineNote, TimelineOptions } from './types.ts';

const STEP_SEMITONES: Readonly<Record<Pitch['step'], number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Beats shorter than this are treated as zero when trimming short implicit measures. */
const EPSILON = 1e-9;

/** MIDI number, C4 = 60. May be fractional for microtonal alter values. */
export function midiNumber(pitch: Pitch): number {
  return (pitch.octave + 1) * 12 + STEP_SEMITONES[pitch.step] + pitch.alter;
}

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
  const quarterFactor = classifyTimeSignature(measure.timeSignature) === 'compound' ? 12 : 4;
  return (ticks * measure.timeSignature.beatType) / (measure.divisionsPerQuarter * quarterFactor);
}

/** Beats the measure occupies: its cell count, or the real content length for a short implicit measure. */
function measureLengthBeats(measure: Measure): number {
  const nominal = measure.beatCells.length;
  if (!measure.isImplicit) return nominal;
  let ticks = 0;
  for (const cell of measure.beatCells) for (const event of cell.events) ticks += event.durationTicks;
  return Math.min(nominal, ticksToBeats(ticks, measure));
}

function samePitch(a: Pitch, b: Pitch): boolean {
  return a.step === b.step && a.alter === b.alter && a.octave === b.octave;
}

export function buildTimeline(score: Score, options: TimelineOptions = {}): Timeline {
  const transpose = options.transposeSemitones ?? 0;
  const measureCount = score.parts.reduce((max, p) => Math.max(max, p.measures.length), 0);

  // Measure lengths are the longest across parts, so every part shares one measure grid.
  const measureStartBeats: number[] = [];
  const measureLengths: number[] = [];
  let total = 0;
  for (let m = 0; m < measureCount; m++) {
    let length = 0;
    for (const part of score.parts) {
      const measure = part.measures[m];
      if (measure !== undefined) length = Math.max(length, measureLengthBeats(measure));
    }
    measureStartBeats.push(total);
    measureLengths.push(length);
    total += length;
  }

  const beatStarts: BeatStart[] = [];
  for (let m = 0; m < measureCount; m++) {
    const start = measureStartBeats[m] ?? 0;
    const length = measureLengths[m] ?? 0;
    const source = score.parts.map((p) => p.measures[m]).find((x) => x !== undefined);
    if (source === undefined) continue;
    for (const cell of source.beatCells) {
      if (cell.beatIndex < length - EPSILON) {
        beatStarts.push({ measureIndex: m, beatIndex: cell.beatIndex, startBeat: start + cell.beatIndex });
      }
    }
  }

  const parts: PartTimeline[] = score.parts.map((part, partIndex) => {
    const notes: TimelineNote[] = [];
    // The note that a following tieStop may extend, with the pitch it has to match.
    let open: { note: TimelineNote; pitch: Pitch } | null = null;

    part.measures.forEach((measure, measureIndex) => {
      const measureStart = measureStartBeats[measureIndex] ?? 0;
      let ticks = 0;
      for (const cell of measure.beatCells) {
        for (const event of cell.events) {
          const startBeat = measureStart + ticksToBeats(ticks, measure);
          const lengthBeats = ticksToBeats(event.durationTicks, measure);
          ticks += event.durationTicks;
          if (event.kind === 'rest') {
            open = null; // a rest breaks any open tie chain
            continue;
          }
          open = placeNote(notes, open, event, startBeat, lengthBeats, measureIndex, cell.beatIndex, transpose);
        }
      }
    });
    return { partIndex, notes };
  });

  return { parts, measureStartBeats, totalBeats: total, beatStarts };
}

/**
 * Adds a note, or extends the open tied note (D-036 item 3). A tieStop only extends a note that is
 * open with the same pitch; otherwise it starts a new note. Returns the next open tie, if any.
 */
function placeNote(
  notes: TimelineNote[],
  open: { note: TimelineNote; pitch: Pitch } | null,
  event: NoteEvent,
  startBeat: number,
  lengthBeats: number,
  measureIndex: number,
  beatIndex: number,
  transpose: number,
): { note: TimelineNote; pitch: Pitch } | null {
  let target: TimelineNote;
  if (event.tieStop && open !== null && samePitch(open.pitch, event.pitch)) {
    target = open.note;
    target.lengthBeats += lengthBeats;
  } else {
    target = { startBeat, lengthBeats, frequency: frequencyOf(event.pitch, transpose), measureIndex, beatIndex };
    notes.push(target);
  }
  return event.tieStart ? { note: target, pitch: event.pitch } : null;
}
