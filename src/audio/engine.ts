// Web Audio engine (playback spec Req 4; D-012, D-013, D-036 item 9).
// Load this module only through `await import('./audio/engine.ts')` when Play is first pressed.
// It uses the AudioContext it is given (created and resumed in the click handler, see context.ts),
// a master gain and one gain node per part, and runs the lookahead scheduler against the audio clock.
import { shapesLength, soundingDuration, writeNoteDynamics } from './dynamics.ts';
import { partGains } from './mix.ts';
import { createScheduler } from './scheduler.ts';
import { playOrganNote } from './organ.ts';
import { playNote } from './synthesiser.ts';
import type { NoteHandle } from './synthesiser.ts';
import type { ChoirVoice } from './choirVoice.ts';
import type { RecordedChoirVoice } from './recordedChoir/voice.ts';
import { getRecordedStatus, isMemoryFailure, RECORDED_MEMORY_MESSAGE, RecordedCancelled, RecordedMemoryError, setRecordedStatus } from './recordedChoir/status.ts';
import type { BeatPosition, ChoirVowel, InstrumentId, LoopRange, PartMixState, PartVoice, PlaybackEngine, Scheduler, ScheduledNote, Timeline } from './types.ts';

/** Choir Voice (D-105) is a separate chunk: it is fetched the first time that instrument is chosen. */
type ChoirId = 'choir-voice';
type ChoirModule = Pick<typeof import('./choirVoice.ts'), 'chooseVoiceType' | 'createChoirVoice'>;
const isChoir = (id: InstrumentId): id is ChoirId => id === 'choir-voice';
const loadChoirModule = (): Promise<ChoirModule> => import('./choirVoice.ts');

/**
 * ACAPELLA (the recorded choir) is not the synthesised Choir Voice above: it plans whole parts, so it has its
 * own path through this engine (below). Its chunk and its recordings (one cached file) load the first time it is chosen. If they
 * cannot be loaded the engine says so and plays nothing; it never falls back to another instrument (owner rule).
 */
const RECORDED: InstrumentId = 'recorded-choir-baseline';
/** After a tempo or loop change while playing, the recorded choir waits this long (ms) for further changes before it plans again. */
const REPLAN_DELAY_MS = 250;
/** More than this many waits for the planner within the window end playback with an error. */
const MAX_REBUFFERS = 4;
const REBUFFER_WINDOW_MS = 15000;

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
  /** One gain per part after its mix gain, present only for a score with written dynamics (D-111); the mixer, solo and My Part act before it. */
  let dynNodes: GainNode[] = [];
  let followDynamics = true;
  /** Per part, the recent notes with written dynamics (the one that last ended and those not yet ended), so the setting can take effect at once. */
  let dynNotes: ScheduledNote[][] = [];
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
  let recorded: RecordedChoirVoice | null = null;
  let recordedLoading: Promise<void> | null = null;
  /** The loader module once ACAPELLA has been used, so that it can be released synchronously (leaving ACAPELLA, dispose). */
  let recordedLoader: typeof import('./recordedChoir/loader.ts') | null = null;
  /** Bumped by anything that cancels a Recorded Choir start that is still waiting (pause, stop, a new score, another instrument). */
  let recordedEpoch = 0;
  let replanTimer: ReturnType<typeof setTimeout> | null = null;
  let rebuffering = false;
  /** Times (ms) of recent stops to wait for the planner, so a planner that cannot keep up ends in an error instead of a loop. */
  let rebufferTimes: number[] = [];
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
    for (const node of dynNodes) node.gain.cancelScheduledValues(now);
    dynNotes = [];
  }

  /** The note's written dynamics on its part's dynamics gain. Every instrument, ACAPELLA included, is shaped here and never in its own sound. */
  function applyDynamics(note: ScheduledNote): void {
    const node = dynNodes[note.partIndex];
    if (node === undefined || note.gain === undefined) return;
    // Remembered even when the setting is off, so turning it on can shape the notes that are already scheduled.
    const list = (dynNotes[note.partIndex] ??= []);
    const now = ctx?.currentTime ?? 0;
    list.push(note);
    while (list.length > 1 && (list[1] as ScheduledNote).startTime + (list[1] as ScheduledNote).duration <= now) list.shift();
    if (followDynamics) writeNote(node, note);
  }

  function writeNote(node: GainNode, note: ScheduledNote): void {
    writeNoteDynamics(node.gain, { gain: note.gain as number, ...(note.gainEnd !== undefined ? { gainEnd: note.gainEnd } : {}), ...(note.accent !== undefined ? { accent: note.accent } : {}) }, note.startTime, note.duration);
  }

  /** Turning the setting on while playing: the level now (a note under way, or the last one's end), then every scheduled note. */
  function resumeDynamics(now: number): void {
    dynNodes.forEach((node, index) => {
      node.gain.cancelScheduledValues(now);
      let level: number | null = null;
      for (const note of dynNotes[index] ?? []) {
        const end = note.startTime + note.duration;
        const from = note.gain as number;
        const to = note.gainEnd ?? from;
        if (end <= now) {
          level = to;
        } else if (note.startTime <= now) {
          level = from + (to - from) * ((now - note.startTime) / (end - note.startTime));
          node.gain.setTargetAtTime(level, now, MIX_RAMP);
          if (note.gainEnd !== undefined) node.gain.linearRampToValueAtTime(to, end);
          level = null;
        } else {
          if (level !== null) node.gain.setTargetAtTime(level, now, MIX_RAMP);
          level = null;
          writeNote(node, note);
        }
      }
      if (level !== null) node.gain.setTargetAtTime(level, now, MIX_RAMP);
    });
  }

  function schedule(note: ScheduledNote): void {
    const node = partNodes[note.partIndex];
    if (ctx === null || node === undefined) return;
    const now = ctx.currentTime;
    handles = handles.filter((h) => h.endTime > now);
    applyDynamics(note);
    if (shapesLength(instrument) && (note.legato === true || note.staccato === true)) {
      // Slurs and staccato shape only the sounding length of Synth and Pipe Organ (D-111 item 7), never the written one, never
      // Choir Voice, never ACAPELLA's units.
      note = { ...note, duration: soundingDuration(note, instrument) };
    }
    if (instrument === RECORDED) {
      // Only the recorded voice may sound here. A note it cannot play is left silent, never played by another instrument.
      if (recorded !== null && recorded.hasPlan()) {
        handles.push(recorded.play(note));
        if (recorded.takeMissed()) rebuffer();
      }
      return;
    }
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
    for (const node of dynNodes) node.disconnect();
    partNodes = [];
    dynNodes = [];
    dynNotes = [];
    for (let i = 0; i < partCount; i++) partNodes.push(ctx.createGain());
    if (timeline?.dynamics === true) {
      // Created after the part gains, so a score without dynamics has exactly the nodes it always had.
      for (const node of partNodes) {
        const dyn = ctx.createGain();
        dyn.gain.value = 1;
        node.connect(dyn);
        dyn.connect(master);
        dynNodes.push(dyn);
      }
    } else {
      for (const node of partNodes) node.connect(master);
    }
    nodesFresh = true;
    applyMix(true);
    releaseRecorded();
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
      loadChoirModule().then(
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

  function releaseRecorded(): void {
    recordedEpoch += 1;
    if (replanTimer !== null) clearTimeout(replanTimer);
    replanTimer = null;
    recorded?.dispose();
    recorded = null;
  }

  /**
   * Leaving ACAPELLA or closing the engine: the voice is disposed and the shared worker and decoded bank are released (terminated
   * and dropped; the file stays in Cache Storage). A load or prepare in flight ends quietly.
   */
  function closeRecorded(): void {
    releaseRecorded();
    recordedLoading = null;
    recordedLoader?.releaseRecordedSource();
  }

  /**
   * Loads the ACAPELLA chunk and its recordings (once per page: later calls find them ready) and builds the voice on the current part
   * nodes. Rejects with a clear error. If the builder of the recordings was replaced (Try again), the voice is built again on it.
   */
  let recordedBuilder: unknown = null;
  function ensureRecorded(): Promise<void> {
    if (recordedLoading !== null) return recordedLoading;
    const attempt: Promise<void> = (async () => {
      let voiceModule: typeof import('./recordedChoir/voice.ts');
      let loaderModule: typeof import('./recordedChoir/loader.ts');
      let statusModule: typeof import('./recordedChoir/status.ts');
      try {
        [voiceModule, loaderModule, statusModule] = await Promise.all([import('./recordedChoir/voice.ts'), import('./recordedChoir/loader.ts'), import('./recordedChoir/status.ts')]);
      } catch {
        // The chunk itself did not load (offline before first use, or a failed deployment).
        const status = await import('./recordedChoir/status.ts').catch(() => null);
        const message = 'ACAPELLA could not be loaded: the instrument code could not be downloaded.';
        status?.setRecordedStatus({ phase: 'failed', message });
        throw status === null ? new Error(message) : new status.RecordedChoirError(message);
      }
      recordedLoader = loaderModule;
      const source = await loaderModule.loadRecordedSource();
      if (disposed || ctx === null) throw new statusModule.RecordedChoirError('ACAPELLA was closed.');
      // Released (the user left ACAPELLA) after the load finished: this source's builder is already gone.
      if (loaderModule.getRecordedSource() !== source) throw new statusModule.RecordedCancelled('ACAPELLA was closed.');
      if (recorded !== null && recordedBuilder === source.builder) return;
      recorded?.dispose();
      recordedBuilder = source.builder;
      // A failed allocation stops playback (stopForMemory). Low-memory devices use the normal limits, so a hymn that fits is planned once and reused.
      recorded = voiceModule.createRecordedChoirVoice(ctx, partNodes, source.builder, {}, {}, { onMemoryFailure: stopForMemory });
    })().finally(() => {
      if (recordedLoading === attempt) recordedLoading = null;
    });
    recordedLoading = attempt;
    return attempt;
  }

  /**
   * An allocation failed while ACAPELLA played (the voice has freed its plan and shown the message): stop at once, drop the builder so that the
   * worker and the decoded bank go too (Try again loads them again from the cache), and let the page return to stopped. Never another instrument.
   */
  function stopForMemory(): void {
    queueMicrotask(() => {
      if (disposed) return;
      recordedEpoch += 1;
      if (replanTimer !== null) clearTimeout(replanTimer);
      replanTimer = null;
      rebuffering = false;
      rebufferTimes = [];
      // Paused: the plan and the builder are freed, but the position is kept (the next Play loads the choir again and continues from it).
      const wasPlaying = scheduler?.isPlaying() === true;
      if (wasPlaying) scheduler?.stop();
      cancelAll();
      void import('./recordedChoir/loader.ts').then((loader) => loader.invalidateRecordedSource());
      if (wasPlaying) for (const listener of [...endListeners]) listener();
    });
  }

  /**
   * Plans the pass (waiting until the first seconds of every voice are built) and starts the scheduler. Anything that goes wrong
   * is thrown to the caller; nothing else plays instead. Resolves true when the scheduler was started (or was already playing), and
   * false when the start was cancelled first (Pause, Stop, a new score, another instrument, a newer start): nothing is playing then.
   */
  async function startRecorded(fromBeat: number | undefined, quiet = false): Promise<boolean> {
    const epoch = ++recordedEpoch;
    instrument = RECORDED;
    try {
      await ensureRecorded();
    } catch (error: unknown) {
      // The user left ACAPELLA (or closed the engine) while it was loading: nothing to report.
      if (error instanceof RecordedCancelled) return false;
      throw error;
    }
    const sched = scheduler;
    const voice = recorded;
    const score = timeline;
    if (disposed || epoch !== recordedEpoch || requested !== RECORDED || sched === null || voice === null || score === null) return false;
    if (sched.isPlaying() && fromBeat === undefined) return true;
    const want = fromBeat ?? sched.getPosition().beat;
    try {
      await voice.prepare({ timeline: score, partVoices, bpm: tempo, loop, fromBeat: want, quiet });
    } catch (error: unknown) {
      // A wait replaced by a newer one (another position, tempo or instrument) is not a failure.
      if (error instanceof RecordedCancelled || epoch !== recordedEpoch) return false;
      // A real failure: drop the builder so that the next Play (or Try again) starts a fresh one from the cached recordings, and the
      // plan and units made by the builder that failed (they would sit in memory until then).
      voice.discard();
      void import('./recordedChoir/loader.ts').then((loader) => loader.invalidateRecordedSource());
      if (isMemoryFailure(error) && !(error instanceof RecordedMemoryError)) {
        setRecordedStatus({ phase: 'failed', message: RECORDED_MEMORY_MESSAGE });
        throw new RecordedMemoryError(RECORDED_MEMORY_MESSAGE);
      }
      throw error;
    }
    if (disposed || epoch !== recordedEpoch || requested !== RECORDED) return false;
    // A Play that works clears the failure of an earlier one (the 4-waits stop, or a wait that gave up).
    if (getRecordedStatus().phase === 'failed') setRecordedStatus({ phase: 'ready' });
    voice.beginPass();
    sched.play(fromBeat);
    return true;
  }

  /** The same, started by the engine itself (tempo, loop or instrument change, planner behind): a failure ends playback. */
  function restartRecorded(quiet = false): void {
    startRecorded(undefined, quiet).then(
      () => {
        rebuffering = false;
      },
      () => {
        rebuffering = false;
        scheduler?.stop();
        cancelAll();
        for (const listener of [...endListeners]) listener();
      },
    );
  }

  /** A note arrived that the plan could not play (the planner is behind, or the plan does not fit): stop, wait, resume here. */
  function rebuffer(): void {
    if (rebuffering || scheduler === null) return;
    const nowMs = Date.now();
    rebufferTimes = rebufferTimes.filter((t) => nowMs - t < REBUFFER_WINDOW_MS);
    rebufferTimes.push(nowMs);
    if (rebufferTimes.length > MAX_REBUFFERS) {
      // Waiting did not help: say so, and stop. Nothing else plays in its place.
      rebuffering = true;
      queueMicrotask(() => {
        scheduler?.stop();
        cancelAll();
        // The plan is dropped (the next Play plans again, with the wait before its first sound) and the count starts again.
        rebufferTimes = [];
        recorded?.discard();
        setRecordedStatus({ phase: 'failed', message: 'ACAPELLA could not keep up on this device, so playback was stopped.' });
        for (const listener of [...endListeners]) listener();
        rebuffering = false;
      });
      return;
    }
    rebuffering = true;
    queueMicrotask(() => {
      if (disposed || scheduler === null || requested !== RECORDED) {
        rebuffering = false;
        return;
      }
      scheduler.pause();
      cancelAll();
      // A catch-up inside a hymn that has sounded: no "Preparing the choir" (that is only for the wait before a Play's first sound).
      restartRecorded(true);
    });
  }

  /** Tempo or loop changed while the recorded choir plays: silence now, plan again once the changes stop, resume where it was. */
  function replanRecorded(): void {
    recordedEpoch += 1;
    if (replanTimer !== null) clearTimeout(replanTimer);
    replanTimer = setTimeout(() => {
      replanTimer = null;
      // The user asked for this change, so the sound has to stop; it resumes by itself, through the quiet path (no "Preparing the choir"
      // inside a hymn that has sounded; "Waiting for the choir to catch up" shows if it takes more than a moment).
      if (!disposed && requested === RECORDED) restartRecorded(true);
    }, REPLAN_DELAY_MS);
  }

  return {
    load(next: Timeline, count: number, voices?: readonly PartVoice[]): void {
      scheduler?.stop();
      cancelAll();
      recordedEpoch += 1;
      timeline = next;
      partCount = count;
      partVoices = voices ?? [];
      buildNodes();
      buildScheduler();
    },

    async play(fromBeat?: number): Promise<boolean> {
      if (disposed) return false;
      // The caller has already called resume() in the gesture; a suspended context just holds the
      // audio clock still until it runs, and the scheduler follows that clock.
      if (requested === RECORDED) {
        return startRecorded(fromBeat);
      }
      if (isChoir(requested)) {
        await ensureChoir(requested);
        if (disposed) return false;
        if (isChoir(requested)) {
          // Chunk missing: Synth for this play call only. `requested` stays, so the next Play retries the import.
          instrument = choir !== null ? requested : 'default';
        }
      }
      scheduler?.play(fromBeat);
      return true;
    },

    pause(): void {
      recordedEpoch += 1;
      if (replanTimer !== null) clearTimeout(replanTimer);
      replanTimer = null;
      scheduler?.pause();
      cancelAll();
      recorded?.suspend();
    },

    stop(): void {
      recordedEpoch += 1;
      if (replanTimer !== null) clearTimeout(replanTimer);
      replanTimer = null;
      scheduler?.stop();
      cancelAll();
      recorded?.suspend();
    },

    setTempo(bpm: number): void {
      const changed = bpm !== tempo;
      tempo = bpm;
      if (instrument === RECORDED && scheduler?.isPlaying() === true && changed) {
        // The plan is made for one tempo: stop the sound, plan again for the new one, resume from the same beat.
        scheduler.pause();
        cancelAll();
        scheduler.setTempo(bpm);
        replanRecorded();
        return;
      }
      // Not playing (paused, stopped, or a Play still waiting): the plan was made for the old tempo and will not be used again, so its
      // units are freed now and not at the next Play.
      if (changed) recorded?.discard();
      scheduler?.setTempo(bpm);
    },

    setFollowDynamics(on: boolean): void {
      if (on === followDynamics) return;
      followDynamics = on;
      // Off: the part levels return to nominal at once. On: the level now and every note already scheduled (the look-ahead) are set at
      // once; later notes set theirs as they are scheduled.
      const now = ctx?.currentTime ?? 0;
      if (on) {
        resumeDynamics(now);
        return;
      }
      for (const node of dynNodes) {
        node.gain.cancelScheduledValues(now);
        node.gain.setTargetAtTime(1, now, MIX_RAMP);
      }
    },

    setLoop(range: LoopRange | null): void {
      const changed = !(loop === null ? range === null : range !== null && loop.startMeasure === range.startMeasure && loop.endMeasure === range.endMeasure);
      loop = range;
      if (instrument === RECORDED && scheduler?.isPlaying() === true) {
        scheduler.pause();
        cancelAll();
        scheduler.setLoop(range);
        replanRecorded();
        return;
      }
      if (changed) recorded?.discard();
      scheduler?.setLoop(range);
    },

    setMix(states: PartMixState[], myPart: number | null): void {
      mix = { states, myPart };
      applyMix(nodesFresh);
      nodesFresh = false;
    },

    setInstrument(next: InstrumentId): void {
      const previous = requested;
      requested = next;
      if (next === RECORDED) {
        if (previous === RECORDED) return;
        releaseChoir();
        // Whatever was sounding stops now, and no note of the previous instrument is scheduled again.
        const playing = scheduler?.isPlaying() === true;
        if (playing) {
          scheduler?.pause();
          cancelAll();
        }
        instrument = RECORDED;
        if (playing) restartRecorded();
        return;
      }
      if (previous === RECORDED) {
        // Leaving the recorded choir: its notes stop at once and the plan is dropped; playback resumes in the new instrument.
        recordedEpoch += 1;
        if (replanTimer !== null) clearTimeout(replanTimer);
        replanTimer = null;
        const playing = scheduler?.isPlaying() === true;
        if (playing) scheduler?.pause();
        cancelAll();
        closeRecorded();
        instrument = 'default';
        rebuffering = false;
        if (playing) {
          const resume = (): void => scheduler?.play();
          // Resume once the new instrument is selected below.
          queueMicrotask(resume);
        }
      }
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
      closeRecorded();
      const closing = ctx;
      ctx = null;
      master = null;
      partNodes = [];
      dynNodes = [];
      dynNotes = [];
      if (closing !== null) void closing.close().catch(() => undefined);
    },
  };
}
