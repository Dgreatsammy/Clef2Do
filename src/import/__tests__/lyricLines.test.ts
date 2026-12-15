// @vitest-environment happy-dom
// D-103 (amends D-043 item 5 and D-051): lyric lines that a file gives the SAME number are distinct lines and are all kept.
// The fixture mirrors a real four-part hymn whose export numbers its verses 1, 2 and then both the third and fourth
// "part<N>verse0": every note carries four lyric lines, two of them with one number. Real file: realHymns.test.ts.
import { describe, expect, it } from 'vitest';
import { runImportPipeline } from '../pipeline.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { caught } from './testHelpers.ts';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const lyric = (number: string | null, text: string, extra = ''): string =>
  `<lyric${number === null ? '' : ` number="${number}"`}${extra}><syllabic>single</syllabic><text>${text}</text></lyric>`;

/** Two measures of four quarter notes; `lyricsFor(i)` is the lyric XML of note i (0 to 7). */
function score(lyricsFor: (i: number) => string, steps = 'CDEFGABC'): string {
  const note = (i: number): string => noteXml(lyricsFor(i), steps.charAt(i));
  const body = (from: number): string => [0, 1, 2, 3].map((k) => note(from + k)).join('');
  return scoreXml({
    list: scorePartXml('P1', 'SOPRANO'),
    parts: partXml('P1', measureXml('1', ATTRS + body(0)) + measureXml('2', body(4))),
  });
}

const WORDS = [['Joy', 'to', 'the', 'world', 'the', 'Lord', 'is', 'come'], ['Joy', 'to', 'the', 'earth', 'the', 'Saviour', 'reigns', 'now'], ['No', 'more', 'let', 'sins', 'and', 'sorrows', 'grow', 'nor'], ['He', 'rules', 'the', 'world', 'with', 'truth', 'and', 'grace']];
const joyLike = (i: number): string =>
  lyric('part1verse1', WORDS[0]?.[i] ?? '') + lyric('part1verse2', WORDS[1]?.[i] ?? '') + lyric('part1verse0', WORDS[2]?.[i] ?? '') + lyric('part1verse0', WORDS[3]?.[i] ?? '');

const noteAt = (xml: string, i: number) => {
  const part = buildScore(parseMusicXml(xml)).parts[0];
  const events = (part?.measures ?? []).flatMap((m) => m.beatCells.flatMap((c) => c.events));
  const ev = events[i];
  return ev?.kind === 'note' ? ev : null;
};
const view = (xml: string) => {
  const s = buildScore(parseMusicXml(xml));
  return buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
};
const music = (xml: string): string => {
  const part = buildScore(parseMusicXml(xml)).parts[0];
  return JSON.stringify((part?.measures ?? []).flatMap((m) => m.beatCells.flatMap((c) => c.events.map((e) => (e.kind === 'note' ? [e.pitch, e.durationTicks, e.tieStart, e.tieStop] : [e.kind, e.durationTicks])))));
};

describe('two lyric lines with one number on every note (D-103)', () => {
  const xml = score(joyLike);

  it('imports, where it used to be rejected', async () => {
    expect((await runImportPipeline(new File([xml], 'x.musicxml'))).ok).toBe(true);
  });

  it('keeps all four lines on every note: line 2 of verse 0 is the same words on every note, in file order', () => {
    for (let i = 0; i < 8; i++) {
      const l = noteAt(xml, i)?.lyrics.map((x) => [x.verse, x.line ?? 0, x.text]);
      // Sorted by verse then line: verse 0 line 0, verse 0 line 1, verse 1, verse 2.
      expect(l).toEqual([[0, 0, WORDS[2]?.[i]], [0, 1, WORDS[3]?.[i]], [1, 0, WORDS[0]?.[i]], [2, 0, WORDS[1]?.[i]]]);
    }
  });

  it('shows verse 1 only and the notice says the file numbers two lines the same and that all were kept', () => {
    const v = view(xml);
    const notice = v.notices.find((n) => n.kind === 'verses');
    expect(notice?.text).toContain('Only verse 1 is shown.');
    expect(notice?.text).toContain('more than one lyric line the same number (verse 0)');
    expect(notice?.text).toContain('all of them were kept');
    const shown = JSON.stringify(v.measures);
    expect(shown).toContain('Joy');
    for (const hidden of ['No', 'He', 'Saviour']) expect(shown).not.toContain(`"${hidden}`);
  });

  it('the music is identical with and without the lyrics', () => {
    expect(music(xml)).toBe(music(score(() => '')));
    const m = view(xml);
    const bare = view(score(() => ''));
    const strip = (x: typeof m): string => JSON.stringify(x.measures.map((mm) => mm.rows.map((r) => r.cells.map((c) => [c.kind, c.items.map((i) => [i.text, i.compactTitle])]))));
    expect(strip(m)).toBe(strip(bare));
  });

  it('a lyric is never moved between lines: swapping the order on every note swaps the lines on every note', () => {
    const swapped = score((i) => lyric('part1verse0', WORDS[3]?.[i] ?? '') + lyric('part1verse0', WORDS[2]?.[i] ?? ''));
    expect(noteAt(swapped, 3)?.lyrics.map((x) => [x.line ?? 0, x.text])).toEqual([[0, 'world'], [1, 'sins']]);
  });
});

describe('same number, told apart by name (D-103)', () => {
  const named = (i: number): string => lyric('1', `v${i}`, ' name="Verse"') + lyric('1', `c${i}`, ' name="Chorus"');

  it('keeps both, with their names', () => {
    expect(noteAt(score(named), 2)?.lyrics).toEqual([
      { text: 'v2', syllabic: 'single', verse: 1, name: 'Verse' },
      { text: 'c2', syllabic: 'single', verse: 1, line: 1, name: 'Chorus' },
    ]);
  });

  it('a note that carries only the named second line keeps it as line 2 (placed by its name, not by its position)', () => {
    const xml = score((i) => (i === 5 ? lyric('1', 'only', ' name="Chorus"') : named(i)));
    expect(noteAt(xml, 5)?.lyrics).toEqual([{ text: 'only', syllabic: 'single', verse: 1, line: 1, name: 'Chorus' }]);
  });

  it('names that do not agree between notes are rejected, not guessed', () => {
    const e = caught(() => parseMusicXml(score((i) => (i === 5 ? lyric('1', 'a', ' name="Chorus"') + lyric('1', 'b', ' name="Verse"') : named(i)))));
    expect((e as { code?: unknown }).code).toBe('UNSUPPORTED_NOTATION');
    expect((e as Error).message).toContain('named differently');
  });

  it('the same number and the same name twice on one note is still rejected: one line cannot have two texts', () => {
    const e = caught(() => parseMusicXml(score((i) => (i === 1 ? lyric('1', 'a', ' name="Verse"') + lyric('1', 'b', ' name="Verse"') : ''))));
    expect((e as Error).message).toBe('A note in part P1 (SOPRANO), measure 1, voice 1 has two lyrics for verse 1 with one name. Nothing was merged.');
  });

  it('names that share their first 40 characters but differ later are two lines, not a duplicate', () => {
    const prefix = 'A very long lyric line name that goes on';
    const long = (i: number): string => lyric('1', `a${i}`, ` name="${prefix} one"`) + lyric('1', `b${i}`, ` name="${prefix} two"`);
    expect(noteAt(score(long), 0)?.lyrics).toEqual([
      { text: 'a0', syllabic: 'single', verse: 1, name: `${prefix} one` },
      { text: 'b0', syllabic: 'single', verse: 1, line: 1, name: `${prefix} two` },
    ]);
  });
});

describe('a note with fewer lines than the rest (D-103)', () => {
  it('is rejected when its unnamed single line could belong to either, naming part, measure and the counts', () => {
    const e = caught(() => parseMusicXml(score((i) => (i === 6 ? lyric('part1verse0', 'lone') : joyLike(i)))));
    expect((e as { code?: unknown }).code).toBe('UNSUPPORTED_NOTATION');
    const message = (e as Error).message;
    expect(message).toContain('part P1 (SOPRANO), measure 2');
    expect(message).toContain('has 1 lyric line numbered 0, but other notes of the voice have 2');
    expect(message).toContain('Nothing was merged');
    expect(message.length).toBeLessThanOrEqual(200);
  });

  it('a score with a single line per number is unchanged: no line or name is recorded', () => {
    const xml = score((i) => lyric('part1verse1', WORDS[0]?.[i] ?? '') + lyric('part1verse2', WORDS[1]?.[i] ?? ''));
    expect(noteAt(xml, 0)?.lyrics).toEqual([{ text: 'Joy', syllabic: 'single', verse: 1 }, { text: 'Joy', syllabic: 'single', verse: 2 }]);
    expect(view(xml).notices.find((n) => n.kind === 'verses')?.text).toBe('This score has more than one verse. Only verse 1 is shown.');
  });

  it('two lines both numbered 1: the first is shown, the second kept and hidden, nothing joined', () => {
    const xml = score((i) => lyric('1', `a${i}`) + lyric('1', `b${i}`));
    const shown = JSON.stringify(view(xml).measures);
    expect(shown).toContain('a0');
    expect(shown).not.toContain('b0');
    expect(view(xml).notices.find((n) => n.kind === 'verses')?.text).toContain('(verse 1)');
  });
});
