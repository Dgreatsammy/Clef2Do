// @vitest-environment happy-dom
// Review fixes for ACAPELLA loading: the file is checked before it is cached; the worker and the decoded bank are released when the
// user leaves ACAPELLA (or the engine closes), also in the middle of a load; WorkerBuilder.create leaves nothing behind when it fails.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BANK_CACHE_NAME } from '../recordedChoir/bank.ts';
import { defaultFetcher, getRecordedSource, loadRecordedSource, releaseRecordedSource, verifyBank, invalidateRecordedSource } from '../recordedChoir/loader.ts';
import { announcedPercent, getRecordedStatus, RECORDED_BANK_BYTES, RecordedCancelled, setRecordedStatus } from '../recordedChoir/status.ts';
import { WorkerBuilder } from '../recordedChoir/workerBuilder.ts';

const file = readFileSync(join(process.cwd(), 'public/audio/recorded-choir/recorded-choir-baseline.bin'));
const good = (): ArrayBuffer => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;

class FakeCache {
  store = new Map<string, Response>();
  puts: string[] = [];
  match(url: string): Promise<Response | undefined> {
    const hit = this.store.get(url);
    return Promise.resolve(hit === undefined ? undefined : hit.clone());
  }
  put(url: string, response: Response): Promise<void> {
    this.puts.push(url);
    this.store.set(url, response);
    return Promise.resolve();
  }
  delete(url: string): Promise<boolean> {
    return Promise.resolve(this.store.delete(url));
  }
}

let cache: FakeCache;
beforeEach(() => {
  cache = new FakeCache();
  vi.stubGlobal('caches', { open: (name: string) => (name === BANK_CACHE_NAME ? Promise.resolve(cache) : Promise.reject(new Error('wrong cache'))) });
  setRecordedStatus({ phase: 'idle' });
});
afterEach(() => {
  releaseRecordedSource();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const respond = (bytes: ArrayBuffer): Response => new Response(bytes.slice(0), { status: 200 });

describe('the bank is checked before it is cached', () => {
  it('knows the released file: size, structure and checksum agree', async () => {
    expect(file.byteLength).toBe(RECORDED_BANK_BYTES);
    await expect(verifyBank(good())).resolves.toBeUndefined();
  });

  it('rejects a truncated file, one with a flipped byte, and the wrong file', async () => {
    await expect(verifyBank(good().slice(0, 4_000_000))).rejects.toThrow(/incomplete/);
    const flipped = good();
    new Uint8Array(flipped)[5_000_000] ^= 1;
    await expect(verifyBank(flipped)).rejects.toThrow(/checksum/);
    await expect(verifyBank(new Uint8Array(RECORDED_BANK_BYTES).buffer)).rejects.toThrow();
  });

  it('a truncated response is rejected and nothing is cached; a good one is cached', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(respond(good().slice(0, 3_000_000)))));
    await expect(defaultFetcher('/bank.bin', () => undefined, false)).rejects.toThrow(/incomplete/);
    expect(cache.puts).toEqual([]);
    expect(cache.store.size).toBe(0);

    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(respond(good()))));
    const bytes = await defaultFetcher('/bank.bin', () => undefined, false);
    expect(bytes.byteLength).toBe(RECORDED_BANK_BYTES);
    expect(cache.puts).toEqual(['/bank.bin']);
    expect(cache.store.has('/bank.bin')).toBe(true);
  });

  it('a cached copy that fails the check is forgotten and fetched once more, then stored', async () => {
    cache.store.set('/bank.bin', respond(good().slice(0, 1_000_000)));
    const from: string[] = [];
    const fetcher = vi.fn(() => Promise.resolve(respond(good())));
    vi.stubGlobal('fetch', fetcher);
    const bytes = await defaultFetcher('/bank.bin', () => undefined, false, (s) => from.push(s));
    expect(bytes.byteLength).toBe(RECORDED_BANK_BYTES);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(from).toEqual(['network']);
    expect(cache.puts).toEqual(['/bank.bin']);
    // The stored copy is now the good one: no network is used.
    const again = await defaultFetcher('/bank.bin', () => undefined, false, (s) => from.push(s));
    expect(again.byteLength).toBe(RECORDED_BANK_BYTES);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(from).toEqual(['network', 'cache']);
  });
});

/** A worker that answers `init` with `ready` (after `readyAfterMs`), and records what was done to it. */
interface StubbedWorker {
  terminated: boolean;
  messages: { type: string }[];
}
function stubWorker(options: { readyAfterMs?: number | null; throwOnInit?: boolean } = {}): { workers: StubbedWorker[] } {
  const workers: StubbedWorker[] = [];
  class FakeWorker {
    onmessage: ((e: MessageEvent) => void) | null = null;
    onerror: ((e: ErrorEvent) => void) | null = null;
    terminated = false;
    messages: { type: string }[] = [];
    constructor() {
      workers.push(this);
    }
    postMessage(message: { type: string; buffer?: ArrayBuffer }, transfer?: Transferable[]): void {
      if (message.type === 'init') {
        if (options.throwOnInit === true) throw new DOMException('The ArrayBuffer is detached', 'DataCloneError');
        if (transfer !== undefined && message.buffer !== undefined) structuredClone(message.buffer, { transfer });
        if (options.readyAfterMs !== null) setTimeout(() => this.onmessage?.({ data: { type: 'ready' } } as MessageEvent), options.readyAfterMs ?? 0);
      }
      this.messages.push({ type: message.type });
    }
    terminate(): void {
      this.terminated = true;
    }
    dispatchEvent(): boolean {
      return true;
    }
  }
  vi.stubGlobal('Worker', FakeWorker);
  return { workers };
}

describe('WorkerBuilder.create leaves nothing behind when it fails', () => {
  it('postMessage throws: the worker is terminated, the promise rejects, no timer is left, nothing is unhandled', async () => {
    vi.useFakeTimers();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const { workers } = stubWorker({ throwOnInit: true });
    const result = WorkerBuilder.create(new ArrayBuffer(8), 15000).then(() => 'resolved', (e: unknown) => e);
    expect(await result).toBeInstanceOf(DOMException);
    expect(workers).toHaveLength(1);
    expect(workers[0]?.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0); // the 15 s timer was cleared
    await vi.advanceTimersByTimeAsync(20000);
    await Promise.resolve();
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('an already transferred (empty) buffer fails the same clean way', async () => {
    const { workers } = stubWorker();
    const buffer = new ArrayBuffer(8);
    structuredClone(buffer, { transfer: [buffer] });
    // The stub accepts transfers, so make the second one fail like a real worker does.
    workers.length = 0;
    vi.stubGlobal(
      'Worker',
      class {
        terminated = false;
        constructor() {
          workers.push(this as never);
        }
        postMessage(_m: unknown, transfer?: Transferable[]): void {
          if ((transfer?.[0] as ArrayBuffer | undefined)?.byteLength === 0) throw new DOMException('detached', 'DataCloneError');
        }
        terminate(): void {
          this.terminated = true;
        }
      },
    );
    await expect(WorkerBuilder.create(buffer, 1000)).rejects.toBeInstanceOf(DOMException);
    expect((workers[0] as unknown as { terminated: boolean }).terminated).toBe(true);
  });

  it('a worker that never answers is terminated at the time limit', async () => {
    vi.useFakeTimers();
    const { workers } = stubWorker({ readyAfterMs: null });
    const result = WorkerBuilder.create(new ArrayBuffer(8), 500).then(() => 'resolved', (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(600);
    expect(await result).toBeInstanceOf(Error);
    expect(workers[0]?.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('an abort terminates the worker and rejects with the quiet cancellation', async () => {
    vi.useFakeTimers();
    const { workers } = stubWorker({ readyAfterMs: null });
    const controller = new AbortController();
    const result = WorkerBuilder.create(new ArrayBuffer(8), 15000, controller.signal).then(() => 'resolved', (e: unknown) => e);
    controller.abort();
    expect(await result).toBeInstanceOf(RecordedCancelled);
    expect(workers[0]?.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});

describe('releasing the source (leaving ACAPELLA, closing the engine)', () => {
  const fetcher = () => vi.fn(() => Promise.resolve(good()));

  it('terminates the worker, drops the decoded bank and clears the status; choosing ACAPELLA again loads from the same bytes', async () => {
    const { workers } = stubWorker();
    const source = await loadRecordedSource(fetcher());
    expect(source.mode).toBe('worker');
    expect(getRecordedSource()).toBe(source);
    expect(getRecordedStatus().phase).toBe('ready');
    releaseRecordedSource();
    expect(workers[0]?.terminated).toBe(true);
    expect(getRecordedSource()).toBeNull();
    expect(getRecordedStatus().phase).toBe('idle');
    const again = await loadRecordedSource(fetcher());
    expect(again).not.toBe(source);
    expect(workers).toHaveLength(2);
    expect(getRecordedStatus().phase).toBe('ready');
    releaseRecordedSource();
    expect(workers[1]?.terminated).toBe(true);
  });

  it('a release during the download cancels cleanly: no failure, no status left behind, no worker, and a new load works', async () => {
    const { workers } = stubWorker();
    let release!: (b: ArrayBuffer) => void;
    const slow = vi.fn((_url: string, _p: unknown, _f: boolean, _s: unknown, signal?: AbortSignal) => new Promise<ArrayBuffer>((resolve, reject) => {
      release = resolve;
      signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const first = loadRecordedSource(slow).then(() => 'resolved', (e: unknown) => e);
    expect(getRecordedStatus().phase).toBe('loading');
    releaseRecordedSource();
    expect(await first).toBeInstanceOf(RecordedCancelled);
    expect(getRecordedStatus().phase).toBe('idle');
    expect(workers).toHaveLength(0);
    // The old download finishing late changes nothing.
    release(good());
    await new Promise((r) => setTimeout(r, 20));
    expect(getRecordedStatus().phase).toBe('idle');
    expect(getRecordedSource()).toBeNull();
    // A new load is not disturbed by the old one.
    const source = await loadRecordedSource(fetcher());
    expect(getRecordedSource()).toBe(source);
    expect(getRecordedStatus().phase).toBe('ready');
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('a release while the worker decodes terminates that worker and reports nothing', async () => {
    const { workers } = stubWorker({ readyAfterMs: 50 });
    const first = loadRecordedSource(fetcher()).then(() => 'resolved', (e: unknown) => e);
    await new Promise((r) => setTimeout(r, 10));
    expect(workers).toHaveLength(1);
    releaseRecordedSource();
    expect(await first).toBeInstanceOf(RecordedCancelled);
    expect(workers[0]?.terminated).toBe(true);
    expect(getRecordedStatus().phase).toBe('idle');
    await new Promise((r) => setTimeout(r, 80));
    expect(getRecordedStatus().phase).toBe('idle');
    expect(getRecordedSource()).toBeNull();
  });

  it('is safe when nothing was loaded, and twice', () => {
    expect(() => {
      releaseRecordedSource();
      releaseRecordedSource();
      invalidateRecordedSource();
    }).not.toThrow();
    expect(getRecordedStatus().phase).toBe('idle');
  });
});

describe('the page-side fallback does not download twice when nothing is cached (review LOW 8)', () => {
  it('without Cache Storage the worker gets a copy and the fallback decodes the page\'s own bytes (one fetch)', async () => {
    vi.stubGlobal('caches', undefined);
    // A worker that fails after the bytes were sent.
    vi.stubGlobal(
      'Worker',
      class {
        onerror: ((e: ErrorEvent) => void) | null = null;
        postMessage(message: { type: string }): void {
          if (message.type === 'init') setTimeout(() => this.onerror?.({ message: 'boom' } as ErrorEvent), 0);
        }
        terminate(): void {}
      },
    );
    const fetcher = vi.fn(() => Promise.resolve(good()));
    const source = await loadRecordedSource(fetcher);
    expect(source.mode).toBe('page');
    expect(fetcher).toHaveBeenCalledTimes(1);
  }, 60000);

  it('with Cache Storage the bytes are transferred (not copied) and the fallback reads the cache, as before', async () => {
    cache.store.set('/x', respond(good()));
    const sent: ArrayBuffer[] = [];
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: ((e: MessageEvent) => void) | null = null;
        postMessage(message: { type: string; buffer?: ArrayBuffer }): void {
          if (message.type === 'init' && message.buffer !== undefined) {
            sent.push(message.buffer);
            setTimeout(() => this.onmessage?.({ data: { type: 'ready' } } as MessageEvent), 0);
          }
        }
        terminate(): void {}
      },
    );
    const original = good();
    const fetcher = vi.fn(() => Promise.resolve(original));
    // The bank is in the cache under the loader's own URL.
    const { bankUrl } = await import('../recordedChoir/loader.ts');
    cache.store.set(bankUrl(), respond(good()));
    await loadRecordedSource(fetcher);
    expect(sent[0]).toBe(original); // the very buffer, not a copy
  });
});

describe('what a screen reader is told of progress', () => {
  it('changes only every 25%', () => {
    expect([0, 0.1, 0.24, 0.25, 0.49, 0.5, 0.74, 0.99, 1, 1.2, -1].map(announcedPercent)).toEqual([0, 0, 0, 25, 25, 50, 50, 75, 100, 100, 0]);
    const seen = new Set<number>();
    for (let i = 0; i <= 100; i++) seen.add(announcedPercent(i / 100));
    expect([...seen]).toEqual([0, 25, 50, 75, 100]);
  });
});
