// Web Audio engine (playback spec Req 4; D-012, D-013, D-036 item 9).
// Load this module only through `await import('./audio/engine.ts')` when Play is first pressed.
// It owns the AudioContext, a master gain and one gain node per part, and runs the lookahead
// scheduler against the audio clock.
import { partGains } from './mix.ts';
import { createScheduler } from './scheduler.ts';
import { playNote } from './synthesiser.ts';
import type { NoteHandle } from './synthesiser.ts';
import type { BeatPosition, LoopRange, PartMixState, PlaybackEngine, Scheduler, ScheduledNote, Timeline } from './types.ts';

const MASTER_GAIN = 0.8;
/** Time constant of the gain ramp when the mix changes. */
const MIX_RAMP = 0.02;
export const UNAVAILABLE_MESSAGE = 'This browser does not support Web Audio, so playback is not available. The score still works.';

interface WebAudioWindow {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

function audioContextClass(): typeof AudioContext | null {
  const source: WebAudioWindow = window;
  return source.AudioContext ?? source.webkitAudioContext ?? null;
}

/** Throws an Error with a user-readable message when Web Audio is missing. Creates no AudioContext yet. */
export function createEngine(): PlaybackEngine {
  const found = audioContextClass();
  if (found === null) throw new Error(UNAVAILABLE_MESSAGE);
  const ContextClass: typeof AudioContext = found;

  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let partNodes: GainNode[] = [];
  let scheduler: Scheduler | null = null;
  let timeline: Timeline | null = null;
  let partCount = 0;
  let tempo = 80;
  let loop: LoopRange | null = null;
  let mix: { states: PartMixState[]; myPart: number | null } = { states: [], myPart: null };
  let handles: NoteHandle[] = [];
  let disposed = false;
  const beatListeners = new Set<(position: BeatPosition | null) => void>();
  const endListeners = new Set<() => void>();

  function applyMix(): void {
    if (ctx === null) return;
    const gains = partGains(mix.states, mix.myPart);
    partNodes.forEach((node, index) => {
      node.gain.setTargetAtTime(gains[index] ?? 1, ctx?.currentTime ?? 0, MIX_RAMP);
    });
  }

  function cancelAll(): void {
    const now = ctx?.currentTime ?? 0;
    for (const handle of handles) handle.stop(now);
    handles = [];
  }

  function schedule(note: ScheduledNote): void {
    const node = partNodes[note.partIndex];
    if (ctx === null || node === undefined) return;
    const now = ctx.currentTime;
    handles = handles.filter((h) => h.endTime > now);
    handles.push(playNote(ctx, node, note.frequency, note.startTime, note.duration));
  }

  function buildScheduler(): void {
    if (ctx === null || timeline === null) return;
    const audio = ctx;
    scheduler = createScheduler({
      timeline,
      clock: { now: () => audio.currentTime },
      sink: { schedule, cancelAll },
      setTimer: (callback, delayMs) => window.setTimeout(callback, delayMs),
      clearTimer: (handle) => {
        if (typeof handle === 'number') window.clearTimeout(handle);
      },
      tempo,
      onBeat: (position) => {
        for (const listener of [...beatListeners]) listener(position);
      },
      onEnd: () => {
        for (const listener of [...endListeners]) listener();
      },
    });
    scheduler.setLoop(loop);
  }

  function buildNodes(): void {
    if (ctx === null || master === null) return;
    for (const node of partNodes) node.disconnect();
    partNodes = [];
    for (let i = 0; i < partCount; i++) {
      const node = ctx.createGain();
      node.connect(master);
      partNodes.push(node);
    }
    applyMix();
  }

  function ensureContext(): AudioContext {
    if (ctx !== null) return ctx;
    ctx = new ContextClass();
    master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(ctx.destination);
    buildNodes();
    buildScheduler();
    return ctx;
  }

  return {
    load(next: Timeline, count: number): void {
      scheduler?.stop();
      cancelAll();
      timeline = next;
      partCount = count;
      if (ctx !== null) {
        buildNodes();
        buildScheduler();
      }
    },

    async play(fromBeat?: number): Promise<void> {
      if (disposed) return;
      const audio = ensureContext();
      // Resume inside the user's gesture; browsers start the context suspended.
      if (audio.state !== 'running') await audio.resume();
      if (disposed) return;
      scheduler?.play(fromBeat);
    },

    pause(): void {
      scheduler?.pause();
      cancelAll();
    },

    stop(): void {
      scheduler?.stop();
      cancelAll();
    },

    setTempo(bpm: number): void {
      tempo = bpm;
      scheduler?.setTempo(bpm);
    },

    setLoop(range: LoopRange | null): void {
      loop = range;
      scheduler?.setLoop(range);
    },

    setMix(states: PartMixState[], myPart: number | null): void {
      mix = { states, myPart };
      applyMix();
    },

    onBeat(listener: (position: BeatPosition | null) => void): () => void {
      beatListeners.add(listener);
      return () => {
        beatListeners.delete(listener);
      };
    },

    onEnd(listener: () => void): () => void {
      endListeners.add(listener);
      return () => {
        endListeners.delete(listener);
      };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      scheduler?.stop();
      cancelAll();
      beatListeners.clear();
      endListeners.clear();
      scheduler = null;
      const closing = ctx;
      ctx = null;
      master = null;
      partNodes = [];
      if (closing !== null) void closing.close().catch(() => undefined);
    },
  };
}
