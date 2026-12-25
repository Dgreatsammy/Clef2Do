// The page's side of the Recorded Choir worker: a Builder that forwards to worker.ts. Created only where module workers exist;
// everywhere else (tests, old browsers, a worker that fails to start) the page builds the units itself with UnitBuilder.
import { RecordedCancelled } from './status.ts';
import type { Builder, BuilderJob, BuilderSink, BuiltUnit } from './builder.ts';

type Out =
  | { type: 'ready' }
  | { type: 'error'; message: string; fatal?: boolean }
  | { type: 'unit'; plan: number; unit: BuiltUnit }
  | { type: 'done'; plan: number; job: number };

export class WorkerBuilder implements Builder {
  private readonly worker: Worker;
  private readonly sinks = new Map<number, BuilderSink>();

  private constructor(worker: Worker) {
    this.worker = worker;
  }

  /**
   * Starts the worker and has it decode the bank. The bytes are transferred (not copied): `buffer` is empty afterwards. Rejects if the
   * worker cannot start, fails, or does not answer within `timeoutMs`, or if `signal` is aborted (the worker is then terminated). On
   * every failure the worker is terminated and the timer cleared, so nothing is left running or unhandled.
   */
  static create(buffer: ArrayBuffer, timeoutMs = 15000, signal?: AbortSignal): Promise<WorkerBuilder> {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    } catch (error: unknown) {
      return Promise.reject(error instanceof Error ? error : new Error('worker could not start'));
    }
    // The listeners are set up in a function of their own, so that no closure keeps the 8 MB download alive after the transfer.
    const { ready, fail } = WorkerBuilder.listen(worker);
    const onAbort = (): void => fail(new RecordedCancelled('ACAPELLA loading was cancelled.'));
    const timer = setTimeout(() => fail(new Error('the worker did not answer in time')), timeoutMs);
    // Attached before anything can throw, so a rejection is always handled.
    const done = ready.finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    });
    if (signal?.aborted === true) onAbort();
    else {
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        // Throws (DataCloneError) if the buffer was already transferred or detached.
        worker.postMessage({ type: 'init', buffer }, [buffer]);
      } catch (error: unknown) {
        fail(error instanceof Error ? error : new Error('the recordings could not be sent to the worker'));
      }
    }
    return done;
  }

  private static listen(worker: Worker): { ready: Promise<WorkerBuilder>; fail: (error: Error) => void } {
    let fail: (error: Error) => void = () => undefined;
    const ready = new Promise<WorkerBuilder>((resolve, reject) => {
      const builder = new WorkerBuilder(worker);
      let isReady = false;
      fail = (error) => {
        if (isReady) return;
        worker.terminate();
        reject(error);
      };
      worker.onmessage = (event: MessageEvent<Out>): void => {
        const m = event.data;
        if (m.type === 'ready') {
          if (isReady) return;
          isReady = true;
          resolve(builder);
        } else if (m.type === 'error') {
          if (!isReady) fail(new Error(m.message));
          else for (const sink of builder.sinks.values()) sink.error(m.message);
        } else if (m.type === 'unit') {
          builder.sinks.get(m.plan)?.unit(m.plan, m.unit);
        } else if (m.type === 'done') {
          builder.sinks.get(m.plan)?.done(m.plan, m.job);
        }
      };
      worker.onerror = (event: ErrorEvent): void => {
        const message = event.message || 'worker failed';
        if (!isReady) fail(new Error(message));
        else for (const sink of builder.sinks.values()) sink.error(message);
      };
    });
    return { ready, fail: (error) => fail(error) };
  }

  start(plan: number, jobs: readonly BuilderJob[], rate: number, sink: BuilderSink): void {
    this.sinks.set(plan, sink);
    this.worker.postMessage({ type: 'start', plan, jobs, rate });
  }

  stop(plan: number): void {
    this.sinks.delete(plan);
    this.worker.postMessage({ type: 'stop', plan });
  }

  setHorizon(plan: number, seconds: number): void {
    this.worker.postMessage({ type: 'horizon', plan, seconds });
  }

  setActive(active: boolean): void {
    this.worker.postMessage({ type: 'active', active });
  }

  dispose(): void {
    this.sinks.clear();
    this.worker.postMessage({ type: 'dispose' });
    this.worker.terminate();
  }
}
