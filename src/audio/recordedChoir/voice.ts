// Recorded Choir (Baseline): the playback side. It plans the approved baseline for a pass (the notes the scheduler will
// hand over, see plan.ts), builds each singer's voice unit by unit in time order while playback runs (baseline.ts), turns
// each unit into a 16 kHz AudioBuffer and schedules it when the scheduler reaches its first note.
//
//  - Only AudioBufferSourceNodes make sound: there is no oscillator, no Synth and no organ anywhere in this file.
//  - Each unit goes through its own gain node (for a click-free stop) into the part's gain node, so Solo, My Part and
//    the volume controls act on it like on every other instrument.
//  - 16 kHz is the rate of the listening files the owner approved (`to_wav` in ceiling.py). Each unit is converted with the same
//    polyphase filter (resample_poly 160/441) onto the same global 16 kHz grid, so the sum of the units is that file's signal. They
//    are kept as 16-bit integers (about 13 MB for a whole hymn). When a unit is about to play it is converted to the context's own
//    rate with a high-quality filter (cutoff 8 kHz), because Chromium's AudioBufferSourceNode would otherwise interpolate
//    16 kHz audio linearly (measured: -4 dB at 6 kHz and images above 8 kHz; resampler-probe.mjs). The fixed output gain below is the
//    approved files' loudness rule applied once to Lift Every Voice and Sing, since a streaming instrument cannot normalise a
//    file it has not yet built.
//  - The work is done in slices of a few milliseconds between event-loop turns, so the page stays responsive.
import { chooseVoiceType } from '../choirVoice.ts';
import type { NoteHandle } from '../synthesiser.ts';
import type { LoopRange, PartVoice, ScheduledNote, Timeline } from '../types.ts';
import { buildVoice, emptyStat, PART_NAMES, SINGERS, voiceSeed, type PartName, type VoiceNote, type VoiceStat, type VoiceUnit } from './baseline.ts';
import type { RecordedBank } from './bank.ts';
import { planPass, type PassNote, type PassPlan } from './plan.ts';
import { resamplePoly, resamplePolyAt } from './resamplePoly.ts';
import { RecordedChoirError, setRecordedStatus } from './status.ts';

/** Sample rate of the buffers (the approved listening files). */
export const BUFFER_RATE = 16000;
/** Loudness: Lift Every Voice and Sing, all four parts, has an active RMS of -22 dBFS with this gain (as in the approved files). */
export const OUTPUT_GAIN = 0.35092;
/** Seconds of every voice that must be built before playback starts. */
export const START_LEAD = 3;
/** Seconds of every voice that must be ahead of the playing position, or playback waits for the planner. */
export const KEEP_LEAD = 1;
const SLICE_MS = 8;
const STOP_FADE = 0.012;
const STOP_PAD = 0.05;
const SAME_START = 0.004;
const DURATION_TOLERANCE = 0.005;

export interface PrepareRequest {
  readonly timeline: Timeline;
  readonly partVoices: readonly PartVoice[];
  readonly bpm: number;
  readonly loop: LoopRange | null;
  /** Where this pass starts (a seek or a resume); undefined = the start of the loop region or of the score. */
  readonly fromBeat?: number;
  /** Seconds of every voice to have ready before the promise resolves. Default START_LEAD. */
  readonly lead?: number;
}

interface Unit {
  /** The unit at 16 kHz on the pass's global grid: 16-bit samples times `scale`. */
  readonly samples: Int16Array;
  readonly scale: number;
  /** Seconds the unit lasts. */
  readonly duration: number;
  /** The AudioBuffer at the context's rate while it is scheduled (made on demand, dropped when its sources have ended). */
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
  readonly singer: number;
  readonly notes: readonly PassNote[];
  readonly generator: Generator<VoiceUnit | undefined, void>;
  readonly stat: VoiceStat;
  readonly units: (Unit | undefined)[];
  /** Pass time up to which this voice is built. */
  frontier: number;
  done: boolean;
}

interface Plan {
  /** Identifies the plan without its start: the same tempo, region and voices. */
  readonly baseKey: string;
  readonly pass: PassPlan;
  readonly jobs: Job[];
  /** Per part: note index in the timeline -> position in the pass list. */
  readonly posOf: Map<number, number>[];
}

interface Waiter {
  readonly plan: Plan;
  readonly seconds: number;
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

export interface RecordedStats {
  /** Units built, seconds of audio they hold, and the bytes they occupy (16-bit samples). */
  buffers: number;
  bufferSeconds: number;
  bufferBytes: number;
  /** AudioBuffers alive right now (units scheduled and not yet finished) and the most there were at one time. */
  liveBuffers: number;
  peakLiveBuffers: number;
  nodes: number;
  planMs: number;
  slices: number;
  longestSliceMs: number;
  unitsBuilt: number;
  missed: number;
}

export interface RecordedChoirVoice {
  /** Builds the plan for this pass (reusing an identical one) and resolves when `lead` seconds of every voice are ready. */
  prepare(request: PrepareRequest): Promise<void>;
  /** Resolves when every voice of the current plan is built up to `seconds` from the pass start (or finished). */
  ready(seconds: number): Promise<void>;
  /** Schedules the unit(s) of a note. Returns a handle that stops them. */
  play(note: ScheduledNote): NoteHandle;
  /** A new playing pass starts (play, seek, resume): note indices may start again from any value. */
  beginPass(): void;
  /** True once if a note found no built unit (the planner is behind) or a plan that does not match the tempo. */
  takeMissed(): boolean;
  /** Seconds from the plan's start up to which every voice is built. */
  builtUntil(): number;
  /** Seconds from the plan's start to `beat` (negative before it). */
  offsetOf(beat: number): number;
  hasPlan(): boolean;
  /** Stops building (pause, stop). `prepare` and `ready` restart it. */
  suspend(): void;
  /** Forgets the plan and frees its buffers (new score, instrument change). */
  discard(): void;
  stats(): RecordedStats;
  dispose(): void;
}

export interface VoiceOptions {
  /** Yields to the event loop between slices. Default: a zero timeout. */
  yieldNow?: () => Promise<void>;
  /** Clock for slicing, in ms. Default performance.now. */
  now?: () => number;
}

const defaultYield = (): Promise<void> => new Promise((resolve) => globalThis.setTimeout(resolve, 0));

export function createRecordedChoirVoice(ctx: BaseAudioContext, destinations: readonly AudioNode[], bank: RecordedBank, options: VoiceOptions = {}): RecordedChoirVoice {
  const yieldNow = options.yieldNow ?? defaultYield;
  const clock = options.now ?? ((): number => performance.now());
  let plan: Plan | null = null;
  /** Used for passes after the first when the first pass started in the middle of a loop region. */
  let loopPlan: Plan | null = null;
  let waiters: Waiter[] = [];
  let pumping = false;
  let active = false;
  let disposed = false;
  let missed = false;
  const lastIndex = new Map<number, number>();
  const partPass = new Map<number, number>();
  const stats: RecordedStats = { buffers: 0, bufferSeconds: 0, bufferBytes: 0, liveBuffers: 0, peakLiveBuffers: 0, nodes: 0, planMs: 0, slices: 0, longestSliceMs: 0, unitsBuilt: 0, missed: 0 };

  const typeOf = (timeline: Timeline, partVoices: readonly PartVoice[], index: number): PartName =>
    chooseVoiceType(partVoices[index], timeline.parts[index]?.notes.map((n) => n.frequency) ?? []) as PartName;

  function createPlan(request: PrepareRequest, from: number | undefined): Plan {
    const pass = planPass(request.timeline, request.bpm, request.loop, from);
    const jobs: Job[] = [];
    const posOf: Map<number, number>[] = [];
    pass.parts.forEach((notes, partIndex) => {
      const map = new Map<number, number>();
      notes.forEach((n, pos) => map.set(n.index, pos));
      posOf.push(map);
      if (notes.length === 0) return;
      const type = typeOf(request.timeline, request.partVoices, partIndex);
      const satb = PART_NAMES.indexOf(type);
      const voiceNotes: VoiceNote[] = notes.map((n) => ({ midi: n.midi, start: n.start, duration: n.duration }));
      for (let singer = 0; singer < 2; singer++) {
        const stat = emptyStat(notes.length);
        const id = SINGERS[type][singer] as string;
        jobs.push({
          partIndex,
          singer,
          notes,
          stat,
          generator: buildVoice(bank.singer(id), voiceNotes, voiceSeed(satb, singer), stat),
          units: new Array<Unit | undefined>(notes.length).fill(undefined),
          frontier: 0,
          done: false,
        });
      }
    });
    const types = request.timeline.parts.map((_, i) => typeOf(request.timeline, request.partVoices, i)).join(',');
    return { baseKey: `${request.bpm}|${pass.regionStart}|${pass.regionEnd}|${types}`, pass, jobs, posOf };
  }

  function release(p: Plan | null): void {
    if (p === null) return;
    for (const job of p.jobs) {
      for (const unit of job.units) {
        if (unit !== undefined) {
          stats.buffers -= 1;
          stats.bufferSeconds -= unit.duration;
          stats.bufferBytes -= unit.samples.length * 2;
        }
      }
      job.units.fill(undefined);
      job.generator.return();
    }
  }

  function accept(job: Job, unit: VoiceUnit): void {
    // Onto the global 16 kHz grid of the pass (what the approved files are written on), kept as 16-bit integers.
    const { first, samples } = resamplePolyAt(unit.seg, 160, 441, unit.pos);
    let peak = 0;
    for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i] as number));
    const scale = peak > 0 ? peak / 32767 : 1;
    const ints = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) ints[i] = Math.round((samples[i] as number) / scale);
    const built: Unit = {
      samples: ints,
      scale,
      duration: ints.length / BUFFER_RATE,
      buffer: null,
      live: 0,
      startRel: first / BUFFER_RATE,
      firstPos: unit.firstNote,
      count: unit.noteCount,
      scheduledStart: Number.NaN,
      scheduledEnd: 0,
    };
    for (let p = unit.firstNote; p < unit.firstNote + unit.noteCount; p++) job.units[p] = built;
    job.frontier = job.notes[unit.firstNote + unit.noteCount]?.start ?? Number.POSITIVE_INFINITY;
    stats.buffers += 1;
    stats.bufferSeconds += built.duration;
    stats.bufferBytes += ints.length * 2;
    stats.unitsBuilt += 1;
  }

  /** The unit as an AudioBuffer at the context's own rate (a polyphase filter with its cutoff at 8 kHz), made once while it plays. */
  function materialise(unit: Unit): AudioBuffer {
    if (unit.buffer !== null) return unit.buffer;
    const gain = unit.scale * OUTPUT_GAIN;
    const floats = new Float32Array(unit.samples.length);
    for (let i = 0; i < floats.length; i++) floats[i] = (unit.samples[i] as number) * gain;
    const rate = ctx.sampleRate;
    const data = rate === BUFFER_RATE ? floats : resamplePoly(floats, rate, BUFFER_RATE);
    const buffer = ctx.createBuffer(1, Math.max(1, data.length), rate);
    buffer.getChannelData(0).set(data);
    unit.buffer = buffer;
    stats.liveBuffers += 1;
    stats.peakLiveBuffers = Math.max(stats.peakLiveBuffers, stats.liveBuffers);
    return buffer;
  }

  /** Pass time up to which every voice of the plan is built (infinite when all are finished). */
  function minFrontier(p: Plan): number {
    let low = Number.POSITIVE_INFINITY;
    for (const job of p.jobs) low = Math.min(low, job.done ? Number.POSITIVE_INFINITY : job.frontier);
    return low;
  }

  function pending(p: Plan | null): Job | null {
    if (p === null) return null;
    let best: Job | null = null;
    for (const job of p.jobs) if (!job.done && (best === null || job.frontier < best.frontier)) best = job;
    return best;
  }

  function checkWaiters(): void {
    waiters = waiters.filter((w) => {
      if (w.plan.jobs.every((j) => j.done || j.frontier >= w.seconds)) {
        w.resolve();
        return false;
      }
      return true;
    });
  }

  function fail(error: Error): void {
    const wanted = waiters;
    waiters = [];
    for (const w of wanted) w.reject(error);
    setRecordedStatus({ phase: 'failed', message: error.message });
  }

  async function pump(): Promise<void> {
    if (pumping) return;
    pumping = true;
    try {
      while (!disposed && (active || waiters.length > 0)) {
        // The first-pass plan comes first; the loop plan (if any) is built when the first is complete.
        const job = pending(plan) ?? pending(loopPlan);
        if (job === null) {
          checkWaiters();
          break;
        }
        const t0 = clock();
        let progressed = false;
        try {
          while (clock() - t0 < SLICE_MS) {
            const step = job.generator.next();
            if (step.done === true) {
              job.done = true;
              job.frontier = Number.POSITIVE_INFINITY;
              progressed = true;
              break;
            }
            if (step.value !== undefined) {
              accept(job, step.value);
              progressed = true;
              break;
            }
          }
        } catch (error: unknown) {
          fail(new RecordedChoirError(`Recorded Choir (Baseline) could not build the voices: ${error instanceof Error ? error.message : 'unknown error'}`));
          break;
        }
        const spent = clock() - t0;
        stats.planMs += spent;
        stats.slices += 1;
        stats.longestSliceMs = Math.max(stats.longestSliceMs, spent);
        if (progressed) checkWaiters();
        await yieldNow();
      }
    } finally {
      pumping = false;
    }
  }

  function waitFor(p: Plan, seconds: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      waiters.push({ plan: p, seconds, resolve, reject });
      checkWaiters();
      void pump();
    });
  }

  const noHandle = (at: number): NoteHandle => ({ endTime: at, stop: () => undefined });

  return {
    async prepare(request: PrepareRequest): Promise<void> {
      if (disposed) throw new RecordedChoirError('Recorded Choir (Baseline) was closed.');
      const first = createPlan(request, request.fromBeat);
      // A resume or seek inside a plan that is already built (or being built just ahead of the position) uses it as it is:
      // the units are the baseline's choices for the pass, and a run is entered part-way. Anything else plans from here.
      const inside =
        plan !== null &&
        plan.baseKey === first.baseKey &&
        first.pass.fromBeat >= plan.pass.fromBeat - 1e-9 &&
        (plan.jobs.every((j) => j.done) || ((first.pass.fromBeat - plan.pass.fromBeat) * 60) / plan.pass.bpm <= minFrontier(plan) + 1);
      if (!inside) {
        release(plan);
        release(loopPlan);
        loopPlan = null;
        plan = first;
        // A seek into the middle of a loop region: later passes start at the region start and need their own plan.
        if (request.loop !== null && first.pass.fromBeat !== first.pass.regionStart) loopPlan = createPlan(request, first.pass.regionStart);
      } else {
        release(first);
      }
      active = true;
      setRecordedStatus({ phase: 'preparing', progress: 0 });
      const current = plan as Plan;
      const origin = ((first.pass.fromBeat - current.pass.fromBeat) * 60) / current.pass.bpm;
      const lead = Math.min(origin + (request.lead ?? START_LEAD), current.pass.seconds);
      const ticker = globalThis.setInterval(() => {
        const built = Math.min(minFrontier(current), current.pass.seconds);
        setRecordedStatus({ phase: 'preparing', progress: lead > 0 && Number.isFinite(built) ? Math.min(1, built / lead) : 1 });
      }, 100);
      try {
        await waitFor(current, lead);
      } finally {
        globalThis.clearInterval(ticker);
      }
      if (!disposed) setRecordedStatus({ phase: 'ready' });
    },

    async ready(seconds: number): Promise<void> {
      if (plan === null) return;
      active = true;
      await waitFor(plan, seconds);
    },

    beginPass(): void {
      lastIndex.clear();
      partPass.clear();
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
      const destination = destinations[note.partIndex];
      if (destination === undefined) return noHandle(note.startTime);
      const now = ctx.currentTime;
      const stoppers: ((when: number) => void)[] = [];
      let endTime = note.startTime;
      for (const job of use.jobs) {
        if (job.partIndex !== note.partIndex) continue;
        const unit = job.units[pos];
        if (unit === undefined) {
          if (!job.done) {
            missed = true;
            stats.missed += 1;
          }
          continue;
        }
        // The planned start of this note on the audio clock, then the start of the unit's buffer relative to it.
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
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        stats.nodes += 2;
        source.buffer = materialise(unit);
        unit.live += 1;
        source.connect(gain);
        gain.connect(destination);
        source.start(when, offset);
        const end = when + unit.duration - offset;
        unit.scheduledStart = bufferStart;
        unit.scheduledEnd = end;
        endTime = Math.max(endTime, end);
        source.onended = (): void => {
          source.disconnect();
          gain.disconnect();
          unit.live -= 1;
          if (unit.live === 0 && unit.buffer !== null) {
            unit.buffer = null;
            stats.liveBuffers -= 1;
          }
        };
        stoppers.push((at: number) => {
          gain.gain.cancelScheduledValues(at);
          gain.gain.setTargetAtTime(0, at, STOP_FADE);
          try {
            source.stop(at + STOP_PAD);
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
      active = false;
    },

    discard(): void {
      release(plan);
      release(loopPlan);
      plan = null;
      loopPlan = null;
      const wanted = waiters;
      waiters = [];
      for (const w of wanted) w.reject(new RecordedChoirError('Recorded Choir (Baseline) preparation was cancelled.'));
      lastIndex.clear();
      partPass.clear();
      active = false;
    },

    stats: () => ({ ...stats }),

    dispose(): void {
      if (disposed) return;
      this.discard();
      disposed = true;
    },
  };
}
