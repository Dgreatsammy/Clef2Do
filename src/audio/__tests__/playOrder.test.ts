// @vitest-environment happy-dom
// Play order (D-062): repeats, endings, D.C., D.S., Fine, To Coda and Coda, from synthetic MusicXML
// that states each rule on its own, plus the W3C 45* files and real scores when the corpora are present.
import { describe, expect, it } from 'vitest';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { barline, direction, four, scoreFromXml, scoreOf } from '../../presentation/__tests__/markingsFixtures.ts';
import { buildPlayOrder, MAX_PLAY_ORDER, MAX_REPEAT_TIMES, parseEndingNumbers, playOrderOf } from '../playOrder.ts';
import type { PlayOrder } from '../playOrder.ts';

const plain = (): string => four();
const fwd = (): string => barline('<bar-style>heavy-light</bar-style><repeat direction="forward"/>', 'left') + four();
const back = (times?: number): string =>
  four() + barline(`<bar-style>light-heavy</bar-style><repeat direction="backward"${times === undefined ? '' : ` times="${times}"`}/>`);
/** A measure inside an alternate ending; `closing` is the right barline's extra content. */
const volta = (numbers: string, closing: 'stop' | 'discontinue' | 'backward' | 'none' = 'stop', times?: number): string => {
  const start = barline(`<ending number="${numbers}" type="start"/>`, 'left');
  const end =
    closing === 'none'
      ? ''
      : closing === 'backward'
        ? barline(`<ending number="${numbers}" type="stop"/><repeat direction="backward"${times === undefined ? '' : ` times="${times}"`}/>`)
        : barline(`<ending number="${numbers}" type="${closing}"/>`);
  return start + four() + end;
};
const words = (text: string, sound = ''): string => direction(`<words>${text}</words>`, sound);
const segno = (id = 's'): string => direction('<segno/>', `segno="${id}"`) + four();
const coda = (id = 'c'): string => direction('<coda/>', `coda="${id}"`) + four();
const dc = (text = 'D.C.'): string => four() + words(text, 'dacapo="yes"');
const ds = (text = 'D.S.', id = 's'): string => four() + words(text, `dalsegno="${id}"`);
const fine = (): string => four() + words('Fine', 'fine="yes"');
const toCoda = (id = 'c'): string => four() + words('To Coda', `tocoda="${id}"`);

const run = (bodies: string[]): PlayOrder => playOrderOf(scoreFromXml(scoreOf(bodies)));
const orderOf = (bodies: string[]): number[] => run(bodies).order;

describe('no markings', () => {
  it('plays the written order and reports no navigation', () => {
    const r = run([plain(), plain(), plain()]);
    expect(r.order).toEqual([0, 1, 2]);
    expect(r.navigated).toBe(false);
    expect(r.issues).toEqual([]);
  });

  it('an empty score has an empty order', () => {
    expect(buildPlayOrder([])).toEqual({ order: [], issues: [], navigated: false });
  });
});

describe('double and final barlines are visual only', () => {
  const bar = (style: string): string => barline(`<bar-style>${style}</bar-style>`);
  it('never repeat or jump', () => {
    const r = run([four() + bar('light-light'), four() + bar('heavy-heavy'), four() + bar('light-heavy')]);
    expect(r.order).toEqual([0, 1, 2]);
    expect(r.navigated).toBe(false);
  });
  it('a final barline with a double barline before a repeat sign still repeats only for the <repeat>', () => {
    // light-heavy without <repeat> is a final bar; with <repeat direction="backward"> it is a repeat.
    expect(orderOf([plain(), four() + bar('light-heavy'), plain()])).toEqual([0, 1, 2]);
    expect(orderOf([plain(), back(), plain()])).toEqual([0, 1, 0, 1, 2]);
  });
});

describe('repeat barlines', () => {
  it('forward and backward: the section plays twice', () => {
    expect(orderOf([plain(), fwd(), back(), plain()])).toEqual([0, 1, 2, 1, 2, 3]);
  });
  it('a backward repeat with no forward repeat returns to the start', () => {
    expect(orderOf([plain(), back(), plain()])).toEqual([0, 1, 0, 1, 2]);
  });
  it('a second backward repeat returns to the measure after the first one', () => {
    expect(orderOf([back(), plain(), back(), plain()])).toEqual([0, 0, 1, 2, 1, 2, 3]);
  });
  it('times is the number of plays', () => {
    expect(orderOf([fwd(), back(3), plain()])).toEqual([0, 1, 0, 1, 0, 1, 2]);
    expect(orderOf([fwd(), back(1), plain()])).toEqual([0, 1, 2]);
    expect(orderOf([fwd(), back(4), plain()]).length).toBe(9);
  });
  it('an unreadable times means two plays', () => {
    const bad = four() + barline('<repeat direction="backward" times="x"/>');
    expect(orderOf([fwd(), bad, plain()])).toEqual([0, 1, 0, 1, 2]);
  });
  it('nested repeats repeat the inner section on every pass of the outer one', () => {
    expect(orderOf([fwd(), fwd(), back(), back(), plain()])).toEqual([0, 1, 2, 1, 2, 3, 0, 1, 2, 1, 2, 3, 4]);
  });
  it('a repeat that starts at the first measure and a final measure repeat sign work together', () => {
    expect(orderOf([fwd(), back()])).toEqual([0, 1, 0, 1]);
  });
});

describe('alternate endings', () => {
  it('first and second endings: the second pass skips the first ending', () => {
    expect(orderOf([fwd(), plain(), volta('1', 'backward'), volta('2'), plain()])).toEqual([0, 1, 2, 0, 1, 3, 4]);
  });
  it('an ending can span several measures', () => {
    const r = orderOf([fwd(), plain(), barline('<ending number="1" type="start"/>', 'left') + four(), four() + barline('<ending number="1" type="stop"/><repeat direction="backward"/>'), volta('2'), plain()]);
    expect(r).toEqual([0, 1, 2, 3, 0, 1, 4, 5]);
  });
  it('an ending named "1, 2" plays on both passes and a later ending on the third', () => {
    const r = orderOf([fwd(), plain(), volta('1, 2', 'backward', 3), volta('3'), plain()]);
    expect(r).toEqual([0, 1, 2, 0, 1, 2, 0, 1, 3, 4]);
  });
  it('a range "1-2" and a trailing dot are read', () => {
    expect([...(parseEndingNumbers('1-3') ?? [])]).toEqual([1, 2, 3]);
    expect([...(parseEndingNumbers('1.') ?? [])]).toEqual([1]);
    expect([...(parseEndingNumbers('1, 3') ?? [])]).toEqual([1, 3]);
    for (const bad of ['', 'a', '0', '3-1', '1,,']) expect(parseEndingNumbers(bad)).toBeNull();
  });
  it('endings with discontinue (no closing line) end the ending', () => {
    expect(orderOf([fwd(), volta('1', 'backward'), volta('2', 'discontinue'), plain()])).toEqual([0, 1, 0, 2, 3]);
  });
  it('two groups of endings in a row are read separately', () => {
    const r = orderOf([fwd(), volta('1', 'backward'), volta('2'), fwd(), volta('1', 'backward'), volta('2'), plain()]);
    expect(r).toEqual([0, 1, 0, 2, 3, 4, 3, 5, 6]);
  });
  it('an ending number that cannot be read is reported and its measures play every pass', () => {
    const r = run([fwd(), barline('<ending number="x" type="start"/>', 'left') + four() + barline('<repeat direction="backward"/>'), plain()]);
    expect(r.order).toEqual([0, 1, 0, 1, 2]);
    expect(r.issues).toEqual([{ kind: 'endingNumber', measureIndex: 1 }]);
  });
});

describe('Da Capo, Dal Segno, Fine, To Coda and Coda', () => {
  it('D.C. returns to the start and plays to the end', () => {
    expect(orderOf([plain(), plain(), dc()])).toEqual([0, 1, 2, 0, 1, 2]);
  });
  it('D.C. al Fine stops at Fine', () => {
    expect(orderOf([plain(), fine(), dc('D.C. al Fine')])).toEqual([0, 1, 2, 0, 1]);
  });
  it('Fine is ignored on the first pass', () => {
    expect(orderOf([plain(), fine(), plain()])).toEqual([0, 1, 2]);
  });
  it('D.S. returns to the segno', () => {
    expect(orderOf([plain(), segno(), plain(), ds()])).toEqual([0, 1, 2, 3, 1, 2, 3]);
  });
  it('D.S. al Fine stops at Fine', () => {
    expect(orderOf([plain(), segno(), fine(), ds('D.S. al Fine')])).toEqual([0, 1, 2, 3, 1, 2]);
  });
  it('D.S. al Coda jumps at To Coda to the Coda', () => {
    expect(orderOf([plain(), segno(), toCoda(), ds('D.S. al Coda'), coda(), plain()])).toEqual([0, 1, 2, 3, 1, 2, 4, 5]);
  });
  it('D.C. al Coda jumps at To Coda to the Coda', () => {
    expect(orderOf([plain(), toCoda(), dc('D.C. al Coda'), coda(), plain()])).toEqual([0, 1, 2, 0, 1, 3, 4]);
  });
  it('To Coda is not taken on the first pass', () => {
    expect(orderOf([plain(), toCoda(), plain(), coda()])).toEqual([0, 1, 2, 3]);
  });
  it('a D.S. al Fine does not take To Coda, and a D.S. al Coda does not stop at Fine', () => {
    expect(orderOf([segno(), toCoda(), fine(), ds('D.S. al Fine'), coda()])).toEqual([0, 1, 2, 3, 0, 1, 2]);
    expect(orderOf([segno(), toCoda(), fine(), ds('D.S. al Coda'), coda()])).toEqual([0, 1, 2, 3, 0, 1, 4]);
  });
  it('the sound attributes alone (no words, no al) are enough', () => {
    const sound = (attr: string): string => four() + direction('<words>x</words>', attr);
    expect(orderOf([plain(), sound('dacapo="yes"')])).toEqual([0, 1, 0, 1]);
    expect(orderOf([segno(), sound('dalsegno="s"')])).toEqual([0, 1, 0, 1]);
  });
  it('repeats are not taken again after D.C., and the ending that leads on is played', () => {
    expect(orderOf([fwd(), back(), dc()])).toEqual([0, 1, 0, 1, 2, 0, 1, 2]);
    expect(orderOf([fwd(), volta('1', 'backward'), volta('2'), dc()])).toEqual([0, 1, 0, 2, 3, 0, 2, 3]);
  });
  it('a segno chosen by id when there are several', () => {
    expect(orderOf([segno('a'), plain(), segno('b'), ds('D.S.', 'a')])).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    expect(orderOf([segno('a'), plain(), segno('b'), ds('D.S.', 'b')])).toEqual([0, 1, 2, 3, 2, 3]);
  });
  it('a coda chosen by id, and only one after the To Coda', () => {
    expect(orderOf([plain(), toCoda('b'), dc('D.C. al Coda'), coda('a'), coda('b'), plain()])).toEqual([0, 1, 2, 0, 1, 4, 5]);
  });
  it('two jumps in one score (D.C. al Coda, then D.S. al Fine) are each taken once', () => {
    const r = orderOf([segno(), toCoda(), fine(), dc('D.C. al Coda'), coda(), ds('D.S. al Fine')]);
    expect(r).toEqual([0, 1, 2, 3, 0, 1, 4, 5, 0, 1, 2]);
  });
});

describe('malformed navigation never loops and never invents a jump', () => {
  it('a D.S. with no segno is ignored and reported', () => {
    const r = run([plain(), ds()]);
    expect(r.order).toEqual([0, 1]);
    expect(r.issues).toEqual([{ kind: 'noSegno', measureIndex: 1 }]);
  });
  it('a D.S. whose id matches no segno is ignored, even when another segno exists', () => {
    const r = run([segno('a'), ds('D.S.', 'zzz')]);
    expect(r.order).toEqual([0, 1]);
    expect(r.issues.map((i) => i.kind)).toEqual(['noSegno']);
  });
  it('a D.S. with no id and two segnos is ambiguous and ignored', () => {
    const r = run([segno('a'), segno('b'), four() + words('D.S.', 'dalsegno=" "')]);
    expect(r.order).toEqual([0, 1, 2]);
  });
  it('a To Coda with no coda after it is ignored and reported', () => {
    const r = run([coda(), toCoda(), dc('D.C. al Coda'), plain()]);
    expect(r.order).toEqual([0, 1, 2, 0, 1, 2, 3]);
    expect(r.issues.map((i) => i.kind)).toContain('noCoda');
  });
  it('a D.C. in the first measure repeats once, not for ever', () => {
    expect(orderOf([dc(), plain()])).toEqual([0, 0, 1]);
  });
  it('D.S. to a segno after it, in the same measure, ends', () => {
    expect(orderOf([plain(), four() + direction('<segno/>', 'segno="s"') + words('D.S.', 'dalsegno="s"')])).toEqual([0, 1, 1]);
  });
  it('a huge repeat count is capped and reported', () => {
    const r = run([fwd(), back(1000000), plain()]);
    expect(r.order.length).toBe(MAX_REPEAT_TIMES * 2 + 1);
    expect(r.issues.map((i) => i.kind)).toContain('timesCapped');
  });
  it('nested huge repeats stop at the order limit and are reported', () => {
    const r = run([fwd(), fwd(), fwd(), back(99), back(99), back(99), plain()]);
    expect(r.order.length).toBe(MAX_PLAY_ORDER);
    expect(r.issues.map((i) => i.kind)).toContain('tooLong');
  });
  it('an unclosed ending runs to the end of the score without looping', () => {
    const r = run([fwd(), barline('<ending number="1" type="start"/>', 'left') + four(), plain()]);
    expect(r.order).toEqual([0, 1, 2]);
  });
  it('an ending the pass never reaches plays nothing and does not loop', () => {
    const r = run([fwd(), plain(), volta('1', 'backward'), volta('3'), plain()]);
    expect(r.order).toEqual([0, 1, 2, 0, 1, 4]);
  });
  it('a repeat sign on a barline that is not left-forward or right-backward is not followed', () => {
    const odd = four() + barline('<repeat direction="forward"/>');
    expect(orderOf([plain(), odd, plain()])).toEqual([0, 1, 2]);
  });
});

describe('the notices say what playback does', () => {
  const notices = (bodies: string[]): Array<{ kind: string; text: string }> => {
    const score = scoreFromXml(scoreOf(bodies));
    return buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS).notices.filter((n) => n.kind === 'repeats' || n.kind === 'navigation');
  };
  it('say playback follows repeats and navigation', () => {
    const out = notices([fwd(), back(), plain(), segno(), ds()]);
    expect(out.map((n) => n.kind)).toEqual(['repeats', 'navigation']);
    expect(out[0]?.text).toContain('Playback follows them');
    expect(out[1]?.text).toContain('Playback follows the jumps they give');
    for (const n of out) expect(n.text).not.toContain('not followed');
  });
  it('name a jump that cannot be followed, with its measure number', () => {
    const out = notices([plain(), plain(), ds()]);
    expect(out.find((n) => n.kind === 'navigation')?.text).toContain('The D.S. in measure 3 has no matching segno, so it is not followed.');
  });
  it('name an unreadable ending, a capped count and the limit', () => {
    const text = (bodies: string[]): string => notices(bodies).find((n) => n.kind === 'repeats')?.text ?? '';
    expect(text([fwd(), barline('<ending number="x" type="start"/>', 'left') + four() + barline('<repeat direction="backward"/>')])).toContain('The alternate ending in measure 2 has a number that cannot be read');
    expect(text([fwd(), back(500)])).toContain('The repeat in measure 2 asks for more than 99 plays and is played 99 times.');
    expect(text([fwd(), fwd(), fwd(), back(99), back(99), back(99)])).toContain('reached its limit of 20000 measures');
  });
  it('no notice without repeats or navigation', () => {
    expect(notices([plain(), plain()])).toEqual([]);
  });
});
