// @vitest-environment happy-dom
// Key and mode display rule (D-083, amended 2026-11-27): "major" or "minor" is shown only when the file states
// <mode>. A key signature alone never gives a mode. SYNTHETIC scores; no real file is needed.
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { availableShifts, firstKeyOf, transposeScore } from '../../music/transpose.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { buildScoreView, shiftLabel } from '../scoreViewModel.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';

const TIME = '<time><beats>4</beats><beat-type>4</beat-type></time>';
const key = (f: number, mode: string | null): string => `<key><fifths>${f}</fifths>${mode === null ? '' : `<mode>${mode}</mode>`}</key>`;
const attrs = (k: string): string => `<attributes><divisions>4</divisions>${k}${TIME}</attributes>`;
const bar = noteXml('', 'G', 4, 'quarter').repeat(4);
const changeAttrs = (k: string): string => `<attributes>${k}</attributes>`;

/** A one-part file: measure 1 states `first` (or no key when null), measure 2 changes to `second` (when given). */
function file(first: string | null, second: string | null = null): string {
  const m1 = measureXml('1', attrs(first ?? '') + bar);
  const m2 = measureXml('2', (second === null ? '' : changeAttrs(second)) + bar);
  return scoreXml({ list: scorePartXml('P0', 'Soprano'), parts: partXml('P0', m1 + m2) });
}

/** Every string the app derives from the key: summary, notices, transpose list and the "(from …)" label. */
function keyStrings(xml: string): string {
  const score = buildScore(parseMusicXml(xml));
  const texts: string[] = [];
  const base = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
  texts.push(base.summary.key ?? '', ...base.notices.map((n) => n.text));
  const original = firstKeyOf(score);
  for (const option of availableShifts(score)) {
    if (option.key !== null) texts.push(shiftLabel(option.shift, option.key));
    if (option.shift === 0 || !option.available || original === null) continue;
    const moved = transposeScore(score, option.shift);
    if (moved === null) continue;
    const view = buildScoreView(moved, solfaForScore(moved), DEFAULT_CONVENTIONS, { semitones: option.shift, original });
    texts.push(view.summary.key ?? '', ...view.notices.map((n) => n.text));
  }
  return texts.join('\n');
}

describe('a file without <mode> never shows major or minor', () => {
  it.each([
    ['one signature', file(key(-2, null))],
    ['a key change without mode', file(key(1, null), key(-1, null))],
    ['no key signature at all', file(null)],
  ])('%s', (_name, xml) => {
    expect(keyStrings(xml)).not.toMatch(/\b(major|minor)\b/i);
  });

  it('shows the neutral signature and the Do reading', () => {
    const score = buildScore(parseMusicXml(file(key(-2, null))));
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    expect(view.summary.key).toBe('2 flats · mode not specified · Do = B♭');
    expect(keyStrings(file(key(1, null), key(-1, null)))).toContain('Key changes to 1 flat at measure 2.');
  });

  it('labels a transposed score with the neutral original key', () => {
    const score = buildScore(parseMusicXml(file(key(-2, null))));
    const moved = transposeScore(score, 2);
    const original = firstKeyOf(score);
    expect(moved).not.toBeNull();
    const view = buildScoreView(moved!, solfaForScore(moved!), DEFAULT_CONVENTIONS, { semitones: 2, original: original! });
    expect(view.summary.key).toMatch(/\(from 2 flats\)$/);
  });

  it('the mode notice does not present a mode', () => {
    const score = buildScore(parseMusicXml(file(key(0, null))));
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    const notice = view.notices.find((n) => n.kind === 'modeAssumed');
    expect(notice?.text).toContain('does not state a mode');
    expect(notice?.text).not.toMatch(/\b(major|minor)\b/i);
  });
});

describe('a stated <mode> is still shown', () => {
  it('major', () => {
    const score = buildScore(parseMusicXml(file(key(-2, 'major'))));
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    expect(view.summary.key).toBe('B♭ major · Do = B♭');
    expect(view.notices.map((n) => n.kind)).not.toContain('modeAssumed');
    expect(availableShifts(score).find((o) => o.shift === 0)?.key).toEqual({ fifths: -2, mode: 'major' });
  });

  it('minor', () => {
    const score = buildScore(parseMusicXml(file(key(1, 'minor'))));
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    expect(view.summary.key).toBe('E minor');
  });

  it('transposed label keeps the stated mode', () => {
    const score = buildScore(parseMusicXml(file(key(-2, 'major'))));
    const original = firstKeyOf(score)!;
    const moved = transposeScore(score, 2)!;
    const view = buildScoreView(moved, solfaForScore(moved), DEFAULT_CONVENTIONS, { semitones: 2, original });
    expect(view.summary.key).toBe('C major · Do = C (from B♭ major)');
  });
});
