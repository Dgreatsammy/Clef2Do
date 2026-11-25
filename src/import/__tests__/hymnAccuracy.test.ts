// @vitest-environment happy-dom
// Regression tests for the owner-reported hymn problems (D-079, D-045 amendment 4).
// The real hymn files (the private test hymns) are not
// bundled and were not available when these tests were written. Every score below is SYNTHETIC: it
// reproduces a plausible structure (a part with no notes that states no key; a per-staff time signature),
// not the owner's actual files.
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { measureXml, noteXml, partXml, restXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const attrs = (fifths: number | null, mode: string | null, extra = ''): string =>
  `<attributes><divisions>4</divisions>${fifths === null ? '' : `<key><fifths>${fifths}</fifths>${mode === null ? '' : `<mode>${mode}</mode>`}</key>`}<time><beats>4</beats><beat-type>4</beat-type></time>${extra}</attributes>`;
const bar = (step = 'B'): string => noteXml('', step, 4, 'quarter').repeat(4);
const sung = (id: string, fifths: number | null, mode: string | null): string =>
  partXml(id, measureXml('1', attrs(fifths, mode) + bar()) + measureXml('2', bar()));
const viewOf = (xml: string) => {
  const s = buildScore(parseMusicXml(xml));
  return { score: s, view: buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS) };
};

describe('parts are never invented or dropped (synthetic)', () => {
  const silent = partXml('P0', measureXml('1', attrs(-2, 'major') + restXml('', 16, 'whole')) + measureXml('2', restXml('', 16, 'whole')));
  const xml = scoreXml({ list: scorePartXml('P0', 'Piano') + scorePartXml('P1', 'Soprano'), parts: silent + sung('P1', -2, 'major') });

  it('the displayed parts, the rows and playback all come from exactly the parts in the file', () => {
    const { score, view } = viewOf(xml);
    expect(score.parts.map((p) => p.id)).toEqual(['P0', 'P1']);
    expect(view.summary.parts.map((p) => p.id)).toEqual(['P0', 'P1']);
    expect(view.measures[0]?.rows.length).toBe(2);
    expect(buildTimeline(score).totalBeats).toBe(8);
  });

  it('a one-part file yields one part: nothing is added to fill a "Part 1"', () => {
    const { score, view } = viewOf(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: sung('P1', 1, 'major') }));
    expect(score.parts).toHaveLength(1);
    expect(view.summary.parts).toHaveLength(1);
    expect(view.measures[0]?.rows).toHaveLength(1);
  });

  it('a part with no note or rest in a measure is rejected, not quietly turned into a part', () => {
    const empty = partXml('P0', measureXml('1', attrs(null, null)) + measureXml('2', ''));
    expect(() => buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P0', 'A') + scorePartXml('P1', 'S'), parts: empty + sung('P1', 0, 'major') })))).toThrow(/0 ticks/);
  });
});

describe('the key label comes from a part that states a key (synthetic)', () => {
  it('a first part that states no key does not make the score "C major"', () => {
    // The first part writes a rest only and states no key; the second part states B-flat major.
    const first = partXml('P0', measureXml('1', '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' + restXml('', 16, 'whole')) + measureXml('2', restXml('', 16, 'whole')));
    const { view } = viewOf(scoreXml({ list: scorePartXml('P0', 'Piano') + scorePartXml('P1', 'Soprano'), parts: first + sung('P1', -2, 'major') }));
    expect(view.summary.key).toBe('B♭ major · Do = B♭');
  });

  it('G major stays G major', () => {
    const { view } = viewOf(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: sung('P1', 1, 'major') }));
    expect(view.summary.key).toBe('G major · Do = G');
  });

  it('a signature without a mode is not called major or minor', () => {
    const { view } = viewOf(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: sung('P1', -2, null) }));
    expect(view.summary.key).toBe('2 flats · mode not specified · Do = B♭');
    expect(view.summary.key).not.toMatch(/major|minor/);
  });

  it('a file that states no key anywhere does not claim C major', () => {
    const { view } = viewOf(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: sung('P1', null, null) }));
    expect(view.summary.key).toBe('No key signature stated · mode not specified · Do = C');
    expect(view.summary.key).not.toMatch(/C major/);
  });

  it('an explicit C major is still shown as C major', () => {
    const { view } = viewOf(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: sung('P1', 0, 'major') }));
    expect(view.summary.key).toBe('C major · Do = C');
  });
});

describe('unmarked pickup with the time signature stated once per staff (synthetic, D-045 amendment 4)', () => {
  const A = (time: string): string => `<attributes><divisions>480</divisions>${time}</attributes>`;
  const T98 = '<time><beats>9</beats><beat-type>8</beat-type></time>';
  const eighths = (n: number): string => noteXml('', 'C', 240, 'eighth').repeat(n);
  const mk = (time: string): string =>
    scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measureXml('1', A(time) + eighths(1)) + measureXml('2', eighths(9)) + measureXml('3', eighths(9))) });

  it('a repeated identical statement is read like a single one', () => {
    const s = buildScore(parseMusicXml(mk(T98 + T98)));
    expect(s.parts[0]?.measures.map((m) => m.inferredPickup === true)).toEqual([true, false, false]);
    expect(buildTimeline(s).totalBeats).toBeCloseTo((240 + 2160 + 2160) / 720, 9);
  });

  it('two different statements are still rejected with the original message', () => {
    const other = '<time><beats>6</beats><beat-type>8</beat-type></time>';
    expect(() => buildScore(parseMusicXml(mk(T98 + other)))).toThrow();
  });

  it('a short first measure without the fix conditions is still rejected: 240 ticks, needs 2160', () => {
    const bad = scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measureXml('1', A(T98) + eighths(1)) + measureXml('2', eighths(9)) + measureXml('3', eighths(4))) });
    expect(() => buildScore(parseMusicXml(bad))).toThrow(/needs 2160/);
  });
});
