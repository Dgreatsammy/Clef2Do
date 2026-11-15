import { describe, it, expect } from 'vitest';
import type { BeatCell, Measure, NoteEvent, Part, Pitch, RestEvent, Score, TimeSignature } from '../../music/types.ts';
import { buildTimeline, frequencyOf, midiNumber } from '../timeline.ts';

/** Asserts |a - b| < 1e-9. */
function near(a: number, b: number): void {
  expect(Math.abs(a - b)).toBeLessThan(1e-9);
}

type Spec = { p: string; t: number; tie?: 'start' | 'stop' | 'both' } | { r: true; t: number };

function pitch(text: string): Pitch {
  const match = /^([A-G])([#b]?)(\d)$/.exec(text);
  if (match === null) throw new Error(`bad pitch ${text}`);
  const step = match[1] as Pitch['step'];
  const alter = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  return { step, alter, octave: Number(match[3]) };
}

function note(spec: { p: string; t: number; tie?: 'start' | 'stop' | 'both' }): NoteEvent {
  return {
    kind: 'note',
    pitch: pitch(spec.p),
    durationTicks: spec.t,
    durationType: 'quarter',
    dotCount: 0,
    tieStart: spec.tie === 'start' || spec.tie === 'both',
    tieStop: spec.tie === 'stop' || spec.tie === 'both',
    lyrics: [],
  };
}

function rest(t: number): RestEvent {
  return { kind: 'rest', durationTicks: t, durationType: 'quarter', dotCount: 0 };
}

/**
 * Builds a measure. `cells` lists, per beat cell, the events that start in it (as the real grid does).
 */
function measure(
  cells: Spec[][],
  options: { divisions?: number; time?: TimeSignature; implicit?: boolean; number?: string } = {},
): Measure {
  const beatCells: BeatCell[] = cells.map((specs, beatIndex) => ({
    beatIndex,
    events: specs.map((s) => ('r' in s ? rest(s.t) : note(s))),
    isContinuation: false,
    originBeatIndex: null,
    isTieContinuation: false,
    isRest: false,
  }));
  return {
    number: options.number ?? '1',
    isImplicit: options.implicit === true,
    divisionsPerQuarter: options.divisions ?? 1,
    activeKey: { fifths: 0, mode: 'major' },
    timeSignature: options.time ?? { beats: 4, beatType: 4 },
    beatCells,
  };
}

function part(measures: Measure[]): Part {
  return { id: 'P1', name: 'Part', voice: null, split: null, measures };
}

function score(...parts: Part[]): Score {
  return { title: null, repeatMeasures: [], parts };
}

describe('frequencies', () => {
  it('maps pitches to MIDI numbers with C4 = 60', () => {
    expect(midiNumber(pitch('C4'))).toBe(60);
    expect(midiNumber(pitch('A4'))).toBe(69);
    expect(midiNumber(pitch('F#3'))).toBe(54);
    expect(midiNumber(pitch('Bb2'))).toBe(46);
  });

  it('uses A4 = 440 Hz in equal temperament', () => {
    near(frequencyOf(pitch('A4'), 0), 440);
    near(frequencyOf(pitch('A5'), 0), 880);
    near(frequencyOf(pitch('A3'), 0), 220);
    expect(Math.abs(frequencyOf(pitch('C4'), 0) - 261.6256)).toBeLessThan(0.001);
  });

  it('applies transposition in semitones', () => {
    near(frequencyOf(pitch('A4'), 12), 880);
    near(frequencyOf(pitch('A4'), -12), 220);
    const timeline = buildTimeline(score(part([measure([[{ p: 'A4', t: 1 }], [], [], []]), ])), { transposeSemitones: 12 });
    near(timeline.parts[0]?.notes[0]?.frequency ?? 0, 880);
  });
});

describe('buildTimeline in simple time', () => {
  const m1 = measure([[{ p: 'C4', t: 1 }], [{ p: 'D4', t: 1 }], [{ r: true, t: 1 }], [{ p: 'E4', t: 1 }]]);
  const m2 = measure([[{ p: 'F4', t: 4 }], [], [], []], { number: '2' });
  const timeline = buildTimeline(score(part([m1, m2])));

  it('places notes on the beat and advances time over rests', () => {
    const notes = timeline.parts[0]?.notes ?? [];
    expect(notes).toHaveLength(4);
    expect(notes.map((n) => n.startBeat)).toEqual([0, 1, 3, 4]);
    expect(notes.map((n) => n.lengthBeats)).toEqual([1, 1, 1, 4]);
  });

  it('gives each note its measure and beat index', () => {
    const notes = timeline.parts[0]?.notes ?? [];
    expect(notes.map((n) => [n.measureIndex, n.beatIndex])).toEqual([
      [0, 0],
      [0, 1],
      [0, 3],
      [1, 0],
    ]);
  });

  it('gives measure starts, total and every beat cell', () => {
    expect(timeline.measureStartBeats).toEqual([0, 4]);
    expect(timeline.totalBeats).toBe(8);
    expect(timeline.beatStarts).toHaveLength(8);
    expect(timeline.beatStarts[5]).toEqual({ measureIndex: 1, beatIndex: 1, startBeat: 5 });
  });

  it('scales ticks by divisionsPerQuarter', () => {
    const t = buildTimeline(score(part([measure([[{ p: 'C4', t: 4 }, { p: 'D4', t: 4 }], [{ p: 'E4', t: 8 }], [], []], { divisions: 8 })])));
    const notes = t.parts[0]?.notes ?? [];
    expect(notes.map((n) => n.startBeat)).toEqual([0, 0.5, 1]);
    expect(notes.map((n) => n.lengthBeats)).toEqual([0.5, 0.5, 1]);
    expect(t.totalBeats).toBe(4);
  });

  it('uses the beat-type note as the beat in other simple time signatures', () => {
    // 2/2: one beat is a half note = 2 quarters; divisions 1 -> a whole-note measure is 2 beats.
    const t = buildTimeline(score(part([measure([[{ p: 'C4', t: 2 }], [{ p: 'D4', t: 2 }]], { time: { beats: 2, beatType: 2 } })])));
    expect((t.parts[0]?.notes ?? []).map((n) => n.lengthBeats)).toEqual([1, 1]);
    expect(t.totalBeats).toBe(2);
    // 5/8 (simple) with divisions 2: one beat is an eighth = 1 division.
    const e = buildTimeline(score(part([measure([[{ p: 'C4', t: 1 }], [{ p: 'D4', t: 2 }], [], [], []], { divisions: 2, time: { beats: 5, beatType: 8 } })])));
    expect((e.parts[0]?.notes ?? []).map((n) => [n.startBeat, n.lengthBeats])).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  it('keeps exact fractions for tuplet-like durations', () => {
    // Triplet eighths, divisions 3: each is 1 tick = 1/3 beat.
    const t = buildTimeline(score(part([measure([[{ p: 'C4', t: 1 }, { p: 'D4', t: 1 }, { p: 'E4', t: 1 }], [{ p: 'F4', t: 3 }], [{ r: true, t: 3 }], [{ r: true, t: 3 }]], { divisions: 3 })])));
    const notes = t.parts[0]?.notes ?? [];
    near(notes[1]?.startBeat ?? 0, 1 / 3);
    near(notes[2]?.startBeat ?? 0, 2 / 3);
    near(notes[3]?.startBeat ?? 0, 1);
    near(t.totalBeats, 4);
  });
});

describe('buildTimeline in compound time', () => {
  it('counts a dotted-quarter group as one beat in 6/8', () => {
    // divisions 2: eighth = 1, dotted quarter = 3. Measure = 6 ticks = 2 beats.
    const m = measure([[{ p: 'C4', t: 1 }, { p: 'D4', t: 1 }, { p: 'E4', t: 1 }], [{ p: 'F4', t: 3 }]], {
      divisions: 2,
      time: { beats: 6, beatType: 8 },
    });
    const t = buildTimeline(score(part([m])));
    const notes = t.parts[0]?.notes ?? [];
    expect(t.totalBeats).toBe(2);
    expect(t.beatStarts).toHaveLength(2);
    near(notes[1]?.startBeat ?? 0, 1 / 3);
    near(notes[2]?.startBeat ?? 0, 2 / 3);
    expect(notes[3]?.startBeat).toBe(1);
    expect(notes[3]?.lengthBeats).toBe(1);
    expect(notes[3]?.beatIndex).toBe(1);
  });

  it('handles 12/8 with four beats', () => {
    const m = measure([[{ p: 'C4', t: 3 }], [{ p: 'D4', t: 3 }], [{ p: 'E4', t: 6 }], []], {
      divisions: 2,
      time: { beats: 12, beatType: 8 },
    });
    const t = buildTimeline(score(part([m])));
    expect(t.totalBeats).toBe(4);
    expect((t.parts[0]?.notes ?? []).map((n) => [n.startBeat, n.lengthBeats])).toEqual([
      [0, 1],
      [1, 1],
      [2, 2],
    ]);
  });
});

describe('ties', () => {
  it('merges a tie across a bar line into one note', () => {
    const m1 = measure([[{ p: 'C4', t: 3 }], [], [], [{ p: 'G4', t: 1, tie: 'start' }]]);
    const m2 = measure([[{ p: 'G4', t: 2, tie: 'stop' }], [], [{ p: 'A4', t: 2 }], []], { number: '2' });
    const notes = buildTimeline(score(part([m1, m2]))).parts[0]?.notes ?? [];
    expect(notes).toHaveLength(3);
    expect(notes[1]).toMatchObject({ startBeat: 3, lengthBeats: 3, measureIndex: 0, beatIndex: 3 });
    expect(notes[2]?.startBeat).toBe(6);
    expect(notes[0]?.lengthBeats).toBe(3);
  });

  it('merges a chain of three tied notes', () => {
    const m1 = measure([[{ p: 'C4', t: 4, tie: 'start' }], [], [], []]);
    const m2 = measure([[{ p: 'C4', t: 4, tie: 'both' }], [], [], []]);
    const m3 = measure([[{ p: 'C4', t: 2, tie: 'stop' }], [], [{ r: true, t: 2 }], []]);
    const notes = buildTimeline(score(part([m1, m2, m3]))).parts[0]?.notes ?? [];
    expect(notes).toHaveLength(1);
    expect(notes[0]?.lengthBeats).toBe(10);
  });

  it('starts a new note for a tieStop without an open tie', () => {
    const m = measure([[{ p: 'C4', t: 1 }], [{ p: 'C4', t: 1, tie: 'stop' }], [], []]);
    const notes = buildTimeline(score(part([m]))).parts[0]?.notes ?? [];
    expect(notes).toHaveLength(2);
    expect(notes[1]).toMatchObject({ startBeat: 1, lengthBeats: 1 });
  });

  it('does not join a tie to a different pitch', () => {
    const m = measure([[{ p: 'C4', t: 1, tie: 'start' }], [{ p: 'D4', t: 1, tie: 'stop' }], [], []]);
    expect(buildTimeline(score(part([m]))).parts[0]?.notes).toHaveLength(2);
  });

  it('ends a chain at a rest', () => {
    const m = measure([[{ p: 'C4', t: 1, tie: 'start' }], [{ r: true, t: 1 }], [{ p: 'C4', t: 1, tie: 'stop' }], []]);
    expect(buildTimeline(score(part([m]))).parts[0]?.notes).toHaveLength(2);
  });

  it('does not extend a note whose tie was not continued', () => {
    const m = measure([[{ p: 'C4', t: 1, tie: 'start' }], [{ p: 'C4', t: 1 }], [{ p: 'C4', t: 1, tie: 'stop' }], []]);
    const notes = buildTimeline(score(part([m]))).parts[0]?.notes ?? [];
    expect(notes.map((n) => n.lengthBeats)).toEqual([1, 1, 1]);
  });
});

describe('measure grid', () => {
  it('trims a short implicit measure to its real length', () => {
    const pickup = measure([[{ p: 'G4', t: 1 }], [], [], []], { implicit: true, number: '0' });
    const full = measure([[{ p: 'C5', t: 4 }], [], [], []]);
    const t = buildTimeline(score(part([pickup, full])));
    expect(t.measureStartBeats).toEqual([0, 1]);
    expect(t.totalBeats).toBe(5);
    expect(t.beatStarts.filter((b) => b.measureIndex === 0)).toHaveLength(1);
    expect(t.parts[0]?.notes[1]?.startBeat).toBe(1);
  });

  it('keeps one partIndex per part and handles parts of different length', () => {
    const a = part([measure([[{ p: 'C4', t: 4 }], [], [], []]), measure([[{ p: 'D4', t: 4 }], [], [], []])]);
    const b = part([measure([[{ p: 'E4', t: 4 }], [], [], []])]);
    const t = buildTimeline(score(a, b));
    expect(t.parts.map((p) => p.partIndex)).toEqual([0, 1]);
    expect(t.parts[0]?.notes).toHaveLength(2);
    expect(t.parts[1]?.notes).toHaveLength(1);
    expect(t.totalBeats).toBe(8);
  });

  it('returns an empty timeline for an empty score', () => {
    expect(buildTimeline(score())).toEqual({ parts: [], measureStartBeats: [], totalBeats: 0, beatStarts: [] });
  });
});
