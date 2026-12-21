// Web Worker entry: builds the Recorded Choir units off the main thread. Messages in: init (the bank file), start, stop, horizon, active,
// dispose. Messages out: ready, error, unit (its samples are transferred, not copied), done. All the work is builder.ts.
import { decodeBank } from './bank.ts';
import { UnitBuilder, type BuiltUnit, type BuilderJob } from './builder.ts';

type In =
  | { type: 'init'; buffer: ArrayBuffer }
  | { type: 'start'; plan: number; jobs: BuilderJob[]; rate: number }
  | { type: 'stop'; plan: number }
  | { type: 'horizon'; plan: number; seconds: number }
  | { type: 'active'; active: boolean }
  | { type: 'dispose' };

const scope = self as unknown as { postMessage(message: unknown, transfer?: Transferable[]): void; onmessage: ((event: MessageEvent<In>) => void) | null; close(): void };
let builder: UnitBuilder | null = null;

const sink = {
  unit(plan: number, unit: BuiltUnit): void {
    scope.postMessage({ type: 'unit', plan, unit }, [unit.samples.buffer]);
  },
  done(plan: number, job: number): void {
    scope.postMessage({ type: 'done', plan, job });
  },
  error(message: string): void {
    scope.postMessage({ type: 'error', message });
  },
};

scope.onmessage = (event): void => {
  const m = event.data;
  if (m.type === 'init') {
    decodeBank(m.buffer).then(
      (bank) => {
        // Slices of 20 ms: nothing else runs in this worker, and the page asks for the work in time order.
        builder = new UnitBuilder(bank, { sliceMs: 20 });
        scope.postMessage({ type: 'ready' });
      },
      (error: unknown) => scope.postMessage({ type: 'error', fatal: true, message: error instanceof Error ? error.message : 'bank could not be decoded' }),
    );
  } else if (m.type === 'start') {
    builder?.start(m.plan, m.jobs, m.rate, sink);
  } else if (m.type === 'stop') {
    builder?.stop(m.plan);
  } else if (m.type === 'horizon') {
    builder?.setHorizon(m.plan, m.seconds);
  } else if (m.type === 'active') {
    builder?.setActive(m.active);
  } else if (m.type === 'dispose') {
    builder?.dispose();
    scope.close();
  }
};
