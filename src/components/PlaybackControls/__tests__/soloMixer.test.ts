// @vitest-environment happy-dom
import { createElement, act, useEffect, useReducer } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closedScore } from '../../../presentation/__tests__/controlNameFixtures.ts';
import { solfaForScore } from '../../../music/solfa/convert.ts';
import type { Score } from '../../../music/types.ts';
import { partGains } from '../../../audio/mix.ts';
import { DEFAULT_CONVENTIONS } from '../../../presentation/conventions.ts';
import { buildScoreView } from '../../../presentation/scoreViewModel.ts';
import type { ScoreView } from '../../../presentation/scoreViewModel.ts';
import { initialPlaybackState, playbackReducer } from '../../../state/playbackState.ts';
import type { PlaybackState } from '../../../state/playbackState.ts';
import type { EngineModule, PartMixState, PlaybackEngine } from '../../../audio/types.ts';
import PlaybackControls from '../PlaybackControls.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let score: Score;
let view: ScoreView;
let latest: PlaybackState = initialPlaybackState;
const setMix = vi.fn<(states: PartMixState[], myPart: number | null) => void>();
const setTempo = vi.fn();
const play = vi.fn(() => Promise.resolve());
const stop = vi.fn();

const engine = {
  load: vi.fn(),
  play,
  pause: vi.fn(),
  stop,
  setTempo,
  setLoop: vi.fn(),
  setMix,
  setInstrument: vi.fn(),
  onBeat: vi.fn(() => () => undefined),
  onEnd: vi.fn(() => () => undefined),
  dispose: vi.fn(),
} as unknown as PlaybackEngine;
const loadEngine = (): Promise<EngineModule> => Promise.resolve({ createEngine: () => engine });

function Host(): ReactElement {
  const [state, dispatch] = useReducer(playbackReducer, initialPlaybackState);
  useEffect(() => {
    latest = state;
  });
  return createElement(PlaybackControls, { score, sourceScore: score, view, state, dispatch, initialMyPart: null, loadEngine });
}

beforeEach(async () => {
  score = closedScore();
  view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
  for (const fn of [setMix, setTempo, play, stop]) fn.mockClear();
  class FakeContext {
    state = 'running';
    resume = (): Promise<void> => Promise.resolve();
    close = (): Promise<void> => Promise.resolve();
  }
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Host)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const mixer = (): HTMLElement => {
  const m = container.querySelector<HTMLElement>('.mixer__parts');
  if (m === null) throw new Error('no mixer');
  return m;
};
const soloButtons = (): HTMLButtonElement[] => Array.from(mixer().querySelectorAll<HTMLButtonElement>('button'));
const pressed = (): boolean[] => soloButtons().map((b) => b.getAttribute('aria-pressed') === 'true');
const click = (i: number): Promise<void> => act(async () => soloButtons()[i]?.click());
const lastGains = (): number[] => {
  const call = setMix.mock.calls.at(-1);
  if (call === undefined) throw new Error('setMix not called');
  return partGains(call[0], call[1]);
};
const transportPlay = (): HTMLButtonElement => {
  const b = container.querySelector<HTMLButtonElement>('.transport .pb-button--primary');
  if (b === null) throw new Error('no play');
  return b;
};

const start = (): Promise<void> => act(async () => transportPlay().click());

describe('part mixer: voice names (D-096)', () => {
  it('shows Soprano, Alto, Tenor, Bass with accessible names "Solo <voice>"', () => {
    expect(soloButtons().map((b) => b.textContent)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    expect(soloButtons().map((b) => b.getAttribute('aria-label'))).toEqual(['Solo Soprano', 'Solo Alto', 'Solo Tenor', 'Solo Bass']);
    expect(container.textContent).not.toContain('Solo on');
    const mine = Array.from(container.querySelectorAll('.mixer__mine button')).map((b) => b.textContent);
    expect(mine).toEqual(['✓ All parts', 'Soprano', 'Alto', 'Tenor', 'Bass']);
  });

  it('shows a check mark before the name and aria-pressed when a voice is soloed', async () => {
    await click(0);
    expect(soloButtons()[0]?.textContent).toBe('✓ Soprano');
    expect(soloButtons()[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(soloButtons()[0]?.getAttribute('aria-label')).toBe('Solo Soprano');
    expect(soloButtons()[1]?.textContent).toBe('Alto');
    await click(0);
    expect(soloButtons()[0]?.textContent).toBe('Soprano');
  });

  it('isolates the voice each button names', async () => {
    await start();
    for (const [name, index] of [['Soprano', 0], ['Alto', 1], ['Tenor', 2], ['Bass', 3]] as const) {
      const button = soloButtons().find((b) => b.getAttribute('aria-label') === `Solo ${name}`);
      expect(button).toBeDefined();
      await act(async () => button?.click());
      expect(lastGains()).toEqual([0, 1, 2, 3].map((i) => (i === index ? 1 : 0)));
      await act(async () => button?.click());
      expect(lastGains()).toEqual([1, 1, 1, 1]);
    }
  });
});

describe('part mixer: Solo only (D-063)', () => {
  it('has one Solo button per part and no Mute button', () => {
    const count = score.parts.length;
    expect(soloButtons()).toHaveLength(count);
    expect(count).toBe(4);
    expect(mixer().getAttribute('aria-label')).toBe('Solo');
    for (const b of soloButtons()) expect(b.getAttribute('aria-label')).toMatch(/^Solo /);
    expect(container.textContent).not.toMatch(/Mute/i);
    expect(container.querySelector('[aria-label^="Mute"]')).toBeNull();
  });

  it('is a multi-select: pressing a second Solo keeps the first, pressing again clears only that one', async () => {
    await click(0);
    await click(2);
    expect(pressed().slice(0, 3)).toEqual([true, false, true]);
    await click(1);
    expect(pressed().slice(0, 3)).toEqual([true, true, true]);
    await click(2);
    expect(pressed().slice(0, 3)).toEqual([true, true, false]);
  });

  it('plays all parts with no solo, only the soloed parts otherwise, and all again once cleared', async () => {
    const n = score.parts.length;
    await start();
    await click(1);
    expect(lastGains()).toEqual(Array.from({ length: n }, (_, i) => (i === 1 ? 1 : 0)));
    await click(3);
    expect(lastGains()).toEqual(Array.from({ length: n }, (_, i) => (i === 1 || i === 3 ? 1 : 0)));
    await click(1);
    expect(lastGains()).toEqual(Array.from({ length: n }, (_, i) => (i === 3 ? 1 : 0)));
    await click(3);
    expect(lastGains()).toEqual(Array.from({ length: n }, () => 1));
  });

  it('gives the engine the solos chosen before Play when it is created', async () => {
    await click(0);
    await click(2);
    await start();
    const n = score.parts.length;
    expect(lastGains()).toEqual(Array.from({ length: n }, (_, i) => (i === 0 || i === 2 ? 1 : 0)));
  });

  it('applies solo changes while playing without stopping, restarting or changing tempo', async () => {
    await start();
    expect(latest.status).toBe('playing');
    expect(play).toHaveBeenCalledTimes(1);
    const tempoCalls = setTempo.mock.calls.length;
    const before = setMix.mock.calls.length;
    await click(0);
    await click(1);
    await click(0);
    await click(1);
    expect(setMix.mock.calls.length).toBeGreaterThan(before);
    expect(latest.status).toBe('playing');
    expect(play).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    expect(setTempo.mock.calls.length).toBe(tempoCalls);
    expect(latest.tempo).toBe(80);
    expect(lastGains().every((g) => g === 1)).toBe(true);
  });

  it('syncs My part with solo: choosing a part solos only it, and solo changes update My part', async () => {
    await start();
    const mine = (): HTMLButtonElement[] => Array.from(container.querySelectorAll<HTMLButtonElement>('.mixer__mine button'));
    await act(async () => mine()[2]?.click()); // mine()[0] is "All parts"; [2] is the second part
    expect(latest.myPart).toBe(1);
    expect(pressed()).toEqual([false, true, false, false]);
    expect(lastGains()).toEqual([0, 1, 0, 0]);
    await click(0);
    expect(latest.myPart).toBeNull();
    expect(mine().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'false', 'false']);
    expect(lastGains()).toEqual([1, 1, 0, 0]);
    await click(1);
    expect(latest.myPart).toBe(0);
    expect(mine()[1]?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => mine()[0]?.click());
    expect(latest.myPart).toBeNull();
    expect(pressed()).toEqual([false, false, false, false]);
    expect(mine()[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(lastGains()).toEqual([1, 1, 1, 1]);
  });
});
