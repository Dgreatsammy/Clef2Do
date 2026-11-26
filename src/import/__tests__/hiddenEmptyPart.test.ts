// @vitest-environment happy-dom
// D-087: a part is left out only when it is explicitly hidden (print-object="no" on every staff) AND has no
// notes at all. Other empty parts, and hidden parts with notes, are imported as before.
// Also: a chord note without <voice> takes the voice of the note before it.
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { ATTRS, measureXml, noteXml, partXml, restXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const HIDDEN = '<staff-details print-object="no"/>';
const withDetails = (details: string, staves = ''): string =>
  `<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${staves}${details}</attributes>`;
const four = noteXml() + noteXml() + noteXml() + noteXml();
const wholeRest = '<note><rest measure="yes"/><duration>16</duration></note>';

const real = (id: string): string => partXml(id, measureXml('1', ATTRS + four));
const parse = (list: string, parts: string) => parseMusicXml(scoreXml({ list, parts }));
const names = (list: string, parts: string): string[] => buildScore(parse(list, parts)).parts.map((p) => p.name);

describe('hidden empty part (D-087)', () => {
  const list = scorePartXml('P1', 'Placeholder') + scorePartXml('P2', 'Soprano');

  it('leaves out a hidden part that holds only rests, names it, and shows a notice', () => {
    const parts = partXml('P1', measureXml('1', withDetails(HIDDEN) + wholeRest)) + real('P2');
    const score = buildScore(parse(list, parts));
    expect(score.parts.map((p) => p.name)).toEqual(['Soprano']);
    expect(score.hiddenEmptyParts).toEqual(['Placeholder']);
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    const notice = view.notices.find((n) => n.kind === 'hiddenEmptyPart');
    expect(notice?.level).toBe('info');
    expect(notice?.text).toContain('Placeholder');
    expect(notice?.text).toContain('left out');
  });

  it('keeps a hidden part that has a pitched note', () => {
    const parts = partXml('P1', measureXml('1', withDetails(HIDDEN) + four)) + real('P2');
    expect(names(list, parts)).toEqual(['Placeholder', 'Soprano']);
  });

  it('keeps a hidden part that has an unpitched note (a note, so not dropped; the importer then rejects unpitched notes)', () => {
    const unpitched = '<note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>16</duration></note>';
    const parts = partXml('P1', measureXml('1', withDetails(HIDDEN) + unpitched)) + real('P2');
    // An unpitched note is not supported by the importer; it must be seen as a note (so the part is not dropped silently).
    const e = caught(() => parse(list, parts));
    expect((e as { code?: unknown }).code).toBe('UNSUPPORTED_NOTATION');
  });

  it('keeps an empty part that is not hidden, and a part with a visible staff-details', () => {
    const empty = partXml('P1', measureXml('1', ATTRS + wholeRest));
    expect(names(list, empty + real('P2'))).toEqual(['Placeholder', 'Soprano']);
    const shown = partXml('P1', measureXml('1', withDetails('<staff-details print-object="yes"/>') + wholeRest));
    expect(names(list, shown + real('P2'))).toEqual(['Placeholder', 'Soprano']);
  });

  it('keeps a part that is hidden on one of its two staves only, and removes one hidden on both', () => {
    const one = partXml('P1', measureXml('1', withDetails('<staff-details number="1" print-object="no"/>', '<staves>2</staves>') + wholeRest));
    expect(names(list, one + real('P2'))).toEqual(['Placeholder', 'Soprano']);
    const both = partXml('P1', measureXml('1', withDetails('<staff-details number="1" print-object="no"/><staff-details number="2" print-object="no"/>', '<staves>2</staves>') + wholeRest));
    expect(names(list, both + real('P2'))).toEqual(['Soprano']);
  });

  it('never removes the only part: a file whose parts are all hidden and empty is read as before', () => {
    const only = scorePartXml('P1', 'Placeholder');
    const score = buildScore(parse(only, partXml('P1', measureXml('1', withDetails(HIDDEN) + wholeRest))));
    expect(score.parts.map((p) => p.name)).toEqual(['Placeholder']);
    expect(score.hiddenEmptyParts).toBeUndefined();
  });

  it('does not remove other empty parts: a visible rest-only part stays next to the hidden one', () => {
    const l = scorePartXml('P1', 'Hidden') + scorePartXml('P2', 'Rests') + scorePartXml('P3', 'Soprano');
    const parts =
      partXml('P1', measureXml('1', withDetails(HIDDEN) + wholeRest)) + partXml('P2', measureXml('1', ATTRS + restXml('', 16, 'whole'))) + real('P3');
    const score = buildScore(parse(l, parts));
    expect(score.parts.map((p) => p.name)).toEqual(['Rests', 'Soprano']);
    expect(score.hiddenEmptyParts).toEqual(['Hidden']);
  });
});

describe('a chord note without <voice>', () => {
  const body = (second: string): string => `<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>2</voice></note>${second}`;
  const chord = (voice: string): string => `<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration>${voice}</note>`;
  const build = (m: string) => buildScore(parse(scorePartXml('P1', 'Soprano'), partXml('P1', measureXml('1', ATTRS + m))));

  it('takes the voice of the note before it', () => {
    const s = build(body(chord('')));
    expect(s.parts).toHaveLength(1);
    expect(parse(scorePartXml('P1', 'Soprano'), partXml('P1', measureXml('1', ATTRS + body(chord(''))))).parts[0]?.measures[0]?.events.map((e) => e.voice)).toEqual(['2']);
  });

  it('is still rejected when it names a different voice than the note before it', () => {
    const e = caught(() => build(body(chord('<voice>3</voice>'))));
    expect((e as { code?: unknown }).code).toBe('UNSUPPORTED_CHORD');
  });
});
