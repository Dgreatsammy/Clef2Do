// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  addNoteAfter, estimateTempo, durationLabel, midiName, quantise, removeNote, setPitch, setSteps, shiftPitch, transposeAll, withTempo,
} from '../melody.ts';
import type { Melody } from '../melody.ts';
import { melodyTimeline } from '../playback.ts';
import { melodyToMusicXml, suggestKey, tonicOf } from '../toMusicXml.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import type { Score } from '../../music/types.ts';
import { runImportPipeline } from '../../import/pipeline.ts';
import { analyse } from '../segment.ts';
import { melody as synth, SR } from './signals.ts';
import type { Step } from './signals.ts';

const ev = (startSec: number, endSec: number, midi: number) => ({ startSec, endSec, midi, exactMidi: midi });
// 120 bpm: a sixteenth is 0.125 s.
describe('quantise', () => {
  it('puts onsets and lengths on the sixteenth grid and drops leading silence', () => {
    const m = quantise([ev(1.02, 1.5, 60), ev(1.5, 2.5, 62)], 120);
    expect(m.notes.map((n) => [n.midi, n.steps])).toEqual([[60, 4], [62, 8]]);
  });
  it('turns a real pause into a rest and absorbs a tiny gap', () => {
    const m = quantise([ev(0, 0.5, 60), ev(1.0, 1.5, 62), ev(1.55, 2, 64)], 120);
    expect(m.notes.map((n) => [n.midi, n.steps])).toEqual([[60, 4], [null, 4], [62, 4], [64, 4]]);
  });
  it('does not turn the 0.1 s dip between legato notes into a rest, but keeps a 0.2 s pause', () => {
    expect(quantise([ev(0, 0.5, 60), ev(0.6, 1.1, 62)], 120).notes.map((n) => n.midi)).toEqual([60, 62]);
    expect(quantise([ev(0, 0.5, 60), ev(0.7, 1.2, 62)], 120).notes.map((n) => n.midi)).toEqual([60, null, 62]);
  });
  it('gives every note at least one step and returns nothing for no events', () => {
    expect(quantise([ev(0, 0.01, 60)], 120).notes.map((n) => n.steps)).toEqual([1]);
    expect(quantise([], 120).notes).toEqual([]);
  });
  it('clamps the tempo and caps very long notes', () => {
    expect(quantise([], 5).bpm).toBe(40);
    expect(quantise([], 999).bpm).toBe(200);
    const long = quantise([ev(0, 20, 60)], 120);
    expect(long.notes.every((n) => n.steps <= 32)).toBe(true);
    expect(long.notes.reduce((s, n) => s + n.steps, 0)).toBe(160);
  });
});

const base: Melody = {
  bpm: 100,
  notes: [{ id: 1, midi: 60, steps: 4 }, { id: 2, midi: null, steps: 2 }, { id: 3, midi: 64, steps: 6 }],
};

describe('editing', () => {
  it('changes pitch, shifts it, clamps it and leaves rests alone', () => {
    expect(setPitch(base, 1, 62).notes[0]!.midi).toBe(62);
    expect(setPitch(base, 1, 500).notes[0]!.midi).toBe(96);
    expect(setPitch(base, 2, 62).notes[1]!.midi).toBe(62);
    expect(setPitch(base, 3, null).notes[2]!.midi).toBeNull();
    expect(shiftPitch(base, 3, -1).notes[2]!.midi).toBe(63);
    expect(shiftPitch(base, 2, 5).notes[1]!.midi).toBeNull();
  });
  it('changes length within 1..32 and does not mutate the input', () => {
    expect(setSteps(base, 1, 8).notes[0]!.steps).toBe(8);
    expect(setSteps(base, 1, 0).notes[0]!.steps).toBe(1);
    expect(setSteps(base, 1, 99).notes[0]!.steps).toBe(32);
    expect(base.notes[0]!.steps).toBe(4);
  });
  it('removes and adds notes', () => {
    expect(removeNote(base, 2).notes.map((n) => n.id)).toEqual([1, 3]);
    const added = addNoteAfter(base, 1);
    expect(added.notes).toHaveLength(4);
    expect(added.notes[1]).toMatchObject({ midi: 60, steps: 4 });
    expect(addNoteAfter({ bpm: 80, notes: [] }, null).notes[0]).toMatchObject({ midi: 60, steps: 4 });
  });
  it('transposes all pitched notes and changes tempo within range', () => {
    expect(transposeAll(base, 12).notes.map((n) => n.midi)).toEqual([72, null, 76]);
    expect(withTempo(base, 1000).bpm).toBe(200);
  });
  it('names pitches and durations', () => {
    expect(midiName(60)).toBe('C4');
    expect(midiName(70)).toBe('A#4');
    expect(durationLabel(4)).toBe('Quarter');
    expect(durationLabel(5)).toBe('5 sixteenths');
  });
});

describe('melodyTimeline', () => {
  it('describes notes in beats with rests as gaps, for the existing playback engine', () => {
    const t = melodyTimeline(base);
    expect(t.parts[0]!.notes).toHaveLength(2);
    expect(t.parts[0]!.notes[1]).toMatchObject({ startBeat: 1.5, lengthBeats: 1.5, measureIndex: 0, beatIndex: 1 });
    expect(t.parts[0]!.notes[0]!.frequency).toBeCloseTo(261.63, 1);
    expect(t.totalBeats).toBe(3);
    expect(t.measureStartBeats).toEqual([0]);
    expect(t.beatStarts).toHaveLength(4);
  });
});

describe('suggestKey', () => {
  it('picks the key that fits, preferring fewer accidentals', () => {
    const m = (...midis: number[]): Melody => ({ bpm: 80, notes: midis.map((midi, i) => ({ id: i, midi, steps: 4 })) });
    expect(suggestKey(m(60, 62, 64, 65, 67))).toBe(0);
    expect(suggestKey(m(67, 69, 71, 72, 74, 66))).toBe(1);
    expect(suggestKey(m(65, 67, 69, 70, 72))).toBe(-1);
    expect(suggestKey({ bpm: 80, notes: [] })).toBe(0);
    expect(tonicOf(2)).toBe(2);
    expect(tonicOf(-1)).toBe(5);
  });
});

const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function soundingMidi(score: Score): number[] {
  const out: number[] = [];
  for (const measure of score.parts[0]!.measures)
    for (const cell of measure.beatCells)
      for (const event of cell.events)
        if (event.kind === 'note' && !event.tieStop) out.push(12 * (event.pitch.octave + 1) + SEMITONE[event.pitch.step]! + event.pitch.alter);
  return out;
}

async function roundTrip(m: Melody, fifths?: number) {
  const xml = melodyToMusicXml(m, fifths === undefined ? { title: 'Test & <tune>' } : { title: 'Test', fifths });
  const result = await runImportPipeline(new File([xml], 'melody.musicxml', { type: 'application/xml' }));
  return { xml, result };
}

describe('MusicXML export re-imports through the normal pipeline', () => {
  it('a simple melody becomes one part with the same notes', async () => {
    const m: Melody = {
      bpm: 90,
      notes: [60, 62, 64, 65, 67, 69, 71, 72].map((midi, i) => ({ id: i, midi, steps: 4 })),
    };
    const { result } = await roundTrip(m);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const score = result.value;
    expect(score.parts).toHaveLength(1);
    expect(score.parts[0]!.measures).toHaveLength(2);
    expect(soundingMidi(score)).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
    // The normal score view builds from it, with no skipped-note or timing notices.
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    expect(view.measures).toHaveLength(2);
    expect(view.notices.filter((n) => n.level === 'warning')).toEqual([]);
  });

  it('escapes the title and survives rests, dotted notes, ties across barlines and accidentals', async () => {
    const m: Melody = {
      bpm: 80,
      notes: [
        { id: 1, midi: 61, steps: 6 },
        { id: 2, midi: null, steps: 3 },
        { id: 3, midi: 66, steps: 5 },
        { id: 4, midi: 70, steps: 12 }, // crosses the first barline
        { id: 5, midi: 58, steps: 1 },
        { id: 6, midi: null, steps: 20 }, // rest across two barlines
        { id: 7, midi: 72, steps: 32 },
      ],
    };
    const { xml, result } = await roundTrip(m);
    expect(xml).toContain('Test &amp; &lt;tune&gt;');
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.parts[0]!.measures.length).toBe(Math.ceil((6 + 3 + 5 + 12 + 1 + 20 + 32) / 16));
    // Tied pieces are separate note events; the first piece of each note keeps its pitch.
    expect(new Set(soundingMidi(result.value))).toEqual(new Set([61, 66, 70, 58, 72]));
  });

  it.each([-5, -2, 0, 3, 6])('writes key signature %i and the file imports', async (fifths) => {
    const m: Melody = { bpm: 80, notes: [{ id: 1, midi: 61, steps: 4 }, { id: 2, midi: 70, steps: 4 }] };
    const { result } = await roundTrip(m, fifths);
    expect(result.ok).toBe(true);
  });

  it('does not claim a mode: the guessed key is exported without <mode> and shown as "mode not specified"', async () => {
    const m: Melody = { bpm: 80, notes: [67, 69, 71, 72, 74].map((midi, i) => ({ id: i, midi, steps: 4 })) };
    const { xml, result } = await roundTrip(m, 1);
    expect(xml).not.toContain('<mode>');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const view = buildScoreView(result.value, solfaForScore(result.value), DEFAULT_CONVENTIONS);
    expect(JSON.stringify(view)).toContain('mode not specified');
    expect(JSON.stringify(view)).not.toContain('G major');
  });

  it('an empty melody still imports (one measure of rest)', async () => {
    const { result } = await roundTrip({ bpm: 80, notes: [] });
    expect(result.ok).toBe(true);
  });

  it('a melody ending mid-measure is completed with rests', async () => {
    const { xml, result } = await roundTrip({ bpm: 80, notes: [{ id: 1, midi: 60, steps: 5 }] });
    expect(result.ok).toBe(true);
    const durations = [...xml.matchAll(/<duration>(\d+)<\/duration>/g)].map((x) => Number(x[1]));
    expect(durations.reduce((a, b) => a + b, 0)).toBe(16);
  });

  it('keeps the pitches: sung, transcribed, exported, re-imported', async () => {
    const steps: Step[] = [
      { midi: 60, seconds: 0.5 }, { midi: 64, seconds: 0.5 }, { midi: 67, seconds: 1 }, { midi: null, seconds: 0.5 }, { midi: 72, seconds: 1 },
    ];
    const events = analyse(synth(steps), SR).events;
    const m = quantise(events, 120);
    expect(m.notes.map((n) => [n.midi, n.steps])).toEqual([[60, 4], [64, 4], [67, 8], [null, 4], [72, 8]]);
    const { xml, result } = await roundTrip(m);
    expect(result.ok).toBe(true);
    expect([...xml.matchAll(/<step>(\w)<\/step>(?:<alter>-?\d<\/alter>)?<octave>(\d)<\/octave>/g)].map((x) => x[1]! + x[2]!)).toEqual([
      'C4', 'E4', 'G4', 'C5',
    ]);
  });
});

describe('estimateTempo', () => {
  const lengths = (...l: number[]) => l.map((len, i) => ev(i, i + len, 60));
  it('treats the median note length as a beat and folds into 66..131 bpm', () => {
    expect(estimateTempo(lengths(0.5, 0.5, 0.5))).toBe(120);
    expect(estimateTempo(lengths(0.49, 0.5, 0.51))).toBe(120);
    expect(estimateTempo(lengths(1, 1, 1))).toBe(120);
    expect(estimateTempo(lengths(0.25, 0.25))).toBe(120);
    expect(estimateTempo(lengths(0.8))).toBe(75);
  });
  it('uses the default tempo when there are no notes', () => {
    expect(estimateTempo([])).toBe(80);
  });
});
