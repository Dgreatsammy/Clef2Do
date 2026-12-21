// @vitest-environment happy-dom
import { createElement, act, useEffect, useReducer } from 'react';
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
import type { EngineModule, InstrumentId, PlaybackEngine } from '../../../audio/types.ts';
import PlaybackControls from '../PlaybackControls.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let score: Score;
let view: ScoreView;
const setInstrument = vi.fn<(instrument: InstrumentId) => void>();
const engine = {
  load: vi.fn(),
  play: vi.fn(() => Promise.resolve()),
  pause: vi.fn(),
  stop: vi.fn(),
  setTempo: vi.fn(),
  setLoop: vi.fn(),
  setMix: vi.fn(),
  setInstrument,
  onBeat: vi.fn(() => () => undefined),
  onEnd: vi.fn(() => () => undefined),
  dispose: vi.fn(),
} as unknown as PlaybackEngine;
const loadEngine = (): Promise<EngineModule> => Promise.resolve({ createEngine: () => engine });

function Host(): ReactElement {
  const [state, dispatch] = useReducer(playbackReducer, initialPlaybackState);
  useEffect(() => undefined);
  return createElement(PlaybackControls, { score, sourceScore: score, view, state, dispatch, initialMyPart: null, loadEngine });
}

beforeEach(async () => {
  localStorage.clear();
  const loaded = await loadSampleScore('alleluia');
  if (!loaded.ok) throw new Error(loaded.error.message);
  score = loaded.value;
  view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
  setInstrument.mockClear();
  class FakeContext {
    state = 'running';
    resume = (): Promise<void> => Promise.resolve();
    close = (): Promise<void> => Promise.resolve();
  }
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
});

const mount = (): Promise<void> => act(async () => root.render(createElement(Host)));
const select = (): HTMLSelectElement => {
  const s = Array.from(container.querySelectorAll<HTMLSelectElement>('select')).find((el) => el.labels?.[0]?.textContent === 'Instrument');
  if (s === undefined) throw new Error('no instrument select');
  return s;
};
const choose = (value: string): Promise<void> =>
  act(async () => {
    const s = select();
    s.value = value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
const play = (): Promise<void> =>
  act(async () => {
    container.querySelector<HTMLButtonElement>('.transport .pb-button--primary')?.click();
  });

describe('instrument selector (D-068)', () => {
  it('is a labelled select with the original sound, honestly named, selected by default', async () => {
    await mount();
    const options = Array.from(select().options).map((o) => [o.value, o.textContent]);
    expect(options).toEqual([
      ['default', 'Synth (triangle)'],
      ['pipe-organ', 'Pipe Organ'],
      ['choir-voice', 'Choir Voice (prototype)'],
      ['choir-voice-2', 'Choir Voice 2 (trial)'],
      ['choir-samples', 'Choir Samples (trial)'],
      ['recorded-choir-baseline', 'Recorded Choir (Baseline)'],
    ]);
    expect(select().value).toBe('default');
  });

  it('starts on a stored choice', async () => {
    localStorage.setItem(INSTRUMENT_STORAGE_KEY, 'pipe-organ');
    await mount();
    expect(select().value).toBe('pipe-organ');
  });

  it('stores the choice and gives it to the engine when it is created by Play', async () => {
    await mount();
    await choose('pipe-organ');
    expect(localStorage.getItem(INSTRUMENT_STORAGE_KEY)).toBe('pipe-organ');
    expect(setInstrument).not.toHaveBeenCalled(); // no engine yet
    await play();
    expect(setInstrument).toHaveBeenLastCalledWith('pipe-organ');
  });

  it('applies a change to the live engine without stopping or restarting playback', async () => {
    await mount();
    await play();
    expect(setInstrument).toHaveBeenLastCalledWith('default');
    const stops = vi.mocked(engine.stop).mock.calls.length;
    const plays = vi.mocked(engine.play).mock.calls.length;
    await choose('pipe-organ');
    expect(setInstrument).toHaveBeenLastCalledWith('pipe-organ');
    await choose('default');
    expect(setInstrument).toHaveBeenLastCalledWith('default');
    expect(vi.mocked(engine.stop).mock.calls.length).toBe(stops);
    expect(vi.mocked(engine.play).mock.calls.length).toBe(plays);
    expect(localStorage.getItem(INSTRUMENT_STORAGE_KEY)).toBe('default');
  });
});
