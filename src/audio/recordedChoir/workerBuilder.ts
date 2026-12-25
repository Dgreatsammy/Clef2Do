// The page's side of the Recorded Choir worker: a Builder that forwards to worker.ts. Created only where module workers exist;
// everywhere else (tests, old browsers, a worker that fails to start) the page builds the units itself with UnitBuilder.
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
   * worker cannot start, fails, or does not answer within `timeoutMs`.
   */
  static create(buffer: ArrayBuffer, timeoutMs = 15000): Promise<WorkerBuilder> {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    } catch (error: unknown) {
      return Promise.reject(error instanceof Error ? error : new Error('worker could not start'));
    }
    // The listeners are set up in a function of their own, so that no closure keeps the 8 MB download alive after the transfer.
    const ready = WorkerBuilder.listen(worker);
    const timer = setTimeout(() => worker.dispatchEvent(new ErrorEvent('error', { message: 'the worker did not answer in time' })), timeoutMs);
    worker.postMessage({ type: 'init', buffer }, [buffer]);
    return ready.finally(() => clearTimeout(timer));
  }

  private static listen(worker: Worker): Promise<WorkerBuilder> {
    return new Promise<WorkerBuilder>((resolve, reject) => {
      const builder = new WorkerBuilder(worker);
      let ready = false;
      worker.onmessage = (event: MessageEvent<Out>): void => {
        const m = event.data;
        if (m.type === 'ready') {
          ready = true;
          resolve(builder);
        } else if (m.type === 'error') {
          if (!ready) {
            worker.terminate();
            reject(new Error(m.message));
          } else {
            for (const sink of builder.sinks.values()) sink.error(m.message);
          }
        } else if (m.type === 'unit') {
          builder.sinks.get(m.plan)?.unit(m.plan, m.unit);
        } else if (m.type === 'done') {
          builder.sinks.get(m.plan)?.done(m.plan, m.job);
        }
      };
      worker.onerror = (event: ErrorEvent): void => {
        const message = event.message || 'worker failed';
        if (!ready) {
          worker.terminate();
          reject(new Error(message));
        } else {
          for (const sink of builder.sinks.values()) sink.error(message);
        }
      };
    });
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
