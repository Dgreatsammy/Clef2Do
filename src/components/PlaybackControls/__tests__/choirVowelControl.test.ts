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
import { CHOIR_VOWEL_STORAGE_KEY, INSTRUMENT_STORAGE_KEY, selectableInstruments, setSelectableInstrumentsForTest } from '../../../state/instrumentPreference.ts';
import type { EngineModule, InstrumentId, PlaybackEngine } from '../../../audio/types.ts';
import PlaybackControls from '../PlaybackControls.tsx';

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

function Host(): ReactElement {
  const [state, dispatch] = useReducer(playbackReducer, initialPlaybackState);
  useEffect(() => undefined);
  return createElement(PlaybackControls, { score, sourceScore: score, view, state, dispatch, initialMyPart: null, loadEngine });
}

beforeEach(async () => {
  localStorage.clear();
  // Choir Voice is not offered in production (D-107); its vowel control is still tested, so these tests offer it again.
  setSelectableInstrumentsForTest([...selectableInstruments(), 'choir-voice']);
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
  setSelectableInstrumentsForTest(null);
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

const vowelSelect = (): HTMLSelectElement | undefined =>
  Array.from(container.querySelectorAll<HTMLSelectElement>('select')).find((el) => el.labels?.[0]?.textContent === 'Choir vowel');
const chooseVowel = (value: string): Promise<void> =>
  act(async () => {
    const s = vowelSelect();
    if (s === undefined) throw new Error('no vowel select');
    s.value = value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });

describe('Choir Voice vowel control (D-105)', () => {
  it('is hidden for Synth and Pipe Organ and shown, labelled, with Ah selected, for Choir Voice', async () => {
    await mount();
    expect(vowelSelect()).toBeUndefined();
    await choose('pipe-organ');
    expect(vowelSelect()).toBeUndefined();
    await choose('choir-voice');
    const s = vowelSelect();
    expect(s).toBeDefined();
    expect(Array.from(s?.options ?? []).map((o) => [o.value, o.textContent])).toEqual([
      ['ah', 'Ah'],
      ['oo', 'Oo'],
      ['mm', 'Mm'],
    ]);
    expect(s?.value).toBe('ah');
    await choose('default');
    expect(vowelSelect()).toBeUndefined();
  });

  it('stores the vowel and applies it to a running engine, sending it only for Choir Voice', async () => {
    await mount();
    await play();
    expect(setVowel).not.toHaveBeenCalled(); // other instruments see no new calls
    await choose('choir-voice');
    expect(setInstrument).toHaveBeenLastCalledWith('choir-voice');
    expect(setVowel).toHaveBeenLastCalledWith('ah');
    await chooseVowel('mm');
    expect(setVowel).toHaveBeenLastCalledWith('mm');
    expect(localStorage.getItem(CHOIR_VOWEL_STORAGE_KEY)).toBe('mm');
  });

  it('starts on the stored vowel and gives it to an engine created by Play', async () => {
    localStorage.setItem(INSTRUMENT_STORAGE_KEY, 'choir-voice');
    localStorage.setItem(CHOIR_VOWEL_STORAGE_KEY, 'oo');
    await mount();
    expect(vowelSelect()?.value).toBe('oo');
    await play();
    expect(setVowel).toHaveBeenLastCalledWith('oo');
    expect(setInstrument).toHaveBeenLastCalledWith('choir-voice');
  });

  it('passes the identified voice of each part to the engine', async () => {
    await mount();
    await play();
    expect(vi.mocked(engine.load).mock.calls.at(-1)?.[2]).toEqual(score.parts.map((p) => p.voice));
  });
});
