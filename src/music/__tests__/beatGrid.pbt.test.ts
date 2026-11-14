// Feature: score-model-import, Property 6: Beat grid cell count invariant
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildBeatGrid } from '../rhythm/beatGrid.ts';
import type { NoteEvent, RestEvent } from '../types.ts';
import { isIntegerLength, splitArb } from './pbtGenerators.ts';

const SIGS = [
  { beats: 2, beatType: 4, count: 2 },
  { beats: 3, beatType: 4, count: 3 },
  { beats: 4, beatType: 4, count: 4 },
  { beats: 6, beatType: 8, count: 2 },
  { beats: 9, beatType: 8, count: 3 },
  { beats: 12, beatType: 8, count: 4 },
];

function ev(ticks: number, isRest: boolean): NoteEvent | RestEvent {
  return isRest
    ? { kind: 'rest', durationTicks: ticks, durationType: 'quarter', dotCount: 0 }
    : {
        kind: 'note',
        pitch: { step: 'C', alter: 0, octave: 4 },
        durationTicks: ticks,
        durationType: 'quarter',
        dotCount: 0,
        tieStart: false,
        tieStop: false,
        lyrics: [],
      };
}

const caseArb = fc
  .record({ sig: fc.constantFrom(...SIGS), divisions: fc.integer({ min: 1, max: 96 }) })
  .filter(({ sig, divisions }) => isIntegerLength(sig, divisions))
  .chain(({ sig, divisions }) =>
    splitArb((sig.beats * divisions * 4) / sig.beatType).chain((durs) =>
      fc.array(fc.boolean(), { minLength: durs.length, maxLength: durs.length }).map((rests) => ({
        sig,
        divisions,
        events: durs.map((d, i) => ev(d, rests[i] === true)),
      })),
    ),
  );

describe('Property 6: Beat grid cell count invariant', () => {
  it('returns exactly beatCount cells and no warning when ticks sum to E', () => {
    fc.assert(
      fc.property(caseArb, ({ sig, divisions, events }) => {
        const { cells, warning } = buildBeatGrid(events, { beats: sig.beats, beatType: sig.beatType }, divisions);
        expect(cells).toHaveLength(sig.count);
        expect(warning).toBeNull();
      }),
      { numRuns: 200 },
    );
  });
});
