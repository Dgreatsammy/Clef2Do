// Test-only fixtures for the fermata, barline and navigation markings (D-055).
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { ATTRS, measureXml, noteXml, partXml, restXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import type { Score } from '../../music/types.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { buildScoreView } from '../scoreViewModel.ts';
import type { ScoreView } from '../scoreViewModel.ts';

export const q = (extra = ''): string => noteXml(extra);
export const four = (first = ''): string => q(first) + q() + q() + q();
export const fermata = (type?: string): string => `<notations><fermata${type === undefined ? '' : ` type="${type}"`}/></notations>`;
export const barline = (inner: string, location = 'right'): string => `<barline location="${location}">${inner}</barline>`;
export const direction = (inner: string, sound = '', placement = 'above'): string =>
  `<direction placement="${placement}"><direction-type>${inner}</direction-type>${sound === '' ? '' : `<sound ${sound}/>`}</direction>`;

/** One part; the first measure carries the attributes. Each body is the XML after the attributes of one measure. */
export function scoreOf(bodies: string[], opts: { parts?: number } = {}): string {
  const count = opts.parts ?? 1;
  const ids = Array.from({ length: count }, (_, i) => `P${i + 1}`);
  const list = ids.map((id, i) => scorePartXml(id, ['Soprano', 'Alto', 'Tenor', 'Bass'][i] ?? id)).join('');
  const parts = ids
    .map((id) => partXml(id, bodies.map((b, i) => measureXml(String(i + 1), (i === 0 ? ATTRS : '') + b)).join('')))
    .join('');
  return scoreXml({ list, parts });
}

export function scoreFromXml(xml: string): Score {
  return buildScore(parseMusicXml(xml));
}

export function viewFromXml(xml: string): ScoreView {
  const score = scoreFromXml(xml);
  return buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
}

export const viewOfBodies = (bodies: string[], opts: { parts?: number } = {}): ScoreView => viewFromXml(scoreOf(bodies, opts));

/** Every marking of a view: the part of it that must not change when the style changes. */
export const restOf = (extra = ''): string => restXml(extra, 16, 'whole');
