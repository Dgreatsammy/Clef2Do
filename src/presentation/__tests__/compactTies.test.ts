// @vitest-environment happy-dom
// Compact ties: both notes stay separate tokens with their own durations; a CSS arc (never text) joins them.
// The rule is music/ties.ts, the same one playback uses, so an arc appears exactly where playback holds a note on.
import { afterEach, describe, expect, it } from 'vitest';
import { buildTimeline } from '../../audio/timeline.ts';
import { loadSampleScore } from '../../import/pipeline.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import { tonesOf } from '../../music/ties.ts';
import type { NoteEvent, Score } from '../../music/types.ts';
import { compactBeatTokens, compactRowText } from '../compactNotation.ts';
import type { ScoreView, ViewItem } from '../scoreViewModel.ts';
import { fixtureScore, mountScoreView, viewOf } from './compactFixtures.ts';

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
});

const items = (view: ScoreView, p = 0): ViewItem[] => view.measures.flatMap((m) => m.rows[p]?.cells.flatMap((c) => c.items) ?? []);
const text = (view: ScoreView, p = 0): string[] => view.measures.map((m) => compactRowText(m.rows[p]?.cells ?? []));
const flags = (view: ScoreView, p = 0): string[] => items(view, p).filter((i) => i.kind === 'note').map((i) => `${i.tied ? '<' : ''}${i.compact}${i.tieNext ? '>' : ''}`);

function mount(score: Score, notation: 'compact' | 'standard' = 'compact'): HTMLElement {
  const mounted = mountScoreView(viewOf(score), notation);
  unmount = mounted.unmount;
  return mounted.container;
}
const tokens = (container: HTMLElement): Element[] => [...container.querySelectorAll('li.beat .note')];

describe('tie model', () => {
  it('two tied notes: separate tokens, own durations, tieNext on the first and tied on the second', () => {
    const view = viewOf(fixtureScore([[['C4:2^s', 'C4:2^e', 'D4:4']]]));
    expect(text(view)).toEqual(['d:d:r:-']);
    expect(flags(view)).toEqual(['d>', '<d', 'r']);
    expect(tokens(mountView(view)).length).toBe(3);
  });

  it('three tied notes: the middle one has both marks', () => {
    const view = viewOf(fixtureScore([[['C4:2^s', 'C4:2^b', 'C4:2^e', 'D4:2']]]));
    expect(flags(view)).toEqual(['d>', '<d>', '<d', 'r']);
  });

  it('a tie across a measure boundary marks both notes', () => {
    const view = viewOf(fixtureScore([[['D4:6', 'C4:2^s'], ['C4:4^e', 'E4:4']]]));
    expect(text(view)).toEqual(['r:-:d:', 'd:-m:-']);
    expect(flags(view)).toEqual(['r', 'd>', '<d', 'm']);
  });

  it('tied notes of different durations stay two tokens (d:- tied to d:)', () => {
    const view = viewOf(fixtureScore([[['C4:4^s', 'C4:2^e', 'D4:2']]]));
    expect(text(view)).toEqual(['d:-d:r:']);
    expect(flags(view)).toEqual(['d>', '<d', 'r']);
    expect(compactBeatTokens(view.measures[0]?.rows[0]?.cells[0] ?? { beatIndex: 0, kind: 'empty', items: [], separator: '' })[0]?.crotchets).toEqual({ num: 2, den: 1 });
  });

  it('a tie that playback would not hold shows no arc: different pitch, after a rest, no tie start, after unresolved', () => {
    expect(flags(viewOf(fixtureScore([[['C4:2^s', 'D4:2^e', 'E4:4']]])))).toEqual(['d', 'r', 'm']);
    expect(flags(viewOf(fixtureScore([[['C4:2^s', '_:2', 'C4:2^e', 'E4:2']]])))).toEqual(['d', 'd', 'm']);
    expect(flags(viewOf(fixtureScore([[['C4:2', 'C4:2^e', 'E4:4']]])))).toEqual(['d', 'd', 'm']);
    expect(flags(viewOf(fixtureScore([[['C4:2^s', 'C5:2^e', 'E4:4']]])))).toEqual(['d', "d'", 'm']); // C5 is d' (D-058)
  });

  it('chords tie per tone: the arc is set when any tone is continued', () => {
    // E continues; C is sounded again.
    const view = viewOf(fixtureScore([[['C4:2+E4:2^s', 'C4:2+E4:2^e', 'G4:4']]]));
    expect(flags(view)).toEqual(['d/m>', '<d/m', 's']);
    // A different chord: no tone continues.
    const none = viewOf(fixtureScore([[['C4:2+E4:2^s', 'D4:2+G4:2^e', 'G4:4']]]));
    expect(flags(none)).toEqual(['d/m', 'r/s', 's']);
  });

  it('the arc is never part of the compact text', () => {
    const view = viewOf(fixtureScore([[['C4:2^s', 'C4:2^e', 'D4:4']]]));
    for (const row of view.measures.flatMap((m) => m.rows)) {
      const row_ = compactRowText(row.cells);
      expect(row_).toMatch(/^[drmfslt:.\-_?()/\d]*$/);
    }
  });

  it('the score data is unchanged', () => {
    const score = fixtureScore([[['C4:2^s', 'C4:2^b', 'C4:2^e', 'D4:2'], ['C4:4^s', 'C4:4^e']]]);
    const before = structuredClone(score);
    viewOf(score);
    expect(score).toEqual(before);
  });
});

function mountView(view: ScoreView): HTMLElement {
  const mounted = mountScoreView(view, 'compact');
  unmount = mounted.unmount;
  return mounted.container;
}

describe('tie DOM', () => {
  it('arc elements sit on both tokens, hold no text and are hidden from screen readers; token text has no arc glyph', () => {
    const container = mount(fixtureScore([[['C4:2^s', 'C4:2^e', 'D4:4']]]));
    const [first, second, third] = tokens(container);
    const start = first?.querySelector('.note__tie.note__tie--start');
    const stop = second?.querySelector('.note__tie.note__tie--stop');
    expect(start).not.toBeNull();
    expect(stop).not.toBeNull();
    expect(first?.querySelector('.note__tie--stop')).toBeNull();
    expect(second?.querySelector('.note__tie--start')).toBeNull();
    expect(third?.querySelector('.note__tie')).toBeNull();
    for (const arc of [start, stop]) {
      expect(arc?.getAttribute('aria-hidden')).toBe('true');
      expect(arc?.textContent).toBe('');
      expect(arc?.tagName).toBe('SPAN');
    }
    expect([...container.querySelectorAll('.note__text')].map((n) => n.textContent)).toEqual(['d:', 'd:', 'r:-']);
    // Still two separate tokens, each with its own duration symbols.
    expect([...container.querySelectorAll('.note__dur')].map((n) => n.textContent)).toEqual([':', ':', ':-']);
    expect(first?.querySelector('.sr-only')?.textContent).toBe('Do, tied to the next note, 1 crotchet');
    expect(second?.querySelector('.sr-only')?.textContent).toBe('Do, tied from the previous note, 1 crotchet');
    expect(third?.querySelector('.sr-only')?.textContent).toBe('Re, 2 crotchets');
    // The small "tied" text label is replaced by the arc in the compact style.
    expect(container.querySelector('.note__tied')).toBeNull();
  });

  it('three tied notes: the middle token has both arcs', () => {
    const container = mount(fixtureScore([[['C4:2^s', 'C4:2^b', 'C4:2^e', 'D4:2']]]));
    const middle = tokens(container)[1];
    expect(middle?.querySelectorAll('.note__tie').length).toBe(2);
    expect(middle?.querySelector('.note__tie--stop')).not.toBeNull();
    expect(middle?.querySelector('.note__tie--start')).not.toBeNull();
    expect(middle?.querySelector('.sr-only')?.textContent).toBe('Do, tied from the previous note, tied to the next note, 1 crotchet');
  });

  it('across a barline the two arcs are in different measure blocks', () => {
    const container = mount(fixtureScore([[['D4:6', 'C4:2^s'], ['C4:4^e', 'E4:4']]]));
    const blocks = [...container.querySelectorAll('ol.measures > li.measure')];
    expect(blocks.length).toBe(2);
    expect(blocks[0]?.querySelectorAll('.note__tie--start').length).toBe(1);
    expect(blocks[0]?.querySelectorAll('.note__tie--stop').length).toBe(0);
    expect(blocks[1]?.querySelectorAll('.note__tie--stop').length).toBe(1);
    expect(blocks[1]?.querySelectorAll('.note__tie--start').length).toBe(0);
  });

  it('a tie playback would not hold has no arc', () => {
    const container = mount(fixtureScore([[['C4:2^s', 'D4:2^e', 'E4:4']]]));
    expect(container.querySelector('.note__tie')).toBeNull();
    expect(container.querySelector('.sr-only')?.textContent).not.toContain('tied');
  });

  it('chord tie: arcs on both chord tokens', () => {
    const container = mount(fixtureScore([[['C4:2+E4:2^s', 'C4:2+E4:2^e', 'G4:4']]]));
    const [a, b] = tokens(container);
    expect(a?.querySelector('.note__tie--start')).not.toBeNull();
    expect(b?.querySelector('.note__tie--stop')).not.toBeNull();
    expect(a?.querySelector('.note__text')?.textContent).toBe('d/m:');
  });

  it('standard style: no arcs, only the existing label, and switching back gives identical markup', () => {
    const score = fixtureScore([[['C4:2^s', 'C4:2^b', 'C4:2^e', 'D4:2'], ['E4:4^s', 'E4:4^e']]]);
    const view = viewOf(score);
    const mounted = mountScoreView(view, 'standard');
    unmount = mounted.unmount;
    // useId differs between mounts; everything else must be identical.
    const normal = (html: string): string => html.replace(/_r_\w+_/g, 'ID');
    const standardHtml = normal(mounted.container.innerHTML);
    expect(standardHtml).not.toMatch(/note__tie(?!d)/);
    expect(standardHtml).not.toContain('tied to the next note');
    expect(mounted.container.querySelectorAll('.note__tied').length).toBe(3);
    mounted.unmount();
    const compact = mountScoreView(view, 'compact');
    expect(normal(compact.container.innerHTML)).not.toBe(standardHtml);
    compact.unmount();
    const again = mountScoreView(view, 'standard');
    unmount = again.unmount;
    expect(normal(again.container.innerHTML)).toBe(standardHtml);
  });
});

describe('arcs agree with the playback timeline', () => {
  function agrees(score: Score, label: string): void {
    const view = viewOf(score);
    const mounted = mountScoreView(view, 'compact');
    try {
      const timeline = buildTimeline(score);
      let held = 0;
      score.parts.forEach((part, p) => {
        const notes = part.measures.flatMap((m) => m.beatCells.flatMap((c) => c.events)).filter((e): e is NoteEvent => e.kind === 'note');
        // Playback sounds one note per tone, so count tones (a chord tied on one tone holds one tone on).
        held += notes.reduce((n, e) => n + tonesOf(e).length, 0) - (timeline.parts[p]?.notes.length ?? 0);
      });
      expect(mounted.container.querySelectorAll('.note__tie--stop').length, `${label}: stop arcs`).toBe(held);
      expect(mounted.container.querySelectorAll('.note__tie--start').length, `${label}: start arcs`).toBe(held);
    } finally {
      mounted.unmount();
    }
  }

  it('a hand-built fixture with chains, barlines, chords, rests and wrong-pitch ties', () => {
    agrees(
      fixtureScore([
        [['C4:2^s', 'C4:2^b', 'C4:2^e', 'D4:2'], ['E4:4^s', 'E4:2^e', 'G4:2^s'], ['C4:2^s', '_:2', 'C4:2^e', 'D4:2^s'], ['D5:2^e', 'C4:2+E4:2^s', 'C4:2+E4:2^e', 'F4:2']],
        [['G3:8^s'], ['G3:8^e'], ['C4:4', 'D4:4'], ['E4:8']],
      ]),
      'fixture',
    );
  });

  for (const entry of SAMPLE_CATALOGUE) {
    it(`bundled sample ${entry.name}`, async () => {
      const loaded = await loadSampleScore(entry.name);
      if (!loaded.ok) throw new Error(loaded.error.message);
      agrees(loaded.value, entry.name);
    });
  }
});
