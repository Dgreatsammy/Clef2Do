// @vitest-environment happy-dom
// Regression tests for the MusicXML compatibility follow-up (D-043): no positional SATB fallback,
// neutral labels, mid-measure key changes, the repeats notice, one written rest on a shared staff,
// and several lyrics for one verse on a note. Shapes follow files of the W3C test suite
// (w3c-cg/musicxmlTestSuite: 41a, 13e, 45b, 42a, 61g); the files themselves are not bundled.
import { describe, it, expect } from 'vitest';
import { asWritten, caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { loadSampleScore, runImportPipeline } from '../pipeline.ts';
import { buildScore } from '../../music/buildScore.ts';
import { transposeScore } from '../../music/transpose.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';
import type { Score } from '../../music/types.ts';

// divisions 4, 4/4: a quarter is 4 ticks, a measure 16.
const ATTRS = '<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
const n = (voice: string, step = 'C', octave = 4, duration = 16, extra = ''): string =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice>${extra}</note>`;
const r = (voice: string, duration = 16, rest = '<rest/>', head = ''): string =>
  `<note${head}>${rest}<duration>${duration}</duration><voice>${voice}</voice></note>`;
const backup = (d: number): string => `<backup><duration>${d}</duration></backup>`;
const forward = (d: number): string => `<forward><duration>${d}</duration></forward>`;
const two = n('1', 'E', 5) + backup(16) + n('2', 'C', 5);

function one(name: string, ...bodies: string[]): string {
  return scoreXml({ list: scorePartXml('P1', name), parts: partXml('P1', bodies.map((b, i) => measureXml(String(i + 1), (i === 0 ? ATTRS : '') + b)).join('')) });
}
const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const view = (s: Score) => buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
function reject(xml: string): { code: unknown; message: string } {
  const e = caught(() => build(xml));
  return { code: (e as { code?: unknown }).code, message: e instanceof Error ? e.message : '' };
}

describe('S1: no positional SATB fallback; neutral labels (D-043 item 1)', () => {
  const quarters = n('1', 'C', 4, 4) + n('1', 'D', 4, 4) + n('1', 'E', 4, 4) + n('1', 'F', 4, 4);
  const parts = (names: string[], pitches: string[] = []): string =>
    scoreXml({
      list: names.map((nm, i) => scorePartXml(`P${i}`, nm)).join(''),
      parts: names.map((_, i) => partXml(`P${i}`, measureXml('1', ATTRS + (pitches[i] === undefined ? quarters : n('1', pitches[i], 4))))).join(''),
    });

  it('41a shape: four parts named "Part 1"-"Part 4" with rising pitches get no roles and keep their names', () => {
    const s = build(parts(['Part 1', 'Part 2', 'Part 3', 'Part 4'], ['C', 'E', 'G', 'B']));
    expect(s.parts.map((p) => p.voice)).toEqual([null, null, null, null]);
    const v = view(s);
    expect(v.summary.parts.map((p) => p.name)).toEqual(['Part 1', 'Part 2', 'Part 3', 'Part 4']);
    expect(v.measures[0]?.rows.map((row) => row.voice)).toEqual([null, null, null, null]);
  });

  it('unnamed parts never get a blank label or name: label "n", name "Part n"', () => {
    for (const count of [3, 4, 5]) {
      const v = view(build(parts(Array.from({ length: count }, () => ''))));
      const want = Array.from({ length: count }, (_, i) => i + 1);
      expect(v.summary.parts.map((p) => p.name)).toEqual(want.map((i) => `Part ${i}`));
      expect(v.summary.parts.map((p) => p.abbreviation)).toEqual(want.map(String));
      expect(v.measures[0]?.rows.map((row) => row.label)).toEqual(want.map(String));
    }
  });

  it('a whitespace-only name is treated as no name', () => {
    expect(view(build(parts(['   ', 'Alto']))).summary.parts.map((p) => [p.abbreviation, p.name])).toEqual([['1', 'Part 1'], ['A', 'Alto']]);
  });

  it('unnamed parts after a shared staff are numbered by their part-list position, while the staff named "Soprano Alto" shows S and A (D-085)', () => {
    const xml = scoreXml({
      list: scorePartXml('P1', 'Soprano Alto') + scorePartXml('P2'),
      parts: partXml('P1', measureXml('1', ATTRS + two)) + partXml('P2', measureXml('1', ATTRS + n('1', 'C', 3))),
    });
    expect(view(build(xml)).summary.parts.map((p) => p.abbreviation)).toEqual(['S', 'A', '2']);
  });

  it('named SATB parts are still identified, and named non-SATB parts keep their names', () => {
    const s = build(parts(['Tenor', 'Descant', 'Bass', 'Soprano']));
    expect(s.parts.map((p) => p.voice)).toEqual(['Tenor', null, 'Bass', 'Soprano']);
    expect(view(s).summary.parts.map((p) => p.name)).toEqual(['Tenor', 'Descant', 'Bass', 'Soprano']);
  });

  it('Alleluia and Evening Song are still Soprano, Alto, Tenor, Bass', async () => {
    for (const name of ['alleluia', 'evening-song']) {
      const result = await loadSampleScore(name);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.parts.map((p) => p.voice)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    }
  });
});

describe('S2: mid-measure key changes (D-043 item 2)', () => {
  const key = (f: number): string => `<attributes><key><fifths>${f}</fifths></key></attributes>`;

  it('13e shape: several key changes between notes of one measure are rejected', async () => {
    const xml = one('Soprano', key(2) + n('1', 'G', 4, 4) + key(-2) + n('1', 'G', 4, 4) + key(0) + n('1', 'G', 4, 4) + key(7) + n('1', 'G', 4, 4));
    const result = await runImportPipeline(new File([xml], '13e.musicxml'));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('UNSUPPORTED_NOTATION');
      expect(result.error.message).toBe('A key change in the middle of part P1 (Soprano), measure 1 is not supported. Put the key change at the start of a measure.');
    }
  });

  it('a key restating the one in force mid-measure is accepted; a key after the last note applies next measure', () => {
    const s = build(one('Soprano', n('1', 'C', 4, 8) + key(0) + n('1', 'D', 4, 8) + key(3), n('1', 'E', 4)));
    expect(s.parts[0]?.measures.map((m) => m.activeKey.fifths)).toEqual([0, 3]);
  });

  it('the message fits 200 characters with the longest part label', () => {
    const id = 'P'.repeat(30);
    const xml = scoreXml({ list: scorePartXml(id, 'N'.repeat(30)), parts: partXml(id, measureXml('9'.repeat(20), ATTRS + n('1', 'C', 4, 8) + key(2) + n('1', 'D', 4, 8))) });
    const message = reject(xml).message;
    expect(message.length).toBeLessThanOrEqual(200);
    expect(message).not.toContain('…');
  });
});

describe('S4: repeats notice (D-043 item 3, D-036)', () => {
  const repeatEnd = '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
  const ending = (num: string, type: string): string => `<barline location="left"><ending number="${num}" type="${type}"/></barline>`;
  const quarterBar = n('1', 'C', 4, 16);

  it('45b shape: a repeat and alternate endings give a notice naming the measures, and playback follows them (D-062)', () => {
    const xml = one('Soprano', quarterBar, ending('1', 'start') + quarterBar + repeatEnd, ending('2', 'start') + quarterBar, quarterBar);
    const s = build(xml);
    expect(s.repeatMeasures).toEqual(['2', '3']);
    const notice = view(s).notices.find((x) => x.kind === 'repeats');
    expect(notice?.text).toBe('This score has repeat signs or alternate endings (measures 2, 3). Playback follows them: repeated sections play again and each alternate ending plays on its own pass.');
    // Measures 1, 2, then back to 1 (no forward repeat: the section starts at the beginning), 3, 4.
    const timeline = buildTimeline(s);
    expect(timeline.parts[0]?.notes.map((x) => x.startBeat)).toEqual([0, 4, 8, 12, 16]);
    expect(timeline.playOrder).toEqual([0, 1, 0, 2, 3]);
  });

  it('measures are listed once, in score order, across parts', () => {
    const xml = scoreXml({
      list: scorePartXml('P1', 'Soprano') + scorePartXml('P2', 'Alto'),
      parts: partXml('P1', measureXml('1', ATTRS + quarterBar + repeatEnd) + measureXml('2', quarterBar)) + partXml('P2', measureXml('1', ATTRS + quarterBar + repeatEnd) + measureXml('2', quarterBar + repeatEnd)),
    });
    expect(build(xml).repeatMeasures).toEqual(['1', '2']);
  });

  it('a plain barline, or a repeat-like element outside a <barline>, gives no notice', () => {
    const plain = one('Soprano', quarterBar + '<barline location="right"><bar-style>light-heavy</bar-style></barline>');
    const elsewhere = one('Soprano', '<direction><direction-type><words>repeat</words></direction-type></direction>' + quarterBar);
    for (const xml of [plain, elsewhere]) {
      const s = build(xml);
      expect(s.repeatMeasures).toEqual([]);
      expect(view(s).notices.some((x) => x.kind === 'repeats')).toBe(false);
    }
  });

  it('the notice survives transposition', () => {
    const s = build(one('Soprano', quarterBar + repeatEnd));
    const moved = transposeScore(s, 2);
    expect(moved?.repeatMeasures).toEqual(['1']);
    expect(moved === null ? false : view(moved).notices.some((x) => x.kind === 'repeats')).toBe(true);
  });

  it('the bundled samples have no repeat notice', async () => {
    for (const name of ['alleluia', 'evening-song']) {
      const result = await loadSampleScore(name);
      if (result.ok) expect(view(result.value).notices.some((x) => x.kind === 'repeats')).toBe(false);
    }
  });
});

describe('O1: one written whole-measure rest on a shared staff (D-043 item 4)', () => {
  it('42a shape: a single voice-1 rest in a measure where voice 2 has nothing is applied to both voices', () => {
    const s = build(one('Soprano Alto', two, two, r('1')));
    expect(s.parts).toHaveLength(2);
    for (const part of s.parts) {
      const events = part.measures[2]?.beatCells.flatMap((c) => c.events) ?? [];
      expect(events.map((e) => [e.kind, e.durationTicks])).toEqual([['rest', 16]]);
    }
    expect(s.parts.map((p) => p.split?.restFromOtherVoice)).toEqual([[], ['3']]);
    const notice = view(s).notices.find((x) => x.kind === 'sharedStaffRest');
    expect(notice?.text).toBe('One written rest is shown and played for every voice of a shared staff in staff 1, measure 3, because the file writes a single whole-measure rest there.');
    // Nothing sounds in that measure in either voice.
    for (const part of buildTimeline(s).parts) expect(part.notes.every((x) => x.startBeat < 8)).toBe(true);
  });

  it('works the other way round, and with <rest measure="yes"/>', () => {
    const s = build(one('Soprano Alto', two, r('2', 16, '<rest measure="yes"/>')));
    expect(s.parts.map((p) => p.split?.restFromOtherVoice)).toEqual([['2'], []]);
  });

  it('D-090, was a rejection, now read as written: a rest that does not fill the measure is a short bar, read as written (measure 2 has 8 of 16 ticks)', () => {
    const s = build(one('Soprano Alto', two, r('1', 8)));
    expect(asWritten(s).irregular).toEqual(['0:2', '1:2']);
    expect(s.parts.map((p) => p.measures[1]?.irregular)).toEqual([{ writtenTicks: 8, expectedTicks: 16 }, { writtenTicks: 8, expectedTicks: 16 }]);
  });

  // Outside the narrow O1 case nothing is copied (D-044). The absent voice's time is an implied rest
  // only where the rest of the staff writes a visible rest and no note; elsewhere it is unresolved.
  const ticks = (s: Score, p: number, m: number, kind: 'implied' | 'unresolved'): number =>
    (s.parts[p]?.measures[m]?.beatCells ?? [])
      .flatMap((c) => c.events)
      .filter((e) => (kind === 'unresolved' ? e.kind === 'unresolved' : e.kind === 'rest' && e.implied === true))
      .reduce((t, e) => t + e.durationTicks, 0);
  const both = (s: Score, p: number, m: number): [number, number] => [ticks(s, p, m, 'implied'), ticks(s, p, m, 'unresolved')];

  it('a single note in the only voice: the absent voice is unresolved, no rest is copied (D-044)', () => {
    const s = build(one('Soprano Alto', two, n('1', 'G', 4)));
    expect(s.parts.map((p) => p.split?.restFromOtherVoice)).toEqual([[], []]);
    expect(both(s, 1, 1)).toEqual([0, 16]);
    expect(view(s).notices.some((x) => x.kind === 'sharedStaffRest')).toBe(false);
    expect(view(s).notices.some((x) => x.kind === 'unresolvedVoiceTime')).toBe(true);
  });

  it('two written rests in the only voice: the staff is silent, so the absent voice has an implied rest (D-044)', () => {
    const s = build(one('Soprano Alto', two, r('1', 8) + r('1', 8)));
    expect(s.parts.map((p) => p.split?.restFromOtherVoice)).toEqual([[], []]);
    expect(both(s, 1, 1)).toEqual([16, 0]);
    expect(view(s).notices.map((x) => x.kind)).toContain('impliedVoiceRest');
    expect(view(s).notices.map((x) => x.kind)).not.toContain('unresolvedVoiceTime');
  });

  it('a rest after a <forward> in the only voice: the forwarded time is unresolved in both voices (D-044)', () => {
    const s = build(one('Soprano Alto', two, forward(4) + r('1', 12)));
    expect(s.parts.map((p) => p.split?.restFromOtherVoice)).toEqual([[], []]);
    // Nothing is written at ticks 0-4 by any voice; ticks 4-16 are voice 1's written rest.
    expect(both(s, 0, 1)).toEqual([0, 4]);
    expect(both(s, 1, 1)).toEqual([12, 4]);
  });

  it('a hidden rest is not a written rest: with nothing else written, both voices are unresolved (D-044)', () => {
    const s = build(one('Soprano Alto', two, r('1', 16, '<rest/>', ' print-object="no"')));
    expect(s.parts.map((p) => p.split?.restFromOtherVoice)).toEqual([[], []]);
    expect([both(s, 0, 1), both(s, 1, 1)]).toEqual([[0, 16], [0, 16]]);
  });

  it('a pickup (implicit) measure is not an O1 case: the absent voice gets an implied rest, not a copy (D-044)', () => {
    const xml = scoreXml({
      list: scorePartXml('P1', 'Soprano Alto'),
      parts: partXml('P1', measureXml('0', ATTRS + r('1', 4), ' implicit="yes"') + measureXml('1', two)),
    });
    const s = build(xml);
    expect(s.parts.map((p) => p.split?.restFromOtherVoice)).toEqual([[], []]);
    expect(both(s, 1, 0)).toEqual([4, 0]);
  });

  it('a one-voice part with a whole rest is unchanged (not split)', () => {
    const s = build(one('Soprano', n('1'), r('1')));
    expect(s.parts.map((p) => [p.id, p.split])).toEqual([['P1', null]]);
    expect(view(s).notices.some((x) => x.kind === 'sharedStaffRest')).toBe(false);
  });
});

describe('S3: several lyrics for one verse on a note (D-043 item 5, amended by D-103)', () => {
  const lyric = (text: string, attrs = ''): string => `<lyric${attrs}><syllabic>single</syllabic><text>${text}</text></lyric>`;

  it('61g shape: verse and chorus lines told apart only by name are both kept, in file order (D-103)', async () => {
    const note = n('1', 'C', 4, 16, lyric('Verse1A', ' number="1" name="Verse"') + lyric('Chorus1A', ' number="1" name="Chorus"'));
    const result = await runImportPipeline(new File([one('Soprano', note)], '61g.musicxml'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const ev = result.value.parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(ev?.kind === 'note' ? ev.lyrics : []).toEqual([
      { text: 'Verse1A', syllabic: 'single', verse: 1, name: 'Verse' },
      { text: 'Chorus1A', syllabic: 'single', verse: 1, line: 1, name: 'Chorus' },
    ]);
  });

  it('the same number and the same name twice on one note is still rejected (one line given two texts)', () => {
    const e = reject(one('Soprano', n('1', 'C', 4, 16, lyric('a', ' number="1" name="Verse"') + lyric('b', ' number="1" name="Verse"'))));
    expect(e.code).toBe('UNSUPPORTED_NOTATION');
    expect(e.message).toBe('A note in part P1 (Soprano), measure 1, voice 1 has two lyrics for verse 1 with one name. Nothing was merged.');
  });

  it('two lyrics without a number on one note are both verse 1: both are kept as separate lines (D-103)', () => {
    const s = build(one('Soprano', n('1', 'C', 4, 16, lyric('a') + lyric('b'))));
    const note = s.parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(note?.kind === 'note' ? note.lyrics.map((l) => [l.verse, l.line ?? 0, l.text]) : []).toEqual([[1, 0, 'a'], [1, 1, 'b']]);
  });

  it('different verse numbers on one note are kept, in verse order', () => {
    const s = build(one('Soprano', n('1', 'C', 4, 16, lyric('two', ' number="2"') + lyric('one', ' number="1"'))));
    const note = s.parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(note?.kind === 'note' ? note.lyrics.map((l) => [l.verse, l.text]) : []).toEqual([[1, 'one'], [2, 'two']]);
  });

  it('a name-only lyric is still verse 1', () => {
    const s = build(one('Soprano', n('1', 'C', 4, 16, lyric('Sing', ' name="Verse"'))));
    const note = s.parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(note?.kind === 'note' ? note.lyrics.map((l) => [l.verse, l.text]) : []).toEqual([[1, 'Sing']]);
  });

  it('the message fits 200 characters with the longest part label', () => {
    const id = 'P'.repeat(30);
    const xml = scoreXml({ list: scorePartXml(id, 'N'.repeat(30)), parts: partXml(id, measureXml('9'.repeat(20), ATTRS + n('1', 'C', 4, 16, lyric('a', ` number="12345678" name="${'v'.repeat(60)}"`) + lyric('b', ` number="12345678" name="${'v'.repeat(60)}"`)))) });
    const message = reject(xml).message;
    expect(message.length).toBeLessThanOrEqual(200);
    expect(message).not.toContain('…');
  });
});
