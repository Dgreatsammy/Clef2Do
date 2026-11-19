// The editable melody (D-065): a list of notes and rests on a sixteenth-note grid, plus the pure
// edit operations the UI uses. Kept free of audio and DOM so a later harmonisation feature can
// take a `Melody` as its input.
import type { NoteEvent } from './segment.ts';

/** Grid unit: one sixteenth note. A quarter-note beat is 4 steps. */
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_MEASURE = 16; // 4/4
export const MAX_STEPS = 32;
export const MIN_MIDI = 36;
export const MAX_MIDI = 96;

export interface MelodyNote {
  /** Stable key for lists in the UI. */
  id: number;
  /** MIDI note number, or null for a rest. */
  midi: number | null;
  /** Length in sixteenths, 1..MAX_STEPS. */
  steps: number;
}

export interface Melody {
  bpm: number;
  notes: MelodyNote[];
}

/** Silences shorter than this between two notes are part of the first note, not a rest. */
export const LEGATO_GAP_SEC = 0.15;

export const DEFAULT_BPM = 80;
export const MIN_BPM = 40;
export const MAX_BPM = 200;

let nextId = 1;
export function newId(): number {
  return nextId++;
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/**
 * Quantises note events to the sixteenth grid at `bpm`. Leading silence is dropped (the first note
 * starts the melody). Gaps of at least one step and at least LEGATO_GAP_SEC become rests; smaller gaps and overlaps
 * are absorbed by the earlier note. Every note is at least one step long.
 */
export function quantise(events: readonly NoteEvent[], bpm: number): Melody {
  const tempo = clamp(Math.round(bpm), MIN_BPM, MAX_BPM);
  const stepSec = 60 / tempo / STEPS_PER_BEAT;
  const first = events[0];
  if (first === undefined) return { bpm: tempo, notes: [] };
  const origin = first.startSec;
  const notes: MelodyNote[] = [];
  let cursor = 0; // step reached so far
  events.forEach((event, i) => {
    let start = Math.round((event.startSec - origin) / stepSec);
    if (start < cursor) start = cursor;
    if (start > cursor) notes.push({ id: newId(), midi: null, steps: start - cursor });
    const next = events[i + 1];
    let end = Math.round((event.endSec - origin) / stepSec);
    if (next !== undefined) {
      const nextStart = Math.round((next.startSec - origin) / stepSec);
      // The dip between two legato notes (a consonant, a breath-less change of pitch) is not a rest:
      // a gap shorter than LEGATO_GAP_SEC, or under one step, is absorbed by the earlier note.
      if (next.startSec - event.endSec < LEGATO_GAP_SEC || nextStart - end < 1) end = Math.max(end, nextStart);
    }
    if (end <= start) end = start + 1;
    notes.push({ id: newId(), midi: event.midi, steps: end - start });
    cursor = end;
  });
  return { bpm: tempo, notes: splitLong(notes) };
}

/** A note longer than MAX_STEPS is split into repeated notes of the same pitch only for rests; pitched notes are capped. */
function splitLong(notes: MelodyNote[]): MelodyNote[] {
  const out: MelodyNote[] = [];
  for (const note of notes) {
    let left = note.steps;
    let first = true;
    while (left > 0) {
      const part = Math.min(left, MAX_STEPS);
      out.push(first ? { ...note, steps: part } : { id: newId(), midi: note.midi, steps: part });
      first = false;
      left -= part;
    }
  }
  return out;
}

/** Re-quantises the same notes for a new tempo is not meaningful once edited; the tempo only changes playback. */
export function withTempo(melody: Melody, bpm: number): Melody {
  return { ...melody, bpm: clamp(Math.round(bpm), MIN_BPM, MAX_BPM) };
}

export function setPitch(melody: Melody, id: number, midi: number | null): Melody {
  const value = midi === null ? null : clamp(Math.round(midi), MIN_MIDI, MAX_MIDI);
  return { ...melody, notes: melody.notes.map((n) => (n.id === id ? { ...n, midi: value } : n)) };
}

/** Moves a pitched note by semitones; rests are unchanged. */
export function shiftPitch(melody: Melody, id: number, semitones: number): Melody {
  return {
    ...melody,
    notes: melody.notes.map((n) =>
      n.id === id && n.midi !== null ? { ...n, midi: clamp(n.midi + semitones, MIN_MIDI, MAX_MIDI) } : n,
    ),
  };
}

export function setSteps(melody: Melody, id: number, steps: number): Melody {
  const value = clamp(Math.round(steps), 1, MAX_STEPS);
  return { ...melody, notes: melody.notes.map((n) => (n.id === id ? { ...n, steps: value } : n)) };
}

export function removeNote(melody: Melody, id: number): Melody {
  return { ...melody, notes: melody.notes.filter((n) => n.id !== id) };
}

/** Inserts a copy of the note (or a quarter-note middle C when the list is empty) after `id`. */
export function addNoteAfter(melody: Melody, id: number | null): Melody {
  const index = id === null ? -1 : melody.notes.findIndex((n) => n.id === id);
  const basis = index >= 0 ? melody.notes[index] : undefined;
  const added: MelodyNote = { id: newId(), midi: basis?.midi ?? 60, steps: basis?.steps ?? STEPS_PER_BEAT };
  const notes = [...melody.notes];
  notes.splice(index + 1, 0, added);
  return { ...melody, notes };
}

/** Moves every pitched note by whole semitones (for example 12 when the singer sang an octave low). */
export function transposeAll(melody: Melody, semitones: number): Melody {
  return {
    ...melody,
    notes: melody.notes.map((n) => (n.midi === null ? n : { ...n, midi: clamp(n.midi + semitones, MIN_MIDI, MAX_MIDI) })),
  };
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** "C4", "F#3": scientific pitch name (middle C = C4). */
export function midiName(midi: number): string {
  return `${NAMES[((midi % 12) + 12) % 12]}${String(Math.floor(midi / 12) - 1)}`;
}

/** Whole-step list for the duration selector. */
export const DURATION_CHOICES: readonly { steps: number; label: string }[] = [
  { steps: 1, label: 'Sixteenth' },
  { steps: 2, label: 'Eighth' },
  { steps: 3, label: 'Dotted eighth' },
  { steps: 4, label: 'Quarter' },
  { steps: 6, label: 'Dotted quarter' },
  { steps: 8, label: 'Half' },
  { steps: 12, label: 'Dotted half' },
  { steps: 16, label: 'Whole' },
];

export function durationLabel(steps: number): string {
  return DURATION_CHOICES.find((c) => c.steps === steps)?.label ?? `${String(steps)} sixteenths`;
}

/**
 * A starting tempo guess: the median sung note length is taken as one beat, and the tempo is folded
 * into 66..131 bpm. A guess only; the singer can change it before the notes are detected again.
 */
export function estimateTempo(events: readonly NoteEvent[]): number {
  if (events.length === 0) return DEFAULT_BPM;
  const lengths = events.map((e) => e.endSec - e.startSec).sort((a, b) => a - b);
  const median = lengths[lengths.length >> 1]!;
  let bpm = 60 / Math.max(0.05, median);
  while (bpm >= 132) bpm /= 2;
  while (bpm < 66) bpm *= 2;
  return clamp(Math.round(bpm), MIN_BPM, MAX_BPM);
}
