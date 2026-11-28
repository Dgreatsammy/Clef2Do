// @vitest-environment happy-dom
// Compact style: octave marks follow the actual pitch register in both directions (D-058), and the beat grouping
// rules stay in the stylesheet (beats are tight units with a light divider, duration marks lighter and smaller).
import { describe, expect, it } from 'vitest';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { compactBeatTokens } from '../compactNotation.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { buildScoreView } from '../scoreViewModel.ts';

const PITCH: Record<string, [string, number]> = {
  d: ['C', 4], r: ['D', 4], m: ['E', 4], f: ['F', 4], s: ['G', 4], l: ['A', 4], t: ['B', 4], "d'": ['C', 5],
};

/** One part in C major, 4/4, crotchets, two measures of four notes, given as syllables with explicit octaves. */
function tokensFor(syllables: string[]): string[] {
  const note = (s: string): string => {
    const [step, octave] = PITCH[s] as [string, number];
    return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><type>quarter</type></note>`;
  };
  const attrs = '<attributes><divisions>1</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
  const body =
    measureXml('1', attrs + syllables.slice(0, 4).map(note).join('')) + measureXml('2', syllables.slice(4).map(note).join(''));
  const score = buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', body) })));
  const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
  return view.measures.flatMap((m) => (m.rows[0]?.cells ?? []).flatMap(compactBeatTokens)).map((t) => t.letter);
}

describe('octave marks follow the pitch, not the direction of the melody (D-058)', () => {
  it("ascending d r m f s l t d' marks only the top d", () => {
    expect(tokensFor(['d', 'r', 'm', 'f', 's', 'l', 't', "d'"])).toEqual(['d', 'r', 'm', 'f', 's', 'l', 't', "d'"]);
  });

  it("descending d' t l s f m r d marks the same top d'", () => {
    expect(tokensFor(["d'", 't', 'l', 's', 'f', 'm', 'r', 'd'])).toEqual(["d'", 't', 'l', 's', 'f', 'm', 'r', 'd']);
  });
});

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const appCss = fs.readFileSync(`${(import.meta as ImportMeta & { dirname: string }).dirname}/../../App.css`, 'utf8');

describe('compact beat grouping stylesheet', () => {
  it('draws a divider at the start of every beat that starts a note, except the first', () => {
    expect(appCss).toMatch(/\.score--compact \.beat--compact\.beat--notes[^{]*\{[^}]*border-left:\s*1px solid/);
    expect(appCss).toMatch(/\.beat--compact\.beat--notes:first-child[^{]*\{[^}]*border-left:\s*0/);
  });

  it('draws duration marks smaller and lighter than the syllable', () => {
    expect(appCss).toMatch(/\.note__dur\s*\{[^}]*font-size:\s*0\.8em[^}]*color:\s*var\(--text-muted\)/);
  });
});
