// @vitest-environment happy-dom
// ACAPELLA's credit (CC BY 4.0) is on the page whenever the instrument is selected; a memory failure shows its message with Try again; a device
// that reports very little memory is told so. The loader is replaced, so nothing is fetched.
import { createElement, act, useReducer } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSampleScore } from '../../../import/pipeline.ts';
import { solfaForScore } from '../../../music/solfa/convert.ts';
import type { Score } from '../../../music/types.ts';
import { DEFAULT_CONVENTIONS } from '../../../presentation/conventions.ts';
import { buildScoreView } from '../../../presentation/scoreViewModel.ts';
import type { ScoreView } from '../../../presentation/scoreViewModel.ts';
import { initialPlaybackState, playbackReducer } from '../../../state/playbackState.ts';
import { INSTRUMENT_STORAGE_KEY } from '../../../state/instrumentPreference.ts';
import { RECORDED_CHOIR_CREDIT_TEXT, RECORDED_LOW_MEMORY_NOTE, RECORDED_MEMORY_MESSAGE, RecordedMemoryError, setRecordedStatus } from '../../../audio/recordedChoir/status.ts';
import type { EngineModule, PlaybackEngine } from '../../../audio/types.ts';
import PlaybackControls from '../PlaybackControls.tsx';

const retry = vi.fn(() => Promise.resolve({}));
vi.mock('../../../audio/recordedChoir/loader.ts', () => ({
  loadRecordedSource: (): Promise<unknown> => Promise.resolve({}),
  releaseRecordedSource: (): void => undefined,
  retryRecordedSource: (): Promise<unknown> => retry(),
  getRecordedSource: (): null => null,
}));

let container: HTMLElement;
let root: Root;
let score: Score;
let view: ScoreView;
const engine = { load: vi.fn(), play: vi.fn(() => Promise.resolve(true)), pause: vi.fn(), stop: vi.fn(), setTempo: vi.fn(), setLoop: vi.fn(), setMix: vi.fn(), setInstrument: vi.fn(), onBeat: vi.fn(() => () => undefined), onEnd: vi.fn(() => () => undefined), dispose: vi.fn() } as unknown as PlaybackEngine;
const loadEngine = (): Promise<EngineModule> => Promise.resolve({ createEngine: () => engine });

function Host(): ReactElement {
  const [state, dispatch] = useReducer(playbackReducer, initialPlaybackState);
  return createElement(PlaybackControls, { score, sourceScore: score, view, state, dispatch, initialMyPart: null, loadEngine });
}

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem(INSTRUMENT_STORAGE_KEY, 'recorded-choir-baseline');
  const loaded = await loadSampleScore('alleluia');
  if (!loaded.ok) throw new Error(loaded.error.message);
  score = loaded.value;
  view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
  setRecordedStatus({ phase: 'ready' });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  Reflect.deleteProperty(navigator, 'deviceMemory');
  setRecordedStatus({ phase: 'idle' });
});
const mount = (): Promise<void> => act(async () => root.render(createElement(Host)));

describe('ACAPELLA credit', () => {
  it('names the source, the authors, the venue, the licence and the changes, and links both, whenever ACAPELLA is selected', async () => {
    await mount();
    const credit = container.querySelector('.playback__credit');
    const text = credit?.textContent ?? '';
    expect(text).toContain(RECORDED_CHOIR_CREDIT_TEXT);
    for (const part of ['VocalSet', 'J. Wilkins, P. Seetharaman, A. Wahl and B. Pardo', 'ISMIR 2018', 'CC BY 4.0', 'cut', 'resampled', 'pitch-shifted', 'cross-fades']) expect(text).toContain(part);
    expect(Array.from(credit?.querySelectorAll('a') ?? []).map((a) => a.getAttribute('href'))).toEqual(['https://doi.org/10.5281/zenodo.1193957', 'https://creativecommons.org/licenses/by/4.0/']);
  });

  it('is not shown for the other instruments', async () => {
    localStorage.setItem(INSTRUMENT_STORAGE_KEY, 'pipe-organ');
    await mount();
    expect(container.textContent).not.toContain('VocalSet');
  });
});

describe('ACAPELLA out of memory', () => {
  it('shows the message and Try again, and Try again asks the loader to start over', async () => {
    await mount();
    await act(async () => setRecordedStatus({ phase: 'failed', message: RECORDED_MEMORY_MESSAGE }));
    const alert = container.querySelector('[role=alert]');
    expect(alert?.textContent).toContain('ran out of memory');
    expect(alert?.textContent).toContain('close other tabs');
    expect(alert?.textContent).toContain('Synth or Pipe Organ');
    const button = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Try again');
    expect(button).toBeDefined();
    await act(async () => button?.click());
    expect(retry).toHaveBeenCalled();
  });
});

describe('Play that ends in an out-of-memory stop', () => {
  it('is announced once (the panel only, not state.error as well), with no "nothing will play until it loads", and the page is stopped', async () => {
    class FakeContext {
      state = 'running';
      resume = (): Promise<void> => Promise.resolve();
      close = (): Promise<void> => Promise.resolve();
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
    await mount();
    vi.mocked(engine.play).mockImplementationOnce(() => {
      setRecordedStatus({ phase: 'failed', message: RECORDED_MEMORY_MESSAGE });
      return Promise.reject(new RecordedMemoryError(RECORDED_MEMORY_MESSAGE));
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.transport .pb-button--primary')?.click());
    const alerts = Array.from(container.querySelectorAll('[role=alert]'));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.textContent).toContain('ran out of memory');
    expect(alerts[0]?.textContent).not.toContain('Nothing will play');
    expect(container.querySelector('.transport .pb-button--primary')?.textContent).toContain('Play');
  });

  it('another ACAPELLA failure keeps its wording ("Nothing will play until it loads")', async () => {
    await mount();
    await act(async () => setRecordedStatus({ phase: 'failed', message: 'ACAPELLA could not be loaded: HTTP 503' }));
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Nothing will play until it loads');
  });
});

describe('a device that reports very little memory', () => {
  it('is told it may run out of memory; others see no note', async () => {
    await mount();
    expect(container.querySelector('[data-testid=recorded-low-memory-note]')).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    Object.defineProperty(navigator, 'deviceMemory', { value: 1, configurable: true });
    await mount();
    expect(container.querySelector('[data-testid=recorded-low-memory-note]')?.textContent).toBe(RECORDED_LOW_MEMORY_NOTE);
  });

  it('2 GB or more shows no note', async () => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 2, configurable: true });
    await mount();
    expect(container.querySelector('[data-testid=recorded-low-memory-note]')).toBeNull();
  });
});
