import { describe, it, expect } from 'vitest';
import type { ImportErrorCode } from '../../import/errors.ts';
import type { Score } from '../../music/types.ts';
import type { ScoreView } from '../../presentation/scoreViewModel.ts';
import { errorTitle, guidanceFor, importReducer, initialImportState, liveStatusText } from '../importState.ts';
import type { ImportState } from '../importState.ts';

const score: Score = { title: 'A', parts: [] };
const view: ScoreView = {
  summary: { title: 'A', measureCount: 0, timeSignature: null, key: null, parts: [] },
  notices: [],
  measures: [],
};
const file = { kind: 'file' as const, label: 'a.mxl' };
const err = { code: 'FILE_EMPTY' as const, message: 'The file is empty.' };

describe('importReducer', () => {
  it('starts idle with nothing loaded', () => {
    expect(initialImportState).toMatchObject({ status: 'idle', score: null, view: null, error: null, source: null });
  });

  it('moves idle -> loading -> loaded', () => {
    const loading = importReducer(initialImportState, { type: 'start', requestId: 1, source: file });
    expect(loading).toMatchObject({ status: 'loading', requestId: 1, source: file });
    const loaded = importReducer(loading, { type: 'success', requestId: 1, score, view });
    expect(loaded).toMatchObject({ status: 'loaded', score, view, error: null });
  });

  it('records a failure with guidance', () => {
    const loading = importReducer(initialImportState, { type: 'start', requestId: 1, source: file });
    const failed = importReducer(loading, { type: 'failure', requestId: 1, error: err });
    expect(failed.status).toBe('error');
    expect(failed.error).toEqual({ ...err, guidance: guidanceFor('FILE_EMPTY') });
    expect(failed.score).toBeNull();
  });

  it('keeps the previous score and view on failure and while loading', () => {
    let s: ImportState = importReducer(initialImportState, { type: 'start', requestId: 1, source: file });
    s = importReducer(s, { type: 'success', requestId: 1, score, view });
    s = importReducer(s, { type: 'start', requestId: 2, source: file });
    expect(s.score).toBe(score);
    expect(s.view).toBe(view);
    s = importReducer(s, { type: 'failure', requestId: 2, error: err });
    expect(s.status).toBe('error');
    expect(s.score).toBe(score);
    expect(s.view).toBe(view);
  });

  it('clears the error when a new import starts', () => {
    let s = importReducer(initialImportState, { type: 'start', requestId: 1, source: file });
    s = importReducer(s, { type: 'failure', requestId: 1, error: err });
    s = importReducer(s, { type: 'start', requestId: 2, source: file });
    expect(s.error).toBeNull();
    expect(s.status).toBe('loading');
  });

  it('ignores stale results', () => {
    let s = importReducer(initialImportState, { type: 'start', requestId: 1, source: file });
    s = importReducer(s, { type: 'start', requestId: 2, source: { kind: 'sample', label: 'S' } });
    const afterStaleSuccess = importReducer(s, { type: 'success', requestId: 1, score, view });
    expect(afterStaleSuccess).toBe(s);
    const afterStaleFailure = importReducer(s, { type: 'failure', requestId: 1, error: err });
    expect(afterStaleFailure).toBe(s);
    const done = importReducer(s, { type: 'success', requestId: 2, score, view });
    expect(done.status).toBe('loaded');
  });

  it('keeps the original File and sample name with the loaded score only', () => {
    const original = new File(['<x/>'], 'a.mxl');
    const fileSource = { kind: 'file' as const, label: 'a.mxl', file: original };
    let s = importReducer(initialImportState, { type: 'start', requestId: 1, source: fileSource });
    expect(s.loadedSource).toBeNull();
    s = importReducer(s, { type: 'success', requestId: 1, score, view });
    expect(s.loadedSource?.file).toBe(original);

    // A pending import and a failed import leave the loaded score's source alone.
    const sampleSource = { kind: 'sample' as const, label: 'Alleluia (sample)', sampleName: 'alleluia' };
    s = importReducer(s, { type: 'start', requestId: 2, source: sampleSource });
    expect(s.loadedSource?.file).toBe(original);
    s = importReducer(s, { type: 'failure', requestId: 2, error: err });
    expect(s.loadedSource?.file).toBe(original);

    s = importReducer(s, { type: 'start', requestId: 3, source: sampleSource });
    s = importReducer(s, { type: 'success', requestId: 3, score, view });
    expect(s.loadedSource).toEqual(sampleSource);
    expect(s.loadedSource?.file).toBeUndefined();
  });

  it('does not mutate the previous state', () => {
    const before = { ...initialImportState };
    importReducer(initialImportState, { type: 'start', requestId: 1, source: file });
    expect(initialImportState).toEqual(before);
  });
});

describe('guidanceFor', () => {
  const codes: ImportErrorCode[] = [
    'FILE_UNSUPPORTED_EXTENSION', 'FILE_EMPTY', 'FILE_TOO_LARGE', 'MXL_INVALID_ZIP', 'MXL_MISSING_CONTAINER',
    'MXL_NO_ROOTFILE', 'MXL_ROOTFILE_NOT_FOUND', 'XML_MALFORMED', 'XML_NOT_MUSICXML', 'XML_TIMEWISE_UNSUPPORTED',
    'DURATION_UNKNOWN_TYPE', 'DURATION_INVALID_DOT_COUNT', 'TIME_SIG_INVALID', 'SAMPLE_NOT_FOUND',
    'SCORE_BUILD_ERROR', 'MEASURE_DURATION_MISMATCH', 'PARSER_NOT_IMPLEMENTED', 'PARSER_LOAD_FAILED',
    'UNSUPPORTED_CHORD', 'UNSUPPORTED_VOICE_STRUCTURE', 'UNSUPPORTED_NOTE_DURATION', 'UNSUPPORTED_NOTATION',
    'INTERNAL_ERROR',
  ];

  it('gives a non-empty, single-paragraph next step for every code', () => {
    expect(codes).toHaveLength(23);
    for (const code of codes) {
      const g = guidanceFor(code);
      expect(g.length).toBeGreaterThan(10);
      expect(g).not.toMatch(/\n|stack/i);
    }
  });

  it('maps code families', () => {
    expect(guidanceFor('FILE_TOO_LARGE')).toContain('size');
    expect(guidanceFor('MXL_INVALID_ZIP')).toContain('damaged');
    expect(guidanceFor('UNSUPPORTED_CHORD')).toContain('chords');
    expect(guidanceFor('UNSUPPORTED_NOTATION')).toContain('hidden notes and rests on a staff with two voices');
    expect(guidanceFor('UNSUPPORTED_NOTATION')).toContain('on a one-voice staff they are read as ordinary notes and rests');
    expect(guidanceFor('PARSER_LOAD_FAILED')).toContain('reload');
    expect(guidanceFor('INTERNAL_ERROR')).toContain('report');
  });
});

describe('status and error wording', () => {
  it('announces loading and loaded, and stays empty on error so the alert is not repeated', () => {
    expect(liveStatusText('loading', file)).toBe('Loading a.mxl…');
    expect(liveStatusText('loaded', file)).toBe('Loaded a.mxl.');
    expect(liveStatusText('error', file)).toBe('');
    expect(liveStatusText('idle', null)).toBe('Choose a file or a sample to begin.');
  });

  it('titles file and sample failures differently', () => {
    expect(errorTitle('file')).toBe('This file could not be imported.');
    expect(errorTitle('sample')).toBe('This sample could not be loaded.');
  });
});
