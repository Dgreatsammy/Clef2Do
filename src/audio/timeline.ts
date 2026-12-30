// Score -> timeline of sounding notes (playback spec Req 1; D-036 items 2-4). Pure: no DOM or Web Audio.
import { cellStarter, unitsPerBeat } from '../music/rhythm/timeSignature.ts';
import { midiNumber } from '../music/midi.ts';
import { samePitch, toneContinuesTie, tonesOf } from '../music/ties.ts';
import { analyseSlurs, slurredIntoNext } from '../music/slurs.ts';
import type { Measure, NoteEvent, Pitch, Score, ScoreEvent } from '../music/types.ts';
import { soundingOffset } from '../music/types.ts';
import { ACCENT_SIGN_FACTOR, buildCurve, clampGain } from './dynamics.ts';
import type { DynamicsCurve, PlacedDynamic } from './dynamics.ts';
import { playOrderOf } from './playOrder.ts';
import type { TempoPoint } from './tempoMap.ts';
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

/** Quarter notes in one displayed beat of the measure (1 in 4/4, 1.5 in 6/8, 2 in 3/2). */
function quartersPerBeat(measure: Measure): number {
  return (4 * unitsPerBeat(measure.timeSignature)) / measure.timeSignature.beatType;
}

/** The first part's measure `m` that exists (parts share one measure grid, so any part gives the same meter). */
function measureOf(score: Score, m: number): Measure | undefined {
  for (const part of score.parts) {
    const measure = part.measures[m];
    if (measure !== undefined) return measure;
  }
  return undefined;
}

/** Tempo markings of every part in written order, with their position in beats from their measure's start. The first part to state a position wins. */
function writtenTempos(score: Score, measureCount: number): { measure: number; beat: number; qpm: number }[] {
  const out: { measure: number; beat: number; qpm: number }[] = [];
  for (let m = 0; m < measureCount; m++) {
    const found: { beat: number; qpm: number }[] = [];
    for (const part of score.parts) {
      const measure = part.measures[m];
      if (measure?.tempos === undefined) continue;
      const perBeat = quartersPerBeat(measure);
      for (const t of measure.tempos) {
        const beat = t.quarters / perBeat;
        if (!found.some((f) => Math.abs(f.beat - beat) < 1e-9)) found.push({ beat, qpm: t.qpm });
      }
    }
    found.sort((a, b) => a.beat - b.beat);
    for (const f of found) out.push({ measure: m, ...f });
  }
  return out;
}

/**
 * The tempo map in play order (D-111): at the start of every pass over a measure the tempo in force at that place in the written score,
 * then the markings inside the measure. The tempo before the first marking is the first marking's. Absent when the score states no tempo.
 */
function tempoMapOf(score: Score, measureCount: number, order: readonly number[], slotStarts: readonly number[]): TempoPoint[] | undefined {
  const marks = writtenTempos(score, measureCount);
  const first = marks[0];
  if (first === undefined) return undefined;
  // The tempo in force (quarter notes per minute) at the start of each written measure.
  const atStart: number[] = [];
  let qpm = first.qpm;
  let next = 0;
  for (let m = 0; m < measureCount; m++) {
    atStart.push(qpm);
    while (marks[next] !== undefined && (marks[next] as { measure: number }).measure === m) {
      qpm = (marks[next] as { qpm: number }).qpm;
      next += 1;
    }
  }
  const points: TempoPoint[] = [];
  const add = (beat: number, bpm: number): void => {
    const last = points[points.length - 1];
    if (last !== undefined && Math.abs(last.beat - beat) < 1e-9) points.pop();
    const before = points[points.length - 1];
    if (before !== undefined && Math.abs(before.bpm - bpm) < 1e-9) return;
    points.push({ beat, bpm });
  };
  order.forEach((m, slot) => {
    const start = slotStarts[slot] ?? 0;
    const measure = measureOf(score, m);
    if (measure === undefined) return;
    const perBeat = quartersPerBeat(measure);
    add(start, (atStart[m] as number) / perBeat);
    for (const mark of marks) if (mark.measure === m) add(start + mark.beat, mark.qpm / perBeat);
  });
  return points;
}

/** Dynamics of every part as a curve over written beats. A part follows only the dynamics written for it, never another part's (D-111). */
function dynamicsOf(score: Score, writtenStart: readonly number[]): (DynamicsCurve | null)[] {
  return score.parts.map((part) => {
    const marks: PlacedDynamic[] = [];
    part.measures.forEach((measure, m) => {
      if (measure.dynamics === undefined) return;
      const perBeat = quartersPerBeat(measure);
      for (const d of measure.dynamics) marks.push({ at: (writtenStart[m] ?? 0) + d.quarters / perBeat, mark: d });
    });
    return buildCurve(marks);
  });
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

  const tempoMap = tempoMapOf(score, measureCount, order, slotStarts);
  // Start of each measure in the written score (no repeats): where dynamics are placed, whatever order the measures sound in.
  const writtenStart: number[] = [];
  let writtenTotal = 0;
  for (let m = 0; m < measureCount; m++) {
    writtenStart.push(writtenTotal);
    writtenTotal += measureLengths[m] ?? 0;
  }
  const curves = dynamicsOf(score, writtenStart);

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
    const curve = curves[partIndex] ?? null;
    const slurred = slurredIntoNext(analyseSlurs(part));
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
          const marking: Marking = {
            legato: slurred.has(event),
            ...(dynamicsFor(event, curve, (writtenStart[measureIndex] ?? 0) + (startBeat - measureStart), lengthBeats) ?? {}),
          };
          open = placeNote(notes, open, previous, event, startBeat, lengthBeats, measureIndex, cell.beatIndex, transpose, marking);
          previous = event;
        }
      }
    }
    markRepeats(notes);
    return { partIndex, notes };
  });

  const timeline: Timeline = { parts, measureStartBeats, totalBeats: total, beatStarts };
  if (tempoMap !== undefined) timeline.tempoMap = tempoMap;
  // The setting and the gain nodes exist only when some note really sounds different from a score without markings: a level other than
  // nominal, a change across the note, or an accent at its attack (a part marked only forte, or an accent sign that cannot rise, is not one).
  const changes = (n: TimelineNote): boolean => n.accent !== undefined || n.gainEnd !== undefined || (n.gain !== undefined && Math.abs(n.gain - 1) > 1e-3);
  if (parts.some((p) => p.notes.some(changes))) timeline.dynamics = true;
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

/** What one event adds to the timeline note it starts (D-111). Absent fields mean "as before". */
interface Marking {
  legato: boolean;
  staccato?: true;
  gain?: number;
  gainEnd?: number;
  accent?: number;
}

/**
 * The playback-only marks of a note event: its gain at the start and, when a wedge is under way, at its end; an accent from a sign or
 * from sf, sfz or fp; and staccato. A part with no dynamics and a note with no accent sign carries no gain, so it plays as before.
 */
function dynamicsFor(event: NoteEvent, curve: DynamicsCurve | null, writtenBeat: number, lengthBeats: number): Omit<Marking, 'legato'> | undefined {
  const out: Omit<Marking, 'legato'> = {};
  if (event.articulations?.includes('staccato') === true) out.staccato = true;
  const sign = event.articulations?.includes('accent') === true;
  if (curve === null && !sign) return out.staccato === true ? out : undefined;
  const base = curve === null ? 1 : curve.levelAt(writtenBeat);
  const end = curve === null ? base : curve.levelAt(writtenBeat + lengthBeats);
  out.gain = clampGain(base);
  if (Math.abs(end - base) > 1e-3) out.gainEnd = clampGain(end);
  const marked = curve?.accentAt(writtenBeat);
  const signed = sign ? clampGain(base * ACCENT_SIGN_FACTOR) : undefined;
  const peak = Math.max(marked ?? 0, signed ?? 0);
  if (peak > out.gain + 0.02) out.accent = peak;
  return out;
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
  marking: Marking,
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
      // The tied note now ends with this piece: its dynamics end there, its slur and staccato are the last piece's.
      if (marking.staccato) target.staccato = true;
      else delete target.staccato;
      if (target.gain !== undefined) {
        const end = marking.gainEnd ?? marking.gain;
        if (end !== undefined && Math.abs(end - target.gain) > 1e-3) target.gainEnd = end;
        else delete target.gainEnd;
      }
      if (marking.legato) target.legato = true;
      else delete target.legato;
    } else {
      target = { startBeat, lengthBeats, frequency: frequencyOf(tone.pitch, transpose), measureIndex, beatIndex };
      if (marking.legato) target.legato = true;
      if (marking.staccato) target.staccato = true;
      if (marking.gain !== undefined) target.gain = marking.gain;
      if (marking.gainEnd !== undefined) target.gainEnd = marking.gainEnd;
      if (marking.accent !== undefined) target.accent = marking.accent;
      notes.push(target);
    }
    if (tone.tieStart) next.push({ note: target, pitch: tone.pitch });
  }
  return next;
}
