// @vitest-environment happy-dom
// Regression tests for non-numeric lyric `number` values. The MusicXML schema types lyric@number as
// an NMTOKEN, and Sibelius writes "part<N>verse<M>" (for example "part1verse1"). That form is verse M;
// any other non-numeric token is still rejected, never guessed at or dropped. Two lyrics with one number on a
// note are kept as separate lines (D-103).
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

  it('keeps two lyrics that resolve to one verse on a note as two lines, never merged (D-103)', () => {
    const lines = (xml: string): [number, number, string][] => {
      const note = buildScore(parseMusicXml(xml)).parts[0]?.measures[0]?.beatCells[0]?.events[0];
      return note?.kind === 'note' ? note.lyrics.map((l) => [l.verse, l.line ?? 0, l.text]) : [];
    };
    expect(lines(score(lyric('part1verse1', 'a') + lyric('part2verse1', 'b')))).toEqual([[1, 0, 'a'], [1, 1, 'b']]);
    expect(lines(score(lyric('1', 'a') + lyric('part1verse1', 'b')))).toEqual([[1, 0, 'a'], [1, 1, 'b']]);
  });
});

describe('verse 0 (owner approval, D-051 amendment)', () => {
  it('accepts "part1verse0" and "0" as verse 0 and keeps the text, sorted before verse 1', () => {
    expect(lyricsOf(score(lyric('part1verse0', 'Zero')))).toEqual([[0, 'Zero']]);
    expect(lyricsOf(score(lyric('0', 'Zero')))).toEqual([[0, 'Zero']]);
    expect(lyricsOf(score(lyric('part1verse1', 'one') + lyric('part1verse0', 'zero')))).toEqual([[0, 'zero'], [1, 'one']]);
  });

  it('keeps verse 0 twice on one note as two lines (D-103)', () => {
    const note = buildScore(parseMusicXml(score(lyric('part1verse0', 'a') + lyric('0', 'b')))).parts[0]?.measures[0]?.beatCells[0]?.events[0];
    expect(note?.kind === 'note' ? note.lyrics.map((l) => [l.verse, l.line ?? 0, l.text]) : []).toEqual([[0, 0, 'a'], [0, 1, 'b']]);
  });

  it('shows verse 1 only and the "more verses" notice when verse 0 is present', () => {
    const s = buildScore(parseMusicXml(score(lyric('part1verse0', 'zero') + lyric('part1verse1', 'one'))));
    const v = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
    expect(v.notices.some((n) => n.kind === 'verses')).toBe(true);
    const texts = JSON.stringify(v.measures);
    expect(texts).toContain('one');
    expect(texts).not.toContain('zero');
  });
});

describe('error messages quote the whole token (not its first 10 characters)', () => {
  it('names "part1verse-1" and a long rejected token in full', () => {
    const e = caught(() => parseMusicXml(score(lyric('part1verse-1', 'x'))));
    expect((e as Error).message).toContain('verse number "part1verse-1"');
    const long = caught(() => parseMusicXml(score(lyric('part1verse1x', 'x'))));
    expect((long as Error).message).toContain('verse number "part1verse1x"');
  });

  it('a voice id longer than 10 characters is quoted in full', () => {
    const body = ['a', 'b', 'c', 'd', 'voiceNumber5'].map((v) => noteXml(`<voice>${v}</voice>`)).join('');
    const xml = scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measureXml('1', ATTRS + body)) });
    const e = caught(() => parseMusicXml(xml));
    expect((e as Error).message).toContain('"voiceNumber5"');
  });
});

describe('other non-numeric lyric numbers stay rejected', () => {
  it.each([
    ['verse1'],
    ['part1verse'],
    ['Part1Verse1'],
    ['part1verse1x'],
    ['part1verse-1'],
    ['refrain'],
    ['-1'],
    ['1.5'],
    ['part1verse99999999999999999999'],
    [''],
  ])('"%s"', (token) => {
    const e = caught(() => parseMusicXml(score(lyric(token, 'x'))));
    expect((e as { code?: unknown }).code).toBe('UNSUPPORTED_NOTATION');
    expect((e as Error).message).toContain('has verse number');
    expect((e as Error).message).toContain('Only whole verse numbers (0 or more)');
  });

  it('a lyric with no number attribute is still verse 1', () => {
    expect(lyricsOf(score(lyric(null, 'La')))).toEqual([[1, 'La']]);
  });
});
