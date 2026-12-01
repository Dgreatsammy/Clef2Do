// Test-only: closed-score fixtures (a treble and a bass staff, two voices each) for the voice-control names.
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import type { Score } from '../../music/types.ts';

const attrs = (sign: string, line: number): string =>
  `<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${sign}</sign><line>${line}</line></clef></attributes>`;
const note = (voice: string, step: string, octave: number): string =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>16</duration><voice>${voice}</voice><type>whole</type></note>`;
const staff = (id: string, sign: string, line: number, upper: [string, number], lower: [string, number]): string =>
  partXml(id, measureXml('1', attrs(sign, line) + note('1', ...upper) + '<backup><duration>16</duration></backup>' + note('2', ...lower)));

/** Treble staff E5/C5 over bass staff E3/C3, each staff named `names[i]`. */
export function closedScore(names: [string, string] = ['', '']): Score {
  const list = scorePartXml('P1', names[0]) + scorePartXml('P2', names[1]);
  const parts = staff('P1', 'G', 2, ['E', 5], ['C', 5]) + staff('P2', 'F', 4, ['E', 3], ['C', 3]);
  return buildScore(parseMusicXml(scoreXml({ list, parts })));
}

/** One single-voice part per name, all in treble clef. */
export function namedParts(names: string[]): Score {
  const list = names.map((n, i) => scorePartXml(`P${i + 1}`, n)).join('');
  const parts = names
    .map((_, i) => partXml(`P${i + 1}`, measureXml('1', attrs('G', 2) + note('1', 'C', 4 + (i % 2)))))
    .join('');
  return buildScore(parseMusicXml(scoreXml({ list, parts })));
}
