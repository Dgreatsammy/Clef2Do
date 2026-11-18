// Test-only helpers: build a real Score (parseMusicXml -> buildScore -> solfaForScore -> buildScoreView)
// from a tiny note notation. Not imported by production code.
//
// Event text: `C4:2` = C in octave 4 lasting 2 ticks; `F#4:2`, `Bb3:2`, `Gx4:2` (double sharp), `Abb4:2`;
// `_:8` = rest; a suffix `^s` / `^e` / `^b` marks tie start / stop / both; `+` joins the tones of a chord
// (`C4:2+E4:2`); `?` after the duration is not used. Divisions are 2 per crotchet, so ticks = 2 x crotchets.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import ScoreViewComponent from '../../components/ScoreView/ScoreView.tsx';
import type { NotationStyle } from '../compactNotation.ts';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import type { Score } from '../../music/types.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { buildScoreView } from '../scoreViewModel.ts';
import type { ScoreView } from '../scoreViewModel.ts';

const ALTER: Record<string, number> = { '': 0, '#': 1, b: -1, x: 2, bb: -2 };

function noteXml(text: string, chord: boolean): string {
  const tie = /\^([seb])$/.exec(text)?.[1] ?? '';
  const body = text.replace(/\^[seb]$/, '');
  if (body.startsWith('_:')) return `<note><rest/><duration>${body.slice(2)}</duration><voice>1</voice><type>quarter</type></note>`;
  const m = /^([A-G])(bb|b|#|x)?(\d):(\d+)$/.exec(body);
  if (m === null) throw new Error(`bad fixture event ${text}`);
  const alter = ALTER[m[2] ?? ''] ?? 0;
  const ties = tie === '' ? '' : tie === 'b' ? '<tie type="stop"/><tie type="start"/>' : `<tie type="${tie === 's' ? 'start' : 'stop'}"/>`;
  return `<note>${chord ? '<chord/>' : ''}<pitch><step>${m[1]}</step>${alter === 0 ? '' : `<alter>${alter}</alter>`}<octave>${m[3]}</octave></pitch><duration>${m[4]}</duration>${ties}<voice>1</voice><type>quarter</type></note>`;
}

export interface FixtureOptions {
  fifths?: number;
  mode?: 'major' | 'minor' | null;
  beats?: number;
}

/** `parts[p][m]` is the list of events of measure m of part p. */
export function fixtureXml(parts: string[][][], options: FixtureOptions = {}): string {
  const names = ['Soprano', 'Alto', 'Tenor', 'Bass'];
  const mode = options.mode === undefined ? 'major' : options.mode;
  const attrs = `<attributes><divisions>2</divisions><key><fifths>${options.fifths ?? 0}</fifths>${mode === null ? '' : `<mode>${mode}</mode>`}</key><time><beats>${options.beats ?? 4}</beats><beat-type>4</beat-type></time></attributes>`;
  const list = parts.map((_, p) => scorePartXml(`P${p + 1}`, names[p] ?? `Part ${p + 1}`)).join('');
  const body = parts
    .map((measures, p) =>
      partXml(
        `P${p + 1}`,
        measures
          .map((events, i) =>
            measureXml(String(i + 1), (i === 0 ? attrs : '') + events.map((e) => e.split('+').map((t, k) => noteXml(t, k > 0)).join('')).join('')),
          )
          .join(''),
      ),
    )
    .join('');
  return scoreXml({ list, parts: body });
}

export function fixtureScore(parts: string[][][], options: FixtureOptions = {}): Score {
  return buildScore(parseMusicXml(fixtureXml(parts, options)));
}

export function viewOf(score: Score): ScoreView {
  return buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
}

export function fixtureView(parts: string[][][], options: FixtureOptions = {}): ScoreView {
  return viewOf(fixtureScore(parts, options));
}

/** Renders a ScoreView with the real ScoreView component (happy-dom). Call `unmount` when done. */
export function mountScoreView(view: ScoreView, notation: NotationStyle, position: { measureIndex: number; beatIndex: number } | null = null): { container: HTMLElement; unmount: () => void } {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(createElement(ScoreViewComponent, { view, notation, position })));
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}
