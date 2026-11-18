// Part-relative reference register (D-058, Option B): the median helper, the reference-octave choice and the
// determinism cases (ties, short passages, rests, chords, wide spans). Parts are built by hand; pitches are written as
// scientific names. Expected values are worked out BY HAND from the rule, not by calling the function under test.
import { describe, expect, it } from 'vitest';
import { MAJOR_DO, MINOR_DO, NATURAL } from '../../presentation/__tests__/registerOracle.ts';
import { solfaForScore } from '../solfa/convert.ts';
import { medianOf, partReferenceMedian, partReferenceMedians, referenceOctaveFor, registerOf, soundingSamples } from '../solfa/register.ts';
import type { BeatCell, KeySignature, Measure, NoteEvent, Part, PartTranspose, Pitch, ScoreEvent, Score } from '../types.ts';

const STEP_OF = 'CDEFGAB';
/** 'C4' 'F#3' 'Bb2' 'Gx4' -> Pitch. */
function pitch(text: string): Pitch {
  const m = /^([A-G])(bb|b|#|x)?(\d)$/.exec(text);
  if (m === null) throw new Error(`bad pitch ${text}`);
  const alter = { '': 0, '#': 1, b: -1, x: 2, bb: -2 }[m[2] ?? ''] ?? 0;
  return { step: m[1] as Pitch['step'], alter, octave: Number(m[3]) };
}
interface Spec {
  /** Tones of a chord, first = main pitch. `^s` starts and `^e` stops a tie, `^b` both. */
  note?: string[];
  rest?: true;
  unresolved?: true;
  /** Microtonal main pitch alter, overriding. */
  alter?: number;
}
const n = (...tones: string[]): Spec => ({ note: tones });
const REST: Spec = { rest: true };
const UNRESOLVED: Spec = { unresolved: true };

function eventOf(spec: Spec): ScoreEvent {
  const base = { durationTicks: 1, durationType: 'quarter' as const, dotCount: 0 as const };
  if (spec.rest === true) return { kind: 'rest', ...base };
  if (spec.unresolved === true) return { kind: 'unresolved', ...base };
  const tones = (spec.note ?? []).map((t) => {
    const tie = /\^([seb])$/.exec(t)?.[1] ?? '';
    const p = pitch(t.replace(/\^[seb]$/, ''));
    return { pitch: spec.alter === undefined ? p : { ...p, alter: spec.alter }, tieStart: tie === 's' || tie === 'b', tieStop: tie === 'e' || tie === 'b' };
  });
  const [first, ...rest] = tones;
  if (first === undefined) throw new Error('empty note');
  const event: NoteEvent = { kind: 'note', ...base, pitch: first.pitch, tieStart: first.tieStart, tieStop: first.tieStop, lyrics: [] };
  if (rest.length > 0) event.chordTones = rest;
  return event;
}

function measureOf(number: string, specs: Spec[], key: KeySignature): Measure {
  const cells: BeatCell[] = specs.map((s, i) => ({
    beatIndex: i, events: [eventOf(s)], isContinuation: false, originBeatIndex: null, isTieContinuation: false, isRest: s.rest === true,
  }));
  return { number, isImplicit: false, divisionsPerQuarter: 1, activeKey: key, timeSignature: { beats: 4, beatType: 4 }, beatCells: cells };
}

const C_MAJOR: KeySignature = { fifths: 0, mode: 'major' };
/** `measures[m]` is the list of events of measure m. */
function partOf(measures: Spec[][], key: KeySignature = C_MAJOR, transpose?: PartTranspose, id = 'P1'): Part {
  return {
    id, name: id, voice: null, split: null, ...(transpose === undefined ? {} : { transpose }),
    measures: measures.map((m, i) => measureOf(String(i + 1), m, key)),
  };
}
const scoreOf = (...parts: Part[]): Score => ({ title: 'T', repeatMeasures: [], parts });
const midi = (text: string): number => 12 * (pitch(text).octave + 1) + (NATURAL[STEP_OF.indexOf(pitch(text).step)] ?? 0) + pitch(text).alter;

describe('medianOf', () => {
  it('odd count: the middle value', () => expect(medianOf([5, 1, 3])).toBe(3));
  it('even count: the mean of the two middle values, which may end in .5', () => {
    expect(medianOf([60, 61])).toBe(60.5);
    expect(medianOf([60, 72, 48, 84])).toBe(66);
  });
  it('is independent of the order of the input and does not change it', () => {
    const values = [67, 55, 72, 60, 64, 60];
    const copy = [...values];
    expect(medianOf(values)).toBe(62);
    expect(values).toEqual(copy);
    expect(medianOf([...values].reverse())).toBe(62);
    expect(medianOf([60, 60, 60, 60, 72, 72])).toBe(60);
  });
  it('no values: null', () => expect(medianOf([])).toBeNull());
  it('one value is its own median; equal values give that value', () => {
    expect(medianOf([61])).toBe(61);
    expect(medianOf([50, 50, 50, 50])).toBe(50);
  });
});

describe('soundingSamples: one entry per attack, as playback sounds it', () => {
  it('a note and each chord tone count once; rests and unresolved time count nothing', () => {
    const part = partOf([[n('C4'), REST, n('E4', 'G4', 'C5'), UNRESOLVED]]);
    expect(soundingSamples(part)).toEqual([60, 64, 67, 72]);
  });
  it('a tie continuation is not sampled: a long tied note counts once', () => {
    const part = partOf([[n('C3^s'), n('C3^b'), n('C3^b'), n('C3^e')], [n('G4')]]);
    expect(soundingSamples(part)).toEqual([48, 67]);
  });
  it('a tie stop after a rest, a different pitch or an untied note is a new attack', () => {
    expect(soundingSamples(partOf([[n('C4^s'), REST, n('C4^e')]]))).toEqual([60, 60]);
    expect(soundingSamples(partOf([[n('C4^s'), n('D4^e')]]))).toEqual([60, 62]);
    expect(soundingSamples(partOf([[n('C4'), n('C4^e')]]))).toEqual([60, 60]);
  });
  it('ties are followed across barlines, tone by tone in a chord', () => {
    const part = partOf([[n('C4^s', 'E4'), n('C4^b', 'E4^s')], [n('C4^e', 'E4^e')]]);
    // second chord: C4 is held, E4 is a new attack; third chord (next measure): C4 held, E4 held.
    expect(soundingSamples(part)).toEqual([60, 64, 64]);
  });
  it('a transposing part is sampled in the SOUNDING pitch, as playback computes it', () => {
    const horn = partOf([[n('C5'), n('G4')]], C_MAJOR, { diatonic: -4, chromatic: -7, octaveChange: 0 });
    expect(soundingSamples(horn)).toEqual([72 - 7, 67 - 7]);
    const tenor = partOf([[n('C5')]], C_MAJOR, { diatonic: 0, chromatic: 0, octaveChange: -1 });
    expect(soundingSamples(tenor)).toEqual([60]);
  });
  it('a microtonal alter counts at its exact value', () => {
    expect(soundingSamples(partOf([[{ note: ['C4'], alter: 0.5 }, n('D4')]]))).toEqual([60.5, 62]);
    expect(partReferenceMedian(partOf([[{ note: ['C4'], alter: 0.5 }, n('D4')]]))).toBe(61.25);
  });
});

describe('partReferenceMedian', () => {
  it('single note: that note; two notes: their mean', () => {
    expect(partReferenceMedian(partOf([[n('C2')]]))).toBe(36);
    expect(partReferenceMedian(partOf([[n('C4'), n('C5')]]))).toBe(66);
  });
  it('a part with only rests (or unresolved time) has no median', () => {
    expect(partReferenceMedian(partOf([[REST, REST], [REST]]))).toBeNull();
    expect(partReferenceMedian(partOf([[UNRESOLVED]]))).toBeNull();
    expect(partReferenceMedian(partOf([]))).toBeNull();
  });
  it('durations do not weight the median: a long note counts as one attack', () => {
    const long: NoteEvent = { ...(eventOf(n('C3')) as NoteEvent), durationTicks: 16 };
    const part = partOf([[n('G4'), n('C5'), n('E5')]]);
    (part.measures[0] as Measure).beatCells[0] = { ...(part.measures[0] as Measure).beatCells[0]!, events: [long] };
    expect(partReferenceMedian(part)).toBe(72); // 48 72 76 -> median 72, not pulled down by the long C3
  });
  it('one median per part, each from that part alone', () => {
    const s = partOf([[n('C5'), n('D5')]], C_MAJOR, undefined, 'S');
    const b = partOf([[n('C3'), n('D3')]], C_MAJOR, undefined, 'B');
    expect(partReferenceMedians([s, b, partOf([[REST]], C_MAJOR, undefined, 'R')])).toEqual([73, 49, null]);
  });
});

describe('referenceOctaveFor: the tonic NEAREST the median is the unmarked Do (owner, 2026-11-19); ties pick the lower tonic', () => {
  it('C major: on a Do picks it; below the midpoint the lower Do, above it the upper; exactly 6 semitones above picks the lower', () => {
    expect(referenceOctaveFor(C_MAJOR, 60)).toBe(4); // on C4: dL = 0
    expect(referenceOctaveFor(C_MAJOR, 65)).toBe(4); // dL 5, dU 7
    expect(referenceOctaveFor(C_MAJOR, 65.5)).toBe(4); // dL 5.5, dU 6.5
    expect(referenceOctaveFor(C_MAJOR, 66)).toBe(4); // dL 6 = dU 6: the tie goes to the lower tonic
    expect(referenceOctaveFor(C_MAJOR, 66.5)).toBe(5); // dL 6.5, dU 5.5
    expect(referenceOctaveFor(C_MAJOR, 67)).toBe(5); // dL 7, dU 5
    expect(referenceOctaveFor(C_MAJOR, 71.5)).toBe(5); // dU 0.5
    expect(referenceOctaveFor(C_MAJOR, 72)).toBe(5); // on C5
    expect(referenceOctaveFor(C_MAJOR, 59.5)).toBe(4); // L = C3 (dL 11.5), U = C4 (dU 0.5)
    expect(referenceOctaveFor(C_MAJOR, 59)).toBe(4);
    expect(referenceOctaveFor(C_MAJOR, 36)).toBe(2);
    expect(referenceOctaveFor(C_MAJOR, 42)).toBe(2); // tie between C2 and C3
    expect(referenceOctaveFor(C_MAJOR, 42.5)).toBe(3);
  });
  it('Alleluia bass: G major, median D3 = 50: L = G2 (43), U = G3 (55), dL 7 > dU 5, so Do = G3', () => {
    const g: KeySignature = { fifths: 1, mode: 'major' };
    expect(referenceOctaveFor(g, 50)).toBe(3);
    expect(referenceOctaveFor(g, 49)).toBe(2); // dL 6 = dU 6: lower
    expect(referenceOctaveFor(g, 49.5)).toBe(3);
    expect(referenceOctaveFor(g, 48.5)).toBe(2); // dL 5.5
  });
  it('G major: Do = G4 = 67', () => {
    const g: KeySignature = { fifths: 1, mode: 'major' };
    expect(referenceOctaveFor(g, 67)).toBe(4);
    expect(referenceOctaveFor(g, 66.5)).toBe(4); // dU 0.5
    expect(referenceOctaveFor(g, 72.5)).toBe(4); // dL 5.5
    expect(referenceOctaveFor(g, 73)).toBe(4); // tie, lower
    expect(referenceOctaveFor(g, 73.5)).toBe(5);
    expect(referenceOctaveFor(g, 78.5)).toBe(5);
    expect(referenceOctaveFor(g, 79)).toBe(5);
  });
  it('a key whose tonic is spelled across the B/C boundary: C-flat major Do = Cb = sounds B (11 mod 12)', () => {
    const cb: KeySignature = { fifths: -7, mode: 'major' };
    // Cb4 = MIDI 59, Cb5 = 71.
    expect(referenceOctaveFor(cb, 59)).toBe(4);
    expect(referenceOctaveFor(cb, 58.5)).toBe(4); // L = Cb3 47 (dL 11.5), U = Cb4 59 (dU 0.5)
    expect(referenceOctaveFor(cb, 64.5)).toBe(4); // dL 5.5
    expect(referenceOctaveFor(cb, 65)).toBe(4); // tie
    expect(referenceOctaveFor(cb, 65.5)).toBe(5);
    expect(referenceOctaveFor(cb, 70.5)).toBe(5);
    expect(referenceOctaveFor(cb, 71)).toBe(5);
    // C-sharp major Do = C#4 = 61.
    expect(referenceOctaveFor({ fifths: 7, mode: 'major' }, 61)).toBe(4);
    expect(referenceOctaveFor({ fifths: 7, mode: 'major' }, 60.5)).toBe(4);
    expect(referenceOctaveFor({ fifths: 7, mode: 'major' }, 67)).toBe(4); // tie
    expect(referenceOctaveFor({ fifths: 7, mode: 'major' }, 67.5)).toBe(5);
  });
  it('a minor key reads the minor tonic (A minor Do = A)', () => {
    expect(referenceOctaveFor({ fifths: 0, mode: 'minor' }, 69)).toBe(4);
    expect(referenceOctaveFor({ fifths: 0, mode: 'minor' }, 68.5)).toBe(4);
    expect(referenceOctaveFor({ fifths: 0, mode: 'minor' }, 75)).toBe(4); // tie: A4 69 + 6
    expect(referenceOctaveFor({ fifths: 0, mode: 'minor' }, 75.5)).toBe(5);
  });
  it('unknown mode is read as major', () => {
    expect(referenceOctaveFor({ fifths: 0, mode: 'unknown' }, 60)).toBe(4);
    expect(referenceOctaveFor({ fifths: 0, mode: 'unknown' }, 66)).toBe(4);
    expect(referenceOctaveFor({ fifths: 0, mode: 'unknown' }, 66.5)).toBe(5);
  });
  it('a transposing part uses the SOUNDING tonic: horn in F written in C sounds in F, Do = F4 = 65', () => {
    const horn: PartTranspose = { diatonic: -4, chromatic: -7, octaveChange: 0 };
    expect(referenceOctaveFor(C_MAJOR, 65, horn)).toBe(4);
    expect(referenceOctaveFor(C_MAJOR, 64.5, horn)).toBe(4); // dU 0.5
    expect(referenceOctaveFor(C_MAJOR, 71, horn)).toBe(4); // tie: 65 + 6
    expect(referenceOctaveFor(C_MAJOR, 71.5, horn)).toBe(5);
    // Clarinet in B-flat written in C major sounds in B-flat: Bb3 = 58, Bb4 = 70.
    const clarinet: PartTranspose = { diatonic: -1, chromatic: -2, octaveChange: 0 };
    expect(referenceOctaveFor(C_MAJOR, 58, clarinet)).toBe(3);
    expect(referenceOctaveFor(C_MAJOR, 57.5, clarinet)).toBe(3);
    expect(referenceOctaveFor(C_MAJOR, 64, clarinet)).toBe(3); // tie: 58 + 6
    expect(referenceOctaveFor(C_MAJOR, 64.5, clarinet)).toBe(4);
    expect(referenceOctaveFor(C_MAJOR, 70, clarinet)).toBe(4);
    // An octave-change part keeps the tonic letter: a tenor written C major, sounding an octave lower, Do = C.
    expect(referenceOctaveFor(C_MAJOR, 60, { diatonic: 0, chromatic: 0, octaveChange: -1 })).toBe(4);
    expect(referenceOctaveFor(C_MAJOR, 67, { diatonic: 0, chromatic: 0, octaveChange: -1 })).toBe(5);
  });
  it('all 15 major and 15 minor tonics, medians 30..100 in half steps: the chosen Do is within 6 semitones, 6 only below the median (tonic table written out by hand)', () => {
    let checked = 0;
    for (const mode of ['major', 'minor'] as const) {
      for (let fifths = -7; fifths <= 7; fifths++) {
        const [letter, alter] = (mode === 'minor' ? MINOR_DO : MAJOR_DO)[fifths] ?? ['C', 0];
        const tonicClass = (NATURAL[STEP_OF.indexOf(letter)] ?? 0) + alter;
        for (let median = 30; median <= 100; median += 0.5) {
          const k = referenceOctaveFor({ fifths, mode }, median);
          const doMidi = 12 * (k + 1) + tonicClass;
          // nearest tonic: -6 < median - Do <= 6 (the lower tonic wins the tie at exactly +6)
          const away = median - doMidi;
          expect(away > -6 && away <= 6, `${mode} ${fifths} median ${median}: octave ${k}`).toBe(true);
          checked += 1;
        }
      }
    }
    expect(checked).toBe(2 * 15 * 141);
  });
});

describe('registerOf with a part median', () => {
  it('the reference Do itself is unmarked, 12 above is +1, the Ti below it is -1, in every major and minor key', () => {
    for (const mode of ['major', 'minor'] as const) {
      for (let fifths = -7; fifths <= 7; fifths++) {
        const key: KeySignature = { fifths, mode };
        for (const median of [40, 52.5, 60, 66, 66.5, 79]) {
          const k = referenceOctaveFor(key, median);
          const [letter, alter] = (mode === 'minor' ? MINOR_DO : MAJOR_DO)[fifths] ?? ['C', 0];
          const at = (octave: number): Pitch => ({ step: letter as Pitch['step'], alter, octave });
          const where = `${mode} ${fifths} median ${median}`;
          expect(registerOf(at(k), key, { referenceMedian: median }), where).toBe(0);
          expect(registerOf(at(k + 1), key, { referenceMedian: median }), where).toBe(1);
          expect(registerOf(at(k - 1), key, { referenceMedian: median }), where).toBe(-1);
          expect(registerOf(at(k + 2), key, { referenceMedian: median }), where).toBe(2);
        }
      }
    }
  });
  it('without a median (standalone call) the reference is the tonic letter in octave 4, as before', () => {
    expect(registerOf(pitch('C4'), C_MAJOR)).toBe(0);
    expect(registerOf(pitch('B3'), C_MAJOR)).toBe(-1);
  });
});

const solfaRegisters = (part: Part): (number | null)[] =>
  solfaForScore(scoreOf(part)).parts[0]?.measures.flatMap((m) =>
    m.beatCells.flatMap((c) => c.events.flatMap((e) => (e.kind === 'degree' || e.kind === 'unsupported' ? [e.register, ...(e.chordTones ?? []).map((t) => t.register)] : [null]))),
  ) ?? [];

describe('determinism cases (solfaForScore)', () => {
  it('a single-note part: the median is that note, so it is unmarked when its Do is the nearest tonic and marked when the next Do is nearer', () => {
    // C major. On or within 6 semitones above a C (C2, E3, F#5 = tie with C5, F#4 = tie with C4): unmarked.
    for (const note of ['C2', 'E3', 'C6', 'F#5', 'F#4']) expect(solfaRegisters(partOf([[n(note)]])), note).toEqual([0]);
    // More than 6 above a C: the next C up is nearer, so the note is one octave below its Do.
    for (const note of ['G3', 'G4', 'B4', 'A2']) expect(solfaRegisters(partOf([[n(note)]])), note).toEqual([-1]);
  });
  it('two notes an octave apart: C4 C5, median 66 = exactly 6 above C4, tie -> lower Do = C4 -> d d\'', () => {
    expect(solfaRegisters(partOf([[n('C4'), n('C5')]]))).toEqual([0, 1]);
    expect(solfaRegisters(partOf([[n('C5'), n('C4')]]))).toEqual([1, 0]); // order of appearance does not matter
  });
  it('an even count whose mean lies exactly on a Do uses that Do', () => {
    // A3 = 57 and D#4 = 63: mean 60 = C4, so Do = C4: A3 is -1, D#4 is 0.
    expect(solfaRegisters(partOf([[n('A3'), n('D#4')]]))).toEqual([-1, 0]);
    // The same with the notes the other way round and one more of each.
    expect(solfaRegisters(partOf([[n('D#4'), n('A3'), n('D#4'), n('A3')]]))).toEqual([0, -1, 0, -1]);
  });
  it('a .5 median just below a Do: that Do is the nearest', () => {
    // B3 = 59 and C4 = 60: median 59.5, C3 is 11.5 away and C4 is 0.5 away, so Do = C4: B3 is -1 (t,), C4 is 0 (d).
    expect(solfaRegisters(partOf([[n('B3'), n('C4')]]))).toEqual([-1, 0]);
  });
  it('a median exactly 6 semitones above a Do picks that (lower) Do; 5.5 above picks it; 6.5 above picks the upper Do', () => {
    // C4 + F#4 = 60, 66: median 63 (3 above C4). Use C4/C5 (median 66, exactly 6 above C4): Do = C4.
    expect(solfaRegisters(partOf([[n('C4'), n('C5')]]))).toEqual([0, 1]);
    // C4 and B4: median 65.5 (5.5 above C4): Do = C4.
    expect(solfaRegisters(partOf([[n('C4'), n('B4')]]))).toEqual([0, 0]);
    // D4 and C5 = 62, 72: median 67 (7 above C4, 5 below C5): Do = C5, so D4 is -1 and C5 is 0.
    expect(solfaRegisters(partOf([[n('D4'), n('C5')]]))).toEqual([-1, 0]);
    // C4 and C#5 = 60, 73: median 66.5 (6.5 above C4): Do = C5: C4 is -1, C#5 is 0.
    expect(solfaRegisters(partOf([[n('C4'), n('C#5')]]))).toEqual([-1, 0]);
  });
  it('a long tied note counts once, so it does not drag the median down', () => {
    // C3 tied over four crotchets, then G4 C5 E5: attacks 48 67 72 76, median 69.5 (9.5 above C4, 2.5 below C5), Do = C5.
    // Counted four times the median would be 48 and Do = C3.
    const part = partOf([[n('C3^s'), n('C3^b'), n('C3^b'), n('C3^e')], [n('G4'), n('C5'), n('E5')]]);
    expect(partReferenceMedian(part)).toBe(69.5);
    expect(solfaRegisters(part)).toEqual([-2, -2, -2, -2, -1, 0, 0]);
  });
  it('every chord tone counts: the same notes as chords move the median', () => {
    // Main pitch only would be C4 (median 60, Do = C4). With every tone the attacks are 60 64 67 72 76,
    // median 67 (7 above C4, 5 below C5), Do = C5.
    const part = partOf([[n('C4', 'E4', 'G4', 'C5', 'E5')]]);
    expect(partReferenceMedian(part)).toBe(67);
    expect(solfaRegisters(part)).toEqual([-1, -1, -1, 0, 0]);
  });
  it('a part spanning three octaves gets double marks at the extremes', () => {
    // 36 48 60 60 60 72 72 84 -> median 60, Do = C4.
    const part = partOf([[n('C2'), n('C3'), n('C4'), n('C4')], [n('C4'), n('C5'), n('C5'), n('C6')]]);
    expect(solfaRegisters(part)).toEqual([-2, -1, 0, 0, 0, 1, 1, 2]);
  });
  it('a part made only of rests: no median and nothing to mark', () => {
    const part = partOf([[REST, REST, REST, REST]]);
    expect(partReferenceMedian(part)).toBeNull();
    expect(solfaForScore(scoreOf(part)).parts[0]?.measures[0]?.beatCells.every((c) => c.events.every((e) => e.kind === 'rest'))).toBe(true);
  });
  it('rests and unresolved time between the notes change nothing', () => {
    const plain = partOf([[n('C4'), n('E4'), n('G4'), n('C5')]]);
    const padded = partOf([[n('C4'), REST, n('E4'), UNRESOLVED], [n('G4'), REST, REST, n('C5')]]);
    expect(partReferenceMedian(padded)).toBe(partReferenceMedian(plain));
    const marks = solfaRegisters(padded).filter((r): r is number => r !== null);
    expect(marks).toEqual([0, 0, 0, 1]);
  });
  it('a mid-score key change re-derives Do from the SAME part median', () => {
    // Attacks G4 D4 G4 D4 = 67 62 67 62, median 64.5, the same for both keys.
    const part = partOf([[n('G4'), n('D4')]], C_MAJOR);
    part.measures.push(measureOf('2', [n('G4'), n('D4')], { fifths: 1, mode: 'major' }));
    expect(partReferenceMedian(part)).toBe(64.5); // sorted 62 62 67 67 -> (62 + 67) / 2
    // C major: 64.5 is 4.5 above C4, so Do = C4 (G4 0, D4 0). G major: G3 is 9.5 away and G4 2.5 away, so Do = G4 (G4 0, D4 -1).
    expect(solfaRegisters(part)).toEqual([0, 0, 0, -1]);
  });
  it('one part never reads another: changing the bass leaves the soprano unchanged', () => {
    const soprano = partOf([[n('G4'), n('C5'), n('E5'), n('C5')]], C_MAJOR, undefined, 'S');
    const bassLow = partOf([[n('C2'), n('G2'), n('C3'), n('G2')]], C_MAJOR, undefined, 'B');
    const bassHigh = partOf([[n('C5'), n('G5'), n('C6'), n('G5')]], C_MAJOR, undefined, 'B');
    const registersOf = (p: number, score: Score): number[] =>
      (solfaForScore(score).parts[p]?.measures[0]?.beatCells.flatMap((c) => c.events.map((e) => (e.kind === 'degree' ? e.register : NaN)))) ?? [];
    expect(registersOf(0, scoreOf(soprano, bassLow))).toEqual(registersOf(0, scoreOf(soprano, bassHigh)));
    expect(registersOf(1, scoreOf(soprano, bassLow))).toEqual(registersOf(1, scoreOf(soprano, bassHigh)));
  });
  it('the part median is the one registerOf is given: solfaForScore equals registerOf with partReferenceMedian', () => {
    const part = partOf([[n('E3'), n('G3'), n('C4'), n('G4')], [n('D3'), n('B3'), n('F4'), n('A4')]]);
    const median = partReferenceMedian(part) as number;
    const want = ['E3', 'G3', 'C4', 'G4', 'D3', 'B3', 'F4', 'A4'].map((t) => registerOf(pitch(t), C_MAJOR, { referenceMedian: median }));
    expect(solfaRegisters(part)).toEqual(want);
    expect(midi('E3')).toBe(52);
  });
});
