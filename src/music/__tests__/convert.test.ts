// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import type { BeatCell, KeySignature, Measure, Part, Pitch, RestEvent, Score } from '../types.ts';
import type { SolfaResult } from '../solfa/convert.ts';
import { solfaForPitch, solfaForScore } from '../solfa/convert.ts';
import { loadSampleScore } from '../../import/pipeline.ts';

const major = (fifths: number): KeySignature => ({ fifths, mode: 'major' });
const p = (step: Pitch['step'], alter = 0, octave = 4): Pitch => ({ step, alter, octave });
// `register` is written by hand from the D-058 rule (octaves from the Do of the part's reference octave: the tonic nearest the part's median).
const deg = (degree: 1 | 2 | 3 | 4 | 5 | 6 | 7, alteration: number, modeAssumed = false, register = 0): SolfaResult => ({
  kind: 'degree',
  degree,
  alteration,
  modeAssumed,
  register,
});

describe('solfaForPitch: chromatic alterations', () => {
  it('C major F# is degree 4, +1', () => {
    expect(solfaForPitch(p('F', 1), major(0))).toEqual(deg(4, 1));
  });
  it('C major Bb is degree 7, -1', () => {
    expect(solfaForPitch(p('B', -1), major(0))).toEqual(deg(7, -1));
  });
  it('G major F natural is degree 7, -1', () => {
    expect(solfaForPitch(p('F', 0), major(1))).toEqual(deg(7, -1, false, -1)); // F4 is below G4
  });
  it('Eb major A natural is degree 4, +1', () => {
    expect(solfaForPitch(p('A', 0), major(-3))).toEqual(deg(4, 1));
  });
  it('enharmonic spelling matters: C major G# is 5 +1, Ab is 6 -1', () => {
    expect(solfaForPitch(p('G', 1), major(0))).toEqual(deg(5, 1));
    expect(solfaForPitch(p('A', -1), major(0))).toEqual(deg(6, -1));
  });
  it('double sharps and flats give +/-2', () => {
    expect(solfaForPitch(p('C', 2), major(0))).toEqual(deg(1, 2));
    expect(solfaForPitch(p('D', -2), major(0))).toEqual(deg(2, -2));
    expect(solfaForPitch(p('F', 2), major(1))).toEqual(deg(7, 1, false, 0)); // F## in G major: F# is diatonic; F##4 sounds G4 = Do (D-058: the register follows the sounding Do)
    expect(solfaForPitch(p('C', -2), major(-2))).toEqual(deg(2, -2, false, -1)); // Cbb in Bb major: C is diatonic degree 2; C4 is below Bb4
  });
  it('Mi# and Ti# keep their letter degree with +1', () => {
    expect(solfaForPitch(p('E', 1), major(0))).toEqual(deg(3, 1));
    expect(solfaForPitch(p('B', 1), major(0))).toEqual(deg(7, 1, false, 1)); // B#4 sounds C5 = d'
  });
  it('alteration is relative to the key, not the letter: Cb major C natural, C# major B natural', () => {
    expect(solfaForPitch(p('C', 0), major(-7))).toEqual(deg(1, 1));
    expect(solfaForPitch(p('B', 0), major(7))).toEqual(deg(7, -1, false, 0));
  });
  it('the octave changes only the register, never the degree or alteration (D-058)', () => {
    const low = solfaForPitch(p('F', 1, 2), major(0));
    const high = solfaForPitch(p('F', 1, 6), major(0));
    expect(low).toEqual(deg(4, 1, false, -2));
    expect(high).toEqual(deg(4, 1, false, 2));
  });
});

describe('solfaForPitch: mode and unsupported cases', () => {
  it('minor mode is unsupported with reason minor-key', () => {
    expect(solfaForPitch(p('A'), { fifths: 0, mode: 'minor' })).toEqual({
      kind: 'unsupported',
      reason: 'minor-key',
      register: 0,
    });
  });
  it('unknown mode converts as major with modeAssumed true', () => {
    expect(solfaForPitch(p('D'), { fifths: 2, mode: 'unknown' })).toEqual(deg(1, 0, true, 0));
  });
  it('major mode has modeAssumed false', () => {
    expect(solfaForPitch(p('D'), major(2))).toEqual(deg(1, 0, false));
  });
  it('fractional alter is unsupported (microtonal)', () => {
    expect(solfaForPitch(p('C', 0.5), major(0))).toEqual({ kind: 'unsupported', reason: 'microtonal', register: 0 });
  });
});

function measureOf(number: string, key: KeySignature, notes: Pitch[], withRest: boolean): Measure {
  const events: Measure['beatCells'][number]['events'] = notes.map((pitch) => ({
    kind: 'note' as const,
    pitch,
    durationTicks: 1,
    durationType: 'quarter' as const,
    dotCount: 0 as const,
    tieStart: false,
    tieStop: false,
    lyrics: [],
  }));
  const cells: BeatCell[] = events.map((event, i) => ({
    beatIndex: i,
    events: [event],
    isContinuation: false,
    originBeatIndex: null,
    isTieContinuation: false,
    isRest: false,
  }));
  if (withRest) {
    const rest: RestEvent = { kind: 'rest', durationTicks: 1, durationType: 'quarter', dotCount: 0 };
    cells.push({
      beatIndex: cells.length,
      events: [rest],
      isContinuation: false,
      originBeatIndex: null,
      isTieContinuation: false,
      isRest: true,
    });
  }
  return {
    number,
    isImplicit: false,
    divisionsPerQuarter: 1,
    activeKey: key,
    timeSignature: { beats: 4, beatType: 4 },
    beatCells: cells,
  };
}

describe('solfaForScore', () => {
  const part: Part = {
    id: 'P1',
    name: 'Soprano',
    voice: 'Soprano',
    split: null,
    measures: [
      measureOf('1', major(0), [p('C'), p('G')], true), // C major: Do, Sol, rest
      measureOf('2', major(2), [p('C', 1), p('D')], false), // key change to D major: C# = 7, D = 1
      measureOf('3', major(2), [p('C')], false), // C natural in D major: 7 -1
    ],
  };
  const score: Score = { title: 'T', repeatMeasures: [], parts: [part] };

  it('uses the key active at each measure (D-011) and preserves rests and order', () => {
    const result = solfaForScore(score);
    expect(result.parts).toHaveLength(1);
    const measures = result.parts[0]?.measures ?? [];
    expect(measures.map((m) => m.number)).toEqual(['1', '2', '3']);
    expect(measures[0]?.beatCells.map((c) => c.events)).toEqual([
      [deg(1, 0)],
      [deg(5, 0)],
      [{ kind: 'rest' }],
    ]);
    // The part's median is 61 (sorted 60 60 61 62 67: C4 C4 C#4 D4 G4). In D major the nearest tonic is D4 = 62 (1 away;
    // D3 = 50 is 11 away), so D4 is d and C#4 is t, below it, both read against that one reference (D-058, nearest-tonic rule).
    expect(measures[1]?.beatCells.map((c) => c.events)).toEqual([[deg(7, 0, false, -1)], [deg(1, 0, false, 0)]]);
    expect(measures[2]?.beatCells.map((c) => c.events)).toEqual([[deg(7, -1, false, -1)]]);
  });

  it('is parallel to the input structure', () => {
    const result = solfaForScore(score);
    expect(result.parts.map((x) => x.id)).toEqual(['P1']);
    score.parts.forEach((sp, i) => {
      sp.measures.forEach((sm, j) => {
        const rm = result.parts[i]?.measures[j];
        expect(rm?.beatCells).toHaveLength(sm.beatCells.length);
        sm.beatCells.forEach((sc, k) => {
          expect(rm?.beatCells[k]?.beatIndex).toBe(sc.beatIndex);
          expect(rm?.beatCells[k]?.events).toHaveLength(sc.events.length);
        });
      });
    });
  });

  it('does not mutate the input', () => {
    const before = JSON.parse(JSON.stringify(score)) as unknown;
    solfaForScore(score);
    expect(JSON.parse(JSON.stringify(score))).toEqual(before);
  });
});

describe('integration: bundled samples', () => {
  for (const name of ['alleluia', 'evening-song']) {
    it(`${name}: every note is a diatonic degree, all 7 degrees occur`, async () => {
      const loaded = await loadSampleScore(name);
      expect(loaded.ok).toBe(true);
      if (!loaded.ok) return;
      const result = solfaForScore(loaded.value);
      const seen = new Set<number>();
      let notes = 0;
      for (const sp of result.parts) {
        for (const sm of sp.measures) {
          for (const cell of sm.beatCells) {
            for (const ev of cell.events) {
              if (ev.kind === 'rest') continue;
              notes++;
              expect(ev.kind).toBe('degree');
              if (ev.kind === 'degree') {
                expect(ev.alteration).toBe(0);
                expect(ev.modeAssumed).toBe(false);
                seen.add(ev.degree);
              }
            }
          }
        }
      }
      expect(notes).toBeGreaterThan(0);
      expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });
  }

  function firstNote(score: Score, partIndex: number): { voice: string | null; result: SolfaResult | undefined } {
    const part = score.parts[partIndex];
    const solfa = solfaForScore(score).parts[partIndex];
    for (let m = 0; m < (part?.measures.length ?? 0); m++) {
      const cells = part?.measures[m]?.beatCells ?? [];
      for (let c = 0; c < cells.length; c++) {
        const events = cells[c]?.events ?? [];
        for (let e = 0; e < events.length; e++) {
          if (events[e]?.kind === 'note') {
            const r = solfa?.measures[m]?.beatCells[c]?.events[e];
            return { voice: part?.voice ?? null, result: r as SolfaResult | undefined };
          }
        }
      }
    }
    return { voice: part?.voice ?? null, result: undefined };
  }

  it('alleluia first soprano note: B4 in G major (fifths +1) is degree 3', async () => {
    // Hand computation from alleluia.musicxml: key fifths=1 -> G major (G A B C D E F#).
    // First soprano note is B4; letters from the tonic G: G=1, A=2, B=3 -> degree 3 (Mi), diatonic.
    const loaded = await loadSampleScore('alleluia');
    if (!loaded.ok) throw new Error('sample failed to load');
    const first = firstNote(loaded.value, 0);
    expect(first.voice).toBe('Soprano');
    expect(first.result).toEqual(deg(3, 0)); // B4 sits in the tonic octave of its nearest Do, G4 (median 71): register 0
  });

  it('evening-song first soprano note: A4 in F major (fifths -1) is degree 3', async () => {
    // Hand computation from evening-song.musicxml: key fifths=-1 -> F major (F G A Bb C D E).
    // First soprano note is A4; letters from the tonic F: F=1, G=2, A=3 -> degree 3 (Mi), diatonic.
    const loaded = await loadSampleScore('evening-song');
    if (!loaded.ok) throw new Error('sample failed to load');
    const first = firstNote(loaded.value, 0);
    expect(first.voice).toBe('Soprano');
    // Soprano median 72: F4 is 7 away, F5 is 5 away, so the nearest Do is F5 and A4 is Mi one octave below it (m,).
    expect(first.result).toEqual(deg(3, 0, false, -1));
  });
});
