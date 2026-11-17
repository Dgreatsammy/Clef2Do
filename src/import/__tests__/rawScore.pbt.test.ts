// Feature: score-model-import, Property 1: RawScore serialisation round-trip
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import type { RawEvent, RawKey, RawLyric, RawMeasure, RawPart, RawScore, RawTime } from '../types.ts';

const text = fc.string({ maxLength: 12 });
const smallInt = fc.integer({ min: 0, max: 5000 });

const lyricArb: fc.Arbitrary<RawLyric> = fc.record({
  syllabic: fc.constantFrom('begin', 'middle', 'end', 'single' as const),
  text,
  verse: fc.integer({ min: 1, max: 9 }),
});

const eventArb: fc.Arbitrary<RawEvent> = fc.oneof(
  fc.record({
    kind: fc.constant('note' as const),
    pitch: fc.record({
      step: fc.constantFrom('A', 'B', 'C', 'D', 'E', 'F', 'G' as const),
      alter: fc.integer({ min: -2, max: 2 }),
      octave: fc.integer({ min: 0, max: 9 }),
    }),
    duration: smallInt,
    durationType: fc.oneof(fc.constant(null), text),
    dotCount: fc.integer({ min: 0, max: 2 }),
    tieStart: fc.boolean(),
    tieStop: fc.boolean(),
    isChord: fc.boolean(),
    voice: text,
    lyrics: fc.array(lyricArb, { maxLength: 3 }),
  }),
  fc.record({
    kind: fc.constant('rest' as const),
    duration: smallInt,
    durationType: fc.oneof(fc.constant(null), text),
    dotCount: fc.integer({ min: 0, max: 2 }),
    voice: text,
  }),
);

const keyArb: fc.Arbitrary<RawKey> = fc.record({
  fifths: fc.integer({ min: -7, max: 7 }),
  mode: text,
  measureNumber: text,
  eventIndex: fc.integer({ min: 0, max: 8 }),
});

const timeArb: fc.Arbitrary<RawTime> = fc.record({
  beats: fc.oneof(fc.constant(null), fc.integer({ min: 1, max: 32 })),
  beatType: fc.oneof(fc.constant(null), fc.constantFrom(1, 2, 4, 8, 16, 32)),
  measureNumber: text,
  eventIndex: fc.integer({ min: 0, max: 8 }),
});

const measureArb: fc.Arbitrary<RawMeasure> = fc.record({
  number: text,
  implicit: fc.boolean(),
  divisions: fc.oneof(fc.constant(null), fc.integer({ min: 1, max: 1920 })),
  keys: fc.array(keyArb, { maxLength: 2 }),
  times: fc.array(timeArb, { maxLength: 2 }),
  events: fc.array(eventArb, { maxLength: 8 }),
});

const voiceSplitArb = fc.oneof(
  fc.constant(null),
  fc.record({
    sourceId: text,
    sourceIndex: fc.integer({ min: 0, max: 3 }),
    voice: text,
    order: fc.constantFrom(1 as const, 2 as const),
    staff: fc.constantFrom(1, 2),
    staves: fc.constantFrom(1, 2),
    restFromOtherVoice: fc.array(text, { maxLength: 3 }),
  }),
);

const partArb: fc.Arbitrary<RawPart> = fc.record({
  id: text,
  name: text,
  abbreviation: text,
  voiceSplit: voiceSplitArb,
  measures: fc.array(measureArb, { minLength: 1, maxLength: 16 }),
});

const rawScoreArb: fc.Arbitrary<RawScore> = fc.record({
  title: fc.oneof(fc.constant(null), text),
  parts: fc.array(partArb, { minLength: 1, maxLength: 4 }),
  repeatMeasures: fc.array(text, { maxLength: 3 }),
});

function assertNoUndefined(value: unknown, path: string): void {
  if (value === undefined) throw new Error(`undefined at ${path}`);
  if (Array.isArray(value)) value.forEach((v, i) => assertNoUndefined(v, `${path}[${i}]`));
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertNoUndefined(v, `${path}.${k}`);
  }
}

/** Same keys (as sets) at every level and equal leaves. Prototypes are ignored: fc.record may emit null-prototype objects. */
function assertSameShape(a: unknown, b: unknown, path: string): void {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) throw new Error(`array mismatch at ${path}`);
    a.forEach((v, i) => assertSameShape(v, b[i], `${path}[${i}]`));
  } else if (a !== null && typeof a === 'object') {
    if (b === null || typeof b !== 'object') throw new Error(`type mismatch at ${path}`);
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    expect(kb, `keys at ${path}`).toEqual(ka);
    for (const k of ka) assertSameShape((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
  } else {
    expect(b, `leaf at ${path}`).toBe(a);
  }
}

describe('Property 1: RawScore serialisation round-trip', () => {
  it('JSON.parse(JSON.stringify(raw)) is structurally identical with no undefined', () => {
    fc.assert(
      fc.property(rawScoreArb, (raw) => {
        assertNoUndefined(raw, 'raw');
        const copy: unknown = JSON.parse(JSON.stringify(raw));
        assertNoUndefined(copy, 'copy');
        assertSameShape(raw, copy, 'raw');
      }),
      { numRuns: 200 },
    );
  });
});
