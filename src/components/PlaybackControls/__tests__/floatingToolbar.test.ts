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
import type { PlaybackState } from '../../../state/playbackState.ts';
import type { EngineModule, PlaybackEngine } from '../../../audio/types.ts';
import PlaybackControls from '../PlaybackControls.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;

let container: HTMLElement;
let root: Root;
let score: Score;
let view: ScoreView;
let engine: PlaybackEngine & Record<'play' | 'pause' | 'stop', ReturnType<typeof vi.fn>>;
let latest: PlaybackState = initialPlaybackState;
let onBeat: ((p: { measureIndex: number; beatIndex: number } | null) => void) | null = null;
const onImport = vi.fn();

function fakeEngine(): typeof engine {
  const fake = {
    load: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
    pause: vi.fn(),
    stop: vi.fn(),
    setTempo: vi.fn(),
    setLoop: vi.fn(),
    setMix: vi.fn(),
    setInstrument: vi.fn(),
    onBeat: vi.fn((listener: typeof onBeat) => {
      onBeat = listener;
      return () => undefined;
    }),
    onEnd: vi.fn(() => () => undefined),
    dispose: vi.fn(),
  };
  return fake as unknown as typeof engine;
}

const loadEngine = (): Promise<EngineModule> => Promise.resolve({ createEngine: () => engine });

interface HostProps {
  withImport?: boolean;
  importBusy?: boolean;
  suspended?: boolean;
}

function Host({ withImport = true, importBusy = false, suspended = false }: HostProps): ReactElement {
  const [state, dispatch] = useReducer(playbackReducer, initialPlaybackState);
  useEffect(() => {
    latest = state;
  });
  return createElement(PlaybackControls, {
    score,
    sourceScore: score,
    view,
    state,
    dispatch,
    initialMyPart: null,
    loadEngine,
    suspended,
    ...(withImport ? { onImport, importBusy } : {}),
  });
}

async function mount(props: HostProps = {}): Promise<void> {
  await act(async () => root.render(createElement(Host, props)));
}

beforeEach(async () => {
  const loaded = await loadSampleScore('alleluia');
  if (!loaded.ok) throw new Error(loaded.error.message);
  score = loaded.value;
  view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
  engine = fakeEngine();
  onBeat = null;
  onImport.mockClear();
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
});

function toolbar(): HTMLElement {
  const t = container.querySelector<HTMLElement>('[role="toolbar"]');
  if (t === null) throw new Error('no toolbar');
  return t;
}
function btn(name: string): HTMLButtonElement {
  const b = toolbar().querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  if (b === null) throw new Error(`no ${name}`);
  return b;
}
const unavailable = (b: HTMLButtonElement): boolean => b.getAttribute('aria-disabled') === 'true';
async function click(b: HTMLElement): Promise<void> {
  await act(async () => b.click());
}
function inlineButton(text: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll<HTMLButtonElement>('.transport button')).find(
    (b) => b.textContent === text,
  );
  if (found === undefined) throw new Error(`no inline ${text}`);
  return found;
}

describe('floating practice toolbar (D-059)', () => {
  it('is a labelled toolbar with named buttons, and Import is not drawn without a registered opener', async () => {
    await mount();
    expect(toolbar().getAttribute('aria-label')).toBe('Practice controls');
    expect(toolbar().classList.contains('no-print')).toBe(true);
    const names = Array.from(toolbar().querySelectorAll('button')).map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Play', 'Pause', 'Stop', 'Import a MusicXML file']);
    for (const b of Array.from(toolbar().querySelectorAll('button'))) {
      expect(b.title).not.toBe('');
      expect(b.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
    await act(async () => root.render(createElement(Host, { withImport: false })));
    expect(container.querySelector('[role="toolbar"]')).toBeNull();
    // The inline transport is still there.
    expect(container.querySelector('.transport')).not.toBeNull();
  });

  it('Play from idle creates the engine once and plays once, like the inline button', async () => {
    await mount();
    expect(unavailable(btn('Pause'))).toBe(true);
    expect(unavailable(btn('Stop'))).toBe(true);
    await click(btn('Play'));
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(engine.play).toHaveBeenCalledWith();
    expect(latest.status).toBe('playing');
    expect(unavailable(btn('Play'))).toBe(true);
    expect(unavailable(btn('Pause'))).toBe(false);
    expect(unavailable(btn('Stop'))).toBe(false);
    // An unavailable Play does nothing.
    await click(btn('Play'));
    expect(engine.play).toHaveBeenCalledTimes(1);
  });

  it('Pause keeps the position and Play resumes without a start position', async () => {
    await mount();
    await click(btn('Play'));
    act(() => onBeat?.({ measureIndex: 1, beatIndex: 2 }));
    expect(latest.position).toEqual({ measureIndex: 1, beatIndex: 2 });
    await click(btn('Pause'));
    expect(engine.pause).toHaveBeenCalledTimes(1);
    expect(engine.stop).not.toHaveBeenCalled();
    expect(latest.status).toBe('paused');
    expect(latest.position).toEqual({ measureIndex: 1, beatIndex: 2 });
    expect(unavailable(btn('Play'))).toBe(false);
    expect(unavailable(btn('Pause'))).toBe(true);
    expect(unavailable(btn('Stop'))).toBe(false);
    await click(btn('Play'));
    expect(engine.play).toHaveBeenCalledTimes(2);
    expect(engine.play).toHaveBeenLastCalledWith();
    expect(latest.status).toBe('playing');
    expect(latest.position).toEqual({ measureIndex: 1, beatIndex: 2 });
  });

  it('Stop resets to idle with no position, as the inline Stop does', async () => {
    await mount();
    await click(btn('Play'));
    act(() => onBeat?.({ measureIndex: 0, beatIndex: 1 }));
    await click(btn('Pause'));
    await click(btn('Stop'));
    expect(latest.status).toBe('idle');
    expect(latest.position).toBeNull();
    const stops = engine.stop.mock.calls.length;
    expect(unavailable(btn('Stop'))).toBe(true);
    // The inline Stop gives the same end state.
    await click(btn('Play'));
    await click(inlineButton('Stop'));
    expect(latest.status).toBe('idle');
    expect(latest.position).toBeNull();
    expect(engine.stop.mock.calls.length).toBeGreaterThan(stops);
  });

  it('inline Play/Pause and the toolbar share the one state', async () => {
    await mount();
    await click(inlineButton('Play'));
    expect(latest.status).toBe('playing');
    expect(unavailable(btn('Play'))).toBe(true);
    await click(btn('Pause'));
    expect(inlineButton('Play')).toBeDefined();
    expect(engine.play).toHaveBeenCalledTimes(1);
  });

  it('shows Play as busy and Stop available while the engine loads', async () => {
    let release: (m: EngineModule) => void = () => undefined;
    const slow = new Promise<EngineModule>((resolve) => {
      release = resolve;
    });
    function Slow(): ReactElement {
      const [state, dispatch] = useReducer(playbackReducer, initialPlaybackState);
      useEffect(() => {
    latest = state;
  });
      return createElement(PlaybackControls, {
        score, sourceScore: score, view, state, dispatch, initialMyPart: null, loadEngine: () => slow, onImport,
      });
    }
    await act(async () => root.render(createElement(Slow)));
    await click(btn('Play'));
    expect(latest.status).toBe('loading-engine');
    expect(btn('Play').getAttribute('aria-busy')).toBe('true');
    expect(unavailable(btn('Play'))).toBe(true);
    expect(unavailable(btn('Pause'))).toBe(true);
    expect(unavailable(btn('Stop'))).toBe(false);
    await act(async () => release({ createEngine: () => engine }));
    expect(latest.status).toBe('playing');
    expect(btn('Play').getAttribute('aria-busy')).toBeNull();
  });

  it('Play is available again after an error', async () => {
    engine.play.mockRejectedValueOnce(new Error('no'));
    await mount();
    await click(btn('Play'));
    expect(latest.status).toBe('error');
    expect(unavailable(btn('Play'))).toBe(false);
    expect(unavailable(btn('Stop'))).toBe(true);
  });

  it('Import calls the registered opener and is unavailable while an import runs', async () => {
    await mount();
    const inputsBefore = document.querySelectorAll('input[type="file"]').length;
    await click(btn('Import a MusicXML file'));
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('input[type="file"]').length).toBe(inputsBefore);
    expect(container.querySelector('input[type="file"]')).toBeNull();
    await mount({ importBusy: true });
    expect(unavailable(btn('Import a MusicXML file'))).toBe(true);
    await click(btn('Import a MusicXML file'));
    expect(onImport).toHaveBeenCalledTimes(1);
  });

  it('is one tab stop with arrow, Home and End keys moving focus', async () => {
    await mount();
    const buttons = Array.from(toolbar().querySelectorAll('button'));
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1]);
    const press = (key: string): void => {
      act(() => {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
    };
    act(() => buttons[0]?.focus());
    press('ArrowRight');
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, 0, -1, -1]);
    press('End');
    expect(document.activeElement).toBe(buttons[3]);
    press('ArrowRight');
    expect(document.activeElement).toBe(buttons[0]);
    press('ArrowLeft');
    expect(document.activeElement).toBe(buttons[3]);
    press('Home');
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('is hidden by class while a field that opens a keyboard has focus, and restored after blur', async () => {
    vi.useFakeTimers();
    try {
      await mount();
      const field = document.createElement('input');
      field.type = 'number';
      document.body.appendChild(field);
      act(() => field.focus());
      expect(toolbar().classList.contains('float-toolbar--keyboard')).toBe(true);
      act(() => {
        field.blur();
        vi.runAllTimers();
      });
      expect(toolbar().classList.contains('float-toolbar--keyboard')).toBe(false);
      field.remove();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('floating toolbar stylesheet contract', () => {
  const css = fs.readFileSync(`${srcDir}/App.css`, 'utf8');
  const start = css.indexOf('Floating practice toolbar (D-059)');
  const section = css.slice(start, css.indexOf('Key and printing controls', start));
  it('sits before the compact notation rules', () => {
    expect(start).toBeGreaterThan(0);
    expect(start).toBeLessThan(css.indexOf('Compact (Tonic Sol-fa) notation, D-053'));
  });
  it('is fixed, bottom-right on wide screens and centred above the safe area on phones', () => {
    expect(section).toMatch(/\.float-toolbar \{[^}]*position: fixed;[^}]*right:[^;]*;[^}]*bottom: calc\(1rem \+ env\(safe-area-inset-bottom/);
    const phone = section.slice(section.indexOf('@media (max-width: 39.99rem)'));
    expect(phone).toMatch(/left: 50%/);
    expect(phone).toMatch(/translateX\(-50%\)/);
    expect(phone).toMatch(/bottom: calc\([^)]*env\(safe-area-inset-bottom/);
    expect(phone).toMatch(/\.float-toolbar--keyboard \{[^}]*display: none/);
  });
  it('keeps targets of at least 44px, a focus ring and a reserved page bottom', () => {
    expect(section).toMatch(/\.float-toolbar__button \{[^}]*min-width: 44px;[^}]*min-height: 44px/);
    expect(section).toMatch(/\.float-toolbar__button:focus-visible \{[^}]*outline: 3px solid var\(--focus\)/);
    expect(section).toMatch(/border-radius/);
    expect(section).toMatch(/box-shadow/);
    expect(css).toMatch(/\.app--has-transport \{\s*padding-bottom: calc\(10rem \+ env\(safe-area-inset-bottom/);
    expect(css).toMatch(/\.beat \{\s*scroll-margin-bottom: calc\(9\.75rem/);
  });
  it('is hidden in print', () => {
    const print = fs.readFileSync(`${srcDir}/print/printStyles.css`, 'utf8');
    expect(print).toMatch(/\.no-print/);
  });
});

describe('leaving the Practise page (D-106, suspended)', () => {
  it('pauses playback and keeps the position when the page is hidden; showing it again does not restart', async () => {
    await mount();
    await click(btn('Play'));
    expect(latest.status).toBe('playing');
    await mount({ suspended: true });
    expect(latest.status).toBe('paused');
    expect(engine.pause).toHaveBeenCalledTimes(1);
    expect(engine.stop).not.toHaveBeenCalled();
    await mount({ suspended: false });
    expect(latest.status).toBe('paused'); // Play on return continues; nothing starts by itself
    expect(engine.play).toHaveBeenCalledTimes(1);
  });
  it('does nothing when it is hidden while stopped', async () => {
    await mount();
    await mount({ suspended: true });
    expect(latest.status).toBe('idle');
    expect(engine.pause).not.toHaveBeenCalled();
  });
});
