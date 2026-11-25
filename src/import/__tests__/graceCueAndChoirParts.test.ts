// @vitest-environment happy-dom
// Regression tests for D-046 (grace and cue notes are counted, not rejected) and D-047 (the choir
// parts of a larger score are imported when the whole file cannot be). Shapes follow the Mozart
// Requiem Introitus (MuseScore 4): a choir among instrument parts; the file is not bundled.
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../parseMusicXml.ts';
import { runImportPipeline } from '../pipeline.ts';
import { selectChoirParts } from '../selectChoirParts.ts';
import { identifyParts } from '../../music/satb/identifyParts.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { measureXml, noteXml, partXml, scorePartXml, scoreXml, ATTRS } from './musicXmlBuilders.ts';
import type { Score } from '../../music/types.ts';

const grace = '<note><grace/><pitch><step>D</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type></note>';
const cue = (step: string): string =>
  `<note><cue/><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>`;
const q = (n: number): string => Array.from({ length: n }, () => noteXml()).join('');
const one = (body: string): string =>
  scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measureXml('1', ATTRS + body)) });
const view = (s: Score) => buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);

describe('D-046: grace and cue notes', () => {
  it('leaves grace notes out, keeps the timing and counts them', () => {
    const s = buildScore(parseMusicXml(one(grace + q(2) + grace + q(2))));
    const events = s.parts[0]?.measures[0]?.beatCells.flatMap((c) => c.events) ?? [];
    expect(events).toHaveLength(4);
    expect(s.skippedNotes).toEqual({ graceNotes: 2, cueNotes: 0, lyrics: 0 });
    const notice = view(s).notices.find((n) => n.kind === 'skippedNotes');
    expect(notice?.text).toBe('2 grace notes were left out (not shown, not played).');
  });

  it('turns a cue note into a rest of the same length and counts it', () => {
    const s = buildScore(parseMusicXml(one(noteXml() + cue('E') + noteXml() + noteXml())));
    const events = s.parts[0]?.measures[0]?.beatCells.flatMap((c) => c.events) ?? [];
    expect(events.map((e) => e.kind)).toEqual(['note', 'rest', 'note', 'note']);
    expect(s.skippedNotes).toEqual({ graceNotes: 0, cueNotes: 1, lyrics: 0 });
    expect(view(s).notices.find((n) => n.kind === 'skippedNotes')?.text).toBe('1 cue note is shown and played as a rest.');
  });

  it('counts the lyrics on grace and cue notes and says so in the notice', () => {
    const lyric = '<lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>';
    const graceLy = grace.replace('</note>', `${lyric}</note>`);
    const cueLy = cue('E').replace('</note>', `${lyric}</note>`);
    const s = buildScore(parseMusicXml(one(graceLy + noteXml() + cueLy + noteXml() + noteXml())));
    expect(s.skippedNotes).toEqual({ graceNotes: 1, cueNotes: 1, lyrics: 2 });
    expect(view(s).notices.find((n) => n.kind === 'skippedNotes')?.text).toBe(
      '1 grace note was left out (not shown, not played). 1 cue note is shown and played as a rest. 2 lyric syllables on them are not shown.',
    );
  });

  it('shows no notice when nothing was skipped', () => {
    expect(view(buildScore(parseMusicXml(one(q(4))))).notices.some((n) => n.kind === 'skippedNotes')).toBe(false);
  });
});

describe('D-047: choir part selection', () => {
  const names = ['Violino', 'Soprano.', 'Alto.', 'Tenore.', 'Basso.', 'Organo'];
  const sat = (i: number): string => partXml(`P${i}`, measureXml('1', ATTRS + q(4)));
  // The organ part has a note on a second staff, which the importer does not support.
  const chordPart = partXml('P5', measureXml('1', ATTRS + noteXml() + noteXml('<staff>2</staff>') + q(2)));
  const file = (parts: string): string =>
    scoreXml({ list: names.map((n, i) => scorePartXml(`P${i}`, n)).join(''), parts });
  const mixed = file([0, 1, 2, 3, 4].map(sat).join('') + chordPart);

  it('imports only the four choir parts when another part cannot be imported', async () => {
    const result = await runImportPipeline(new File([mixed], 'choir.musicxml'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.parts.map((p) => p.voice)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    expect(result.value.omittedParts).toEqual(['Violino', 'Organo']);
    expect(view(result.value).notices.find((n) => n.kind === 'partsSelected')?.text).toContain('Violino, Organo');
  });

  it('reports the original error when the choir parts are not the problem', async () => {
    const bad = partXml('P2', measureXml('1', ATTRS + noteXml() + noteXml('<staff>2</staff>') + q(2)));
    const xml = file([0, 1].map(sat).join('') + bad + [3, 4, 5].map(sat).join(''));
    const result = await runImportPipeline(new File([xml], 'choir.musicxml'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('UNSUPPORTED_NOTATION');
  });

  it('does not select by position or when a voice is missing or duplicated', () => {
    const p = (name: string, id: string) => ({ id, name, abbreviation: '' });
    expect(selectChoirParts([p('Soprano', 'a'), p('Alto', 'b'), p('Tenor', 'c'), p('Bass', 'd')])).toBeNull();
    expect(selectChoirParts([p('Violin', 'a'), p('Soprano', 'b'), p('Alto', 'c'), p('Tenor', 'd'), p('Cello', 'e')])).toBeNull();
    expect(selectChoirParts([p('Soprano', 'a'), p('Soprano', 'b'), p('Alto', 'c'), p('Tenor', 'd'), p('Bass', 'e')])).toBeNull();
    expect(selectChoirParts([p('Vl', 'v'), p('Soprano', 'a'), p('Alto', 'b'), p('Tenor', 'c'), p('Bass', 'd')])).toEqual(['a', 'b', 'c', 'd']);
  });

  it('identifies Italian names and names ending in a full stop', () => {
    const r = identifyParts(['Soprano.', 'Alto.', 'Tenore.', 'Basso.'].map((partName) => ({ partName, partAbbreviation: '' })));
    expect(r).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
  });
});


describe('tuplets are counted for the staff view (D-073)', () => {
  it('counts notes with a time-modification and leaves the sol-fa notices alone', () => {
    const tm = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
    const t = (extra: string): string =>
      `<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type>${extra}</note>`;
    const raw = parseMusicXml(one(t(tm) + t(tm) + t(tm) + t('')));
    expect(raw.skippedNotes?.tuplets).toBe(3);
    expect(view(buildScore(raw)).notices.some((x) => x.kind === 'skippedNotes')).toBe(false);
    expect(parseMusicXml(one(q(4))).skippedNotes?.tuplets).toBeUndefined();
  });
});
