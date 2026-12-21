// Builds the baseline's voices unit by unit, in time order, in slices of a few milliseconds. This is the heavy part of Recorded
// Choir (about 8 s of CPU for a 52 s hymn on a desktop core, see the report). It has no DOM and no audio context, so it runs
// either on the page (tests, and browsers without module workers) or in a Web Worker (worker.ts), with the same code.
//
// Each finished unit is put on the global 16 kHz grid of the pass (what the approved listening files were written on) and then
// converted to the audio context's own rate with a polyphase filter (cutoff 8 kHz). Chromium would otherwise interpolate a 16 kHz
// buffer linearly, which measurably dulls 4 to 8 kHz and adds images above 8 kHz (resampler-probe.mjs). Units are returned as
// 16-bit integers with a scale factor.
import { buildVoice, emptyStat, type VoiceNote, type VoiceUnit } from './baseline.ts';
import type { RecordedBank } from './bank.ts';
import { resamplePoly, resamplePolyAt } from './resamplePoly.ts';

/** Sample rate of the approved listening files. */
export const BUFFER_RATE = 16000;

export interface BuilderJob {
  readonly partIndex: number;
  readonly singer: number;
  readonly singerId: string;
  readonly seed: number;
  readonly notes: readonly VoiceNote[];
}

export interface BuiltUnit {
  readonly job: number;
  readonly firstNote: number;
  readonly noteCount: number;
  /** Seconds from the start of the pass to the first sample (on the 16 kHz grid). */
  readonly start: number;
  /** 16-bit samples at the context's rate, times `scale`. */
  readonly samples: Int16Array;
  readonly scale: number;
  /** Segment choice and shift of this unit, for reports. */
  readonly file: string;
  readonly kind: string;
  readonly shift: number;
}

export interface BuilderSink {
  unit(plan: number, unit: BuiltUnit): void;
  done(plan: number, job: number): void;
  error(message: string): void;
}

export interface Builder {
  /** Starts building a plan's jobs. Plans are served in the order they were started. */
  start(plan: number, jobs: readonly BuilderJob[], rate: number, sink: BuilderSink): void;
  stop(plan: number): void;
  /**
   * Pass time (seconds) up to which the plan's voices are built; a voice whose next note starts later waits until the horizon
   * moves on. Default: no limit. Keeps the memory of a long score bounded (the page raises it as playback goes on).
   */
  setHorizon(plan: number, seconds: number): void;
  /** Building runs only while active. */
  setActive(active: boolean): void;
  dispose(): void;
}

interface Running {
  readonly job: BuilderJob;
  readonly index: number;
  readonly generator: Generator<VoiceUnit | undefined, void>;
  /** Pass time up to which this voice is built. */
  frontier: number;
  done: boolean;
}

interface PlanState {
  readonly id: number;
  horizon: number;
  readonly rate: number;
  readonly sink: BuilderSink;
  readonly jobs: Running[];
}

export interface BuilderOptions {
  yieldNow?: () => Promise<void>;
  now?: () => number;
  /** Milliseconds of work per slice. Default 8. */
  sliceMs?: number;
}

/** A unit as 16-bit samples at `rate`, placed on the pass's 16 kHz grid. */
export function convertUnit(unit: VoiceUnit, rate: number): { start: number; samples: Int16Array; scale: number } {
  const { first, samples } = resamplePolyAt(unit.seg, 160, 441, unit.pos);
  const atRate = rate === BUFFER_RATE ? samples : resamplePoly(samples, rate, BUFFER_RATE);
  let peak = 0;
  for (let i = 0; i < atRate.length; i++) peak = Math.max(peak, Math.abs(atRate[i] as number));
  const scale = peak > 0 ? peak / 32767 : 1;
  const ints = new Int16Array(atRate.length);
  for (let i = 0; i < atRate.length; i++) ints[i] = Math.round((atRate[i] as number) / scale);
  return { start: first / BUFFER_RATE, samples: ints, scale };
}

export class UnitBuilder implements Builder {
  private readonly bank: RecordedBank;
  private readonly yieldNow: () => Promise<void>;
  private readonly clock: () => number;
  private readonly sliceMs: number;
  private plans: PlanState[] = [];
  private active = false;
  private pumping = false;
  private disposed = false;
  /** Work done, for the report. */
  readonly stats = { busyMs: 0, slices: 0, longestSliceMs: 0, units: 0 };

  constructor(bank: RecordedBank, options: BuilderOptions = {}) {
    this.bank = bank;
    this.yieldNow = options.yieldNow ?? ((): Promise<void> => new Promise((resolve) => globalThis.setTimeout(resolve, 0)));
    this.clock = options.now ?? ((): number => performance.now());
    this.sliceMs = options.sliceMs ?? 8;
  }

  start(plan: number, jobs: readonly BuilderJob[], rate: number, sink: BuilderSink): void {
    const running: Running[] = jobs.map((job, index) => ({
      job,
      index,
      generator: buildVoice(this.bank.singer(job.singerId), job.notes, job.seed, emptyStat(job.notes.length)),
      frontier: 0,
      done: false,
    }));
    this.plans.push({ id: plan, horizon: Number.POSITIVE_INFINITY, rate, sink, jobs: running });
    void this.pump();
  }

  stop(plan: number): void {
    for (const p of this.plans) if (p.id === plan) for (const r of p.jobs) r.generator.return();
    this.plans = this.plans.filter((p) => p.id !== plan);
  }

  setHorizon(plan: number, seconds: number): void {
    for (const p of this.plans) if (p.id === plan) p.horizon = seconds;
    if (this.active) void this.pump();
  }

  setActive(active: boolean): void {
    this.active = active;
    if (active) void this.pump();
  }

  dispose(): void {
    this.disposed = true;
    for (const p of [...this.plans]) this.stop(p.id);
  }

  private next(): { plan: PlanState; run: Running } | null {
    for (const plan of this.plans) {
      let best: Running | null = null;
      for (const r of plan.jobs) if (!r.done && r.frontier <= plan.horizon && (best === null || r.frontier < best.frontier)) best = r;
      if (best !== null) return { plan, run: best };
    }
    return null;
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (!this.disposed && this.active) {
        const pick = this.next();
        if (pick === null) break;
        const { plan, run } = pick;
        const t0 = this.clock();
        try {
          while (this.clock() - t0 < this.sliceMs) {
            const step = run.generator.next();
            if (step.done === true) {
              run.done = true;
              run.frontier = Number.POSITIVE_INFINITY;
              plan.sink.done(plan.id, run.index);
              break;
            }
            if (step.value !== undefined) {
              const unit = step.value;
              const converted = convertUnit(unit, plan.rate);
              run.frontier = run.job.notes[unit.firstNote + unit.noteCount]?.start ?? Number.POSITIVE_INFINITY;
              plan.sink.unit(plan.id, { job: run.index, firstNote: unit.firstNote, noteCount: unit.noteCount, ...converted, file: unit.file, kind: unit.kind, shift: unit.shift });
              this.stats.units += 1;
              break;
            }
          }
        } catch (error: unknown) {
          plan.sink.error(error instanceof Error ? error.message : 'unknown error');
          this.active = false;
          break;
        }
        const spent = this.clock() - t0;
        this.stats.busyMs += spent;
        this.stats.slices += 1;
        this.stats.longestSliceMs = Math.max(this.stats.longestSliceMs, spent);
        await this.yieldNow();
      }
    } finally {
      this.pumping = false;
    }
  }
}
