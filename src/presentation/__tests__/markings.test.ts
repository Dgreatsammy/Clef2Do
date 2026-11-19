// @vitest-environment happy-dom
// Fermata, barline, repeat and navigation markings (D-055): import, model and view data, through the real path
// parseMusicXml -> buildScore -> solfaForScore -> buildScoreView.
import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { transposeScore } from '../../music/transpose.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { buildScoreView } from '../scoreViewModel.ts';
import { compactRowText } from '../compactNotation.ts';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { barline, direction, fermata, four, q, scoreFromXml, scoreOf, viewOfBodies, restOf } from './markingsFixtures.ts';
import type { ViewItem } from '../scoreViewModel.ts';

const items = (v: ReturnType<typeof viewOfBodies>, m: number, row = 0): ViewItem[] => (v.measures[m]?.rows[row]?.cells ?? []).flatMap((c) => c.items);
const noticeKinds = (v: ReturnType<typeof viewOfBodies>): string[] => v.notices.map((n) => n.kind);

describe('fermata', () => {
  it('upright is above, inverted is below, no type is shown above and recorded as unspecified', () => {
    const v = viewOfBodies([q(fermata('upright')) + q(fermata('inverted')) + q(fermata()) + q()]);
    const [a, b, c, d] = items(v, 0);
    expect([a?.fermata, a?.fermataSource]).toEqual(['above', 'upright']);
    expect([b?.fermata, b?.fermataSource]).toEqual(['below', 'inverted']);
    expect([c?.fermata, c?.fermataSource]).toEqual(['above', 'unspecified']);
    expect(d?.fermata).toBeUndefined();
    expect(v.measures[0]?.fermataAbove).toBe(true);
    expect(v.measures[0]?.fermataBelow).toBe(true);
  });

  it('is kept on a rest', () => {
    const v = viewOfBodies([restOf(fermata('upright'))]);
    expect(items(v, 0)[0]).toMatchObject({ kind: 'rest', fermata: 'above' });
  });

  it('on a chord tone belongs to the chord event; upright and inverted together keep both', () => {
    const chord = `${q()}${noteXml('<chord/>' + fermata('inverted'), 'E')}` + q() + q() + q();
    const v = viewOfBodies([chord]);
    expect(items(v, 0)[0]).toMatchObject({ kind: 'note', fermata: 'below' });
    const both = viewOfBodies([q(`<notations><fermata type="upright"/><fermata type="inverted"/></notations>`) + q() + q() + q()]);
    expect(items(both, 0)[0]).toMatchObject({ fermata: 'above', fermataAlso: 'below' });
  });

  it('never changes the duration or the compact text of the row', () => {
    const marked = viewOfBodies([four(fermata('upright'))]);
    const plain = viewOfBodies([four()]);
    const row = (v: typeof marked): string => compactRowText(v.measures[0]?.rows[0]?.cells ?? []);
    expect(row(marked)).toBe(row(plain));
    expect(items(marked, 0)[0]?.crotchets).toEqual(items(plain, 0)[0]?.crotchets);
  });

  it('on a grace note is counted, not shown, and named in the notice', () => {
    const grace = `<note><grace/><pitch><step>D</step><octave>4</octave></pitch><type>eighth</type>${fermata('upright')}</note>`;
    const v = viewOfBodies([grace + four()]);
    expect(items(v, 0).some((i) => i.fermata !== undefined)).toBe(false);
    const n = v.notices.find((x) => x.kind === 'fermatas');
    expect(n?.text).toContain('1 more on grace or cue notes is not shown');
  });

  it('survives transposition and reaches the right voice of a shared staff', () => {
    const score = scoreFromXml(scoreOf([four(fermata('upright'))]));
    const moved = transposeScore(score, 2);
    expect(moved?.parts[0]?.measures[0]?.beatCells[0]?.events[0]).toMatchObject({ fermata: { placements: ['upright'] } });

    const v1 = (extra: string): string => noteXml(`<voice>1</voice>${extra}`, 'E', 16, 'whole');
    const v2 = (extra: string): string => noteXml(`<voice>2</voice>${extra}`, 'C', 16, 'whole');
    const shared = scoreXml({
      list: scorePartXml('P1', 'Choir'),
      parts: partXml('P1', measureXml('1', ATTRS + v1('') + '<backup><duration>16</duration></backup>' + v2(fermata('inverted')))),
    });
    const s = scoreFromXml(shared);
    expect(s.parts).toHaveLength(2);
    const ev = (p: number) => s.parts[p]?.measures[0]?.beatCells[0]?.events[0];
    expect((ev(0) as { fermata?: unknown }).fermata).toBeUndefined();
    expect(ev(1)).toMatchObject({ fermata: { placements: ['inverted'] } });
  });

  it('produces the fermatas notice with its measures, and the same data as without them for everything else', () => {
    const v = viewOfBodies([four(fermata('upright')), four(), four(fermata('inverted'))]);
    const n = v.notices.find((x) => x.kind === 'fermatas');
    expect(n?.text).toBe(
      'This score has 2 fermatas (measures 1, 3). They are shown in the compact notation but playback does not hold them: every note plays at its written length.',
    );
    expect(noticeKinds(viewOfBodies([four()]))).not.toContain('fermatas');
  });
});

describe('barlines', () => {
  const bar = (style: string, extra = '', location = 'right'): string => barline(`<bar-style>${style}</bar-style>${extra}`, location);
  const kindOf = (body: string, last = false): string | undefined => {
    const v = viewOfBodies(last ? [four(), four() + body] : [four() + body, four()]);
    return v.measures[last ? 1 : 0]?.bars?.right?.kind;
  };

  it('classifies every style', () => {
    expect(kindOf(bar('regular'))).toBe('single');
    expect(kindOf(bar('light-light'))).toBe('double');
    expect(kindOf(bar('heavy-heavy'))).toBe('double');
    expect(kindOf(bar('light-heavy'), true)).toBe('final');
    for (const s of ['dotted', 'dashed', 'short', 'tick', 'none', 'heavy', 'light']) expect(kindOf(bar(s))).toBe('other');
    expect(viewOfBodies([four() + bar('dotted'), four()]).measures[0]?.bars?.right?.style).toBe('dotted');
  });

  it('has no bars field when the file writes no barline', () => {
    expect(viewOfBodies([four(), four()]).measures[0]?.bars).toBeUndefined();
  });

  it('a double or final barline is not a repeat and does not trigger the repeats notice', () => {
    expect(noticeKinds(viewOfBodies([four() + bar('light-light'), four() + bar('light-heavy')]))).not.toContain('repeats');
  });

  it('repeat start (heavy-light forward on the left), repeat end with and without times, and the final repeat', () => {
    const v = viewOfBodies([
      bar('heavy-light', '<repeat direction="forward"/>', 'left') + four() + bar('light-heavy', '<repeat direction="backward" times="3"/>'),
      four() + bar('light-heavy', '<repeat direction="backward"/>'),
    ]);
    expect(v.measures[0]?.bars?.left).toMatchObject({ kind: 'repeat-start', repeat: { direction: 'forward', times: null } });
    expect(v.measures[0]?.bars?.right).toMatchObject({ kind: 'repeat-end-final', repeat: { direction: 'backward', times: 3 }, style: 'light-heavy' });
    expect(v.measures[1]?.bars?.right?.repeat?.times).toBeNull();
    expect(noticeKinds(v)).toContain('repeats');
    const plainEnd = viewOfBodies([four() + bar('light-light', '<repeat direction="backward"/>'), four()]);
    expect(plainEnd.measures[0]?.bars?.right?.kind).toBe('repeat-end');
    const noStyle = viewOfBodies([four() + barline('<repeat direction="backward" times="2"/>'), four()]);
    expect(noStyle.measures[0]?.bars?.right).toMatchObject({ kind: 'repeat-end', style: null, repeat: { times: 2 } });
  });

  it('an invalid times value is not invented', () => {
    for (const t of ['0', 'x', '']) {
      const v = viewOfBodies([four() + barline(`<repeat direction="backward" times="${t}"/>`), four()]);
      expect(v.measures[0]?.bars?.right?.repeat?.times).toBeNull();
    }
  });

  it('endings: span from start to stop, discontinue, several numbers, and an unterminated one', () => {
    const start = (n: string, t = ''): string => barline(`<ending number="${n}" type="start">${t}</ending>`, 'left');
    const stop = (n: string, type = 'stop'): string => barline(`<bar-style>light-heavy</bar-style><ending number="${n}" type="${type}"/>`);
    const v = viewOfBodies([
      four(),
      start('1') + four(),
      four() + stop('1'),
      start('2') + four() + stop('2', 'discontinue'),
      four(),
    ]);
    expect(v.measures.map((m) => m.endingSpan)).toEqual([
      undefined,
      { label: '1.', position: 'start' },
      { label: '1.', position: 'end' },
      { label: '2.', position: 'only' },
      undefined,
    ]);
    // An ending bar is not a final barline: style light-heavy with an ending stays 'final' data-wise but carries the ending.
    expect(v.measures[2]?.bars?.right?.ending).toEqual({ number: '1', type: 'stop', text: '' });
    const multi = viewOfBodies([start('1, 2') + four() + stop('1, 2')]);
    expect(multi.measures[0]?.endingSpan?.label).toBe('1, 2.');
    const worded = viewOfBodies([start('1', 'First time') + four() + stop('1')]);
    expect(worded.measures[0]?.endingSpan?.label).toBe('First time');
    const open = viewOfBodies([four(), start('1') + four(), four(), four()]);
    expect(open.measures.map((m) => m.endingSpan?.position)).toEqual([undefined, 'start', 'middle', 'end']);
    expect(noticeKinds(v)).toContain('repeats');
  });

  it('a middle barline is recorded', () => {
    const body = q() + q() + barline('<bar-style>light-light</bar-style>', 'middle') + q() + q();
    const v = viewOfBodies([body]);
    expect(v.measures[0]?.bars?.middle?.[0]?.kind).toBe('double');
  });

  it('a fermata on a barline is kept', () => {
    const v = viewOfBodies([four() + barline(`<bar-style>light-heavy</bar-style>${fermata('upright').replace('<notations>', '').replace('</notations>', '')}`)]);
    expect(v.measures[0]?.bars?.right?.fermata).toBe('above');
    expect(v.notices.find((n) => n.kind === 'fermatas')?.text).toContain('1 fermata (measure 1)');
  });

  it('the same bars reach every part of a shared staff and the measure boundaries are unchanged', () => {
    const v1 = `<voice>1</voice>`;
    const xml = scoreXml({
      list: scorePartXml('P1', 'Choir'),
      parts: partXml(
        'P1',
        measureXml('1', ATTRS + noteXml(v1, 'E', 16, 'whole') + '<backup><duration>16</duration></backup>' + noteXml('<voice>2</voice>', 'C', 16, 'whole') + barline('<bar-style>light-light</bar-style>')),
      ),
    });
    const s = scoreFromXml(xml);
    expect(s.parts.map((p) => p.measures[0]?.barlines?.[0]?.style)).toEqual(['light-light', 'light-light']);
  });
});

describe('navigation markings', () => {
  const seg = (id: string): string => direction('<segno/>', `segno="${id}"`);
  const coda = (id: string): string => direction('<coda/>', `coda="${id}"`);
  const ds = (id: string, words = 'D.S.'): string => direction(`<words>${words}</words>`, `dalsegno="${id}"`);
  const fine = (): string => direction('<words>Fine</words>', 'fine="yes"');
  const toCoda = (id: string): string => direction('<words>To Coda</words>', `tocoda="${id}"`);
  const marks = (v: ReturnType<typeof viewOfBodies>, m: number) => v.measures[m]?.marks ?? [];

  it('segno with id, coda with id, at their measure and position', () => {
    const v = viewOfBodies([four(), seg('s1') + four(), four() + coda('c1')]);
    expect(marks(v, 1)).toMatchObject([{ kind: 'segno', id: 's1', position: 'start' }]);
    expect(marks(v, 2)).toMatchObject([{ kind: 'coda', id: 'c1', position: 'end' }]);
  });

  it('D.S. resolves to the one segno with that id, naming its measure', () => {
    const v = viewOfBodies([four(), seg('s1') + four(), four(), four() + ds('s1')]);
    expect(marks(v, 3)[0]).toMatchObject({ kind: 'dalsegno', text: 'D.S.', id: 's1', position: 'end', destination: { status: 'resolved', measure: '2' } });
    expect(marks(v, 3)[0]?.al).toBeUndefined();
  });

  it('D.S. al Fine with one Fine', () => {
    const v = viewOfBodies([seg('s') + four(), four() + fine(), four() + ds('s', 'D.S. al Fine')]);
    expect(marks(v, 2)[0]).toMatchObject({ kind: 'dalsegno', text: 'D.S. al Fine', destination: { status: 'resolved', measure: '1' }, al: { kind: 'fine', destination: { status: 'resolved', measure: '2' } } });
    expect(marks(v, 1)[0]).toMatchObject({ kind: 'fine' });
  });

  it('D.S. al Fine with two Fines does not pick one', () => {
    const v = viewOfBodies([seg('s') + four() + fine(), four() + fine(), four() + ds('s', 'D.S. al Fine')]);
    expect(marks(v, 2)[0]?.al).toEqual({ kind: 'fine', destination: { status: 'not-identified' } });
  });

  it('D.S. al Coda with To Coda and Coda ids', () => {
    const v = viewOfBodies([seg('s') + four(), four() + toCoda('c'), four() + ds('s', 'D.S. al Coda'), coda('c') + four()]);
    expect(marks(v, 1)[0]).toMatchObject({ kind: 'tocoda', id: 'c', destination: { status: 'resolved', measure: '4' } });
    expect(marks(v, 2)[0]).toMatchObject({ destination: { status: 'resolved', measure: '1' }, al: { kind: 'coda', destination: { status: 'resolved', measure: '4' } } });
  });

  it('D.C. goes to the start only when the file says dacapo="yes"', () => {
    const stated = viewOfBodies([four(), four() + direction('<words>D.C.</words>', 'dacapo="yes"')]);
    expect(marks(stated, 1)[0]).toMatchObject({ kind: 'dacapo', destination: { status: 'start-of-score' } });
    const wordsOnly = viewOfBodies([four(), four() + direction('<words>D.C. al Fine</words>')]);
    expect(marks(wordsOnly, 1)[0]).toMatchObject({ kind: 'dacapo', destination: { status: 'not-identified' }, al: { kind: 'fine' } });
  });

  it('Fine alone is shown', () => {
    const v = viewOfBodies([four(), four() + fine()]);
    expect(marks(v, 1)).toMatchObject([{ kind: 'fine', text: 'Fine' }]);
  });

  it('never guesses: two segni with one id, a missing id, an unknown id, words without ids', () => {
    const two = viewOfBodies([seg('s') + four(), seg('s') + four(), four() + ds('s')]);
    expect(marks(two, 2)[0]?.destination).toEqual({ status: 'not-identified' });
    const missing = viewOfBodies([seg('s') + four(), four() + direction('<words>D.S.</words>')]);
    expect(marks(missing, 1)[0]?.destination).toEqual({ status: 'not-identified' });
    const unknown = viewOfBodies([seg('s') + four(), four() + ds('other')]);
    expect(marks(unknown, 1)[0]?.destination).toEqual({ status: 'not-identified' });
    const wordsOnly = viewOfBodies([direction('<segno/>') + four(), four() + direction('<words>D.S. al Coda</words>')]);
    expect(marks(wordsOnly, 1)[0]).toMatchObject({ kind: 'dalsegno', id: null, destination: { status: 'not-identified' } });
    const alCodaNoCoda = viewOfBodies([seg('s') + four(), four() + ds('s', 'D.S. al Coda')]);
    expect(marks(alCodaNoCoda, 1)[0]?.destination).toEqual({ status: 'not-identified' });
  });

  it('recognises Dal Segno / Da Capo / To Coda words case-insensitively and ignores other words', () => {
    const v = viewOfBodies([
      four() + direction('<words>dolce</words>') + direction('<words>Allegro</words>') + direction('<words>Fine of the story</words>'),
      four() + direction('<words>dal segno al fine</words>', 'dalsegno="x"') + direction('<words>to coda</words>', 'tocoda="y"'),
    ]);
    expect(marks(v, 0)).toEqual([]);
    expect(v.measures[0]?.marks).toBeUndefined();
    expect(marks(v, 1).map((m) => [m.kind, m.text])).toEqual([['dalsegno', 'dal segno al fine'], ['tocoda', 'to coda']]);
  });

  it('records position inside a measure', () => {
    const v = viewOfBodies([q() + q() + seg('s') + q() + q()]);
    expect(marks(v, 0)[0]?.position).toBe('middle');
  });

  it('identical markings in several parts are shown once', () => {
    const v = viewOfBodies([seg('s') + four(), four() + ds('s')], { parts: 3 });
    expect(marks(v, 0)).toHaveLength(1);
    expect(marks(v, 1)).toHaveLength(1);
    expect(marks(v, 1)[0]?.destination).toEqual({ status: 'resolved', measure: '1' });
  });

  it('the navigation notice appears only with markings and lists the measures', () => {
    const v = viewOfBodies([seg('s') + four(), four() + ds('s')]);
    expect(v.notices.find((n) => n.kind === 'navigation')?.text).toBe(
      'This score has navigation markings (Segno, D.S.: measures 1, 2). Playback follows the jumps they give, at the end of the measure that holds the D.C., D.S., Fine or To Coda.',
    );
    expect(noticeKinds(viewOfBodies([four()]))).not.toContain('navigation');
  });
});

const shifted = (xml: string, by: number) => {
  const moved = transposeScore(scoreFromXml(xml), by);
  if (moved === null) throw new Error('transposition failed');
  return moved;
};

describe('markings never change notes, rests, durations or playback', () => {
  const marked = scoreOf([
    four(fermata('upright')) + barline('<bar-style>light-light</bar-style>'),
    direction('<segno/>', 'segno="s"') + restOf(fermata('inverted')),
    four() + direction('<words>D.S. al Fine</words>', 'dalsegno="s"') + barline('<bar-style>light-heavy</bar-style><repeat direction="backward" times="2"/>'),
  ]);
  const stripped = marked
    .replace(/<barline[\s\S]*?<\/barline>/g, '')
    .replace(/<direction[\s\S]*?<\/direction>/g, '')
    .replace(/<notations>[\s\S]*?<\/notations>/g, '');

  // Fermatas and bar styles (double, final) never change playback. Repeat signs and navigation do
  // since D-062, so this check uses only the markings that stay visual.
  const visual = scoreOf([
    four(fermata('upright')) + barline('<bar-style>light-light</bar-style>'),
    direction('<words>Slowly</words>') + restOf(fermata('inverted')),
    four() + barline('<bar-style>light-heavy</bar-style>'),
  ]);
  const visualStripped = visual
    .replace(/<barline[\s\S]*?<\/barline>/g, '')
    .replace(/<direction[\s\S]*?<\/direction>/g, '')
    .replace(/<notations>[\s\S]*?<\/notations>/g, '');

  it('the timeline is identical with and without the visual-only markings', () => {
    expect(buildTimeline(scoreFromXml(visual))).toEqual(buildTimeline(scoreFromXml(visualStripped)));
    expect(buildTimeline(shifted(visual, 3))).toEqual(buildTimeline(shifted(visualStripped, 3)));
  });

  it('the compact text of every row is identical', () => {
    const rows = (xml: string): string[] => {
      const s = scoreFromXml(xml);
      return buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS).measures.map((m) => compactRowText(m.rows[0]?.cells ?? []));
    };
    expect(rows(marked)).toEqual(rows(stripped));
  });

  it('every note, rest and duration of the Score is the same', () => {
    const events = (xml: string): unknown =>
      JSON.parse(JSON.stringify(scoreFromXml(xml).parts.map((p) => p.measures.map((m) => m.beatCells.map((c) => c.events.map(({ ...e }) => ({ ...e, fermata: undefined })))))));
    expect(events(marked)).toEqual(events(stripped));
  });

  it('the raw parse keeps the markings', () => {
    const raw = parseMusicXml(marked);
    expect(raw.parts[0]?.measures[0]?.barlines?.[0]?.style).toBe('light-light');
    expect(raw.parts[0]?.measures[1]?.directions?.[0]?.kind).toBe('segno');
    expect(raw.repeatMeasures).toEqual(['3']);
  });
});
