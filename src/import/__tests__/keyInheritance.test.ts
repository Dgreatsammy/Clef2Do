// @vitest-environment happy-dom
// D-083 (key and time inheritance). Every score below is SYNTHETIC: no real hymn file was available.
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { transposeScore } from '../../music/transpose.ts';
import { analyzeVoice } from '../../staff/layoutPart.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const TIME = '<time><beats>4</beats><beat-type>4</beat-type></time>';
const key = (f: number, mode: string | null): string => `<key><fifths>${f}</fifths>${mode === null ? '' : `<mode>${mode}</mode>`}</key>`;
const attrs = (k: string, time = TIME): string => `<attributes><divisions>4</divisions>${k}${time}</attributes>`;
const bar = (step: string): string => noteXml('', step, 4, 'quarter').repeat(4);
const list = scorePartXml('P0', 'Alto') + scorePartXml('P1', 'Soprano');
const keyed = (id: string, k: string, step = 'B'): string => partXml(id, measureXml('1', attrs(k) + bar(step)) + measureXml('2', bar(step)));
const keyless = (id: string, step = 'A', time = TIME): string => partXml(id, measureXml('1', attrs('', time) + bar(step)) + measureXml('2', bar(step)));
const build = (xml: string) => {
  const score = buildScore(parseMusicXml(xml));
  return { score, solfa: solfaForScore(score), view: buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS) };
};
const syllables = (r: ReturnType<typeof build>, part: number): string => JSON.stringify(r.solfa.parts[part]?.measures[0]?.beatCells);

describe('a keyless part inherits the score-level key (synthetic)', () => {
  const flat = build(scoreXml({ list, parts: keyless('P0') + keyed('P1', key(-2, 'major')) }));

  it('uses the same effective key in every measure for sol-fa, staff and the model', () => {
    expect(flat.score.parts[0]?.measures.map((m) => m.activeKey.fifths)).toEqual([-2, -2]);
    expect(flat.score.parts[0]?.measures.every((m) => m.keyInherited === true && m.keyStated === false)).toBe(true);
    // The staff key signature is the one the layout is given.
    const staff = analyzeVoice({ part: flat.score.parts[0]! } as never);
    expect(staff.map((m) => m.key.fifths)).toEqual([-2, -2]);
  });

  it('gives the same sol-fa as the part would with the key written out', () => {
    const explicit = build(scoreXml({ list, parts: keyed('P0', key(-2, 'major'), 'A') + keyed('P1', key(-2, 'major')) }));
    expect(syllables(flat, 0)).toBe(syllables(explicit, 0));
    // A in B-flat major is La, not the C-major reading of the same pitch.
    const asC = build(scoreXml({ list, parts: keyed('P0', key(0, 'major'), 'A') + keyed('P1', key(-2, 'major')) }));
    expect(syllables(flat, 0)).not.toBe(syllables(asC, 0));
  });

  it('plays the written pitches unchanged', () => {
    const explicit = build(scoreXml({ list, parts: keyed('P0', key(-2, 'major'), 'A') + keyed('P1', key(-2, 'major')) }));
    expect(JSON.stringify(buildTimeline(flat.score).parts)).toBe(JSON.stringify(buildTimeline(explicit.score).parts));
  });

  it('transposes with the inherited key like a stated one', () => {
    const up = transposeScore(flat.score, 2)!;
    expect(up.parts[0]?.measures[0]?.activeKey.fifths).toBe(up.parts[1]?.measures[0]?.activeKey.fifths);
  });

  it('is informational, names the source and does not say "read in C"', () => {
    const notice = flat.view.notices.find((n) => n.kind === 'partKeyMissing');
    expect(notice?.level).toBe('info');
    expect(notice?.text).toMatch(/states no key signature/);
    expect(notice?.text).toMatch(/B♭ major/);
    expect(notice?.text).not.toMatch(/read in C/);
    expect(flat.view.summary.key).toBe('B♭ major · Do = B♭');
  });

  it('follows a key change of the part that states the key', () => {
    const changing = partXml('P1', measureXml('1', attrs(key(-2, 'major')) + bar('B')) + measureXml('2', `<attributes>${key(1, 'major')}</attributes>` + bar('B')));
    const r = build(scoreXml({ list, parts: keyless('P0') + changing }));
    expect(r.score.parts[0]?.measures.map((m) => m.activeKey.fifths)).toEqual([-2, 1]);
  });
});

describe('explicit keys are never overridden (synthetic)', () => {
  it('a part with its own different key keeps it', () => {
    const r = build(scoreXml({ list, parts: keyed('P0', key(1, 'major'), 'A') + keyed('P1', key(-2, 'major')) }));
    expect(r.score.parts[0]?.measures[0]?.activeKey.fifths).toBe(1);
    expect(r.score.parts[0]?.measures[0]?.keyInherited).toBeUndefined();
    expect(r.view.notices.some((n) => n.kind === 'partKeyMissing')).toBe(false);
  });

  it('a part whose own key appears mid-part keeps its earlier C default and is warned, not silently re-keyed', () => {
    const late = partXml('P0', measureXml('1', attrs('') + bar('A')) + measureXml('2', `<attributes>${key(-2, 'major')}</attributes>` + bar('A')));
    const r = build(scoreXml({ list, parts: late + keyed('P1', key(-2, 'major')) }));
    expect(r.score.parts[0]?.measures.map((m) => m.activeKey.fifths)).toEqual([0, -2]);
    expect(r.score.parts[0]?.measures[0]?.keyInherited).toBeUndefined();
    expect(r.view.notices.find((n) => n.kind === 'partKeyMissing')?.level).toBe('warning');
  });

  it('when no part states a key nothing is inherited', () => {
    const r = build(scoreXml({ list, parts: keyless('P0') + keyless('P1') }));
    expect(r.score.parts.every((p) => p.measures.every((m) => m.keyInherited === undefined))).toBe(true);
    expect(r.view.summary.key).toBe('No key signature stated · mode not specified · Do = C');
  });
});

describe('mode is never invented (synthetic)', () => {
  it('a signature with no <mode> stays "mode not specified" and the notice calls the Do placement a reading convention', () => {
    const r = build(scoreXml({ list, parts: keyless('P0') + keyed('P1', key(-2, null)) }));
    expect(r.score.parts[0]?.measures[0]?.activeKey.mode).toBe('unknown');
    expect(r.view.summary.key).toBe('2 flats · mode not specified · Do = B♭');
    const mode = r.view.notices.find((n) => n.kind === 'modeAssumed');
    expect(mode?.text).toMatch(/does not state a mode/);
    expect(mode?.text).toMatch(/not a mode stated in the file/);
    expect(mode?.text).not.toMatch(/\b(major|minor)\b/i);
  });

  it('a stated <mode> is shown as stated and overrides the convention', () => {
    const r = build(scoreXml({ list: scorePartXml('P1', 'S'), parts: keyed('P1', key(0, 'minor')) }));
    expect(r.view.summary.key).toMatch(/minor/);
    expect(r.view.notices.some((n) => n.kind === 'modeAssumed')).toBe(false);
  });
});

describe('time signature is not shown as stated when absent (synthetic)', () => {
  it('no <time> anywhere: 4/4 is flagged as assumed', () => {
    const r = build(scoreXml({ list: scorePartXml('P1', 'S'), parts: partXml('P1', measureXml('1', '<attributes><divisions>4</divisions></attributes>' + bar('C'))) }));
    expect(r.view.summary.timeSignature).toBe('4/4');
    expect(r.view.summary.timeStated).toBe(false);
    expect(r.score.parts[0]?.measures[0]?.timeStated).toBe(false);
  });

  it('a stated 4/4 is stated; the first part that states a time provides it', () => {
    const r = build(scoreXml({ list, parts: partXml('P0', measureXml('1', '<attributes><divisions>4</divisions></attributes>' + bar('C'))) + keyless('P1', 'C', '<time><beats>4</beats><beat-type>4</beat-type></time>') }));
    expect(r.view.summary.timeStated).toBe(true);
    expect(r.score.parts[1]?.measures[0]?.timeStated).toBeUndefined();
  });

  it('a stated 3/4 is shown as 3/4', () => {
    const three = '<time><beats>3</beats><beat-type>4</beat-type></time>';
    const part = partXml('P1', measureXml('1', attrs('', three) + bar('C').slice(0, bar('C').length / 4 * 3)));
    const r = build(scoreXml({ list: scorePartXml('P1', 'S'), parts: part }));
    expect(r.view.summary.timeSignature).toBe('3/4');
    expect(r.view.summary.timeStated).toBe(true);
  });
});

describe('part numbering when parts are left out or split (synthetic, D-083)', () => {
  const one = (id: string): string => partXml(id, measureXml('1', attrs('') + bar('C')));
  const two = (id: string): string =>
    partXml(id, measureXml('1', attrs('') + noteXml('<voice>1</voice>', 'C', 16, 'whole') + '<backup><duration>16</duration></backup>' + noteXml('<voice>2</voice>', 'E', 16, 'whole')));
  const rowsOf = (xml: string, partIds?: string[]) => {
    const score = buildScore(parseMusicXml(xml, partIds === undefined ? undefined : ({ partIds } as never)));
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    return { names: view.summary.parts.map((p) => p.name), labels: view.measures[0]?.rows.map((r) => r.label), omitted: parseMusicXml(xml, partIds === undefined ? undefined : ({ partIds } as never)).omittedParts };
  };

  it('an unnamed part keeps its place in the part-list when an earlier part is left out', () => {
    const r = rowsOf(scoreXml({ list: scorePartXml('P0') + scorePartXml('P1'), parts: one('P0') + one('P1') }), ['P1']);
    expect(r.omitted).toEqual(['Part 1']);
    // Before the fix this part was also called "Part 1": the same name for the omitted part and the shown one.
    expect(r.names).toEqual(['Part 2']);
  });

  it('a split staff and an unnamed part after it never share a number', () => {
    const r = rowsOf(scoreXml({ list: scorePartXml('P0', 'Piano') + scorePartXml('P1') + scorePartXml('P2'), parts: one('P0') + two('P1') + one('P2') }), ['P1', 'P2']);
    expect(r.labels).toEqual(['2a', '2b', '3']);
  });

  it('with every part kept the numbers are unchanged', () => {
    const r = rowsOf(scoreXml({ list: scorePartXml('P0') + scorePartXml('P1'), parts: two('P0') + one('P1') }));
    expect(r.labels).toEqual(['1a', '1b', '2']);
  });
});

describe('candidate causes of "240 ticks but needs 2160" (synthetic characterisation, NOT the owner file)', () => {
  const T98 = '<time><beats>9</beats><beat-type>8</beat-type></time>';
  const A = (t: string, d = 480): string => `<attributes><divisions>${d}</divisions>${t}</attributes>`;
  const eighths = (n: number, d = 240): string => noteXml('', 'C', d, 'eighth').repeat(n);
  const msg = (parts: string, l = scorePartXml('P1', 'S')): string | null => {
    try {
      buildScore(parseMusicXml(scoreXml({ list: l, parts })));
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };

  it('an unmarked eighth-note pickup is accepted when the rest is regular', () => {
    expect(msg(partXml('P1', measureXml('1', A(T98) + eighths(1)) + measureXml('2', eighths(9)) + measureXml('3', eighths(9))))).toBeNull();
  });
  it('the same time signature restated in the last measure no longer gives the reported error (D-045 amendment 5)', () => {
    expect(msg(partXml('P1', measureXml('1', A(T98) + eighths(1)) + measureXml('2', A('') + eighths(9)) + measureXml('3', A(T98) + eighths(9))))).toBeNull();
  });
  // D-090: these three used to give the reported error. The file is now read as written: measure 1 is a short bar
  // (240 ticks) and is listed as not matching its time signature.
  const first = (parts: string, l = scorePartXml('P1', 'S')) =>
    buildScore(parseMusicXml(scoreXml({ list: l, parts }))).parts.map((p) => p.measures[0]?.irregular?.writtenTicks);
  it('D-090, was a rejection, now read as written: a different time signature restated in the last measure leaves measure 1 a short bar, read as written', () => {
    const T44 = '<time><beats>4</beats><beat-type>4</beat-type></time>';
    expect(first(partXml('P1', measureXml('1', A(T98) + eighths(1)) + measureXml('2', A('') + eighths(9)) + measureXml('3', A(T44) + eighths(9))))).toEqual([240]);
  });
  it('D-090, was a rejection, now read as written: a divisions change in measure 2 leaves measure 1 a short bar, read as written', () => {
    expect(first(partXml('P1', measureXml('1', A(T98) + eighths(1)) + measureXml('2', A('', 240) + eighths(9, 120)) + measureXml('3', eighths(9, 120))))).toEqual([240]);
  });
  it('D-090, was a rejection, now read as written: two parts that disagree on the length of measure 1 both read their measure 1 as written', () => {
    const l = scorePartXml('P1', 'S') + scorePartXml('P2', 'A');
    const p1 = partXml('P1', measureXml('1', A(T98) + eighths(1)) + measureXml('2', eighths(9)));
    const p2 = partXml('P2', measureXml('1', A(T98) + eighths(2)) + measureXml('2', eighths(9)));
    expect(first(p1 + p2, l)).toEqual([240, 480]);
  });
});
