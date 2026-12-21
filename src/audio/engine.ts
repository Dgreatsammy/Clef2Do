// Web Audio engine (playback spec Req 4; D-012, D-013, D-036 item 9).
// Load this module only through `await import('./audio/engine.ts')` when Play is first pressed.
// It uses the AudioContext it is given (created and resumed in the click handler, see context.ts),
// a master gain and one gain node per part, and runs the lookahead scheduler against the audio clock.
import { partGains } from './mix.ts';
import { createScheduler } from './scheduler.ts';
import { playOrganNote } from './organ.ts';
import { playNote } from './synthesiser.ts';
import type { NoteHandle } from './synthesiser.ts';
import type { ChoirVoice } from './choirVoice.ts';
import type { BeatPosition, ChoirVowel, InstrumentId, LoopRange, PartMixState, PartVoice, PlaybackEngine, Scheduler, ScheduledNote, Timeline } from './types.ts';

/**
 * Choir Voice (D-105), Choir Voice 2 (trial) and Choir Samples (trial) are separate chunks: each is fetched the first
 * time that instrument is chosen. All expose the same two functions.
 */
type ChoirId = 'choir-voice' | 'choir-voice-2' | 'choir-samples';
type ChoirModule = Pick<typeof import('./choirVoice.ts'), 'chooseVoiceType' | 'createChoirVoice'>;
const isChoir = (id: InstrumentId): id is ChoirId => id === 'choir-voice' || id === 'choir-voice-2' || id === 'choir-samples';
const loadChoirModule = (id: ChoirId): Promise<ChoirModule> => {
  if (id === 'choir-voice-2') return import('./choirVoice2.ts');
  // Choir Samples: the chunk is small, the recordings (one file) are fetched and decoded here, once, before it counts as loaded.
  if (id === 'choir-samples') return import('./choirSamples.ts').then(async (module) => (await module.loadChoirSamples(), module));
  return import('./choirVoice.ts');
};

const MASTER_GAIN = 0.8;
/** Time constant of the gain ramp when the mix changes. */
const MIX_RAMP = 0.02;

/**
 * Builds the engine on an AudioContext created and resumed by the caller inside the Play click
 * (iOS Safari unlocks audio only from a user gesture, which would be lost across the lazy import).
 * The engine owns the context from here on and closes it in dispose().
 */
export function createEngine(context: AudioContext): PlaybackEngine {
  let ctx: AudioContext | null = context;
  let master: GainNode | null = context.createGain();
  master.gain.value = MASTER_GAIN; // set directly: no fade-in from silence at creation
  master.connect(context.destination);

  let partNodes: GainNode[] = [];
  /** True until the first mix is applied to the current part nodes; that one is set without a ramp. */
  let nodesFresh = true;
  let scheduler: Scheduler | null = null;
  let timeline: Timeline | null = null;
  let partCount = 0;
  let tempo = 80;
  let loop: LoopRange | null = null;
  let mix: { states: PartMixState[]; myPart: number | null } = { states: [], myPart: null };
  /** The voice used for notes scheduled now. Choir Voice is adopted only once its chunk has loaded. */
  let instrument: InstrumentId = 'default';
  let requested: InstrumentId = 'default';
  let vowel: ChoirVowel = 'ah';
  let partVoices: readonly PartVoice[] = [];
  const choirModules: Partial<Record<ChoirId, ChoirModule>> = {};
  const choirLoading: Partial<Record<ChoirId, Promise<void>>> = {};
  let choir: ChoirVoice | null = null;
  /** Which choir voice `choir` is. */
  let choirId: ChoirId | null = null;
  let handles: NoteHandle[] = [];
  let disposed = false;
  const beatListeners = new Set<(position: BeatPosition | null) => void>();
  const endListeners = new Set<() => void>();

  /** Initial values are written directly; later changes ramp with setTargetAtTime to avoid clicks. */
  function applyMix(immediate: boolean): void {
    if (ctx === null) return;
    const gains = partGains(mix.states, mix.myPart);
    partNodes.forEach((node, index) => {
      const target = gains[index] ?? 1;
      if (immediate) node.gain.value = target;
      else node.gain.setTargetAtTime(target, ctx?.currentTime ?? 0, MIX_RAMP);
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
    if (isChoir(instrument) && choir !== null) {
      handles.push(choir.play(note.partIndex, note.frequency, note.startTime, note.duration));
      return;
    }
    const voice = instrument === 'pipe-organ' ? playOrganNote : playNote;
    handles.push(voice(ctx, node, note.frequency, note.startTime, note.duration));
  }

  function buildScheduler(): void {
    if (ctx === null || timeline === null) return;
    const audio = ctx;
    scheduler = createScheduler({
      timeline,
      clock: { now: () => audio.currentTime },
      sink: { schedule, cancelAll },
      setTimer: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
      clearTimer: (handle) => {
        if (typeof handle === 'number') globalThis.clearTimeout(handle);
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
    nodesFresh = true;
    applyMix(true);
    rebuildChoir();
  }

  /** One formant bank per part, feeding that part's gain node, only while Choir Voice is the selected instrument. */
  function rebuildChoir(): void {
    choir?.dispose();
    choir = null;
    choirId = null;
    const module = isChoir(requested) ? choirModules[requested] : undefined;
    if (module === undefined || ctx === null || timeline === null) return;
    const types = partNodes.map((_, index) =>
      module.chooseVoiceType(partVoices[index], timeline?.parts[index]?.notes.map((n) => n.frequency) ?? []),
    );
    choir = module.createChoirVoice(ctx, partNodes, types, vowel);
    choirId = requested as ChoirId;
  }

  /**
   * Loads the Choir Voice chunk once. If it cannot be fetched the selection stays Choir Voice (the user's
   * choice is not changed) and the next call tries the import again; the caller decides what to play meanwhile.
   */
  function ensureChoir(id: ChoirId): Promise<void> {
    if (choirModules[id] !== undefined) return Promise.resolve();
    const pending =
      choirLoading[id] ??
      loadChoirModule(id).then(
        (module) => {
          choirModules[id] = module;
          delete choirLoading[id];
          if (!disposed) rebuildChoir();
        },
        () => {
          delete choirLoading[id];
        },
      );
    choirLoading[id] = pending;
    return pending;
  }

  /** Switching away from Choir Voice drops its banks (and their vibrato oscillators), so no idle work remains. */
  function releaseChoir(): void {
    choir?.dispose();
    choir = null;
    choirId = null;
  }

  return {
    load(next: Timeline, count: number, voices?: readonly PartVoice[]): void {
      scheduler?.stop();
      cancelAll();
      timeline = next;
      partCount = count;
      partVoices = voices ?? [];
      buildNodes();
      buildScheduler();
    },

    async play(fromBeat?: number): Promise<void> {
      if (disposed) return;
      // The caller has already called resume() in the gesture; a suspended context just holds the
      // audio clock still until it runs, and the scheduler follows that clock.
      if (isChoir(requested)) {
        await ensureChoir(requested);
        if (disposed) return;
        if (isChoir(requested)) {
          // Chunk missing: Synth for this play call only. `requested` stays, so the next Play retries the import.
          instrument = choir !== null ? requested : 'default';
        }
      }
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
      applyMix(nodesFresh);
      nodesFresh = false;
    },

    setInstrument(next: InstrumentId): void {
      requested = next;
      if (!isChoir(next)) {
        instrument = next;
        releaseChoir();
        return;
      }
      // Banks were dropped when another instrument was chosen, or belong to the other choir voice: recreate them.
      if (choir === null || choirId !== next) rebuildChoir();
      // Notes already scheduled keep their voice; later ones switch as soon as the chunk is here.
      void ensureChoir(next).then(() => {
        if (!disposed && requested === next && choir !== null) instrument = next;
      });
    },

    setVowel(next: ChoirVowel): void {
      vowel = next;
      choir?.setVowel(next);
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
      choir?.dispose();
      choir = null;
      const closing = ctx;
      ctx = null;
      master = null;
      partNodes = [];
      if (closing !== null) void closing.close().catch(() => undefined);
    },
  };
}
