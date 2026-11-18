// @vitest-environment happy-dom
// MusicXML <transpose> (D-050): the notes of a transposing part are written pitch. The model keeps them as
// written (so sol-fa and the printed letters follow the written key) and records the part's offset; playback
// adds the offset exactly once, together with the user's whole-score shift.
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { transposeScore } from '../../music/transpose.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline, frequencyOf } from '../../audio/timeline.ts';
import { soundingOffset } from '../../music/types.ts';
import type { Score } from '../../music/types.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

/** One-measure part in 4/4 whose first note is written pitch D4; `key` is the fifths of its written key. */
function part(id: string, transpose: string, fifths = 0, later = ''): string {
  const attrs = `<attributes><divisions>4</divisions><key><fifths>${fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${transpose}</attributes>`;
  const m1 = measureXml('1', attrs + noteXml('', 'D') + noteXml('', 'D') + noteXml('', 'D') + noteXml('', 'D'));
  const m2 = measureXml('2', later + noteXml('', 'D') + noteXml('', 'D') + noteXml('', 'D') + noteXml('', 'D'));
  return partXml(id, m1 + m2);
}
const tr = (d: number | null, c: number, o: number | null = null, extra = ''): string =>
  `<transpose>${d === null ? '' : `<diatonic>${d}</diatonic>`}<chromatic>${c}</chromatic>${o === null ? '' : `<octave-change>${o}</octave-change>`}${extra}</transpose>`;

const single = (name: string, transpose: string, fifths = 0, later = ''): string =>
  scoreXml({ list: scorePartXml('P1', name), parts: part('P1', transpose, fifths, later) });
const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const D4 = 62;
const freqOfMidi = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);
const firstFrequency = (s: Score, shift = 0, partIndex = 0): number =>
  buildTimeline(s, { transposeSemitones: shift }).parts[partIndex]?.notes[0]?.frequency ?? NaN;
const near = (a: number, b: number): void => expect(Math.abs(a - b)).toBeLessThan(1e-9);

describe('transposing instruments: offset from <transpose>', () => {
  const cases: [string, string, number, number][] = [
    ['Clarinet in Bb', tr(-1, -2), -2, 2],
    ['Horn in F', tr(-4, -7), -7, 0],
    ['Horn in Eb', tr(-5, -9), -9, 0],
    ['Alto Sax in Eb', tr(-5, -9), -9, 0],
    ['Bass Clarinet', tr(-8, -14), -14, 0],
    ['Double Bass', tr(0, 0, -1), -12, 0],
    ['Piccolo', tr(0, 0, 1), 12, 0],
    ['Tenor', tr(0, 0, -1), -12, 0],
    ['Trumpet in D', tr(1, 2), 2, 0],
    ['Cor anglais', tr(-4, -7), -7, 0],
  ];
  for (const [name, xml, offset, fifths] of cases) {
    it(`${name}: sounding offset ${offset}, written pitch kept, playback = written + offset`, () => {
      const score = build(single(name, xml, fifths));
      const p = score.parts[0];
      expect(p?.transpose).toBeDefined();
      expect(soundingOffset(p as NonNullable<typeof p>)).toBe(offset);
      const first = p?.measures[0]?.beatCells[0]?.events[0];
      expect(first).toMatchObject({ kind: 'note', pitch: { step: 'D', alter: 0, octave: 4 } });
      near(firstFrequency(score), freqOfMidi(D4 + offset));
    });
  }

  it('octave-change and chromatic add up', () => {
    const score = build(single('Guitar', tr(-1, -2, -1)));
    near(firstFrequency(score), freqOfMidi(D4 - 14));
  });

  it('a part without <transpose> or with all zeros has no transposition', () => {
    expect(build(single('Soprano', '')).parts[0]?.transpose).toBeUndefined();
    expect(build(single('Soprano', tr(0, 0, 0))).parts[0]?.transpose).toBeUndefined();
    near(firstFrequency(build(single('Soprano', ''))), freqOfMidi(D4));
  });

  it('a restated identical <transpose> in a later measure is accepted', () => {
    const score = build(single('Clarinet in Bb', tr(-1, -2), 2, `<attributes>${tr(-1, -2)}</attributes>`));
    expect(score.parts[0]?.transpose).toEqual({ diatonic: -1, chromatic: -2, octaveChange: 0 });
  });
});

describe('written pitch is kept: sol-fa and key follow the written key', () => {
  it('a Bb clarinet written in C major reads doh-based from its written key, same as a C instrument', () => {
    const clarinet = build(single('Clarinet in Bb', tr(-1, -2)));
    const plain = build(single('Clarinet', ''));
    // Degrees and alterations follow the WRITTEN key, as for a C instrument. The register follows the SOUNDING
    // pitch (D-058): the written D4 sounds C4, a second above the sounding tonic B-flat 3. The part's median is that C4, so its
    // reference Do is B-flat 3 (58 <= 60 < 70) and the note is unmarked: r.
    const degrees = (s: Score): unknown => JSON.parse(JSON.stringify(solfaForScore(s), (k, v: unknown) => (k === 'register' ? undefined : v))) as unknown;
    expect(degrees(clarinet)).toEqual(degrees(plain));
    const first = (s: Score): unknown => solfaForScore(s).parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(first(plain)).toMatchObject({ degree: 2, register: 0 });
    expect(first(clarinet)).toMatchObject({ degree: 2, register: 0 });
    expect(clarinet.parts[0]?.measures[0]?.activeKey.fifths).toBe(0);
  });

  it('parts with different written keys keep their own key (concert pitch is only a playback matter)', () => {
    const xml = scoreXml({
      list: scorePartXml('P1', 'Flute') + scorePartXml('P2', 'Clarinet in Bb'),
      parts: part('P1', '', 0) + part('P2', tr(-1, -2), 2),
    });
    const score = build(xml);
    expect(score.parts.map((p) => p.measures[0]?.activeKey.fifths)).toEqual([0, 2]);
    near(firstFrequency(score, 0, 0), freqOfMidi(D4));
    near(firstFrequency(score, 0, 1), freqOfMidi(D4 - 2));
  });
});

describe('no double transposition with the whole-score shift (D-037)', () => {
  it('shift +3: written pitch moves by 3 once, offset is added once', () => {
    const score = build(single('Clarinet in Bb', tr(-1, -2), 2));
    const moved = transposeScore(score, 3) as Score;
    expect(moved.parts[0]?.transpose).toEqual(score.parts[0]?.transpose);
    near(firstFrequency(moved), freqOfMidi(D4 + 3 - 2));
    // The timeline option is the same shift applied to the part's written pitch, never both.
    near(firstFrequency(score, 3), freqOfMidi(D4 + 3 - 2));
  });

  it('shift -5 on an octave-only part and on a plain part', () => {
    const xml = scoreXml({
      list: scorePartXml('P1', 'Bass') + scorePartXml('P2', 'Alto'),
      parts: part('P1', tr(0, 0, -1)) + part('P2', ''),
    });
    const moved = transposeScore(build(xml), -5) as Score;
    near(firstFrequency(moved, 0, 0), freqOfMidi(D4 - 5 - 12));
    near(firstFrequency(moved, 0, 1), freqOfMidi(D4 - 5));
  });

  it('frequencyOf itself does not know about part offsets', () => {
    near(frequencyOf({ step: 'D', alter: 0, octave: 4 }, 0), freqOfMidi(D4));
  });
});

describe('unsupported or inconsistent <transpose> is rejected with context', () => {
  const rejected = (xml: string): string => {
    const e = caught(() => build(xml));
    expect(e).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
    return e instanceof Error ? e.message : '';
  };

  it('diatonic and chromatic that are not the same interval', () => {
    const m = rejected(single('Clarinet', tr(-1, -7)));
    expect(m).toContain('P1');
    expect(m).toContain('measure 1');
    expect(m).toContain('diatonic -1');
    rejected(single('Clarinet', tr(1, -2)));
    rejected(single('Clarinet', tr(0, 5)));
  });

  it('<double> is rejected because it would add notes', () => {
    expect(rejected(single('Contrabass', tr(0, 0, -1, '<double/>')))).toContain('<double>');
  });

  it('non-integer, missing chromatic, and out-of-range values', () => {
    rejected(single('X', tr(-1, -2).replace('-2', '-1.5')));
    rejected(single('X', '<transpose><diatonic>-1</diatonic></transpose>'));
    rejected(single('X', tr(null, 30)));
    rejected(single('X', tr(0, 0, 4)));
  });

  it('a transposition that changes mid-score', () => {
    const m = rejected(single('Clarinet in Bb', tr(-1, -2), 2, `<attributes>${tr(-4, -7)}</attributes>`));
    expect(m).toContain('measure 2');
    expect(m).toContain('changes');
    // appearing for the first time after notes were written is also a change
    rejected(single('Clarinet', '', 0, `<attributes>${tr(-1, -2)}</attributes>`));
  });
});
