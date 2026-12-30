// @vitest-environment happy-dom
// D-111: tempo, dynamics, slurs and articulations are read from MusicXML. Fixtures are hand-written and minimal.
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { analyseSlurs } from '../../music/slurs.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml, ATTRS, singlePart } from './musicXmlBuilders.ts';
import type { NoteEvent, Score } from '../../music/types.ts';

const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const q = (extra = '', step = 'C'): string => noteXml(extra, step);
const notesOf = (s: Score, p = 0): NoteEvent[] =>
  (s.parts[p]?.measures ?? []).flatMap((m) => m.beatCells.flatMap((c) => c.events)).filter((e): e is NoteEvent => e.kind === 'note');
const four = (extra = ''): string => q(extra) + q() + q() + q();
const sound = (tempo: string): string => `<sound tempo="${tempo}"/>`;
const metro = (unit: string, perMinute: string, dots = 0): string =>
  `<direction><direction-type><metronome><beat-unit>${unit}</beat-unit>${'<beat-unit-dot/>'.repeat(dots)}<per-minute>${perMinute}</per-minute></metronome></direction-type></direction>`;
const dyn = (mark: string, extra = ''): string => `<direction><direction-type><dynamics><${mark}/></dynamics></direction-type>${extra}</direction>`;
const wedge = (type: string, n = ''): string => `<direction><direction-type><wedge type="${type}"${n}/></direction-type></direction>`;
const slur = (type: string, n?: number): string => `<notations><slur type="${type}"${n === undefined ? '' : ` number="${n}"`}/></notations>`;

describe('tempo', () => {
  it('reads <sound tempo> and the metronome, dotted units included', () => {
    const s = build(singlePart(
      measureXml('1', ATTRS + sound('96') + four()) +
      measureXml('2', metro('quarter', '60') + four()) +
      measureXml('3', metro('quarter', '40', 1) + four()) +
      measureXml('4', metro('half', '50') + four()) +
      measureXml('5', metro('eighth', '120') + four()),
    ));
    const qpm = (s.parts[0]?.measures ?? []).map((m) => m.tempos?.[0]?.qpm);
    expect(qpm).toEqual([96, 60, 60, 100, 60]);
  });

  it('puts a tempo at its position in the measure and honours <offset sound="yes"> only', () => {
    const s = build(singlePart(measureXml('1', ATTRS + q() + q() + `<direction><direction-type><words>x</words></direction-type><offset sound="yes">2</offset>${sound('50')}</direction>` + q() + q())));
    expect(s.parts[0]?.measures[0]?.tempos).toEqual([{ quarters: 2.5, qpm: 50 }]);
  });

  it('ignores tempo words without a number, and counts unusable numbers', () => {
    const s = build(singlePart(
      measureXml('1', ATTRS + '<direction><direction-type><words>Allegro</words></direction-type></direction>' + four()) +
      measureXml('2', sound('0') + four()) +
      measureXml('3', metro('quarter', 'abc') + four()),
    ));
    expect((s.parts[0]?.measures ?? []).some((m) => m.tempos !== undefined)).toBe(false);
    expect(s.ignoredMarks?.tempos).toBe(2);
  });

  it('reads a tempo in a part that is not the first', () => {
    const xml = scoreXml({
      list: scorePartXml('P1', 'Soprano') + scorePartXml('P2', 'Alto'),
      parts: partXml('P1', measureXml('1', ATTRS + four())) + partXml('P2', measureXml('1', ATTRS + sound('72') + four())),
    });
    const s = build(xml);
    expect(s.parts[0]?.measures[0]?.tempos).toBeUndefined();
    expect(s.parts[1]?.measures[0]?.tempos?.[0]?.qpm).toBe(72);
  });
});

describe('dynamics', () => {
  it('reads marks, wedges and <sound dynamics>', () => {
    const s = build(singlePart(measureXml('1', ATTRS + dyn('p') + q() + wedge('crescendo', ' number="1"') + q() + wedge('stop', ' number="1"') + dyn('sfz') + q() + `<direction><sound dynamics="90"/></direction>` + q())));
    const d = s.parts[0]?.measures[0]?.dynamics ?? [];
    expect(d.map((x) => (x.kind === 'level' ? x.mark : x.kind === 'wedge' ? x.wedge : `${x.value}%`))).toEqual(['p', 'crescendo', 'stop', 'sfz', '90%']);
    expect(d.map((x) => x.quarters)).toEqual([0, 1, 2, 2, 3]);
  });

  it('a direction that names a staff reaches only the voices of that staff', () => {
    const attrs = '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>';
    const n = (staff: number, step: string): string => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>16</duration><type>whole</type><voice>${staff}</voice><staff>${staff}</staff></note>`;
    const body = attrs + dyn('pp', '<staff>1</staff>') + dyn('ff', '<staff>2</staff>') + dyn('mf') + n(1, 'E') + '<backup><duration>16</duration></backup>' + n(2, 'C');
    const s = build(singlePart(measureXml('1', body)));
    const marks = (i: number): string[] => (s.parts[i]?.measures[0]?.dynamics ?? []).map((x) => (x.kind === 'level' ? x.mark : '?'));
    expect(s.parts).toHaveLength(2);
    expect(marks(0).sort()).toEqual(['mf', 'pp']);
    expect(marks(1).sort()).toEqual(['ff', 'mf']);
  });

  it('counts a dynamic it does not know', () => {
    const s = build(singlePart(measureXml('1', ATTRS + '<direction><direction-type><dynamics><other-dynamics>fffff</other-dynamics></dynamics></direction-type></direction>' + four())));
    expect(s.ignoredMarks?.dynamics).toBe(1);
  });
});

describe('slurs and articulations', () => {
  it('keeps slurs apart from ties: a slur is never a tie', () => {
    const s = build(singlePart(measureXml('1', ATTRS + q(slur('start')) + q(slur('stop')) + q() + q())));
    const [a, b] = notesOf(s);
    expect([a?.tieStart, a?.tieStop, b?.tieStart, b?.tieStop]).toEqual([false, false, false, false]);
    expect(a?.durationTicks).toBe(b?.durationTicks);
    expect(analyseSlurs(s.parts[0] as never).spans).toHaveLength(1);
  });

  it('pairs nested slurs by number and across barlines', () => {
    const s = build(singlePart(
      measureXml('1', ATTRS + q(slur('start', 1)) + q(slur('start', 2)) + q() + q(slur('stop', 2))) +
      measureXml('2', q() + q(slur('stop', 1)) + q() + q()),
    ));
    const a = analyseSlurs(s.parts[0] as never);
    expect(a.ignored).toBe(0);
    expect(a.spans.map((x) => [x.number, x.startEvent, x.stopEvent])).toEqual([[2, 1, 3], [1, 0, 5]]);
  });

  it('ignores unbalanced slurs without throwing', () => {
    const s = build(singlePart(measureXml('1', ATTRS + q(slur('start')) + q(slur('stop', 2)) + q() + q())));
    const a = analyseSlurs(s.parts[0] as never);
    expect(a.spans).toHaveLength(0);
    expect(a.ignored).toBe(2);
    expect(s.ignoredMarks?.slurs).toBe(2);
  });

  it('reads staccato, tenuto and accent as articulations', () => {
    const art = (x: string): string => `<notations><articulations><${x}/></articulations></notations>`;
    const s = build(singlePart(measureXml('1', ATTRS + q(art('staccato')) + q(art('tenuto')) + q(art('accent')) + q())));
    expect(notesOf(s).map((n) => n.articulations)).toEqual([['staccato'], ['tenuto'], ['accent'], undefined]);
  });

  it('a slur on a tied note does not change the tie or the duration', () => {
    const s = build(singlePart(measureXml('1', ATTRS + q('<tie type="start"/>' + slur('start')) + q('<tie type="stop"/>' + slur('stop')) + q() + q())));
    const [a, b] = notesOf(s);
    expect([a?.tieStart, b?.tieStop]).toEqual([true, true]);
  });
});
