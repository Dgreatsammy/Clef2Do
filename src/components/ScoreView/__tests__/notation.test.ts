// @vitest-environment happy-dom
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadSampleScore } from '../../../import/pipeline.ts';
import { parseMusicXml } from '../../../import/parseMusicXml.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../../music/buildScore.ts';
import { solfaForScore } from '../../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../../presentation/conventions.ts';
import { buildScoreView } from '../../../presentation/scoreViewModel.ts';
import type { ScoreView as ScoreViewModel } from '../../../presentation/scoreViewModel.ts';
import { compactRowText } from '../../../presentation/compactNotation.ts';
import type { NotationStyle } from '../../../presentation/compactNotation.ts';
import { NOTATION_STORAGE_KEY, useNotationStyle } from '../../../state/notationPreference.ts';
import NotationControl from '../NotationControl.tsx';
import ScoreView from '../ScoreView.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function sampleView(name = 'alleluia'): Promise<ScoreViewModel> {
  const result = await loadSampleScore(name);
  if (!result.ok) throw new Error(result.error.message);
  return buildScoreView(result.value, solfaForScore(result.value), DEFAULT_CONVENTIONS);
}

/** One part, 4/4, divisions 2 (crotchet = 2 ticks); each event is [step or '_', ticks]. */
function viewOfEvents(measures: [string, number][][]): ScoreViewModel {
  const attrs = '<attributes><divisions>2</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
  const body = measures
    .map((events, i) =>
      measureXml(
        String(i + 1),
        (i === 0 ? attrs : '') +
          events
            .map(([step, ticks]) =>
              step === '_'
                ? `<note><rest/><duration>${ticks}</duration><type>quarter</type></note>`
                : `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${ticks}</duration><type>quarter</type></note>`,
            )
            .join(''),
      ),
    )
    .join('');
  const score = buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', body) })));
  return buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
}

function render(element: ReactElement): void {
  act(() => root.render(element));
}

const cells = (): Element[] => [...container.querySelectorAll('li.beat')];
const active = (): Element[] => [...container.querySelectorAll('[aria-current="true"]')];

/** Wired as App wires them: the hook feeds both the control and the score. */
function Wired({ view, position }: { view: ScoreViewModel; position: { measureIndex: number; beatIndex: number } | null }): ReactElement {
  const [notation, setNotation] = useNotationStyle();
  return createElement('div', null, createElement(NotationControl, { value: notation, onChange: setNotation }), createElement(ScoreView, { view, position, notation }));
}

describe('switching styles', () => {
  it('standard has no compact marks; compact shows letters with their durations from the same view', async () => {
    const view = await sampleView();
    const snapshot = JSON.stringify(view);
    render(createElement(ScoreView, { view, notation: 'standard' }));
    const standardHtml = container.innerHTML;
    expect(container.querySelector('.note__dur')).toBeNull();
    expect(container.querySelector('.compact-notice')).toBeNull();
    expect(container.querySelector('section')?.getAttribute('data-notation')).toBe('standard');
    expect(container.querySelector('.note__text')?.textContent).toMatch(/^(Do|Re|Mi|Fa|Sol|La|Ti)/);

    render(createElement(ScoreView, { view, notation: 'compact' }));
    const section = container.querySelector('section');
    expect(section?.getAttribute('data-notation')).toBe('compact');
    expect(section?.classList.contains('score--compact')).toBe(true);
    expect(container.querySelectorAll('.note__dur').length).toBeGreaterThan(0);
    expect(container.querySelector('.note__text')?.textContent).toMatch(/^[drmfslt]/);
    expect(container.innerHTML).not.toBe(standardHtml);

    render(createElement(ScoreView, { view, notation: 'standard' }));
    expect(container.innerHTML).toBe(standardHtml);
    expect(JSON.stringify(view)).toBe(snapshot);
  });

  it('compact draws no separators, leading dots or held dashes; each row shows exactly the pure text', async () => {
    const view = await sampleView();
    render(createElement(ScoreView, { view, notation: 'compact' }));
    expect(container.querySelectorAll('.beat__sep, .note__dot, .beat__held').length).toBe(0);
    const measures = [...container.querySelectorAll('ol.measures > li.measure')];
    expect(measures.length).toBe(view.measures.length);
    measures.forEach((block, m) => {
      const rows = [...block.querySelectorAll('ul.row__cells')];
      rows.forEach((ul, r) => {
        const seen = [...ul.querySelectorAll('.note__text')].map((n) => n.textContent ?? '').join('');
        expect(seen).toBe(compactRowText(view.measures[m]?.rows[r]?.cells ?? []));
      });
    });
  });

  it('keeps lyrics under their note and the same lyric text in both styles', async () => {
    const view = await sampleView();
    const lyrics = (): string[] => [...container.querySelectorAll('.note__lyric')].map((n) => n.textContent ?? '');
    render(createElement(ScoreView, { view, notation: 'standard' }));
    const standard = lyrics();
    expect(standard.some((l) => l !== '')).toBe(true);
    render(createElement(ScoreView, { view, notation: 'compact' }));
    expect(lyrics()).toEqual(standard);
    for (const lyric of container.querySelectorAll('.note__lyric')) {
      expect(lyric.parentElement?.classList.contains('note')).toBe(true);
      expect(lyric.parentElement?.querySelector('.note__text')).not.toBeNull();
    }
  });

  it('the control switches the style, persists it, and leaves the score alone', async () => {
    const view = await sampleView();
    const before = JSON.stringify(view);
    render(createElement(Wired, { view, position: null }));
    const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(container.querySelector('legend')?.textContent).toBe('Sol-fa style');
    expect(container.querySelector('fieldset')?.classList.contains('no-print')).toBe(true);
    expect([...container.querySelectorAll('label')].map((l) => l.textContent)).toEqual(['Standard notation', 'Compact notation']);
    // Compact is the default (no stored choice yet).
    expect(radios.map((r) => r.checked)).toEqual([false, true]);
    expect(container.querySelector('section')?.getAttribute('data-notation')).toBe('compact');
    expect(localStorage.getItem(NOTATION_STORAGE_KEY)).toBeNull();

    act(() => radios[0]?.click());
    expect(container.querySelector('section')?.getAttribute('data-notation')).toBe('standard');
    expect(localStorage.getItem(NOTATION_STORAGE_KEY)).toBe('standard');
    expect(localStorage.length).toBe(1);

    // A fresh mount (a new visit) starts in the stored style.
    act(() => root.unmount());
    root = createRoot(container);
    render(createElement(Wired, { view, position: null }));
    expect(container.querySelector('section')?.getAttribute('data-notation')).toBe('standard');
    expect([...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((r) => r.checked)).toEqual([true, false]);

    act(() => container.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]?.click());
    expect(container.querySelector('section')?.getAttribute('data-notation')).toBe('compact');
    expect(localStorage.getItem(NOTATION_STORAGE_KEY)).toBe('compact');
    expect(JSON.stringify(view)).toBe(before);
  });

  it('survives blocked storage: the choice still works for this visit', async () => {
    const view = await sampleView();
    const original = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem');
    Storage.prototype.setItem = () => {
      throw new Error('quota');
    };
    try {
      render(createElement(Wired, { view, position: null }));
      act(() => container.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]?.click());
      expect(container.querySelector('section')?.getAttribute('data-notation')).toBe('compact');
    } finally {
      if (original !== undefined) Object.defineProperty(Storage.prototype, 'setItem', original);
    }
  });
});

describe('playback highlighting in both styles', () => {
  for (const notation of ['standard', 'compact'] as NotationStyle[]) {
    it(`${notation}: one cell per part row at the position, and it moves`, async () => {
      const view = await sampleView();
      const rows = view.measures[1]?.rows.length ?? 0;
      render(createElement(ScoreView, { view, notation, position: { measureIndex: 1, beatIndex: 2 } }));
      const first = active();
      expect(first.length).toBe(rows);
      for (const el of first) {
        expect(el.tagName).toBe('LI');
        expect(el.classList.contains('beat--active')).toBe(true);
        expect(el.classList.contains('beat')).toBe(true);
      }
      const measures = [...container.querySelectorAll('ol.measures > li.measure')];
      for (const row of measures[1]?.querySelectorAll('ul.row__cells') ?? []) {
        expect(row.children[2]?.getAttribute('aria-current')).toBe('true');
      }
      expect(container.querySelectorAll('.beat--active').length).toBe(rows);

      render(createElement(ScoreView, { view, notation, position: { measureIndex: 0, beatIndex: 0 } }));
      expect(active().length).toBe(view.measures[0]?.rows.length);
      for (const row of container.querySelectorAll('ul.row__cells')) {
        expect(row.children[0]?.getAttribute('aria-current') === 'true').toBe(row.closest('li.measure') === container.querySelector('li.measure'));
      }
      render(createElement(ScoreView, { view, notation, position: null }));
      expect(active().length).toBe(0);
    });
  }

  it('switching style while a beat is playing keeps the same beat active', async () => {
    const view = await sampleView();
    const position = { measureIndex: 1, beatIndex: 1 };
    const where = (): number[] => cells().flatMap((c, i) => (c.getAttribute('aria-current') === 'true' ? [i] : []));
    render(createElement(ScoreView, { view, position, notation: 'standard' }));
    const standard = where();
    expect(standard.length).toBeGreaterThan(0);
    render(createElement(ScoreView, { view, position, notation: 'compact' }));
    expect(where()).toEqual(standard);
    render(createElement(ScoreView, { view, position, notation: 'standard' }));
    expect(where()).toEqual(standard);
  });
});

describe('compact tokens in the DOM', () => {
  it('a held cell draws nothing visible but keeps its place, its label and the highlight', () => {
    const view = viewOfEvents([[['G', 8]]]);
    render(createElement(ScoreView, { view, notation: 'compact', position: { measureIndex: 0, beatIndex: 2 } }));
    const lis = cells();
    expect(lis.length).toBe(4);
    expect(lis[0]?.querySelector('.note__text')?.textContent).toBe('s,:-:-'); // a lone G4: median 67, nearest Do is C5
    for (const held of lis.slice(1)) {
      expect(held.classList.contains('beat--held')).toBe(true);
      expect(held.querySelector('.note, .note__text, .note__dur, [aria-hidden]')).toBeNull();
      expect(held.textContent).toBe('held');
      expect(held.querySelector(':scope > .sr-only')?.textContent).toBe('held');
    }
    expect(active()).toEqual([lis[2]]);
  });

  it('shows rests as visible tokens with spoken text, and a note letter with its duration', () => {
    const view = viewOfEvents([[['_', 2], ['G', 1], ['A', 1], ['B', 4]]]);
    render(createElement(ScoreView, { view, notation: 'compact' }));
    const text = [...container.querySelectorAll('.note__text')].map((n) => n.textContent);
    expect(text).toEqual(['_:', 's,.', 'l,.', 't,:-']); // G4 A4 B4: median 69 (A4), nearest Do C5 (3 away; C4 is 9 away)
    const rest = container.querySelector('.note--rest');
    expect(rest?.querySelector('.note__text')?.getAttribute('aria-hidden')).toBe('true');
    expect(rest?.querySelector('.sr-only')?.textContent).toBe('rest, 1 crotchet');
    expect(container.querySelector('.compact-notice')).toBeNull();
  });

  it('3 and 4 crotchets are defined: s,:-: and s,:-:- with no unsupported mark or notice', () => {
    const view = viewOfEvents([[['G', 6], ['A', 2]], [['G', 8]]]);
    render(createElement(ScoreView, { view, notation: 'compact' }));
    const notes = [...container.querySelectorAll('.note')];
    expect(notes.map((n) => n.querySelector('.note__text')?.textContent)).toEqual(['s,:-:', 'l,:', 's,:-:-']); // G4 A4 G4: median 67, Do = C5
    expect(container.querySelector('.note--unsupported')).toBeNull();
    expect(container.querySelector('.compact-notice')).toBeNull();
  });

  it('a duration the rules do not define is shown in brackets, explained, and counted in one notice', () => {
    const view = viewOfEvents([[['G', 5], ['A', 3]]]);
    render(createElement(ScoreView, { view, notation: 'compact' }));
    const note = container.querySelector('.note--unsupported');
    expect(note?.querySelector('.note__text')?.textContent).toBe('s,(5/2)'); // G4 A4: median 68, Do = C5
    expect(note?.getAttribute('title')).toContain('duration of 5/2 crotchets; the compact notation rules define only 1/2, 1, 1 1/2, 2, 3 and 4 crotchets');
    expect(note?.querySelector('.sr-only')?.textContent).toContain('duration of 5/2 crotchets');
    const notices = [...container.querySelectorAll('.compact-notice')];
    expect(notices.map((n) => n.textContent)).toEqual([
      '1 note or rest has a duration the compact notation does not define (shown as (5) = 5 crotchets). Switch to Standard notation to see them as beats.',
    ]);
    // The notice belongs to the compact display only; the shared view and the standard style do not have it.
    expect(view.notices.length).toBe(0);
    render(createElement(ScoreView, { view, notation: 'standard' }));
    expect(container.querySelector('.compact-notice')).toBeNull();
    expect(container.querySelector('.note--unsupported')).toBeNull();
  });
});

describe('the same beat is active in both styles', () => {
  it('one aria-current cell per part row, at the same beat index, and held cells carry it', () => {
    const view = viewOfEvents([[['G', 8]], [['A', 4], ['B', 4]]]);
    const positions = [
      { measureIndex: 0, beatIndex: 0 },
      { measureIndex: 0, beatIndex: 3 },
      { measureIndex: 1, beatIndex: 1 },
    ];
    for (const position of positions) {
      const found: number[][] = [];
      for (const notation of ['standard', 'compact'] as NotationStyle[]) {
        render(createElement(ScoreView, { view, notation, position }));
        const marked = active();
        expect(marked.length).toBe(1);
        const ul = marked[0]?.parentElement;
        found.push([...(ul?.children ?? [])].flatMap((c, i) => (c === marked[0] ? [i] : [])));
        expect(ul?.querySelectorAll('[aria-current="true"]').length).toBe(1);
      }
      expect(found[0]).toEqual([position.beatIndex]);
      expect(found[1]).toEqual(found[0]);
    }
  });

  it('switching style keeps the view object', async () => {
    const view = await sampleView();
    const before = JSON.stringify(view);
    const reference = view.measures[0]?.rows[0]?.cells;
    render(createElement(ScoreView, { view, notation: 'compact' }));
    render(createElement(ScoreView, { view, notation: 'standard' }));
    expect(view.measures[0]?.rows[0]?.cells).toBe(reference);
    expect(JSON.stringify(view)).toBe(before);
  });
});

describe('measure selection from the keyboard (review follow-up)', () => {
  it('Enter and Space on a focused measure select it, and it is a tab stop only when selectable', async () => {
    const view = await sampleView();
    const picked: number[] = [];
    act(() => root.render(createElement(ScoreView, { view, onMeasureSelect: (i: number) => picked.push(i) })));
    const li = container.querySelector('.measures > .measure[data-measure-index="1"]') as HTMLElement;
    expect(li.getAttribute('tabindex')).toBe('0');
    act(() => void li.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    act(() => void li.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })));
    expect(picked).toEqual([1, 1]);
    act(() => root.render(createElement(ScoreView, { view })));
    expect(container.querySelector('.measures > .measure')?.hasAttribute('tabindex')).toBe(false);
  });
});
