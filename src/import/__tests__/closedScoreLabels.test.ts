// @vitest-environment happy-dom
// D-085 amendment 2: an unnamed closed score (a treble and a bass staff, two voices each) is labelled S, A, T, B,
// also after a hidden empty part (D-087), so rows are not numbered "2a, 2b, 3a, 3b". Labels are display only.
import { describe, it, expect } from 'vitest';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { groupStaves } from '../../staff/layoutScore.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const attrs = (sign: string, line: number): string =>
  `<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${sign}</sign><line>${line}</line></clef></attributes>`;
const note = (voice: string, step: string, octave: number): string =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>16</duration><voice>${voice}</voice><type>whole</type></note>`;
const staff = (id: string, sign: string, line: number, upper: [string, number], lower: [string, number]): string =>
  partXml(id, measureXml('1', attrs(sign, line) + note('1', ...upper) + '<backup><duration>16</duration></backup>' + note('2', ...lower)));
const hidden = partXml('P1', measureXml('1', '<attributes><divisions>4</divisions><staff-details print-object="no"/></attributes><note><rest measure="yes"/><duration>16</duration></note>'));

function build(name = '', withHidden = true) {
  const first = withHidden ? 2 : 1;
  const list = (withHidden ? scorePartXml('P1', name) : '') + scorePartXml(`P${first}`, name) + scorePartXml(`P${first + 1}`, name);
  const parts = (withHidden ? hidden : '') + staff(`P${first}`, 'G', 2, ['E', 5], ['C', 5]) + staff(`P${first + 1}`, 'F', 4, ['E', 3], ['C', 3]);
  return buildScore(parseMusicXml(scoreXml({ list, parts })));
}
const rows = (s: ReturnType<typeof build>): string[] =>
  (buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS).measures[0]?.rows ?? []).map((r) => r.label);

describe('closed score without names (D-085 amendment 2)', () => {
  it('labels S, A, T, B, with or without a hidden empty first part', () => {
    expect(rows(build())).toEqual(['S', 'A', 'T', 'B']);
    expect(rows(build('', false))).toEqual(['S', 'A', 'T', 'B']);
  });

  it('labels the staves S/A and T/B', () => {
    expect(groupStaves(build()).map((s) => s.label)).toEqual(['S/A', 'T/B']);
  });

  it('only changes labels: the voices stay four separate parts with no SATB role, and playback is unchanged', () => {
    const s = build();
    expect(s.parts.map((p) => p.voice)).toEqual([null, null, null, null]);
    const hz = buildTimeline(s).parts.map((p) => Math.round(p.notes[0]?.frequency ?? 0));
    expect(hz).toEqual([659, 523, 165, 131]);
  });
});
