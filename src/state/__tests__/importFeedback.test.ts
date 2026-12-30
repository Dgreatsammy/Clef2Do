// The import panel's feedback state: the step a long import is on, and warnings about how a score was read.
import { describe, it, expect } from 'vitest';
import { importReducer, initialImportState, liveStatusText } from '../importState.ts';
import { getImportProgress, setImportProgress, subscribeImportProgress } from '../importProgress.ts';
import type { ImportSource } from '../importState.ts';
import type { Score } from '../../music/types.ts';
import type { ScoreView } from '../../presentation/scoreViewModel.ts';

const score = { title: null, parts: [], repeatMeasures: [] } as Score;
const view = {} as ScoreView;
const source: ImportSource = { kind: 'file', label: 'a.musicxml' };

describe('liveStatusText', () => {
  it('says only "Loading…" for a quick import and adds the step for a long one', () => {
    expect(liveStatusText('loading', source)).toBe('Loading a.musicxml…');
    expect(liveStatusText('loading', source, null)).toBe('Loading a.musicxml…');
    expect(liveStatusText('loading', source, 'Reading the parts (3 of 12)…')).toBe('Loading a.musicxml… Reading the parts (3 of 12)…');
  });

  it('ignores a leftover step once the import is not loading', () => {
    expect(liveStatusText('loaded', source, 'Reading the parts (3 of 12)…')).toBe('Loaded a.musicxml.');
    expect(liveStatusText('error', source, 'x')).toBe('');
  });
});

describe('warnings in the import state', () => {
  const start = importReducer(initialImportState, { type: 'start', requestId: 1, source });

  it('a plain import has no warnings key at all', () => {
    const s = importReducer(start, { type: 'success', requestId: 1, score, view });
    expect('warnings' in s).toBe(false);
  });

  it('keeps the warnings of the score that was loaded, and the next success replaces them', () => {
    const a = importReducer(start, { type: 'success', requestId: 1, score, view, warnings: ['read as UTF-8'] });
    expect(a.warnings).toEqual(['read as UTF-8']);
    const next = importReducer(a, { type: 'start', requestId: 2, source });
    expect(next.warnings).toEqual(['read as UTF-8']); // the score on screen is still the first one
    const failed = importReducer(next, { type: 'failure', requestId: 2, error: { code: 'XML_MALFORMED', message: 'x' } });
    expect(failed.warnings).toEqual(['read as UTF-8']);
    const b = importReducer(next, { type: 'success', requestId: 2, score, view });
    expect('warnings' in b).toBe(false);
  });

  it('an empty list is no warning', () => {
    const s = importReducer(start, { type: 'success', requestId: 1, score, view, warnings: [] });
    expect('warnings' in s).toBe(false);
  });
});

describe('import progress store', () => {
  it('notifies subscribers only when the text changes, and stops after unsubscribe', () => {
    const seen: (string | null)[] = [];
    const off = subscribeImportProgress(() => seen.push(getImportProgress()));
    setImportProgress('a');
    setImportProgress('a');
    setImportProgress(null);
    off();
    setImportProgress('b');
    setImportProgress(null);
    expect(seen).toEqual(['a', null]);
  });
});
