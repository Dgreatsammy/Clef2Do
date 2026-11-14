// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import { solfaForScore } from '../solfa/convert.ts';
import { LETTERS, NATURAL_PITCH_CLASS } from '../solfa/majorKey.ts';
import { availableShifts, firstKeyOf, transposePitch, transposeScore } from '../transpose.ts';
import type { KeySignature, Measure, NoteEvent, Pitch, Score } from '../types.ts';

function note(step: Pitch['step'], alter = 0, octave = 4): NoteEvent {
  return {
    kind: 'note',
    pitch: { step, alter, octave },
    durationTicks: 1,
    durationType: 'quarter',
    dotCount: 0,
    tieStart: false,
    tieStop: false,
    lyrics: [{ text: 'la', syllabic: 'single', verse: 1 }],
  };
}

function measure(number: string, key: KeySignature, notes: NoteEvent[]): Measure {
  return {
    number,
    isImplicit: false,
    divisionsPerQuarter: 1,
    activeKey: key,
    timeSignature: { beats: 4, beatType: 4 },
    beatCells: notes.map((n, i) => ({
      beatIndex: i,
      events: [n],
      isContinuation: false,
      originBeatIndex: null,
      isTieContinuation: false,
      isRest: false,
    })),
  };
}

function scoreOf(...measures: Measure[]): Score {
  return { title: 'T', parts: [{ id: 'P1', name: 'Soprano', voice: 'Soprano', measures }] };
}

function majorKey(fifths: number): KeySignature {
  return { fifths, mode: 'major' };
}

function pitchesOf(score: Score): Pitch[] {
  return score.parts.flatMap((p) =>
    p.measures.flatMap((m) => m.beatCells.flatMap((c) => c.events.flatMap((e) => (e.kind === 'note' ? [e.pitch] : [])))),
  );
}

function midi(p: Pitch): number {
  return (p.octave + 1) * 12 + (NATURAL_PITCH_CLASS[LETTERS.indexOf(p.step)] as number) + p.alter;
}

function keysOf(score: Score): number[] {
  return (score.parts[0]?.measures ?? []).map((m) => m.activeKey.fifths);
}

function must(score: Score | null): Score {
  if (score === null) throw new Error('expected an available transposition');
  return score;
}

describe('transposeScore: synthetic scores', () => {
  const cMajor = scoreOf(measure('1', majorKey(0), [note('C'), note('F'), note('B'), note('G')]));

  it('shift 0 returns an equal score', () => {
    expect(transposeScore(cMajor, 0)).toEqual(cMajor);
  });

  it('does not mutate the input', () => {
    const copy = structuredClone(cMajor);
    transposeScore(cMajor, 2);
    expect(cMajor).toEqual(copy);
  });

  it('C major +2 gives D major with F -> G and B -> C sharp', () => {
    const moved = must(transposeScore(cMajor, 2));
    expect(keysOf(moved)).toEqual([2]);
    expect(pitchesOf(moved)).toEqual([
      { step: 'D', alter: 0, octave: 4 },
      { step: 'G', alter: 0, octave: 4 },
      { step: 'C', alter: 1, octave: 5 },
      { step: 'A', alter: 0, octave: 4 },
    ]);
  });

  it('G major -6 chooses D flat major (5 flats) over C sharp major (7 sharps)', () => {
    const g = scoreOf(measure('1', majorKey(1), [note('G'), note('F', 1), note('B')]));
    const moved = must(transposeScore(g, -6));
    expect(keysOf(moved)).toEqual([-5]);
    expect(pitchesOf(moved)).toEqual([
      { step: 'D', alter: -1, octave: 4 },
      { step: 'C', alter: 0, octave: 4 },
      { step: 'F', alter: 0, octave: 4 },
    ]);
  });

  it('breaks the six-accidental tie towards sharps going up and flats going down', () => {
    expect(keysOf(must(transposeScore(cMajor, 6)))).toEqual([6]);
    expect(keysOf(must(transposeScore(cMajor, -6)))).toEqual([-6]);
  });

  it('transposes from F sharp major', () => {
    const fs = scoreOf(measure('1', majorKey(6), [note('F', 1), note('A', 1), note('E', 1)]));
    const up = must(transposeScore(fs, 1));
    expect(keysOf(up)).toEqual([1]);
    expect(pitchesOf(up)).toEqual([
      { step: 'G', alter: 0, octave: 4 },
      { step: 'B', alter: 0, octave: 4 },
      { step: 'F', alter: 1, octave: 4 },
    ]);
    const down = must(transposeScore(fs, -6));
    expect(keysOf(down)).toEqual([0]);
    expect(pitchesOf(down)[0]).toEqual({ step: 'C', alter: 0, octave: 4 });
  });

  it('moves up an octave across B to C', () => {
    const b = scoreOf(measure('1', majorKey(0), [note('B', 0, 4)]));
    const moved = must(transposeScore(b, 1));
    expect(pitchesOf(moved)).toEqual([{ step: 'C', alter: 0, octave: 5 }]);
    const c = scoreOf(measure('1', majorKey(0), [note('C', 0, 4)]));
    expect(pitchesOf(must(transposeScore(c, -1)))).toEqual([{ step: 'B', alter: 0, octave: 3 }]);
  });

  it('F major +1 chooses F sharp major (tie, up) and B flat becomes B natural', () => {
    const b = scoreOf(measure('1', majorKey(-1), [note('B', -1, 4)]));
    // F major +1: G flat major and F sharp major both have six accidentals; up chooses sharps.
    const moved = must(transposeScore(b, 1));
    expect(keysOf(moved)).toEqual([6]);
    expect(pitchesOf(moved)).toEqual([{ step: 'B', alter: 0, octave: 4 }]);
  });

  it('transposes minor keys and keeps the mode', () => {
    const am: Score = scoreOf(measure('1', { fifths: 0, mode: 'minor' }, [note('A'), note('G', 1)]));
    const moved = must(transposeScore(am, 2));
    expect(moved.parts[0]?.measures[0]?.activeKey).toEqual({ fifths: 2, mode: 'minor' });
    expect(pitchesOf(moved)).toEqual([
      { step: 'B', alter: 0, octave: 4 },
      { step: 'A', alter: 1, octave: 4 },
    ]);
  });

  it('keeps an unknown mode unknown', () => {
    const s = scoreOf(measure('1', { fifths: 0, mode: 'unknown' }, [note('C')]));
    expect(must(transposeScore(s, 3)).parts[0]?.measures[0]?.activeKey).toEqual({ fifths: -3, mode: 'unknown' });
  });

  it('applies the same interval to a later key change', () => {
    const s = scoreOf(
      measure('1', majorKey(0), [note('C')]),
      measure('2', majorKey(1), [note('G')]),
      measure('3', majorKey(-2), [note('B', -1)]),
    );
    const moved = must(transposeScore(s, 2));
    expect(keysOf(moved)).toEqual([2, 3, 0]);
    expect(pitchesOf(moved)).toEqual([
      { step: 'D', alter: 0, octave: 4 },
      { step: 'A', alter: 0, octave: 4 },
      { step: 'C', alter: 0, octave: 5 },
    ]);
  });

  it('keeps a later key in range by the same interval', () => {
    // B major -1 is B flat major (delta -7); the later C major becomes C flat major (7 flats), in range.
    const s = scoreOf(measure('1', majorKey(5), [note('B')]), measure('2', majorKey(0), [note('C')]));
    const moved = must(transposeScore(s, -1));
    expect(keysOf(moved)).toEqual([-2, -7]);
    expect(pitchesOf(moved)).toEqual([
      { step: 'B', alter: -1, octave: 4 },
      { step: 'C', alter: -1, octave: 4 },
    ]);
  });

  it('respells when the first-choice interval pushes a later key out of range', () => {
    // C major then C sharp major (7 sharps). +1 first choice is D flat (delta -5): C sharp -> 2 sharps (D).
    // Shift -1 first choice is B (delta +5): 7 + 5 = 12 is out of range, so the alternative (delta -7) is used.
    const s = scoreOf(measure('1', majorKey(0), [note('C')]), measure('2', majorKey(7), [note('C', 1)]));
    const moved = must(transposeScore(s, -1));
    expect(keysOf(moved)).toEqual([-7, 0]);
    expect(pitchesOf(moved)).toEqual([
      { step: 'C', alter: -1, octave: 4 },
      { step: 'C', alter: 0, octave: 4 },
    ]);
  });

  it('reports the shift as unavailable when neither enharmonic interval fits', () => {
    const s = scoreOf(measure('1', majorKey(-7), [note('C', -1)]), measure('2', majorKey(7), [note('C', 1)]));
    expect(transposeScore(s, 1)).toBeNull();
    const shifts = availableShifts(s);
    expect(shifts.find((o) => o.shift === 1)?.available).toBe(false);
    expect(shifts.find((o) => o.shift === 1)?.key).toBeNull();
    expect(shifts.find((o) => o.shift === 0)?.available).toBe(true);
  });

  it('keeps a chromatic note chromatic relative to the new key', () => {
    const s = scoreOf(measure('1', majorKey(0), [note('F', 1)]));
    const moved = must(transposeScore(s, 2));
    expect(pitchesOf(moved)).toEqual([{ step: 'G', alter: 1, octave: 4 }]);
    expect(solfaForScore(moved)).toEqual(solfaForScore(s));
  });

  it('keeps rhythm, lyrics, ties, measure numbers and part order', () => {
    const tied: NoteEvent = { ...note('C'), tieStart: true, durationTicks: 3 };
    const s: Score = {
      title: 'T',
      parts: [
        { id: 'P1', name: 'Soprano', voice: 'Soprano', measures: [measure('7a', majorKey(0), [tied])] },
        { id: 'P2', name: 'Bass', voice: 'Bass', measures: [measure('7a', majorKey(0), [note('C', 0, 3)])] },
      ],
    };
    const moved = must(transposeScore(s, 3));
    expect(moved.parts.map((p) => p.id)).toEqual(['P1', 'P2']);
    expect(moved.parts[0]?.measures[0]?.number).toBe('7a');
    const event = moved.parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(event).toMatchObject({ kind: 'note', tieStart: true, durationTicks: 3, lyrics: [{ text: 'la' }] });
  });

  it('shifts every note by exactly n semitones for every available shift', () => {
    const s = scoreOf(
      measure('1', majorKey(2), [note('D', 0, 3), note('F', 1, 4), note('C', 1, 5), note('B', 0, 3)]),
      measure('2', majorKey(-3), [note('E', -1, 4), note('A', -1, 2), note('G', 0, 5)]),
    );
    for (const option of availableShifts(s)) {
      if (!option.available) continue;
      const moved = must(transposeScore(s, option.shift));
      const before = pitchesOf(s);
      pitchesOf(moved).forEach((p, i) => {
        expect(midi(p) - midi(before[i] as Pitch)).toBe(option.shift);
        expect(p.alter).toBeGreaterThanOrEqual(-2);
        expect(p.alter).toBeLessThanOrEqual(2);
      });
      expect(solfaForScore(moved)).toEqual(solfaForScore(s));
    }
  });
});

describe('transposePitch', () => {
  it('spells by letter steps and checks the alteration range', () => {
    expect(transposePitch({ step: 'B', alter: 0, octave: 4 }, 1, 1)).toEqual({ step: 'C', alter: 0, octave: 5 });
    expect(transposePitch({ step: 'C', alter: 0, octave: 4 }, 2, 4)).toEqual({ step: 'E', alter: 0, octave: 4 });
    expect(transposePitch({ step: 'C', alter: 2, octave: 4 }, 0, 1)).toBeNull();
    expect(transposePitch({ step: 'C', alter: -2, octave: 4 }, 0, -1)).toBeNull();
  });
});

describe('availableShifts', () => {
  const s = scoreOf(measure('1', majorKey(1), [note('G')]));

  it('lists -6..+6 in order with the resulting key', () => {
    const shifts = availableShifts(s);
    expect(shifts.map((o) => o.shift)).toEqual([-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]);
    expect(shifts.find((o) => o.shift === 2)?.key).toEqual({ fifths: 3, mode: 'major' });
    expect(shifts.find((o) => o.shift === 0)?.key).toEqual({ fifths: 1, mode: 'major' });
    expect(shifts.find((o) => o.shift === -6)?.key).toEqual({ fifths: -5, mode: 'major' });
    expect(shifts.every((o) => o.available)).toBe(true);
  });

  it('marks every shift unavailable for a score without measures', () => {
    const empty: Score = { title: null, parts: [] };
    expect(availableShifts(empty).every((o) => !o.available)).toBe(true);
    expect(firstKeyOf(empty)).toBeNull();
  });

  it('rejects shifts outside -6..+6', () => {
    expect(transposeScore(s, 7)).toBeNull();
    expect(transposeScore(s, 1.5)).toBeNull();
  });
});

describe('bundled samples (Req 1.3)', () => {
  for (const entry of SAMPLE_CATALOGUE) {
    it(`${entry.name}: same degrees and alterations, n semitones, rhythm kept, for all available shifts`, async () => {
      const loaded = await loadSampleScore(entry.name);
      if (!loaded.ok) throw new Error(`sample ${entry.name} failed: ${loaded.error.message}`);
      const score = loaded.value;
      const baseline = solfaForScore(score);
      const before = pitchesOf(score);
      const shifts = availableShifts(score);
      expect(shifts.filter((o) => o.available).length).toBeGreaterThanOrEqual(7);
      for (const option of shifts) {
        const moved = transposeScore(score, option.shift);
        expect(moved === null).toBe(!option.available);
        if (moved === null) continue;
        expect(solfaForScore(moved)).toEqual(baseline);
        const after = pitchesOf(moved);
        expect(after).toHaveLength(before.length);
        after.forEach((p, i) => {
          expect(midi(p) - midi(before[i] as Pitch)).toBe(option.shift);
          expect(Math.abs(p.alter)).toBeLessThanOrEqual(2);
        });
        expect(moved.parts.map((p) => p.id)).toEqual(score.parts.map((p) => p.id));
        expect(moved.parts.map((p) => p.measures.map((m) => m.number))).toEqual(
          score.parts.map((p) => p.measures.map((m) => m.number)),
        );
        expect(moved.parts.map((p) => p.measures.map((m) => m.beatCells.map((c) => c.events.map((e) => e.durationTicks))))).toEqual(
          score.parts.map((p) => p.measures.map((m) => m.beatCells.map((c) => c.events.map((e) => e.durationTicks)))),
        );
      }
    });
  }
});
