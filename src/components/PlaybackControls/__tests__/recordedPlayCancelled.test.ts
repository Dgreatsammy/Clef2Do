// @vitest-environment happy-dom
// A Play that the engine cancels while it waits (another instrument chosen, Stop) must leave the page stopped, not "playing" with no sound.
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
import type { EngineModule, InstrumentId, PlaybackEngine } from '../../../audio/types.ts';
import PlaybackControls from '../PlaybackControls.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let score: Score;
let view: ScoreView;
const setInstrument = vi.fn<(instrument: InstrumentId) => void>();
const enginePlay = vi.fn<() => Promise<boolean>>();
const engine = {
  load: vi.fn(),
  play: enginePlay,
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
const play = (): Promise<void> =>
  act(async () => {
    container.querySelector<HTMLButtonElement>('.transport .pb-button--primary')?.click();
  });


const label = (): string | null | undefined => container.querySelector('.transport .pb-button--primary')?.textContent;

describe('a Play the engine cancelled while it waited', () => {
  it('returns the page to stopped (Play, not Pause) when play() resolves false', async () => {
    await mount();
    let finish: (started: boolean) => void = () => undefined;
    enginePlay.mockImplementation(() => new Promise<boolean>((resolve) => (finish = resolve)));
    await play();
    await act(async () => finish(false));
    expect(label()).toBe('Play');
  });

  it('shows Pause when play() resolves true', async () => {
    await mount();
    enginePlay.mockImplementation(() => Promise.resolve(true));
    await play();
    expect(label()).toBe('Pause');
  });

  it('a Stop pressed while the Play waits ends in stopped as well', async () => {
    await mount();
    let finish: (started: boolean) => void = () => undefined;
    enginePlay.mockImplementation(() => new Promise<boolean>((resolve) => (finish = resolve)));
    await play();
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>('.transport .pb-button')).find((b) => b.textContent === 'Stop')?.click();
    });
    await act(async () => finish(false));
    expect(label()).toBe('Play');
    expect(engine.stop).toHaveBeenCalled();
  });
});
