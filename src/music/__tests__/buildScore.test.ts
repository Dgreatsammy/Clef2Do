import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { buildScore } from '../buildScore.ts';
import { ImportError } from '../../import/errors.ts';
import type { RawEvent, RawKey, RawMeasure, RawNote, RawPart, RawScore, RawTime } from '../../import/types.ts';

function note(duration: number, extra: Partial<RawNote> = {}): RawNote {
  return {
    kind: 'note',
    pitch: { step: 'C', alter: 0, octave: 4 },
    duration,
    durationType: 'quarter',
    dotCount: 0,
    tieStart: false,
    tieStop: false,
    isChord: false,
    voice: '1',
    lyrics: [],
    ...extra,
  };
}

function rest(duration: number, durationType: string | null = 'quarter', dotCount = 0, voice = '1'): RawEvent {
  return { kind: 'rest', duration, durationType, dotCount, voice };
}

function measure(number: string, events: RawEvent[], extra: Partial<RawMeasure> = {}): RawMeasure {
  return { number, implicit: false, divisions: null, keys: [], times: [], events, ...extra };
}

function fourQuarters(): RawEvent[] {
  return [note(1), note(1), note(1), note(1)];
}

function part(id: string, measures: RawMeasure[], name = '', abbreviation = ''): RawPart {
  return { id, name, abbreviation, voiceSplit: null, measures };
}

function score(...parts: RawPart[]): RawScore {
  return { title: 'T', repeatMeasures: [], parts };
}

function first(raw: RawScore): RawMeasure {
  const m = raw.parts[0]?.measures[0];
  if (m === undefined) throw new Error('fixture');
  return m;
}

function errorOf(fn: () => unknown): ImportError {
  try {
    fn();
  } catch (e) {
    if (e instanceof ImportError) return e;
    throw e;
  }
  throw new Error('expected a throw');
}

const key = (fifths: number, eventIndex = 0, mode = 'major'): RawKey => ({ fifths, mode, measureNumber: '1', eventIndex });
const time = (beats: number | null, beatType: number | null, eventIndex = 0): RawTime => ({
  beats,
  beatType,
  measureNumber: '1',
  eventIndex,
});

describe('guard', () => {
  it('null, undefined and missing parts -> SCORE_BUILD_ERROR', () => {
    expect(caught(() => buildScore(null as unknown as RawScore))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
    expect(caught(() => buildScore(undefined as unknown as RawScore))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
    expect(caught(() => buildScore({ title: null } as unknown as RawScore))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
    expect(errorOf(() => buildScore({ title: null } as unknown as RawScore)).message).toMatch(/parts/);
  });
});

describe('basic structure', () => {
  it('builds title, parts in source order, voices and measure strings', () => {
    const raw = score(
      part('P1', [measure('X1', fourQuarters(), { divisions: 1 })], 'Soprano'),
      part('P2', [measure('2', fourQuarters(), { divisions: 1 })], 'Alto'),
    );
    const s = buildScore(raw);
    expect(s.title).toBe('T');
    expect(s.parts.map((p) => p.id)).toEqual(['P1', 'P2']);
    expect(s.parts.map((p) => p.voice)).toEqual(['Soprano', 'Alto']);
    expect(s.parts[0]?.measures[0]?.number).toBe('X1');
    expect(s.parts[0]?.measures[0]?.beatCells).toHaveLength(4);
  });

  it('does not assign S, A, T, B by order to four unmatched parts (D-043 item 1)', () => {
    const mk = (id: string): RawPart => part(id, [measure('1', fourQuarters(), { divisions: 1 })], `Voice ${id}`);
    const s = buildScore(score(mk('a'), mk('b'), mk('c'), mk('d')));
    expect(s.parts.map((p) => p.voice)).toEqual([null, null, null, null]);
  });

  it('preserves rests and tied notes in position', () => {
    const raw = score(
      part('P1', [
        measure('1', [note(1, { tieStart: true }), note(1, { tieStop: true }), rest(1), rest(1)], { divisions: 1 }),
      ]),
    );
    const cells = buildScore(raw).parts[0]?.measures[0]?.beatCells ?? [];
    expect(cells[0]?.events[0]).toMatchObject({ kind: 'note', tieStart: true });
    expect(cells[1]?.events[0]).toMatchObject({ kind: 'note', tieStop: true });
    expect(cells[1]?.isTieContinuation).toBe(true);
    expect(cells[2]?.events[0]).toMatchObject({ kind: 'rest', durationTicks: 1 });
    expect(cells[3]?.isRest).toBe(true);
  });

  it('orders lyrics by ascending verse, stable for equal verses', () => {
    const lyrics = [
      { syllabic: 'single' as const, text: 'two', verse: 2 },
      { syllabic: 'begin' as const, text: 'a', verse: 1 },
      { syllabic: 'end' as const, text: 'b', verse: 1 },
    ];
    const raw = score(part('P1', [measure('1', [note(1, { lyrics }), note(1), note(1), note(1)], { divisions: 1 })]));
    const out = buildScore(raw).parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(out?.kind === 'note' ? out.lyrics.map((l) => l.text) : []).toEqual(['a', 'b', 'two']);
    const plain = buildScore(raw).parts[0]?.measures[0]?.beatCells[1]?.events[0];
    expect(plain?.kind === 'note' ? plain.lyrics : null).toEqual([]);
  });

  it('orders lyrics by ascending verse when the raw lyrics are strictly descending', () => {
    const lyrics = [
      { syllabic: 'single' as const, text: 'three', verse: 3 },
      { syllabic: 'single' as const, text: 'two', verse: 2 },
      { syllabic: 'single' as const, text: 'one', verse: 1 },
    ];
    const raw = score(part('P1', [measure('1', [note(1, { lyrics }), note(1), note(1), note(1)], { divisions: 1 })]));
    const out = buildScore(raw).parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(out?.kind === 'note' ? out.lyrics.map((l) => l.verse) : []).toEqual([1, 2, 3]);
    expect(out?.kind === 'note' ? out.lyrics.map((l) => l.text) : []).toEqual(['one', 'two', 'three']);
  });
});

describe('key signatures', () => {
  it('defaults to C major', () => {
    const m = buildScore(score(part('P1', [measure('1', fourQuarters(), { divisions: 1 })]))).parts[0]?.measures[0];
    expect(m?.activeKey).toEqual({ fifths: 0, mode: 'major' });
  });

  it('eventIndex 0 applies from the start of its own measure', () => {
    const raw = score(
      part('P1', [measure('1', fourQuarters(), { divisions: 1, keys: [key(2, 0, 'minor')] })]),
    );
    expect(buildScore(raw).parts[0]?.measures[0]?.activeKey).toEqual({ fifths: 2, mode: 'minor' });
  });

  it('a key after the last event applies from the next measure', () => {
    const raw = score(
      part('P1', [
        measure('1', fourQuarters(), { divisions: 1, keys: [key(3, 4)] }),
        measure('2', fourQuarters()),
        measure('3', fourQuarters()),
      ]),
    );
    const ms = buildScore(raw).parts[0]?.measures ?? [];
    expect(ms.map((m) => m.activeKey.fifths)).toEqual([0, 3, 3]);
  });

  it('the last start-of-measure key wins; a later start key overrides a pending one', () => {
    const raw = score(
      part('P1', [
        measure('1', fourQuarters(), { divisions: 1, keys: [key(1, 0), key(4, 0)] }),
        measure('2', fourQuarters(), { keys: [key(5, 4)] }),
        measure('3', fourQuarters(), { keys: [key(-1, 0)] }),
      ]),
    );
    const ms = buildScore(raw).parts[0]?.measures ?? [];
    expect(ms.map((m) => m.activeKey.fifths)).toEqual([4, 4, -1]);
  });

  it('a key change with notes after it in the same measure is rejected (D-043 item 2)', () => {
    const raw = score(part('P1', [measure('1', fourQuarters(), { divisions: 1, keys: [key(3, 2)] }), measure('2', fourQuarters())]));
    expect(errorOf(() => buildScore(raw))).toMatchObject({
      code: 'UNSUPPORTED_NOTATION',
      message: 'A key change in the middle of part P1, measure 1 is not supported. Put the key change at the start of a measure.',
    });
  });

  it('a mid-measure key that restates the key in force is accepted, in major and in an assumed mode', () => {
    const same = score(part('P1', [measure('1', fourQuarters(), { divisions: 1, keys: [key(2, 0), key(2, 2)] }), measure('2', fourQuarters())]));
    expect((buildScore(same).parts[0]?.measures ?? []).map((m) => m.activeKey.fifths)).toEqual([2, 2]);
    const carried = score(part('P1', [measure('1', fourQuarters(), { divisions: 1, keys: [key(-3, 0)] }), measure('2', fourQuarters(), { keys: [key(-3, 1)] })]));
    expect((buildScore(carried).parts[0]?.measures ?? []).map((m) => m.activeKey.fifths)).toEqual([-3, -3]);
  });

  it('a mid-measure key with the same fifths but a different mode is a change and is rejected', () => {
    const raw = score(part('P1', [measure('1', fourQuarters(), { divisions: 1, keys: [{ ...key(0, 0), mode: 'major' }, { ...key(0, 2), mode: 'minor' }] })]));
    expect(errorOf(() => buildScore(raw))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
  });

  it('maps modes: major, minor pass through; anything else is unknown', () => {
    const modes = ['major', 'minor', 'dorian', 'unknown'];
    const raw = score(
      part(
        'P1',
        modes.map((mode, i) =>
          measure(String(i + 1), fourQuarters(), { divisions: i === 0 ? 1 : null, keys: [key(0, 0, mode)] }),
        ),
      ),
    );
    const ms = buildScore(raw).parts[0]?.measures ?? [];
    expect(ms.map((m) => m.activeKey.mode)).toEqual(['major', 'minor', 'unknown', 'unknown']);
  });

  it('compares mode case-insensitively after trimming (RawKey.mode stays verbatim)', () => {
    const modes = ['Minor', ' MAJOR ', 'mInOr\n', 'Dorian'];
    const raw = score(
      part(
        'P1',
        modes.map((mode, i) =>
          measure(String(i + 1), fourQuarters(), { divisions: i === 0 ? 1 : null, keys: [key(0, 0, mode)] }),
        ),
      ),
    );
    const ms = buildScore(raw).parts[0]?.measures ?? [];
    expect(ms.map((m) => m.activeKey.mode)).toEqual(['minor', 'major', 'minor', 'unknown']);
  });

  it('rejects fifths outside -7..7 or not an integer with UNSUPPORTED_NOTATION', () => {
    for (const f of [8, -8, 1.5, Number.NaN]) {
      const raw = score(part('P1', [measure('1', fourQuarters(), { divisions: 1, keys: [key(f)] })]));
      expect(caught(() => buildScore(raw))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
    }
    const edge = score(part('P1', [measure('1', fourQuarters(), { divisions: 1, keys: [key(-7)] })]));
    expect(buildScore(edge).parts[0]?.measures[0]?.activeKey.fifths).toBe(-7);
  });
});

describe('time signatures', () => {
  it('absent time -> 4/4 default', () => {
    const m = buildScore(score(part('P1', [measure('1', fourQuarters(), { divisions: 1 })]))).parts[0]?.measures[0];
    expect(m?.timeSignature).toEqual({ beats: 4, beatType: 4 });
  });

  it('a present time applies and carries to later measures', () => {
    const raw = score(
      part('P1', [
        measure('1', [note(1), note(1), note(1)], { divisions: 1, times: [time(3, 4)] }),
        measure('2', [note(1), note(1), note(1)]),
      ]),
    );
    const ms = buildScore(raw).parts[0]?.measures ?? [];
    expect(ms.map((m) => m.timeSignature)).toEqual([
      { beats: 3, beatType: 4 },
      { beats: 3, beatType: 4 },
    ]);
  });

  it('a present time with null children -> TIME_SIG_INVALID', () => {
    const raw = score(part('P1', [measure('1', fourQuarters(), { divisions: 1, times: [time(null, null)] })]));
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'TIME_SIG_INVALID' });
  });

  it('a time with eventIndex > 0 -> UNSUPPORTED_NOTATION naming part and measure', () => {
    const raw = score(part('P7', [measure('12', fourQuarters(), { divisions: 1, times: [time(3, 4, 1)] })]));
    const err = errorOf(() => buildScore(raw));
    expect(err.code).toBe('UNSUPPORTED_NOTATION');
    expect(err.message).toMatch(/P7/);
    expect(err.message).toMatch(/measure 12/);
  });
});

describe('time signature ordering and wording', () => {
  it('an invalid time at eventIndex 0 is reported before a chord on event 0', () => {
    const raw = score(
      part('P1', [measure('1', [note(1, { isChord: true }), note(1), note(1), note(1)], { divisions: 1, times: [time(null, 4, 0)] })]),
    );
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'TIME_SIG_INVALID' });
  });

  it('a chord on event 0 is still reported when the time is valid', () => {
    const raw = score(
      part('P1', [measure('1', [note(1, { isChord: true }), note(1), note(1), note(1)], { divisions: 1, times: [time(4, 4, 0)] })]),
    );
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'UNSUPPORTED_CHORD' });
  });

  it('TIME_SIG_INVALID names the part and measure and stays within 200 characters', () => {
    const raw = score(part('P4', [measure('9', fourQuarters(), { divisions: 1, times: [time(4, 5)] })]));
    const err = errorOf(() => buildScore(raw));
    expect(err.code).toBe('TIME_SIG_INVALID');
    expect(err.name).toBe('InvalidTimeSignatureError');
    expect(err.message).toMatch(/beat-type/);
    expect(err.message).toMatch(/part P4, measure 9/);
    expect(err.message.length).toBeLessThanOrEqual(200);
  });

  it('a long part id and measure number still give a message within 200 characters', () => {
    const raw = score(part('P'.repeat(80), [measure('9'.repeat(80), fourQuarters(), { divisions: 1, times: [time(null, null)] })]));
    const err = errorOf(() => buildScore(raw));
    expect(err.code).toBe('TIME_SIG_INVALID');
    expect(err.message.length).toBeLessThanOrEqual(200);
  });
});

describe('keys at the end of a measure', () => {
  it('a key with eventIndex === events.length applies from the next measure', () => {
    const raw = score(
      part('P1', [
        measure('1', fourQuarters(), { divisions: 1, keys: [key(2, 4)] }),
        measure('2', fourQuarters()),
      ]),
    );
    const ms = buildScore(raw).parts[0]?.measures ?? [];
    expect(ms.map((m) => m.activeKey.fifths)).toEqual([0, 2]);
  });
});

describe('malformed raw input', () => {
  it('non-positive or non-integer divisions -> SCORE_BUILD_ERROR', () => {
    for (const d of [0, -1, 1.5, Number.NaN]) {
      const raw = score(part('P1', [measure('1', fourQuarters(), { divisions: d })]));
      expect(caught(() => buildScore(raw))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
    }
  });

  it('a part without a measures array -> SCORE_BUILD_ERROR, not a TypeError', () => {
    const raw = { title: 'T', repeatMeasures: [], parts: [{ id: 'P1', name: '', abbreviation: '' }] } as unknown as RawScore;
    const err = errorOf(() => buildScore(raw));
    expect(err.code).toBe('SCORE_BUILD_ERROR');
    expect(err.message).toMatch(/measures/);
  });

  it('a null entry in parts -> SCORE_BUILD_ERROR, not a TypeError', () => {
    const raw = { title: 'T', repeatMeasures: [], parts: [null] } as unknown as RawScore;
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
    const mixed = { title: 'T', repeatMeasures: [], parts: [part('P1', [measure('1', fourQuarters(), { divisions: 1 })]), null] } as unknown as RawScore;
    expect(caught(() => buildScore(mixed))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
  });
});

describe('divisions', () => {
  it('are per part and may change mid-score', () => {
    const raw = score(
      part('P1', [
        measure('1', [note(2), note(2), note(2), note(2)], { divisions: 2 }),
        measure('2', fourQuarters(), { divisions: 1 }),
        measure('3', fourQuarters()),
      ]),
      part('P2', [measure('1', [note(4), note(4), note(4), note(4)], { divisions: 4 })]),
    );
    const s = buildScore(raw);
    expect(s.parts[0]?.measures.map((m) => m.divisionsPerQuarter)).toEqual([2, 1, 1]);
    expect(s.parts[1]?.measures.map((m) => m.divisionsPerQuarter)).toEqual([4]);
  });

  it('missing divisions before the first events -> SCORE_BUILD_ERROR', () => {
    const raw = score(part('P1', [measure('1', fourQuarters())]));
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
  });

  // Rule (Req 8.8 / D-025): divisions are required only for a measure that contains events.
  // An empty measure before any divisions uses the next divisions declared in its part, else 1.
  // A measure with zero ticks still fails the duration check, but with MEASURE_DURATION_MISMATCH
  // naming that measure, not SCORE_BUILD_ERROR for missing divisions.
  it('an empty leading measure without divisions is not a missing-divisions error', () => {
    const later = score(part('P1', [measure('1', []), measure('2', fourQuarters(), { divisions: 1 })]));
    const a = errorOf(() => buildScore(later));
    expect(a.code).toBe('MEASURE_DURATION_MISMATCH');
    expect(a.message).toMatch(/measure 1/);
    const none = score(part('P1', [measure('1', [])]));
    const b = errorOf(() => buildScore(none));
    expect(b.code).toBe('MEASURE_DURATION_MISMATCH');
    expect(b.message).toMatch(/measure 1/);
  });

  it('a later measure with events and no divisions still fails after an empty leading measure', () => {
    const raw = score(part('P1', [measure('1', [], { implicit: true, divisions: 1 }), measure('2', fourQuarters())]));
    // measure 1 declares divisions, so measure 2 inherits them: only the empty implicit measure fails.
    expect(errorOf(() => buildScore(raw)).message).toMatch(/measure 1/);
    const missing = score(part('P1', [measure('1', fourQuarters())]));
    expect(errorOf(() => buildScore(missing)).code).toBe('SCORE_BUILD_ERROR');
  });

  it('one part declaring divisions does not satisfy another part', () => {
    const raw = score(
      part('P1', [measure('1', fourQuarters(), { divisions: 1 })]),
      part('P2', [measure('1', fourQuarters())]),
    );
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
  });
});

describe('measure acceptance', () => {
  it('D-090, was a rejection: a non-implicit mismatch is read as written: 3 of 4 beats, 3 cells, flagged irregular', () => {
    const raw = score(part('P3', [measure('5', [note(1), note(1), note(1)], { divisions: 1 })]));
    const m = buildScore(raw).parts[0]?.measures[0];
    expect(m?.irregular).toEqual({ writtenTicks: 3, expectedTicks: 4 });
    expect(m?.beatCells).toHaveLength(3);
    expect(m?.isImplicit).toBe(false);
  });

  it('D-090, was a rejection: a measure with no events at all is still an error (nothing is written)', () => {
    const raw = score(part('P3', [measure('5', [], { divisions: 1 })]));
    const err = errorOf(() => buildScore(raw));
    expect(err.code).toBe('MEASURE_DURATION_MISMATCH');
    expect(err.message).toMatch(/P3/);
    expect(err.message).toMatch(/5/);
  });

  it('implicit shortfall is accepted without error', () => {
    const raw = score(part('P1', [measure('0', [note(1)], { divisions: 1, implicit: true })]));
    const m = buildScore(raw).parts[0]?.measures[0];
    expect(m?.isImplicit).toBe(true);
    expect(m?.beatCells).toHaveLength(4);
  });

  it('D-090, was a rejection: implicit excess is read as written: 5 beats, 5 cells, flagged irregular', () => {
    const raw = score(part('P1', [measure('0', [note(4), note(1)], { divisions: 1, implicit: true })]));
    const m = buildScore(raw).parts[0]?.measures[0];
    expect(m?.irregular).toEqual({ writtenTicks: 5, expectedTicks: 4 });
    expect(m?.beatCells).toHaveLength(5);
  });

  it('implicit with no events -> MEASURE_DURATION_MISMATCH', () => {
    const raw = score(part('P1', [measure('0', [], { divisions: 1, implicit: true })]));
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'MEASURE_DURATION_MISMATCH' });
  });

  it('compound time uses integer arithmetic (6/8 = 3 quarters)', () => {
    const raw = score(
      part('P1', [measure('1', [note(1, { durationType: 'eighth' }), note(2), note(3, { durationType: 'quarter', dotCount: 1 })], { divisions: 2, times: [time(6, 8)] })]),
    );
    const cells = buildScore(raw).parts[0]?.measures[0]?.beatCells ?? [];
    expect(cells).toHaveLength(2);
    // divisions 2: eighth (1 tick) + quarter (2) + dotted quarter (3) = 6 ticks = 2 dotted-quarter beats.
    expect(cells[0]?.events.map((e) => e.durationTicks)).toEqual([1, 2]);
    expect(cells[1]?.events.map((e) => e.durationTicks)).toEqual([3]);
    expect(cells[1]?.events[0]).toMatchObject({ durationType: 'quarter', dotCount: 1 });
  });
});

describe('durations', () => {
  it('infers a null type from ticks and ignores the raw dot count', () => {
    const raw = score(
      part('P1', [measure('1', [note(3, { durationType: null, dotCount: 0 }), note(1, { durationType: null, dotCount: 2 }), note(2, { durationType: null })], { divisions: 2, times: [time(3, 4)] })]),
    );
    const cells = buildScore(raw).parts[0]?.measures[0]?.beatCells ?? [];
    expect(cells[0]?.events[0]).toMatchObject({ durationType: 'quarter', dotCount: 1, durationTicks: 3 });
    expect(cells[1]?.events[0]).toMatchObject({ durationType: 'eighth', dotCount: 0, durationTicks: 1 });
    expect(cells[2]?.events[0]).toMatchObject({ durationType: 'quarter', dotCount: 0, durationTicks: 2 });
  });

  it('keeps durationTicks authoritative: a written type is used as written', () => {
    const raw = score(part('P1', [measure('1', [note(4, { durationType: 'eighth' })], { divisions: 1 })]));
    const ev = buildScore(raw).parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(ev).toMatchObject({ durationType: 'eighth', durationTicks: 4 });
  });

  it('un-inferable null type -> DURATION_UNKNOWN_TYPE for a note', () => {
    const raw = score(part('P1', [measure('1', [note(5, { durationType: null })], { divisions: 1, times: [time(5, 4)] })]));
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'DURATION_UNKNOWN_TYPE' });
  });

  it('un-inferable null type -> DURATION_UNKNOWN_TYPE for a rest (not defaulted to whole)', () => {
    const raw = score(part('P1', [measure('1', [rest(5, null)], { divisions: 1, times: [time(5, 4)] })]));
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'DURATION_UNKNOWN_TYPE' });
  });

  it('unrecognised non-null type -> DURATION_UNKNOWN_TYPE', () => {
    const raw = score(part('P1', [measure('1', [note(4, { durationType: 'breve' })], { divisions: 1 })]));
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'DURATION_UNKNOWN_TYPE' });
  });

  it('dotCount above 2 -> DURATION_INVALID_DOT_COUNT', () => {
    const raw = score(part('P1', [measure('1', [note(4, { dotCount: 3 })], { divisions: 1 })]));
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'DURATION_INVALID_DOT_COUNT' });
  });
});

describe('defence in depth', () => {
  it('isChord -> UNSUPPORTED_CHORD naming part and measure', () => {
    const raw = score(
      part('P1', [
        measure('1', fourQuarters(), { divisions: 1 }),
        measure('2', [note(1), note(1, { isChord: true }), note(1), note(1)]),
      ]),
    );
    const err = errorOf(() => buildScore(raw));
    expect(err.code).toBe('UNSUPPORTED_CHORD');
    expect(err.message).toMatch(/P1/);
    expect(err.message).toMatch(/measure 2/);
  });

  // Defence in depth (D-022, D-042): the parser splits a two-voice staff into single-voice parts, so a
  // RawPart that still holds two voices is malformed and buildScore rejects it.
  it('two distinct voices in one RawPart -> UNSUPPORTED_VOICE_STRUCTURE at the first offending measure', () => {
    const raw = score(
      part('P1', [
        measure('1', fourQuarters(), { divisions: 1 }),
        measure('2', [note(1), note(1, { voice: '2' }), note(1), note(1)]),
      ]),
    );
    const err = errorOf(() => buildScore(raw));
    expect(err.code).toBe('UNSUPPORTED_VOICE_STRUCTURE');
    expect(err.message).toMatch(/measure 2/);
  });

  it('a different voice string in another part is allowed', () => {
    const raw = score(
      part('P1', [measure('1', fourQuarters(), { divisions: 1 })]),
      part('P2', [measure('1', [note(1, { voice: '2' }), note(1, { voice: '2' }), note(1, { voice: '2' }), note(1, { voice: '2' })], { divisions: 1 })]),
    );
    expect(buildScore(raw).parts).toHaveLength(2);
  });

  it('reports the first offending element in document order within a part', () => {
    // Measure 1 has a bad duration; measure 2 has a chord. The duration error comes first.
    const raw = score(
      part('P1', [
        measure('1', [note(1), note(0), note(1), note(1)], { divisions: 1 }),
        measure('2', [note(1, { isChord: true })]),
      ]),
    );
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'UNSUPPORTED_NOTE_DURATION' });
  });

  it('reports the first offending part, in RawScore order', () => {
    const raw = score(
      part('P1', [measure('1', [note(1, { isChord: true })], { divisions: 1 })]),
      part('P2', [measure('1', [note(0)], { divisions: 1 })]),
    );
    expect(caught(() => buildScore(raw))).toMatchObject({ code: 'UNSUPPORTED_CHORD' });
  });

  it('invalid durations (note and rest) -> UNSUPPORTED_NOTE_DURATION, message <= 200 chars', () => {
    const bad: unknown[] = [0, -1, 1.5, Number.NaN, undefined];
    for (const d of bad) {
      for (const ev of [note(d as number), rest(d as number)]) {
        const raw = score(part('P9', [measure('7', [ev], { divisions: 1 })]));
        const err = errorOf(() => buildScore(raw));
        expect(err.code).toBe('UNSUPPORTED_NOTE_DURATION');
        expect(err.message.length).toBeLessThanOrEqual(200);
        expect(err.message).toMatch(/P9/);
        expect(err.message).toMatch(/measure 7/);
      }
    }
  });
});

describe('inputs are not mutated', () => {
  it('leaves the RawScore unchanged', () => {
    const raw = score(part('P1', [measure('1', fourQuarters(), { divisions: 1, keys: [key(2)] })]));
    const before = JSON.stringify(raw);
    buildScore(raw);
    expect(JSON.stringify(raw)).toBe(before);
    expect(first(raw).events).toHaveLength(4);
  });
});
