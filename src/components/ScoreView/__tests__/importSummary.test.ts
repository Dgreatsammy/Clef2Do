// @vitest-environment happy-dom
// D-060 and D-061: key and mode shown as written, voices of one staff not drawn as extra staves,
// and a compact import summary whose secondary notes sit under "Read more".
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseMusicXml } from '../../../import/parseMusicXml.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../../music/buildScore.ts';
import { solfaForScore } from '../../../music/solfa/convert.ts';
import { buildTimeline } from '../../../audio/timeline.ts';
import { DEFAULT_CONVENTIONS } from '../../../presentation/conventions.ts';
import { buildScoreView, keyName, keySummaryText } from '../../../presentation/scoreViewModel.ts';
import type { ScoreView as ScoreViewModel } from '../../../presentation/scoreViewModel.ts';
import ImportErrorBox from '../../ScoreImport/ImportErrorBox.tsx';
import ScoreView from '../ScoreView.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const attrs = (key: string): string =>
  `<attributes><divisions>4</divisions><key>${key}</key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>`;
const n = (voice: string, step: string, extra = ''): string =>
  `<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>16</duration><voice>${voice}</voice>${extra}</note>`;
const backup = '<backup><duration>16</duration></backup>';
const single = (name: string, body: string): string =>
  scoreXml({ list: scorePartXml('P1', name), parts: partXml('P1', measureXml('1', body)) });
const build = (xml: string): ReturnType<typeof buildScore> => buildScore(parseMusicXml(xml));
const viewOf = (xml: string): { view: ScoreViewModel; score: ReturnType<typeof buildScore> } => {
  const score = build(xml);
  return { score, view: buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS) };
};
const render = (view: ScoreViewModel): void => {
  act(() => root.render(createElement(ScoreView, { view })));
};

describe('key signature and mode (D-060)', () => {
  it('names a signature without a mode by its sharps or flats, never as major', () => {
    expect(keyName({ fifths: 1, mode: 'unknown' })).toBe('1 sharp');
    expect(keyName({ fifths: -3, mode: 'unknown' })).toBe('3 flats');
    expect(keyName({ fifths: 0, mode: 'unknown' })).toBe('No sharps or flats');
    expect(keySummaryText({ fifths: 1, mode: 'unknown' })).toBe('1 sharp · mode not specified · Do = G');
    expect(keySummaryText({ fifths: -3, mode: 'unknown' })).not.toMatch(/major|minor/);
  });

  it('keeps an explicit mode exactly as before', () => {
    expect(keySummaryText({ fifths: 1, mode: 'major' })).toBe('G major · Do = G');
    expect(keySummaryText({ fifths: 1, mode: 'minor' })).toBe('E minor');
  });

  it('a one-sharp file with no <mode> shows "mode not specified" and keeps fifths and mode as written', () => {
    const { score, view } = viewOf(single('Voice', attrs('<fifths>1</fifths>') + n('1', 'G')));
    expect(view.summary.key).toBe('1 sharp · mode not specified · Do = G');
    expect(score.parts[0]?.measures[0]?.activeKey).toEqual({ fifths: 1, mode: 'unknown' });
  });

  it('a one-sharp file that says minor shows E minor, and one that says major shows G major', () => {
    expect(viewOf(single('Voice', attrs('<fifths>1</fifths><mode>minor</mode>') + n('1', 'E'))).view.summary.key).toBe('E minor');
    expect(viewOf(single('Voice', attrs('<fifths>1</fifths><mode>major</mode>') + n('1', 'G'))).view.summary.key).toBe('G major · Do = G');
  });

  it('keeps the name of another mode (dorian) and does not call it major or minor', () => {
    const { score, view } = viewOf(single('Voice', attrs('<fifths>0</fifths><mode>dorian</mode>') + n('1', 'D')));
    expect(view.summary.key).toBe('No sharps or flats · dorian mode · Do = C');
    expect(score.parts[0]?.measures[0]?.activeKey).toEqual({ fifths: 0, mode: 'unknown', modeName: 'dorian' });
  });

  it('sol-fa is still read with Do on the major tonic of the signature when the mode is missing (D-034)', () => {
    const { view } = viewOf(single('Voice', attrs('<fifths>1</fifths>') + n('1', 'G')));
    const item = view.measures[0]?.rows[0]?.cells[0]?.items[0];
    expect(item?.text).toBe('Do');
  });
});

describe('voices on one staff are not extra staves (D-060)', () => {
  const twoVoices = single('Choir', attrs('<fifths>0</fifths><mode>major</mode>') + n('1', 'E') + backup + n('2', 'C'));
  const threeVoices = single('Choir', attrs('<fifths>0</fifths><mode>major</mode>') + n('1', 'E') + backup + n('2', 'C') + backup + n('3', 'A'));

  it('marks each row as voice N of M on one staff, without a Soprano, Alto, Tenor or Bass label', () => {
    const { view } = viewOf(twoVoices);
    const rows = view.measures[0]?.rows ?? [];
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.sharedStaff)).toEqual([
      { name: 'Staff 1', voices: 2, position: 1 },
      { name: 'Staff 1', voices: 2, position: 2 },
    ]);
    expect(rows.map((r) => r.voice)).toEqual([null, null]);
    expect(rows[1]?.fullName).toBe('Choir (staff 1), voice 2 (voice 2 of 2 on staff 1)');
  });

  it('draws the later voices as lines of the same staff and does not add rows or measures', () => {
    const { view } = viewOf(threeVoices);
    render(view);
    const rows = Array.from(container.querySelectorAll('.row'));
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.classList.contains('row--same-staff'))).toEqual([false, true, true]);
    expect(rows.map((r) => r.getAttribute('data-staff-voice'))).toEqual(['1/3', '2/3', '3/3']);
    expect(container.querySelectorAll('.measure')).toHaveLength(1);
    expect(container.querySelector('.measures')?.textContent).not.toMatch(/Soprano|Alto|Tenor|Bass/);
  });

  it('keeps one playback part per voice', () => {
    const { score } = viewOf(twoVoices);
    expect(buildTimeline(score).parts).toHaveLength(2);
  });

  it('a keyboard part with one voice on each staff is two staves, not a shared staff', () => {
    const staffNote = (staff: string, step: string): string =>
      `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>16</duration><voice>${staff}</voice><staff>${staff}</staff></note>`;
    const body = attrs('<fifths>0</fifths><mode>major</mode>').replace('</attributes>', '<staves>2</staves></attributes>') + staffNote('1', 'E') + backup + staffNote('2', 'C');
    const { view } = viewOf(single('Piano', body));
    const rows = view.measures[0]?.rows ?? [];
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.sharedStaff === undefined)).toBe(true);
  });

  it('an ordinary SATB file keeps its voice labels and no shared-staff marks', () => {
    const { view } = viewOf(single('Soprano', attrs('<fifths>0</fifths><mode>major</mode>') + n('1', 'E')));
    const row = view.measures[0]?.rows[0];
    expect(row?.sharedStaff).toBeUndefined();
    expect(row?.voice).toBe('S');
  });
});

describe('compact import summary (D-061)', () => {
  const notice = (level: 'warning' | 'info', kind: ScoreViewModel['notices'][number]['kind'], text: string): ScoreViewModel['notices'][number] => ({
    level,
    kind,
    text,
  });
  const base = (notices: ScoreViewModel['notices']): ScoreViewModel => ({
    ...viewOf(single('Voice', attrs('<fifths>0</fifths><mode>major</mode>') + n('1', 'C'))).view,
    notices,
  });

  it('shows warnings in the open and puts information under a closed "Read more"', () => {
    render(base([notice('warning', 'skippedNotes', 'WARN text'), notice('info', 'sharedStaff', 'INFO text')]));
    const more = container.querySelector('details.summary__more');
    expect(more).not.toBeNull();
    expect(more?.hasAttribute('open')).toBe(false);
    expect(more?.querySelector('summary')?.textContent).toBe('Read more');
    expect(more?.textContent).toContain('INFO text');
    expect(more?.textContent).not.toContain('WARN text');
    expect(container.textContent).toContain('WARN text');
  });

  it('has no "Read more" when there is nothing secondary', () => {
    render(base([notice('warning', 'partsSelected', 'WARN text')]));
    expect(container.querySelector('details')).toBeNull();
  });

  it('a file with two voices on one staff and lyrics on one voice shows no lyrics warning and no warnings at all', () => {
    const lyr = '<lyric number="1"><syllabic>single</syllabic><text>Sing</text></lyric>';
    const { view } = viewOf(single('Choir', attrs('<fifths>0</fifths><mode>major</mode>') + n('1', 'E', lyr) + backup + n('2', 'C')));
    expect(view.notices.filter((x) => x.level === 'warning')).toEqual([]);
    expect(view.notices.map((x) => x.kind)).toEqual(['sharedStaff']);
    render(view);
    expect(container.textContent).not.toMatch(/lyrics to only one/);
  });

  it('keeps genuine warnings visible by default: minor key, repeats, fermatas', () => {
    const repeat = '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
    const fermata = '<note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><notations><fermata type="upright"/></notations></note>';
    const { view } = viewOf(single('Voice', attrs('<fifths>1</fifths><mode>minor</mode>') + fermata + repeat));
    const levels = Object.fromEntries(view.notices.map((x) => [x.kind, x.level]));
    expect(levels).toMatchObject({ minor: 'warning', repeats: 'warning', fermatas: 'warning' });
    render(view);
    const open = Array.from(container.querySelectorAll('.summary > .notices .notice')).map((el) => el.textContent ?? '');
    expect(open.some((t) => /repeat/.test(t))).toBe(true);
    expect(open.some((t) => /fermata/.test(t))).toBe(true);
  });

  it('an unspecified mode is a note under "Read more", not a warning', () => {
    const { view } = viewOf(single('Voice', attrs('<fifths>1</fifths>') + n('1', 'G')));
    expect(view.notices.map((x) => [x.kind, x.level])).toEqual([['modeAssumed', 'info']]);
  });
});

describe('import error box', () => {
  it('keeps the message and next step visible and puts the extra notes under "Read more"', () => {
    act(() =>
      root.render(
        createElement(ImportErrorBox, {
          error: { code: 'FILE_PDF_NOT_SUPPORTED', message: 'MSG', guidance: 'GUIDE' },
          sourceKind: 'file',
          hasScore: false,
        }),
      ),
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('GUIDE');
    const more = container.querySelector('details.import__error-more');
    expect(more?.hasAttribute('open')).toBe(false);
    expect(more?.querySelectorAll('p').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.import__error-steps li').length).toBeGreaterThan(0);
  });
});
