// @vitest-environment happy-dom
// A failed import must say which file failed and which score is still on screen (Priority 2).
import { describe, it, expect, afterEach } from 'vitest';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import ImportErrorBox from './ImportErrorBox.tsx';
import { failedSourceNotice, guidanceFor, importReducer, initialImportState, previousScoreNotice } from '../../state/importState.ts';
import type { ImportSource } from '../../state/importState.ts';
import type { Score } from '../../music/types.ts';
import type { ScoreView } from '../../presentation/scoreViewModel.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const old: ImportSource = { kind: 'file', label: 'regent-square.musicxml' };
const bad: ImportSource = { kind: 'file', label: 'sample-score.musicxml' };
const score: Score = { title: 'Regent Square', repeatMeasures: [], parts: [] };
const view: ScoreView = { summary: { title: 'Regent Square', measureCount: 0, timeSignature: null, timeStated: true, key: null, parts: [] }, notices: [], measures: [] };

describe('previousScoreNotice', () => {
  it('names the failed file and the score still shown', () => {
    const text = previousScoreNotice(bad, old) ?? '';
    expect(text).toContain('“sample-score.musicxml” was not loaded');
    expect(text).toContain('“regent-square.musicxml”');
    expect(text).toContain('previous one');
  });
  it('uses same-name wording when the failed file has the shown file\'s name', () => {
    const text = previousScoreNotice({ kind: 'file', label: 'x.musicxml' }, { kind: 'file', label: 'x.musicxml' }) ?? '';
    expect(text).toBe('“x.musicxml” was not loaded. The earlier copy of “x.musicxml” is still shown below; the new upload failed.');
    expect(text).not.toContain('previous one');
  });
  it('is null when no score is shown', () => {
    expect(previousScoreNotice(bad, null)).toBeNull();
  });
});

describe('failed upload with no earlier score', () => {
  it('names the failed file', () => {
    expect(failedSourceNotice(bad)).toBe('“sample-score.musicxml” was not loaded.');
    expect(failedSourceNotice(null)).toBeNull();
  });
  it('shows the failed file name in the error box when no score is on screen', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(ImportErrorBox, { error: { code: 'MEASURE_DURATION_MISMATCH', message: 'part P1, measure 1 has 240 ticks but its time signature needs 2160.', guidance: guidanceFor('MEASURE_DURATION_MISMATCH') }, sourceKind: 'file', hasScore: false, failed: bad, shown: null })));
    expect(host.querySelector('[data-testid=failed-file-notice]')?.textContent).toBe('“sample-score.musicxml” was not loaded.');
    expect(host.querySelector('[data-testid=previous-score-notice]')).toBeNull();
    act(() => root.unmount());
    host.remove();
  });
});

describe('reducer and error box after a failed upload', () => {
  it('keeps the previous score, records the failed source, and the box names both', () => {
    let s = importReducer(initialImportState, { type: 'start', requestId: 1, source: old });
    s = importReducer(s, { type: 'success', requestId: 1, score, view });
    s = importReducer(s, { type: 'start', requestId: 2, source: bad });
    s = importReducer(s, { type: 'failure', requestId: 2, error: { code: 'MEASURE_DURATION_MISMATCH', message: 'part P1, measure 1 has 240 ticks but its time signature needs 2160.' } });
    expect(s.status).toBe('error');
    expect(s.source).toEqual(bad);
    expect(s.loadedSource).toEqual(old);
    expect(s.view).toBe(view);

    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(ImportErrorBox, { error: { code: 'MEASURE_DURATION_MISMATCH', message: s.error?.message ?? '', guidance: guidanceFor('MEASURE_DURATION_MISMATCH') }, sourceKind: 'file', hasScore: true, failed: s.source, shown: s.loadedSource })));
    const text = host.querySelector('[data-testid=previous-score-notice]')?.textContent ?? '';
    expect(text).toContain('“sample-score.musicxml” was not loaded');
    expect(text).toContain('“regent-square.musicxml”');
    act(() => root.unmount());
    host.remove();
  });
});

afterEach(() => {
  document.body.innerHTML = '';
});
