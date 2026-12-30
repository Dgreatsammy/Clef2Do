// A fake ACAPELLA builder for tests: it delivers the units of a plan `speed` seconds of music per second of wall time (all voices
// together), in time order, like the real builder (multi-note runs, `count > 1`; one plan at a time, in the order they were started;
// held at the plan's horizon). Run it with fake timers.
import type { Builder, BuilderJob, BuilderSink } from '../recordedChoir/builder.ts';

const TICK_MS = 50;

interface FakePlan {
  readonly jobs: readonly BuilderJob[];
  readonly rate: number;
  readonly sink: BuilderSink;
  built: number;
  horizon: number;
  readonly next: number[];
  readonly done: boolean[];
}

export interface FakeBuilderOptions {
  /** Notes per unit (a run), at most. Default 1. */
  readonly run?: number;
  /** Jobs (by index) that never deliver anything: the other voices go on, so the plan makes no progress but the builder is not silent. */
  readonly stuck?: ReadonlySet<number>;
  /** Notes (job, note index) whose unit is never delivered although the voice goes on past them (a plan whose units do not fit, or a lost unit). */
  readonly drop?: (job: number, note: number) => boolean;
}

export class FakeBuilder implements Builder {
  starts = 0;
  stops = 0;
  disposed = false;
  /** Every setActive call, in order. */
  readonly activity: boolean[] = [];
  active = false;
  units = 0;
  speed: number;
  readonly options: FakeBuilderOptions;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly plans = new Map<number, FakePlan>();
  /** Ids of the plans started, in order (a plan id must be unique over the builder's life). */
  readonly ids: number[] = [];

  constructor(speed: number, options: FakeBuilderOptions = {}) {
    this.speed = speed;
    this.options = options;
  }

  get planCount(): number {
    return this.plans.size;
  }

  start(plan: number, jobs: readonly BuilderJob[], rate: number, sink: BuilderSink): void {
    this.starts += 1;
    this.ids.push(plan);
    this.plans.set(plan, { jobs, rate, sink, built: 0, horizon: Number.POSITIVE_INFINITY, next: jobs.map(() => 0), done: jobs.map(() => false) });
    this.timer ??= setInterval(() => this.tick(), TICK_MS);
  }

  stop(plan: number): void {
    this.stops += 1;
    this.plans.delete(plan);
  }

  /** Every horizon the voice set, in order. */
  readonly horizons: number[] = [];

  setHorizon(plan: number, seconds: number): void {
    this.horizons.push(seconds);
    const p = this.plans.get(plan);
    if (p !== undefined) p.horizon = seconds;
  }

  setActive(active: boolean): void {
    this.active = active;
    this.activity.push(active);
  }

  /** The builder reports an error to every plan's sink (a worker that ran out of memory, say). */
  fail(message: string): void {
    for (const p of [...this.plans.values()]) p.sink.error(message);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.plans.clear();
  }

  private finished(p: FakePlan): boolean {
    return p.done.every(Boolean);
  }

  private tick(): void {
    if (!this.active) return;
    const run = this.options.run ?? 1;
    // The first plan that has something it may still build gets the time (plans are served in the order they were started).
    for (const [id, p] of [...this.plans]) {
      if (this.finished(p)) continue;
      // Like the real builder: a voice builds its next unit whole when that unit's first note starts within the horizon, so time passes
      // only while some voice may still build.
      const runnable = p.jobs.some((j, k) => !p.done[k] && this.options.stuck?.has(k) !== true && (j.notes[p.next[k] as number]?.start ?? Number.POSITIVE_INFINITY) <= p.horizon);
      if (!runnable && !p.jobs.some((j, k) => !p.done[k] && (p.next[k] as number) >= j.notes.length)) continue;
      p.built += (this.speed * TICK_MS) / 1000;
      p.jobs.forEach((job, j) => {
        if (this.options.stuck?.has(j) === true) return;
        let i = p.next[j] as number;
        for (;;) {
          if (i >= job.notes.length) break;
          const first = job.notes[i] as { start: number; duration: number };
          if (first.start > p.horizon) break;
          const count = Math.min(run, job.notes.length - i);
          const last = job.notes[i + count - 1] as { start: number; duration: number };
          const end = last.start + last.duration;
          if (end > p.built) break;
          const length = Math.max(1, Math.round((end - first.start) * p.rate));
          if (count === 1 && this.options.drop?.(j, i) === true) {
            // The voice goes on, but this unit is lost: the frontier moves past it on the next unit.
            i += 1;
            continue;
          }
          this.units += 1;
          p.sink.unit(id, { job: j, firstNote: i, noteCount: count, start: first.start, samples: new Int16Array(length), scale: 1e-4, file: 'fake', kind: 'fake', shift: 0 });
          i += count;
        }
        p.next[j] = i;
        if (i >= job.notes.length && !p.done[j]) {
          p.done[j] = true;
          p.sink.done(id, j);
        }
      });
      return;
    }
  }
}
