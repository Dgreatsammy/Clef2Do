// Slur spans of one voice (D-111). Pure: no DOM or Web Audio.
// A slur is a playback phrase mark. It is kept apart from ties: it never changes a pitch or a duration, and a tie is read from the
// `tie` flags only. Starts and stops are paired by number within the part (a part is one voice, D-042), across barlines and across
// the two staves of a voice that moves between them (D4). A mark with no partner is ignored and counted, never an error.
import type { NoteEvent, Part, ScoreEvent } from './types.ts';

export interface SlurSpan {
  number: number;
  /** Position of the first note in the part's events, in written order (rests included). */
  startEvent: number;
  /** Position of the last note, same counting. */
  stopEvent: number;
}

export interface SlurAnalysis {
  spans: SlurSpan[];
  /** Starts never stopped, stops never started, and starts that restate an open number. Nothing is played or drawn for them. */
  ignored: number;
  /** The events of the part in written order, so a span's positions can be looked up. */
  events: ScoreEvent[];
}

/** Every event of the part in written order. */
export function flatEvents(part: Part): ScoreEvent[] {
  const out: ScoreEvent[] = [];
  for (const measure of part.measures) for (const cell of measure.beatCells) out.push(...cell.events);
  return out;
}

/** Pairs the slur marks of a part. A note that stops and starts the same number ends the old slur first. */
export function analyseSlurs(part: Part): SlurAnalysis {
  const events = flatEvents(part);
  const open = new Map<number, number>();
  const spans: SlurSpan[] = [];
  let ignored = 0;
  events.forEach((event, position) => {
    if (event.kind !== 'note' || event.slurs === undefined) return;
    for (const mark of event.slurs) {
      if (mark.type !== 'stop') continue;
      const start = open.get(mark.number);
      if (start === undefined) {
        ignored += 1;
      } else {
        open.delete(mark.number);
        spans.push({ number: mark.number, startEvent: start, stopEvent: position });
      }
    }
    for (const mark of event.slurs) {
      if (mark.type !== 'start') continue;
      // A second start of an open number: the first one never ended, so it is the one left without a partner.
      if (open.has(mark.number)) ignored += 1;
      open.set(mark.number, position);
    }
  });
  ignored += open.size;
  return { spans, ignored, events };
}

/**
 * The notes that are slurred into the note that follows them: inside a paired slur, not its last note, and followed at once by
 * another note (a rest between them ends the legato). A tie never makes a note slurred, and a slur never makes a tie.
 */
export function slurredIntoNext(analysis: SlurAnalysis): Set<NoteEvent> {
  const out = new Set<NoteEvent>();
  for (const span of analysis.spans) {
    for (let i = span.startEvent; i < span.stopEvent; i++) {
      const event = analysis.events[i];
      const next = analysis.events[i + 1];
      if (event?.kind === 'note' && next?.kind === 'note') out.add(event);
    }
  }
  return out;
}
