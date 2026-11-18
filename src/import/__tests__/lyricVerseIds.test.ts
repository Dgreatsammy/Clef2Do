// @vitest-environment happy-dom
// Regression tests for non-numeric lyric `number` values. The MusicXML schema types lyric@number as
// an NMTOKEN, and Sibelius writes "part<N>verse<M>" (for example "part1verse1"). That form is verse M;
// any other non-numeric token is still rejected, never guessed at or dropped.
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const lyric = (number: string | null, text: string, extra = ''): string =>
  `<lyric${number === null ? '' : ` number="${number}"`}${extra}><syllabic>single</syllabic><text>${text}</text></lyric>`;

/** One 4/4 measure of four quarter notes; `lyrics` go on the first note. */
function score(lyrics: string): string {
  const body = noteXml(lyrics) + noteXml('') + noteXml('') + noteXml('');
  return scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measureXml('1', ATTRS + body)) });
}

const lyricsOf = (xml: string): [number, string][] => {
  const note = buildScore(parseMusicXml(xml)).parts[0]?.measures[0]?.beatCells[0]?.events[0];
  return note?.kind === 'note' ? note.lyrics.map((l) => [l.verse, l.text]) : [];
};

describe('Sibelius-style lyric numbers "part<N>verse<M>"', () => {
  it('reads "part1verse1" as verse 1 and keeps the text', () => {
    expect(lyricsOf(score(lyric('part1verse1', 'Joy')))).toEqual([[1, 'Joy']]);
  });

  it('reads the verse from the last number, whatever the part number', () => {
    expect(lyricsOf(score(lyric('part8verse3', 'three')))).toEqual([[3, 'three']]);
    expect(lyricsOf(score(lyric('part12verse10', 'ten')))).toEqual([[10, 'ten']]);
  });

  it('keeps several verses on one note in verse order', () => {
    expect(lyricsOf(score(lyric('part1verse2', 'two') + lyric('part1verse1', 'one')))).toEqual([[1, 'one'], [2, 'two']]);
  });

  it('mixes with plain numbers, and a name attribute does not matter', () => {
    expect(lyricsOf(score(lyric('1', 'a', ' name="verse"') + lyric('part1verse2', 'b', ' name="verse"')))).toEqual([[1, 'a'], [2, 'b']]);
  });

  it('shows verse 1 and the "more verses" notice, as for numeric verses', () => {
    const s = buildScore(parseMusicXml(score(lyric('part1verse1', 'one') + lyric('part1verse2', 'two'))));
    const v = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
    expect(v.notices.some((n) => n.kind === 'verses')).toBe(true);
    const texts = JSON.stringify(v.measures);
    expect(texts).toContain('one');
    expect(texts).not.toContain('two');
  });

  it('still rejects two lyrics that resolve to one verse on a note (D-043 item 5)', () => {
    for (const pair of [lyric('part1verse1', 'a') + lyric('part2verse1', 'b'), lyric('1', 'a') + lyric('part1verse1', 'b')]) {
      const e = caught(() => buildScore(parseMusicXml(score(pair))));
      expect((e as { code?: unknown }).code).toBe('UNSUPPORTED_NOTATION');
      expect((e as Error).message).toBe('A note in part P1 (Soprano), measure 1, voice 1 has two lyrics for verse 1. Give each lyric line its own number.');
    }
  });
});

describe('other non-numeric lyric numbers stay rejected', () => {
  it.each([
    ['verse1'],
    ['part1verse'],
    ['part1verse0'],
    ['Part1Verse1'],
    ['part1verse1x'],
    ['part1verse-1'],
    ['refrain'],
    ['0'],
    ['-1'],
    ['1.5'],
    ['part1verse99999999999999999999'],
    [''],
  ])('"%s"', (token) => {
    const e = caught(() => parseMusicXml(score(lyric(token, 'x'))));
    expect((e as { code?: unknown }).code).toBe('UNSUPPORTED_NOTATION');
    expect((e as Error).message).toContain('has verse number');
    expect((e as Error).message).toContain('Only positive whole verse numbers');
  });

  it('a lyric with no number attribute is still verse 1', () => {
    expect(lyricsOf(score(lyric(null, 'La')))).toEqual([[1, 'La']]);
  });
});
