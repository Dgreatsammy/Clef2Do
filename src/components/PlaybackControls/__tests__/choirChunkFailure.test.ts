// @vitest-environment happy-dom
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
import type { EngineModule, InstrumentId, PlaybackEngine } from '../../../audio/types.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let score: Score;
let view: ScoreView;
const setInstrument = vi.fn<(instrument: InstrumentId) => void>();
const setVowel = vi.fn<(vowel: string) => void>();
const engine = {
  load: vi.fn(),
  play: vi.fn(() => Promise.resolve()),
  pause: vi.fn(),
  stop: vi.fn(),
  setTempo: vi.fn(),
  setLoop: vi.fn(),
  setMix: vi.fn(),
  setInstrument,
  setVowel,
  onBeat: vi.fn(() => () => undefined),
  onEnd: vi.fn(() => () => undefined),
  dispose: vi.fn(),
} as unknown as PlaybackEngine;
const loadEngine = (): Promise<EngineModule> => Promise.resolve({ createEngine: () => engine });

beforeEach(async () => {
  localStorage.clear();
  const loaded = await loadSampleScore('alleluia');
  if (!loaded.ok) throw new Error(loaded.error.message);
  score = loaded.value;
  view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
  setInstrument.mockClear();
  setVowel.mockClear();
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

const play = (): Promise<void> =>
  act(async () => {
    container.querySelector<HTMLButtonElement>('.transport .pb-button--primary')?.click();
  });
const flush = (): Promise<void> => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const message = (): string | null =>
  Array.from(container.querySelectorAll('[role="status"]')).find((el) => el.textContent?.includes('Choir Voice could not'))?.textContent ?? null;

const EXPECTED =
  'Choir Voice could not be loaded (it needs to be downloaded once). Playing with Synth this time; it will try again next time you press Play.';

describe('the Choir Voice chunk cannot be fetched', () => {
  it('keeps Choir Voice selected, shows the fallback message, and tries the fetch again on Play', async () => {
    localStorage.setItem(INSTRUMENT_STORAGE_KEY, 'choir-voice');
    vi.resetModules();
    const chunk = { attempts: 0, failures: 2 };
    vi.doMock('../../../audio/choirVoice.ts', async () => {
      chunk.attempts += 1;
      if (chunk.failures > 0) {
        chunk.failures -= 1;
        throw new Error('Failed to fetch dynamically imported module');
      }
      return await vi.importActual<object>('../../../audio/choirVoice.ts');
    });
    // Choir Voice is not offered in production (D-107); this test is about its chunk, so it offers it again (in the fresh module registry).
    const preference = await import('../../../state/instrumentPreference.ts');
    preference.setSelectableInstrumentsForTest([...preference.selectableInstruments(), 'choir-voice']);
    const { default: Controls } = await import('../PlaybackControls.tsx');
    const Fresh = (): ReactElement => {
      const [state, dispatch] = useReducer(playbackReducer, initialPlaybackState);
      return createElement(Controls, { score, sourceScore: score, view, state, dispatch, initialMyPart: null, loadEngine });
    };
    await act(async () => root.render(createElement(Fresh)));
    await flush();
    expect(chunk.attempts).toBe(1);
    expect(message()).toBe(EXPECTED);
    const select = Array.from(container.querySelectorAll<HTMLSelectElement>('select')).find((el) => el.labels?.[0]?.textContent === 'Instrument');
    expect(select?.value).toBe('choir-voice');

    await play();
    await flush();
    expect(chunk.attempts).toBe(2);
    expect(message()).toBe(EXPECTED);
    expect(engine.play).toHaveBeenCalled();
    expect(select?.value).toBe('choir-voice');
    expect(localStorage.getItem(INSTRUMENT_STORAGE_KEY)).toBe('choir-voice');
    expect(setInstrument).toHaveBeenLastCalledWith('choir-voice');

    // The third attempt succeeds: the message goes away. (The first click above started playback; this pauses.)
    await play();
    await play();
    await flush();
    expect(chunk.attempts).toBe(3);
    expect(message()).toBeNull();
    vi.doUnmock('../../../audio/choirVoice.ts');
  });
});
