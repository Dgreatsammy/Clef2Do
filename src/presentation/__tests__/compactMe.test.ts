// @vitest-environment happy-dom
// D-102: a note spelled as raised Mi reads `me` (a natural Fa stays `f`), through the real path
// MusicXML -> parseMusicXml -> buildScore -> solfaForScore -> buildScoreView, in the situations a real score has:
// accidental persistence, key changes, transposing parts, ties across barlines and repeated notes.
import { describe, expect, it } from 'vitest';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { compactRowText } from '../compactNotation.ts';
import { viewOf } from './compactFixtures.ts';

const n = (step: string, octave: number, alter = 0, extra = '', duration = 4): string =>
  `<note><pitch><step>${step}</step>${alter === 0 ? '' : `<alter>${alter}</alter>`}<octave>${octave}</octave></pitch><duration>${duration}</duration>${extra}<voice>1</voice><type>quarter</type></note>`;
const key = (fifths: number): string => `<key><fifths>${fifths}</fifths><mode>major</mode></key>`;
const attrs = (fifths: number, extra = ''): string =>
  `<attributes><divisions>4</divisions>${key(fifths)}<time><beats>4</beats><beat-type>4</beat-type></time>${extra}</attributes>`;

function rows(measures: string[], head = ''): string[] {
  const xml = scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measures.join('')), head });
  const view = viewOf(buildScore(parseMusicXml(xml)));
  return view.measures.map((m) => compactRowText(m.rows[0]?.cells ?? []));
}

describe('D-102: me is raised Mi by spelling', () => {
  it('E♯ in C is me, F in C is f, A♯ in F is me', () => {
    expect(rows([measureXml('1', attrs(0) + n('E', 4, 1) + n('F', 4) + n('E', 4) + n('G', 4))])).toEqual(['me:f:m:s:']);
    expect(rows([measureXml('1', attrs(-1) + n('F', 4) + n('A', 4, 1) + n('A', 4) + n('C', 5))])).toEqual(['d:me:m:s:']);
  });

  it('accidental persistence: the exporter repeats <alter> on every later E♯ of the bar, and each reads me; the next bar (no alter) is m again', () => {
    const m1 = measureXml('1', attrs(0) + n('E', 4, 1) + n('E', 4, 1) + n('D', 4) + n('E', 4, 1));
    const m2 = measureXml('2', n('E', 4) + n('F', 4) + n('E', 4) + n('C', 4));
    expect(rows([m1, m2])).toEqual(['me:me:r:me:', 'm:f:m:d:']);
  });

  it('a key change re-reads the same spelling against the new Do', () => {
    // C major: E♯ = raised Mi. G major (one sharp): E♯ is degree 6 raised = le; B♯ is raised Mi.
    const m1 = measureXml('1', attrs(0) + n('E', 4, 1) + n('E', 4) + n('F', 4) + n('G', 4));
    const m2 = measureXml('2', attrs(1) + n('B', 4, 1) + n('B', 4) + n('C', 5) + n('G', 4));
    const out = rows([m1, m2]);
    // The part's reference Do is C5 in bar 1 (so E♯4 is me one octave down), and G4 in bar 2, where B♯4 (sounding C5) is me at Do's octave.
    expect(out).toEqual(['me,:m,:f,:s,:', 'me:m:f:d:']);
  });

  it('a transposing part keeps the written degree: written E♯ in C for a Bb instrument is still me', () => {
    const transpose = '<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>';
    const out = rows([measureXml('1', attrs(0, transpose) + n('E', 4, 1) + n('E', 4) + n('F', 4) + n('G', 4))]);
    expect(out).toEqual(['me:m:f:s:']);
  });

  it('ties across a barline and repeated notes keep me on the start and show the tie', () => {
    const tieStart = '<tie type="start"/>';
    const tieStop = '<tie type="stop"/>';
    const m1 = measureXml('1', attrs(0) + n('C', 4) + n('D', 4) + n('C', 4) + n('E', 4, 1, tieStart));
    const m2 = measureXml('2', n('E', 4, 1, tieStop) + n('E', 4, 1) + n('E', 4, 1) + n('C', 4));
    const out = rows([m1, m2]);
    expect(out).toEqual(['d:r:d:me:', 'me:me:me:d:']);
    const view = viewOf(buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', [m1, m2].join('')) }))));
    const items = view.measures.flatMap((m) => m.rows[0]?.cells.flatMap((c) => c.items) ?? []);
    expect(items.map((i) => i.tieNext === true)).toEqual([false, false, false, true, false, false, false, false]);
  });
});
