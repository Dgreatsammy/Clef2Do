// @vitest-environment happy-dom
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MelodyRecorder from '../MelodyRecorder/MelodyRecorder.tsx';
import type { RecorderDeps } from '../MelodyRecorder/MelodyRecorder.tsx';
import { RecorderError } from '../../transcribe/recorder.ts';
import type { ActiveRecorder } from '../../transcribe/recorder.ts';
import { concat, note, SR } from '../../transcribe/__tests__/signals.ts';
import type { PlaybackEngine, Timeline } from '../../audio/types.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:fake', revokeObjectURL: () => undefined }));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const tune = concat([note(60, 0.5), note(64, 0.5), note(67, 0.5)]);

function makeDeps(overrides: Partial<RecorderDeps> = {}): { deps: RecorderDeps; cancel: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> } {
  const cancel = vi.fn();
  const recorder: ActiveRecorder = { stop: () => Promise.resolve({ blob: new Blob(['x']) }), cancel };
  const start = vi.fn(() => Promise.resolve(recorder));
  const deps: RecorderDeps = {
    start,
    decode: () => Promise.resolve({ samples: tune, sampleRate: SR }),
    loadEngine: () => Promise.reject(new Error('engine not expected')),
    ...overrides,
  };
  return { deps, cancel, start };
}

const button = (label: string): HTMLButtonElement => {
  const found = [...container.querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label);
  if (found === undefined) throw new Error(`no button ${label}`);
  return found;
};
const status = (): string => container.querySelector('[role=status]')?.textContent ?? '';
const flush = (ms = 30): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const selectValue = (label: string): string => container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!.value;

async function render(deps: RecorderDeps, onUseMelody: (file: File) => void = () => undefined): Promise<void> {
  await act(async () => root.render(createElement(MelodyRecorder, { deps, onUseMelody })));
}
async function record(): Promise<void> {
  await act(async () => button('Start Recording').click());
  await act(async () => {
    button('Stop Recording').click();
    await flush();
  });
}
function choose(label: string, value: string): void {
  const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('MelodyRecorder: recording state and permission', () => {
  it('does not record or ask for the microphone on its own', async () => {
    const { deps, start } = makeDeps();
    await render(deps);
    await act(async () => flush());
    expect(start).not.toHaveBeenCalled();
    expect(status()).toBe('Not recording.');
    expect(button('Start Recording').disabled).toBe(false);
    expect(button('Stop Recording').disabled).toBe(true);
    expect(container.textContent).toContain('never uploaded');
    expect(container.textContent).toContain('will ask for microphone permission');
  });

  it('shows a clear recording state while recording and releases the microphone on unmount', async () => {
    const { deps, cancel } = makeDeps();
    await render(deps);
    await act(async () => button('Start Recording').click());
    expect(status()).toContain('Recording');
    expect(button('Start Recording').disabled).toBe(true);
    expect(button('Stop Recording').disabled).toBe(false);
    act(() => root.unmount());
    expect(cancel).toHaveBeenCalled();
    root = createRoot(container);
  });

  it.each([
    ['denied', 'Microphone access was blocked.'],
    ['no-device', 'No microphone was found.'],
    ['busy', 'The microphone could not be started.'],
    ['unsupported', 'This browser cannot record'],
  ] as const)('shows a readable alert for %s and allows trying again', async (code, text) => {
    const message =
      code === 'denied' ? 'Microphone access was blocked. Allow it.' : code === 'no-device' ? 'No microphone was found. Connect one.' : code === 'busy' ? 'The microphone could not be started. Close other apps.' : 'This browser cannot record here.';
    const { deps } = makeDeps({ start: () => Promise.reject(new RecorderError(code, message)) });
    await render(deps);
    await act(async () => button('Start Recording').click());
    expect(container.querySelector('[role=alert]')?.textContent).toContain(text);
    expect(status()).toBe('Not recording.');
    expect(button('Start Recording').disabled).toBe(false);
  });

  it('shows the real error when the recorder fails before Stop and returns to idle', async () => {
    let report: ((error: Error) => void) | undefined;
    const { deps, start } = makeDeps();
    start.mockImplementation((onFailure: (error: Error) => void) => {
      report = onFailure;
      return Promise.resolve({ stop: () => Promise.reject(new Error('unused')), cancel: vi.fn() });
    });
    await render(deps);
    await act(async () => button('Start Recording').click());
    expect(status()).toContain('Recording');
    await act(async () => report?.(new RecorderError('error', 'The microphone stopped recording.')));
    expect(container.querySelector('[role=alert]')?.textContent).toContain('The microphone stopped recording.');
    expect(status()).toBe('Not recording.');
    expect(button('Start Recording').disabled).toBe(false);
  });

  it('shows a generic message for an unexpected failure', async () => {
    const { deps } = makeDeps({ start: () => Promise.reject('weird') });
    await render(deps);
    await act(async () => button('Start Recording').click());
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Something went wrong');
  });

  it('reports an unreadable recording', async () => {
    const { deps } = makeDeps({ decode: () => Promise.reject(new RecorderError('error', 'The recording could not be read. Please record again.')) });
    await render(deps);
    await record();
    expect(container.querySelector('[role=alert]')?.textContent).toContain('could not be read');
    expect(button('Start Recording').disabled).toBe(false);
  });
});

describe('MelodyRecorder: transcription and correction', () => {
  it('lists the detected notes, offers recording playback and correction controls', async () => {
    const { deps } = makeDeps();
    await render(deps);
    await record();
    expect(status()).toContain('Check the notes');
    expect(container.querySelector('audio')?.getAttribute('src')).toBe('blob:fake');
    expect(container.querySelectorAll('.melody__note')).toHaveLength(3);
    expect([1, 2, 3].map((n) => selectValue(`Pitch of note ${String(n)}`))).toEqual(['60', '64', '67']);
    expect(selectValue('Length of note 1')).toBe('4');
  });

  it('edits pitch and length, adds and deletes notes', async () => {
    const { deps } = makeDeps();
    await render(deps);
    await record();
    choose('Pitch of note 1', '62');
    expect(selectValue('Pitch of note 1')).toBe('62');
    act(() => button('Raise note 1 by a semitone').click());
    expect(selectValue('Pitch of note 1')).toBe('63');
    act(() => button('Lower note 2 by a semitone').click());
    expect(selectValue('Pitch of note 2')).toBe('63');
    choose('Length of note 3', '8');
    expect(selectValue('Length of note 3')).toBe('8');
    choose('Pitch of note 2', 'rest');
    expect(selectValue('Pitch of note 2')).toBe('rest');
    expect(button('Raise note 2 by a semitone').disabled).toBe(true);
    act(() => button('Add a note after note 3').click());
    expect(container.querySelectorAll('.melody__note')).toHaveLength(4);
    act(() => button('Delete note 1').click());
    expect(container.querySelectorAll('.melody__note')).toHaveLength(3);
    act(() => button('All notes up an octave').click());
    // After the delete the list is: rest, G4 (now a half note), G4 copy.
    expect(selectValue('Pitch of note 1')).toBe('rest');
    expect(selectValue('Pitch of note 2')).toBe('79');
    expect(selectValue('Pitch of note 3')).toBe('79');
  });

  it('opens the edited melody as a MusicXML file for the normal import', async () => {
    const { deps } = makeDeps();
    const onUse = vi.fn<(file: File) => void>();
    await render(deps, onUse);
    await record();
    choose('Pitch of note 1', '62');
    act(() => button('Open in score').click());
    expect(onUse).toHaveBeenCalledTimes(1);
    const file = onUse.mock.calls[0]![0];
    expect(file.name).toBe('sung-melody.musicxml');
    const text = await file.text();
    expect(text).toContain('<score-partwise');
    expect(text.match(/<step>(\w)<\/step>/g)?.slice(0, 3)).toEqual(['<step>D</step>', '<step>E</step>', '<step>G</step>']);
  });

  it('says so when nothing is found, in silence, and still allows a retry and adding a note', async () => {
    const { deps } = makeDeps({ decode: () => Promise.resolve({ samples: new Float32Array(SR), sampleRate: SR }) });
    await render(deps);
    await record();
    expect(status()).toContain('No notes were found');
    expect(container.textContent).toContain('Try a higher sensitivity');
    expect(button('Open in score').disabled).toBe(true);
    expect(button('Download MusicXML').disabled).toBe(true);
    act(() => button('Add a note').click());
    expect(container.querySelectorAll('.melody__note')).toHaveLength(1);
    expect(button('Open in score').disabled).toBe(false);
  });

  it('finds notes again at the chosen sensitivity and discards edits', async () => {
    const { deps } = makeDeps();
    await render(deps);
    await record();
    act(() => button('Delete note 1').click());
    expect(container.querySelectorAll('.melody__note')).toHaveLength(2);
    act(() => button('Find notes again').click());
    expect(container.querySelectorAll('.melody__note')).toHaveLength(3);
  });

  it('discard returns to the start with no recording kept', async () => {
    const { deps } = makeDeps();
    await render(deps);
    await record();
    act(() => button('Discard recording').click());
    expect(container.querySelector('audio')).toBeNull();
    expect(container.querySelector('.melody__notes')).toBeNull();
    expect(status()).toBe('Not recording.');
  });
});

describe('MelodyRecorder: listening to the captured melody', () => {
  function fakeEngine(): { engine: PlaybackEngine; load: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn>; loaded: () => Timeline | undefined } {
    let timeline: Timeline | undefined;
    const load = vi.fn((t: Timeline) => {
      timeline = t;
    });
    const play = vi.fn(() => Promise.resolve());
    const dispose = vi.fn();
    const engine = {
      load, play, dispose, stop: vi.fn(), pause: vi.fn(), setTempo: vi.fn(), setLoop: vi.fn(), setMix: vi.fn(), setInstrument: vi.fn(),
      onBeat: () => () => undefined, onEnd: () => () => undefined,
    } as unknown as PlaybackEngine;
    return { engine, load, play, dispose, loaded: () => timeline };
  }

  it('plays the notes through the existing engine and can stop', async () => {
    const e = fakeEngine();
    vi.stubGlobal('AudioContext', class { resume = () => Promise.resolve(); close = () => Promise.resolve(); });
    const { deps } = makeDeps({ loadEngine: () => Promise.resolve({ createEngine: () => e.engine }) });
    await render(deps);
    await record();
    await act(async () => button('Play melody').click());
    expect(e.load).toHaveBeenCalledTimes(1);
    expect(e.loaded()!.parts[0]!.notes).toHaveLength(3);
    expect(e.play).toHaveBeenCalled();
    act(() => button('Stop melody').click());
    expect(e.dispose).toHaveBeenCalled();
    expect(container.textContent).toContain('Play melody');
  });

  it('shows a message when Web Audio is missing', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const { deps } = makeDeps();
    await render(deps);
    await record();
    await act(async () => button('Play melody').click());
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Web Audio');
  });
});

describe('MelodyRecorder: tonic sol-fa for the transcription (D-067)', () => {
  const sol = (): string[] => [...container.querySelectorAll('.melody__sol')].map((e) => e.textContent ?? '');
  const summary = (): string[] => [...container.querySelectorAll('.melody__token')].map((e) => e.textContent ?? '');
  const names = (): string => container.querySelector('.melody__names')?.textContent ?? '';
  const keyLabel = (): string => container.querySelector('[data-testid=key-label]')?.textContent ?? '';
  const pitches = (): string[] => [1, 2, 3].map((n) => selectValue(`Pitch of note ${String(n)}`));
  const lengths = (): string[] => [1, 2, 3].map((n) => selectValue(`Length of note ${String(n)}`));

  it('shows the intro copy: purpose, steps, privacy, and harmony only as a planned extension', async () => {
    const { deps } = makeDeps();
    await render(deps);
    const text = container.textContent ?? '';
    expect(container.querySelector('h2')?.textContent).toBe('Turn your singing into tonic sol-fa');
    expect(text).toContain('Sing, discover your notes, and harmonize.');
    expect([...container.querySelectorAll('.melody__intro-list li strong')].map((e) => e.textContent)).toEqual([
      'Sing or hum:', 'Discover the notes:', 'Get your tonic sol-fa:', 'Practise your melody:', 'Explore harmony:',
    ]);
    expect(text).toContain('Do, Re, Mi, Fa, Sol, La, Ti notation');
    expect(text).toContain('SATB harmony generation is a planned extension.');
    expect(text).toContain('It is never uploaded, and recording works offline.');
    expect(text).toContain('Start by singing one note at a time, with a short pause between notes.');
    expect(text).not.toMatch(/generates? (alto|harmony)/i);
  });

  it('shows the detected pitch names and the sol-fa together, with the key marked as not confirmed', async () => {
    const { deps } = makeDeps();
    await render(deps);
    await record();
    expect(sol()).toEqual(['d', 'm', 's']);
    expect(summary()).toEqual(['d', 'm', 's']);
    expect(names()).toBe('C4 E4 G4');
    expect(keyLabel()).toBe('No sharps or flats · mode not specified · Do = C');
    const hint = container.querySelector('[role=note]')?.textContent ?? '';
    expect(hint).toContain('Choose your key to confirm it');
    expect(hint).toContain('Do is placed on the tonic of the suggested key signature.');
    expect(hint).not.toMatch(/major key/);
    // The two sol-fa summaries are announced as groups, not as unlabeled paragraphs.
    expect(container.querySelector('.melody__solfa')?.getAttribute('role')).toBe('group');
    expect(container.querySelector('.melody__names')?.getAttribute('role')).toBe('group');
    expect(selectValue('Key of the melody')).toBe('unconfirmed');
  });

  it('changing the key updates the sol-fa and nothing about the recorded notes', async () => {
    const { deps } = makeDeps();
    await render(deps);
    await record();
    const pitchesBefore = pitches();
    const lengthsBefore = lengths();
    const noteCount = container.querySelectorAll('.melody__note').length;

    choose('Key of the melody', 'major:-3'); // E flat major: C E G are not d m s
    expect(keyLabel()).toBe('E♭ major · Do = E♭');
    expect(sol()).not.toEqual(['d', 'm', 's']);
    expect(container.querySelector('[role=note]')).toBeNull();
    expect(names()).toBe('C4 E4 G4');

    choose('Key of the melody', 'minor:0');
    expect(keyLabel()).toBe('A minor · Do = A');
    expect(sol().map((x) => x.replace(/[',]+$/, ''))).toEqual(['moh', 's', 'toh']);

    choose('Key of the melody', 'major:1'); // G major
    expect(sol().map((x) => x.replace(/[',]+$/, ''))).toEqual(['f', 'l', 'd']);

    expect(pitches()).toEqual(pitchesBefore);
    expect(lengths()).toEqual(lengthsBefore);
    expect(container.querySelectorAll('.melody__note')).toHaveLength(noteCount);

    // Back to the shared C reading.
    choose('Key of the melody', 'major:0');
    expect(sol()).toEqual(['d', 'm', 's']);
    expect(keyLabel()).toBe('C major · Do = C');
  });

  it('in D minor a C♯ is spelled C♯ and read as t (the key picks the spelling, the pitch stays)', async () => {
    const { deps } = makeDeps();
    await render(deps);
    await record();
    choose('Key of the melody', 'minor:-1'); // D minor
    expect(keyLabel()).toBe('D minor · Do = D');
    choose('Pitch of note 2', '61'); // C#4
    expect(selectValue('Pitch of note 2')).toBe('61');
    expect(names()).toContain('C♯4');
    expect(sol()[1]).toMatch(/^t[',]*$/);
    const option = container.querySelector<HTMLSelectElement>('select[aria-label="Pitch of note 2"]')!;
    expect(option.options[option.selectedIndex]?.text).toBe('C♯4');
  });

  it('editing a note updates its sol-fa and pitch name at once, in the chosen key', async () => {
    const { deps } = makeDeps();
    await render(deps);
    await record();
    choose('Key of the melody', 'major:0');
    choose('Pitch of note 2', '62'); // D4
    expect(sol()).toEqual(['d', 'r', 's']);
    expect(names()).toBe('C4 D4 G4');
    act(() => button('Raise note 2 by a semitone').click()); // D#4
    expect(sol()).toEqual(['d', 'ri', 's']);
    choose('Pitch of note 3', '72');
    expect(sol()).toEqual(['d', 'ri', "d'"]); // median 63: C4 is the nearest Do
    choose('Pitch of note 1', 'rest');
    expect(sol()[0]).toBe('_');
    expect(names()).toBe('rest D♯4 C5');
    // The sounding notes are now D#4 and C5 (median 67.5), so C5 is the nearest Do and is unmarked (D-058).
    expect(sol()).toEqual(['_', 'ri,', 'd']);
    // Length edits keep the pitches and the sol-fa.
    choose('Length of note 3', '8');
    expect(sol()).toEqual(['_', 'ri,', 'd']);
  });

  it('carries the confirmed key into the score file, and a guessed key without a mode', async () => {
    const { deps } = makeDeps();
    const onUse = vi.fn<(file: File) => void>();
    await render(deps, onUse);
    await record();
    act(() => button('Open in score').click());
    expect(await onUse.mock.calls[0]![0].text()).not.toContain('<mode>');
    choose('Key of the melody', 'minor:0');
    act(() => button('Open in score').click());
    expect(await onUse.mock.calls[1]![0].text()).toContain('<key><fifths>0</fifths><mode>minor</mode></key>');
  });

  it('asks for the key again after a new recording and clears it on discard', async () => {
    const { deps } = makeDeps();
    await render(deps);
    await record();
    choose('Key of the melody', 'major:0');
    act(() => button('Discard recording').click());
    await record();
    expect(selectValue('Key of the melody')).toBe('unconfirmed');
  });
});
