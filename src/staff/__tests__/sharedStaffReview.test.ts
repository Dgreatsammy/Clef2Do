// @vitest-environment happy-dom
// Review follow-ups for the staff view: accidentals shared by the voices of one staff, voices 3 and 4, and the
// default clef of a part that has none staying put under transposition (D-073).
import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import { transposeScore } from '../../music/transpose.ts';
import type { Score } from '../../music/types.ts';
import { layoutScore } from '../layoutScore.ts';
import type { PlacedNote, PlacedRest } from '../layoutPart.ts';

const ATTRS = '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
const n = (voice: number, step: string, octave: number, duration: number, type: string, alter = 0): string =>
  `<note><pitch><step>${step}</step>${alter === 0 ? '' : `<alter>${alter}</alter>`}<octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type></note>`;
const r = (voice: number, duration: number, type: string): string => `<note><rest/><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type></note>`;
const backup = (d: number): string => `<backup><duration>${d}</duration></backup>`;

function build(body: string, attrs = ATTRS): Score {
  return buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Piano'), parts: partXml('P1', measureXml('1', attrs + body)) })));
}

describe('accidentals on a staff shared by two voices', () => {
  it('prints the natural in voice 2 after voice 1 sharpened the same note in the bar', () => {
    const s = build(n(1, 'C', 5, 8, 'half', 1) + r(1, 8, 'half') + backup(16) + r(2, 8, 'half') + n(2, 'C', 5, 8, 'half'));
    expect(s.parts).toHaveLength(2);
    const stave = layoutScore(s, { width: 100 }).systems[0]!.measures[0]!.staves[0]!;
    const notes = stave.events.filter((e): e is PlacedNote => e.kind === 'note');
    expect(notes.map((x) => [x.voice, x.heads[0]!.accidental?.kind ?? null])).toEqual([[1, 'sharp'], [2, 'natural']]);
  });
  it('does not repeat a sharp that the other voice already printed', () => {
    const s = build(n(1, 'C', 5, 8, 'half', 1) + r(1, 8, 'half') + backup(16) + r(2, 8, 'half') + n(2, 'C', 5, 8, 'half', 1));
    const stave = layoutScore(s, { width: 100 }).systems[0]!.measures[0]!.staves[0]!;
    const notes = stave.events.filter((e): e is PlacedNote => e.kind === 'note');
    expect(notes.map((x) => x.heads[0]!.accidental?.kind ?? null)).toEqual(['sharp', null]);
  });
});

describe('voices 3 and 4 on one staff', () => {
  it('place their rests apart from voices 1 and 2 and from each other', () => {
    const voice = (v: number): string => r(v, 4, 'quarter') + n(v, 'E', 4, 12, 'half');
    const s = build(voice(1) + backup(16) + voice(2) + backup(16) + voice(3) + backup(16) + voice(4));
    expect(s.parts).toHaveLength(4);
    const stave = layoutScore(s, { width: 100 }).systems[0]!.measures[0]!.staves[0]!;
    const rests = stave.events.filter((e): e is PlacedRest => e.kind === 'rest');
    const ys = rests.sort((a, b) => a.voice - b.voice).map((x) => x.y);
    expect(ys).toHaveLength(4);
    expect(new Set(ys).size).toBe(4);
  });
});

describe('default clef of a part without a clef', () => {
  const body = n(1, 'B', 3, 16, 'whole');
  const noClef = '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
  it('stays the same when the score is transposed down, if the untransposed score is given', () => {
    const source = build(body, noClef);
    const moved = transposeScore(source, -2)!;
    const glyph = (s: Score, clefScore?: Score): string =>
      layoutScore(s, { width: 100, ...(clefScore === undefined ? {} : { clefScore }) }).systems[0]!.measures[0]!.staves[0]!.prefix.clef!.clef.glyph;
    expect(glyph(source)).toBe('G');
    expect(glyph(moved)).toBe('F'); // chosen from the moved pitches: the flip the review found
    expect(glyph(moved, source)).toBe('G');
  });
});
