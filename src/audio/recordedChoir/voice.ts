// ACAPELLA: the playback side. It plans the approved baseline for a pass (the notes the scheduler will
// hand over, see plan.ts), has a Builder (builder.ts, in a Web Worker where the browser has one) build each singer's voice unit
// by unit in time order while playback runs, and schedules each unit when the scheduler reaches its first note.
//
//  - Only AudioBufferSourceNodes make sound: there is no oscillator, no Synth and no organ anywhere in this file.
//  - Each unit goes through its own gain node (for a click-free stop) into the part's gain node, so Solo, My Part and
//    the volume controls act on it like on every other instrument.
//  - Units arrive as 16-bit samples at the context's own rate (see builder.ts). The AudioBuffer of a unit is made when it is
//    scheduled and dropped when its sources have ended, so only the units that are playing exist as float buffers.
//  - Once the preparation of a Play has finished, nothing is prepared again until the score, the tempo or the loop changes (or the
//    instrument is left): Pause, Resume, Stop then Play and Replay reuse the plan and its units. A score whose units fit
//    FULL_BUILD_BYTES (the usual hymn, about 41 MB for the 52 s Lift Every Voice and Sing at 48 kHz) is built whole and kept.
//    A longer one is built in a window of ROLLING_AHEAD seconds ahead of the playing note, and units that have played are let go
//    (its Replay plans again, before the first sound, which is when "Preparing the choir" is allowed).
//  - The wait before the first sound adapts to the builder's measured speed, so that it stays ahead of playback (see `needed` in prepare).
//  - The fixed output gain below is the approved files' loudness rule applied once to Lift Every Voice and Sing (all four parts
//    at -22 dBFS active RMS), because a streaming instrument cannot normalise a file it has not yet built.
import { chooseVoiceType } from '../choirVoice.ts';
import type { NoteHandle } from '../synthesiser.ts';
import type { LoopRange, PartVoice, ScheduledNote, Timeline } from '../types.ts';
import { PART_NAMES, SINGERS, voiceSeed, type PartName } from './baseline.ts';
import type { RecordedBank } from './bank.ts';
import { BUFFER_RATE, UnitBuilder, type Builder, type BuilderJob, type BuilderOptions, type BuiltUnit } from './builder.ts';
import { planPass, type PassNote, type PassPlan } from './plan.ts';
import { getRecordedStatus, RecordedCancelled, RecordedChoirError, setRecordedStatus } from './status.ts';

export { BUFFER_RATE };
/** Loudness: Lift Every Voice and Sing, all four parts, has an active RMS of -22 dBFS with this gain (as in the approved files). */
export const OUTPUT_GAIN = 0.35092;
/** Seconds of every voice that must be built before playback starts. */
export const START_LEAD = 3;
/** Units of a plan up to this many bytes (16-bit samples at the context's rate) are all built and kept; a larger plan is built in a rolling window. */
export const FULL_BUILD_BYTES = 48e6;
/** Seconds of every voice the builder may build ahead of the note being played in a rolling plan. */
export const ROLLING_AHEAD = 40;
/** In a rolling plan the wait before the first sound is for at most this many seconds of every voice. */
export const ROLLING_LEAD = 20;
/** The builder must be this many times faster than playback (measured while preparing) for the START_LEAD alone to be enough. */
export const SPEED_MARGIN = 1.5;
/** Milliseconds of building observed before its speed is trusted. */
export const MEASURE_MS = 1000;
/** A speed measured over less than this is scaled down in proportion (the first units arrive in bursts, so a short window overestimates). */
export const TRUST_MS = 2500;
/** Milliseconds without any new unit (while a pass is being prepared) after which the preparation fails with a message. */
export const PREPARE_STALL_MS = 20000;
const STOP_FADE = 0.012;
const STOP_PAD = 0.05;
const SAME_START = 0.004;
const DURATION_TOLERANCE = 0.005;

export interface PrepareRequest {
  /** Milliseconds without a new unit before the wait fails. Default PREPARE_STALL_MS. */
  readonly stallMs?: number;
  readonly timeline: Timeline;
  readonly partVoices: readonly PartVoice[];
  readonly bpm: number;
  readonly loop: LoopRange | null;
  /** Where this pass starts (a seek or a resume); undefined = the start of the loop region or of the score. */
  readonly fromBeat?: number;
  /** Seconds of every voice to have ready before the promise resolves. Default START_LEAD. */
  readonly lead?: number;
  /** A catch-up inside a Play that has already sounded: no "Preparing the choir" status, and a bigger safety margin. */
  readonly quiet?: boolean;
}

interface Unit {
  readonly job: Job;
  /** The unit at the context's rate: 16-bit samples times `scale`. */
  readonly samples: Int16Array;
  readonly scale: number;
  readonly duration: number;
  /** The AudioBuffer while it is scheduled (made on demand, dropped when its sources have ended). */
  buffer: AudioBuffer | null;
  live: number;
  /** Seconds from the pass start to the start of the unit's first sample. */
  readonly startRel: number;
  readonly firstPos: number;
  readonly count: number;
  /** Audio-clock start of the last scheduling of this unit, and when it ends. */
  scheduledStart: number;
  scheduledEnd: number;
}

interface Job {
  readonly partIndex: number;
  readonly notes: readonly PassNote[];
  readonly units: (Unit | undefined)[];
  /** Notes whose unit has played to its end and been let go: their audio is in the past, so there is nothing left to play. */
  readonly released: boolean[];
  /** Pass time up to which this voice is built. */
  frontier: number;
  done: boolean;
}

interface Plan {
  readonly id: number;
  /** Identifies the plan without its start: the same tempo, region and voices. */
  readonly baseKey: string;
  readonly pass: PassPlan;
  readonly jobs: Job[];
  /** Per part: note index in the timeline -> position in the pass list. */
  readonly posOf: Map<number, number>[];
  /** What the builder is asked to build; handed over by `launch`. */
  readonly specs: readonly BuilderJob[];
  /** A loop plays the plan again and again, so it keeps its units. */
  readonly loops: boolean;
  /** Too big to keep whole: built in a window ahead of the playing note, played units are let go. */
  readonly rolling: boolean;
  /** Pass time up to which the builder may build. */
  horizon: number;
  /** A source of this plan has sounded: the wait that was right for the builder's speed at its start has been served. */
  sounded: boolean;
  /** Pass time before which units have been let go after playing: the plan can only be resumed from here on. */
  releasedUntil: number;
}

interface Waiter {
  readonly plan: Plan;
  /** True when the wait is over. */
  readonly ok: () => boolean;
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

export interface RecordedStats {
  /** Units built, seconds of audio they hold, and the bytes they occupy (16-bit samples at the context's rate). */
  buffers: number;
  bufferSeconds: number;
  bufferBytes: number;
  /** AudioBuffers alive right now (units scheduled and not yet finished) and the most there were at one time. */
  liveBuffers: number;
  peakLiveBuffers: number;
  nodes: number;
  unitsBuilt: number;
  missed: number;
  /** Units let go after they had played (no loop), and the most bytes of units held at one time. */
  releasedUnits: number;
  peakBufferBytes: number;
}

export interface RecordedChoirVoice {
  /**
   * Builds the plan for this pass (reusing an identical one) and resolves when `lead` seconds of every voice are ready.
   * Rejects with RecordedCancelled if a newer prepare or a discard replaced it, and with RecordedChoirError if the builder
   * fails or makes no progress for `stallMs` (PREPARE_STALL_MS).
   */
  prepare(request: PrepareRequest): Promise<void>;
  /** Resolves when every voice of the current plan is built up to `seconds` from the plan's start (or finished). */
  ready(seconds: number): Promise<void>;
  /** Schedules the unit(s) of a note. Returns a handle that stops them. */
  play(note: ScheduledNote): NoteHandle;
  /** A new playing pass starts (play, seek, resume): note indices may start again from any value. */
  beginPass(): void;
  /** True once if a note found no built unit (the builder is behind) or a plan that does not match the tempo. */
  takeMissed(): boolean;
  /** Seconds from the plan's start up to which every voice is built. */
  builtUntil(): number;
  /** Seconds from the plan's start to `beat` (negative before it). */
  offsetOf(beat: number): number;
  hasPlan(): boolean;
  /** Pause or stop: a plan that is not yet built goes on building (its units are kept for Resume and Replay). */
  suspend(): void;
  /** Forgets the plan and frees its buffers (new score, instrument change). */
  discard(): void;
  stats(): RecordedStats;
  dispose(): void;
}

const isBank = (source: RecordedBank | Builder): source is RecordedBank => 'singer' in source;

export function createRecordedChoirVoice(
  ctx: BaseAudioContext,
  destinations: readonly AudioNode[],
  source: RecordedBank | Builder,
  options: BuilderOptions = {},
): RecordedChoirVoice {
  const ownBuilder = isBank(source);
  const builder: Builder = isBank(source) ? new UnitBuilder(source, options) : source;
  let plan: Plan | null = null;
  /** Used for passes after the first when the first pass started in the middle of a loop region. */
  let loopPlan: Plan | null = null;
  let nextPlanId = 1;
  let waiters: Waiter[] = [];
  let active = false;
  let disposed = false;
  let missed = false;
  /**
   * The builder's speed (seconds of every voice per second of wall time), measured over the last few seconds of units arriving.
   * Samples are taken only while the builder is really working (a plan that is not finished and not held at its horizon).
   */
  const speedSamples: { t: number; built: number }[] = [];
  const SPEED_WINDOW_MS = 4000;
  function sampleSpeed(p: Plan): void {
    const now = Date.now();
    const last = speedSamples[speedSamples.length - 1];
    if (last !== undefined && now - last.t < 100) return;
    const built = Math.min(minFrontier(p), p.pass.seconds);
    if (!Number.isFinite(built) || built >= p.pass.seconds || built >= p.horizon - 1) {
      speedSamples.length = 0;
      return;
    }
    speedSamples.push({ t: now, built });
    while (speedSamples.length > 2 && now - (speedSamples[0] as { t: number }).t > SPEED_WINDOW_MS) speedSamples.shift();
  }
  /** The speed over the recent samples, or null if there are too few (or too old) to trust. */
  function currentSpeed(): number | null {
    const first = speedSamples[0];
    const last = speedSamples[speedSamples.length - 1];
    if (first === undefined || last === undefined || last.t - first.t < MEASURE_MS || Date.now() - last.t > 3000) return null;
    const span = last.t - first.t;
    return Math.max(0, ((last.built - first.built) / (span / 1000)) * Math.min(1, span / TRUST_MS));
  }
  /** Wall time (ms) of the last unit or finished voice from the builder, and the newest prepare (older ones stop reporting). */
  let lastBuilderEvent = Date.now();
  let prepareToken = 0;
  const lastIndex = new Map<number, number>();
  const partPass = new Map<number, number>();
  const stats: RecordedStats = { buffers: 0, bufferSeconds: 0, bufferBytes: 0, liveBuffers: 0, peakLiveBuffers: 0, nodes: 0, unitsBuilt: 0, missed: 0, releasedUnits: 0, peakBufferBytes: 0 };
  const plans = new Map<number, Plan>();

  const typeOf = (timeline: Timeline, partVoices: readonly PartVoice[], index: number): PartName =>
    chooseVoiceType(partVoices[index], timeline.parts[index]?.notes.map((n) => n.frequency) ?? []) as PartName;

  /** Pass time up to which every voice of the plan is built (infinite when all are finished). */
  function minFrontier(p: Plan): number {
    let low = Number.POSITIVE_INFINITY;
    for (const job of p.jobs) low = Math.min(low, job.done ? Number.POSITIVE_INFINITY : job.frontier);
    return low;
  }

  function wantActive(): boolean {
    return active || waiters.length > 0;
  }

  function checkWaiters(): void {
    waiters = waiters.filter((w) => {
      if (w.ok()) {
        w.resolve();
        return false;
      }
      return true;
    });
    builder.setActive(wantActive());
  }

  function fail(message: string): void {
    const error = new RecordedChoirError(`ACAPELLA could not build the voices: ${message}`);
    const wanted = waiters;
    waiters = [];
    for (const w of wanted) w.reject(error);
    builder.setActive(false);
    setRecordedStatus({ phase: 'failed', message: error.message });
  }

  const sink = {
    unit(planId: number, unit: BuiltUnit): void {
      const p = plans.get(planId);
      const job = p?.jobs[unit.job];
      if (p === undefined || job === undefined) return;
      const built: Unit = {
        job,
        samples: unit.samples,
        scale: unit.scale,
        duration: unit.samples.length / ctx.sampleRate,
        buffer: null,
        live: 0,
        startRel: unit.start,
        firstPos: unit.firstNote,
        count: unit.noteCount,
        scheduledStart: Number.NaN,
        scheduledEnd: 0,
      };
      for (let i = unit.firstNote; i < unit.firstNote + unit.noteCount; i++) job.units[i] = built;
      job.frontier = job.notes[unit.firstNote + unit.noteCount]?.start ?? Number.POSITIVE_INFINITY;
      stats.buffers += 1;
      stats.bufferSeconds += built.duration;
      stats.bufferBytes += built.samples.length * 2;
      stats.peakBufferBytes = Math.max(stats.peakBufferBytes, stats.bufferBytes);
      stats.unitsBuilt += 1;
      lastBuilderEvent = Date.now();
      sampleSpeed(p);
      checkWaiters();
    },
    done(planId: number, jobIndex: number): void {
      const job = plans.get(planId)?.jobs[jobIndex];
      if (job === undefined) return;
      job.done = true;
      job.frontier = Number.POSITIVE_INFINITY;
      lastBuilderEvent = Date.now();
      checkWaiters();
    },
    error: fail,
  };

  function createPlan(request: PrepareRequest, from: number | undefined): Plan {
    const pass = planPass(request.timeline, request.bpm, request.loop, from);
    const jobs: Job[] = [];
    const specs: BuilderJob[] = [];
    const posOf: Map<number, number>[] = [];
    pass.parts.forEach((notes, partIndex) => {
      const map = new Map<number, number>();
      notes.forEach((n, pos) => map.set(n.index, pos));
      posOf.push(map);
      if (notes.length === 0) return;
      const type = typeOf(request.timeline, request.partVoices, partIndex);
      const satb = PART_NAMES.indexOf(type);
      const voiceNotes = notes.map((n) => ({ midi: n.midi, start: n.start, duration: n.duration }));
      for (let singer = 0; singer < 2; singer++) {
        jobs.push({ partIndex, notes, units: new Array<Unit | undefined>(notes.length).fill(undefined), released: new Array<boolean>(notes.length).fill(false), frontier: 0, done: false });
        specs.push({ partIndex, singer, singerId: SINGERS[type][singer] as string, seed: voiceSeed(satb, singer), notes: voiceNotes });
      }
    });
    const types = request.timeline.parts.map((_, i) => typeOf(request.timeline, request.partVoices, i)).join(',');
    // What all the units would occupy as 16-bit samples (the notes' sounding time, an upper bound: legato runs overlap their edges).
    let bytes = 0;
    for (const spec of specs) for (const n of spec.notes) bytes += n.duration * ctx.sampleRate * 2;
    const rolling = bytes > FULL_BUILD_BYTES;
    return { id: nextPlanId++, baseKey: `${request.bpm}|${pass.regionStart}|${pass.regionEnd}|${types}`, pass, jobs, posOf, specs, loops: request.loop !== null, rolling, horizon: rolling ? ROLLING_AHEAD : Number.POSITIVE_INFINITY, sounded: false, releasedUntil: 0 };
  }

  /** Has the builder build the plan. */
  function launch(p: Plan): void {
    speedSamples.length = 0;
    plans.set(p.id, p);
    builder.start(p.id, p.specs, ctx.sampleRate, sink);
    builder.setHorizon(p.id, p.horizon);
  }

  /** Lets the builder of a rolling plan go on to `seconds` of pass time (it is told only when the limit moves by a second or more). */
  function raiseHorizon(p: Plan, seconds: number): void {
    if (seconds < p.horizon + 1) return;
    p.horizon = seconds;
    builder.setHorizon(p.id, seconds);
  }

  /** A unit that has played to its end, in a plan without a loop, is not needed again: let its samples go. */
  function releasePlayed(p: Plan, unit: Unit): void {
    if (!p.rolling || p.loops || plans.get(p.id) !== p || unit.job.units[unit.firstPos] !== unit) return;
    for (let i = unit.firstPos; i < unit.firstPos + unit.count; i++) {
      unit.job.units[i] = undefined;
      unit.job.released[i] = true;
    }
    stats.buffers -= 1;
    stats.bufferSeconds -= unit.duration;
    stats.bufferBytes -= unit.samples.length * 2;
    stats.releasedUnits += 1;
    p.releasedUntil = Math.max(p.releasedUntil, unit.startRel + unit.duration);
  }

  function release(p: Plan | null): void {
    if (p === null) return;
    // A wait on a plan that is let go would never finish: end it now, quietly (a newer wait has replaced it).
    const orphans = waiters.filter((w) => w.plan === p);
    if (orphans.length > 0) {
      waiters = waiters.filter((w) => w.plan !== p);
      for (const w of orphans) w.reject(new RecordedCancelled('ACAPELLA preparation was replaced.'));
    }
    builder.stop(p.id);
    plans.delete(p.id);
    for (const job of p.jobs) {
      for (const unit of new Set(job.units)) {
        if (unit !== undefined) {
          stats.buffers -= 1;
          stats.bufferSeconds -= unit.duration;
          stats.bufferBytes -= unit.samples.length * 2;
        }
      }
      job.units.fill(undefined);
    }
  }

  /** The unit as an AudioBuffer, made once while it plays (a copy of its 16-bit samples as floats, with the output gain). */
  function materialise(unit: Unit): AudioBuffer {
    if (unit.buffer !== null) return unit.buffer;
    const buffer = ctx.createBuffer(1, Math.max(1, unit.samples.length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const gain = unit.scale * OUTPUT_GAIN;
    for (let i = 0; i < unit.samples.length; i++) data[i] = (unit.samples[i] as number) * gain;
    unit.buffer = buffer;
    stats.liveBuffers += 1;
    stats.peakLiveBuffers = Math.max(stats.peakLiveBuffers, stats.liveBuffers);
    return buffer;
  }

  function waitFor(p: Plan, ok: () => boolean, horizon: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      waiters.push({ plan: p, ok, resolve, reject });
      raiseHorizon(p, horizon + ROLLING_AHEAD);
      builder.setActive(true);
      checkWaiters();
    });
  }

  const noHandle = (at: number): NoteHandle => ({ endTime: at, stop: () => undefined });

  return {
    async prepare(request: PrepareRequest): Promise<void> {
      if (disposed) throw new RecordedChoirError('ACAPELLA was closed.');
      const first = createPlan(request, request.fromBeat);
      // A resume or seek inside a plan that is already built (or being built just ahead of the position) uses it as it is:
      // the units are the baseline's choices for the pass, and a run is entered part-way. Anything else plans from here, and so
      // does a position before units that were let go after playing.
      const resumeAt = plan === null ? 0 : ((first.pass.fromBeat - plan.pass.fromBeat) * 60) / plan.pass.bpm;
      const inside =
        plan !== null &&
        plan.baseKey === first.baseKey &&
        first.pass.fromBeat >= plan.pass.fromBeat - 1e-9 &&
        resumeAt >= plan.releasedUntil - 1e-6 &&
        (plan.jobs.every((j) => j.done) || resumeAt <= minFrontier(plan) + 1);
      let current: Plan;
      if (!inside) {
        release(plan);
        release(loopPlan);
        loopPlan = null;
        plan = first;
        current = first;
        launch(first);
        // A seek into the middle of a loop region: later passes start at the region start and need their own plan.
        if (request.loop !== null && first.pass.fromBeat !== first.pass.regionStart) {
          loopPlan = createPlan(request, first.pass.regionStart);
          launch(loopPlan);
        }
      } else {
        current = plan as Plan;
      }
      active = true;
      const token = ++prepareToken;
      lastBuilderEvent = Date.now();
      const origin = ((first.pass.fromBeat - current.pass.fromBeat) * 60) / current.pass.bpm;
      const end = current.pass.seconds;
      const remaining = Math.max(0, end - origin);
      const stallMs = request.stallMs ?? PREPARE_STALL_MS;
      /** Seconds of every voice built beyond the start position (all of them once every voice has finished). */
      const ahead = (): number => Math.max(0, Math.min(minFrontier(current), end) - origin);
      // How far ahead the builder must be before the first sound. A caller that names a lead gets exactly that. Otherwise: START_LEAD,
      // plus the part of the window (the whole rest of the score, or ROLLING_LEAD of a rolling plan) that a builder slower than
      // SPEED_MARGIN times playback cannot make up while the music plays. Its speed is measured over the last seconds of units
      // arriving (while waiting, and while playing), so a slow phone waits longer once, before the first sound, instead of running out of units in the middle of the hymn.
      const margin = request.quiet === true ? 2 * SPEED_MARGIN : SPEED_MARGIN;
      const window = current.rolling ? Math.min(remaining, ROLLING_LEAD) : remaining;
      // A Resume or Replay of a plan that has already sounded only needs START_LEAD: the speed-based wait was served at its first Play.
      const resuming = current.sounded && request.quiet !== true;
      const needed = (rate: number): number => {
        if (request.lead !== undefined) return Math.min(request.lead, remaining);
        if (resuming) return Math.min(remaining, START_LEAD);
        return Math.min(remaining, START_LEAD + window * Math.max(0, 1 - rate / margin));
      };
      const ok = (): boolean => {
        if (current.jobs.every((j) => j.done)) return true;
        if (request.lead !== undefined || resuming) return ahead() >= needed(0);
        const speed = currentSpeed();
        return speed !== null && ahead() >= needed(speed);
      };
      const waiting = !ok();
      if (waiting && request.quiet !== true) setRecordedStatus({ phase: 'preparing', progress: 0 });
      let shown = 0;
      // Only the newest prepare writes the progress (an older one that was replaced must never overwrite it), and the bar never goes back.
      const ticker = globalThis.setInterval(() => {
        if (token !== prepareToken) return;
        checkWaiters();
        const goal = needed(currentSpeed() ?? SPEED_MARGIN);
        shown = Math.max(shown, goal > 0 ? Math.min(1, ahead() / goal) : 1);
        if (request.quiet !== true) setRecordedStatus({ phase: 'preparing', progress: shown });
        // Watchdog: a builder that has stopped delivering (a stuck worker) ends the wait with a message instead of waiting for ever.
        if (Date.now() - lastBuilderEvent > stallMs) fail(`no progress for ${Math.round(stallMs / 1000)} seconds (${Math.round(shown * 100)}% prepared).`);
      }, 100);
      try {
        if (waiting) await waitFor(current, ok, origin + window);
        else {
          builder.setActive(true);
          raiseHorizon(current, origin + ROLLING_AHEAD);
        }
      } finally {
        globalThis.clearInterval(ticker);
      }
      if (!disposed && token === prepareToken && getRecordedStatus().phase === 'preparing') setRecordedStatus({ phase: 'ready' });
    },

    async ready(seconds: number): Promise<void> {
      if (plan === null) return;
      active = true;
      const p = plan;
      await waitFor(p, () => p.jobs.every((j) => j.done || j.frontier >= seconds), seconds);
    },

    beginPass(): void {
      lastIndex.clear();
      partPass.clear();
      active = true;
      builder.setActive(true);
    },

    takeMissed(): boolean {
      const was = missed;
      missed = false;
      return was;
    },

    builtUntil(): number {
      return plan === null ? 0 : Math.min(minFrontier(plan), plan.pass.seconds);
    },

    offsetOf(beat: number): number {
      return plan === null ? 0 : ((beat - plan.pass.fromBeat) * 60) / plan.pass.bpm;
    },

    hasPlan: () => plan !== null,

    play(note: ScheduledNote): NoteHandle {
      if (disposed || plan === null) return noHandle(note.startTime);
      const index = note.noteIndex;
      if (index === undefined) {
        missed = true;
        stats.missed += 1;
        return noHandle(note.startTime);
      }
      // A note index that does not go up means the scheduler began a new pass (loop wrap).
      const last = lastIndex.get(note.partIndex);
      if (last !== undefined && index <= last) partPass.set(note.partIndex, (partPass.get(note.partIndex) ?? 0) + 1);
      lastIndex.set(note.partIndex, index);
      const use = (partPass.get(note.partIndex) ?? 0) > 0 && loopPlan !== null ? loopPlan : plan;
      const pos = use.posOf[note.partIndex]?.get(index);
      const planned = pos === undefined ? undefined : use.pass.parts[note.partIndex]?.[pos];
      const skipped = note.skipped ?? 0;
      if (pos === undefined || planned === undefined || Math.abs(note.duration + skipped - planned.cut - planned.duration) > DURATION_TOLERANCE) {
        // Not in the plan (the tempo or the loop changed under it): say so instead of playing something else.
        missed = true;
        stats.missed += 1;
        return noHandle(note.startTime);
      }
      raiseHorizon(use, planned.start + ROLLING_AHEAD);
      const destination = destinations[note.partIndex];
      if (destination === undefined) return noHandle(note.startTime);
      const now = ctx.currentTime;
      const stoppers: ((when: number) => void)[] = [];
      let endTime = note.startTime;
      for (const job of use.jobs) {
        if (job.partIndex !== note.partIndex) continue;
        const unit = job.units[pos];
        if (unit === undefined) {
          // Its unit played to its end before this note (a run shorter than its notes): as before, nothing is left to play.
          if (job.released[pos] === true) continue;
          // Not built yet (the builder is behind): never a silent gap, the engine waits and resumes here.
          missed = true;
          stats.missed += 1;
          continue;
        }
        // The planned start of this note on the audio clock, then the start of the unit's first sample relative to it.
        const bufferStart = note.startTime - skipped + planned.cut + (unit.startRel - planned.start);
        // Already scheduled by an earlier note of the same run?
        if (Math.abs(unit.scheduledStart - bufferStart) < SAME_START && unit.scheduledEnd > now) continue;
        // Starts on a sample frame of the context, so the browser does not shift the audio by a fraction of a sample (an interpolation).
        const rate = ctx.sampleRate;
        let when = Math.round(bufferStart * rate) / rate;
        let offset = 0;
        if (when < now) {
          offset = now - when;
          when = now;
        }
        if (offset >= unit.duration - 0.001) continue;
        const sourceNode = ctx.createBufferSource();
        const gain = ctx.createGain();
        stats.nodes += 2;
        use.sounded = true;
        sourceNode.buffer = materialise(unit);
        unit.live += 1;
        sourceNode.connect(gain);
        gain.connect(destination);
        sourceNode.start(when, offset);
        const end = when + unit.duration - offset;
        unit.scheduledStart = bufferStart;
        unit.scheduledEnd = end;
        endTime = Math.max(endTime, end);
        let stopped = false;
        const plan0 = use;
        sourceNode.onended = (): void => {
          sourceNode.disconnect();
          gain.disconnect();
          unit.live -= 1;
          if (unit.live === 0 && unit.buffer !== null) {
            unit.buffer = null;
            stats.liveBuffers -= 1;
          }
          if (!stopped && unit.live === 0) releasePlayed(plan0, unit);
        };
        stoppers.push((at: number) => {
          stopped = true;
          gain.gain.cancelScheduledValues(at);
          gain.gain.setTargetAtTime(0, at, STOP_FADE);
          try {
            sourceNode.stop(at + STOP_PAD);
          } catch {
            // Already stopped.
          }
          unit.scheduledEnd = 0;
        });
      }
      return {
        get endTime(): number {
          return endTime;
        },
        stop(when: number): void {
          for (const stopper of stoppers) stopper(when);
        },
      };
    },

    suspend(): void {
      // The builder is left as it is: a plan that is not yet built goes on (a Resume or Replay then finds it ready) and an idle one costs nothing.
      active = false;
    },

    discard(): void {
      release(plan);
      release(loopPlan);
      plan = null;
      loopPlan = null;
      const wanted = waiters;
      waiters = [];
      for (const w of wanted) w.reject(new RecordedCancelled('ACAPELLA preparation was cancelled.'));
      prepareToken += 1;
      if (getRecordedStatus().phase === 'preparing') setRecordedStatus({ phase: 'ready' });
      lastIndex.clear();
      partPass.clear();
      active = false;
      builder.setActive(false);
    },

    stats: () => ({ ...stats }),

    dispose(): void {
      if (disposed) return;
      this.discard();
      disposed = true;
      // A builder that the voice made from a bank is its own; one that was handed in (the shared worker) stays for the next voice.
      if (ownBuilder) builder.dispose();
    },
  };
}
