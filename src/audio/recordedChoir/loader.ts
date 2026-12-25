// Fetching, caching and starting the ACAPELLA bank, once per page.
//  - Lazy: nothing is fetched until the instrument is chosen.
//  - The file is kept in its own Cache API cache, so it is downloaded once and then works offline; an app update
//    leaves it alone (the cache name does not start with the app cache prefix).
//  - The bank is decoded by a Web Worker where the browser has module workers (the page stays free for the controls and
//    the highlight); otherwise, or if the worker cannot start, by the page itself, in small slices.
//  - A damaged download or cached copy is rejected by the decoder (never played as noise); a bad cached copy is
//    removed and fetched again once.
//  - The downloaded bytes are handed to the worker (transferred, not copied) and decoded once; the decoded bank stays in the worker for
//    the whole visit and is reused by every play, tempo change and score (`current`).
//  - Every wait has a watchdog (no bytes, no reply from the worker), so nothing can wait for ever.
//  - A failure is reported (status 'failed') and thrown as RecordedChoirError. Nothing else plays in its place. `loadRecordedSource`
//    tries again on the next call; `retryRecordedSource` drops what was built and starts over (the Try again button).
import { BANK_CACHE_NAME, BANK_PATH, decodeBank, inspectBank, type BankInfo, type RecordedBank } from './bank.ts';
import { UnitBuilder, type Builder } from './builder.ts';
import { RECORDED_BANK_BYTES, RecordedChoirError, setRecordedStatus } from './status.ts';

export interface RecordedSource {
  readonly builder: Builder;
  /** Where the units are built: a worker, or the page. */
  readonly mode: 'worker' | 'page';
  /** The bank's header facts (source, licence, the recorded pitches of each singer). */
  readonly info: BankInfo;
}

let current: RecordedSource | null = null;
let loading: Promise<RecordedSource> | null = null;

export const getRecordedSource = (): RecordedSource | null => current;

/** For tests and the listening page, which supply the decoded bank themselves (units are then built on the page). */
export function setRecordedBank(bank: RecordedBank | null): void {
  current?.builder.dispose();
  current = bank === null ? null : { builder: new UnitBuilder(bank), mode: 'page', info: bank.info };
  setRecordedStatus(bank === null ? { phase: 'idle' } : { phase: 'ready' });
}

export const bankUrl = (): string => `${import.meta.env.BASE_URL}${BANK_PATH}`;

/** `onSource` is told where the bytes come from: this device's cache ('cache') or the network. */
export type BankFetcher = (url: string, onProgress: (fraction: number) => void, forceNetwork: boolean, onSource?: (from: 'cache' | 'network') => void) => Promise<ArrayBuffer>;

/** Milliseconds without a byte (or without a response) after which a download is given up. */
export const DOWNLOAD_STALL_MS = 20000;
/** Milliseconds the worker may take to decode the bank before the page decodes it itself. */
export const WORKER_START_MS = 15000;

async function readWithProgress(response: Response, onProgress: (fraction: number) => void, abort: () => void): Promise<ArrayBuffer> {
  const total = Number(response.headers.get('content-length')) || RECORDED_BANK_BYTES;
  const reader = response.body?.getReader();
  if (reader === undefined) return response.arrayBuffer();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stalled = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abort();
        reject(new Error('the download stopped (no data for 20 seconds)'));
      }, DOWNLOAD_STALL_MS);
    });
    let step: ReadableStreamReadResult<Uint8Array>;
    try {
      step = await Promise.race([reader.read(), stalled]);
    } finally {
      clearTimeout(timer);
    }
    if (step.done) break;
    chunks.push(step.value);
    received += step.value.length;
    onProgress(Math.min(1, received / total));
  }
  const all = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all.buffer;
}

export const defaultFetcher: BankFetcher = async (url, onProgress, forceNetwork, onSource) => {
  let store: Cache | null = null;
  try {
    if (typeof caches !== 'undefined') {
      store = await caches.open(BANK_CACHE_NAME);
      if (!forceNetwork) {
        const hit = await store.match(url);
        if (hit !== undefined) {
          onSource?.('cache');
          return await hit.arrayBuffer();
        }
      }
    }
  } catch {
    store = null;
  }
  onSource?.('network');
  const controller = new AbortController();
  let headTimer: ReturnType<typeof setTimeout> | undefined;
  const response = await new Promise<Response>((resolve, reject) => {
    headTimer = setTimeout(() => {
      controller.abort();
      reject(new Error('the server did not answer (20 seconds)'));
    }, DOWNLOAD_STALL_MS);
    fetch(url, { signal: controller.signal }).then(resolve, reject);
  }).finally(() => clearTimeout(headTimer));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const copy = store === null ? null : response.clone();
  const buffer = await readWithProgress(response, onProgress, () => controller.abort());
  if (store !== null && copy !== null) {
    try {
      await store.put(url, copy);
    } catch {
      // Storage full or refused: the instrument still works for this visit, but will download again next time.
    }
  }
  return buffer;
};

async function forget(url: string): Promise<void> {
  try {
    if (typeof caches !== 'undefined') await (await caches.open(BANK_CACHE_NAME)).delete(url);
  } catch {
    // Nothing to remove.
  }
}

function describe(error: unknown): string {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline) return 'You are offline and the recordings have not been downloaded on this device yet.';
  return error instanceof Error ? error.message : 'unknown error';
}

/**
 * Starts the builder for a downloaded bank: in a worker if possible (the bytes are transferred to it, so the page does not keep a
 * second copy), else on the page. Throws if the bank is damaged. `again` gives the bytes a second time (from the cache) if the
 * worker could not use the first ones.
 */
async function startBuilder(buffer: ArrayBuffer, again: () => Promise<ArrayBuffer>, local: boolean): Promise<RecordedSource> {
  const info = inspectBank(buffer);
  let bytes: ArrayBuffer | null = buffer;
  if (typeof Worker !== 'undefined') {
    try {
      const { WorkerBuilder } = await import('./workerBuilder.ts');
      bytes = null; // handed over: `buffer` is empty from here on
      return { builder: await WorkerBuilder.create(buffer, WORKER_START_MS), mode: 'worker', info };
    } catch {
      // No module workers here, or the worker failed to start, to decode or to answer in time: build on the page (a damaged bank fails again below).
    }
  }
  bytes ??= await again();
  const bank = await decodeBank(bytes, (p) => setRecordedStatus({ phase: 'loading', local, progress: 0.8 + p * 0.2 }));
  return { builder: new UnitBuilder(bank), mode: 'page', info: bank.info };
}

/** Loads the bank and starts its builder once. A failure is not remembered, so the next call tries again. */
export function loadRecordedSource(fetcher: BankFetcher = defaultFetcher): Promise<RecordedSource> {
  if (current !== null) return Promise.resolve(current);
  if (loading === null) {
    const url = bankUrl();
    let local = false;
    const note = (from: 'cache' | 'network'): void => {
      local = from === 'cache';
    };
    const fetchBank = (forceNetwork: boolean): Promise<ArrayBuffer> => fetcher(url, (p) => setRecordedStatus({ phase: 'loading', local, progress: p * 0.8 }), forceNetwork, note);
    setRecordedStatus({ phase: 'loading', progress: 0 });
    loading = (async () => {
      let buffer = await fetchBank(false);
      setRecordedStatus({ phase: 'loading', local, progress: 0.8 });
      try {
        return await startBuilder(buffer, () => fetchBank(false), local);
      } catch (first) {
        // A damaged cached copy: remove it and fetch again once. A damaged download fails the same way and is reported.
        await forget(url);
        buffer = await fetchBank(true);
        try {
          return await startBuilder(buffer, () => fetchBank(false), local);
        } catch {
          throw first;
        }
      }
    })().then(
      (source) => {
        current = source;
        loading = null;
        setRecordedStatus({ phase: 'ready' });
        return source;
      },
      async (error: unknown) => {
        loading = null;
        await forget(url);
        const message = `ACAPELLA could not be loaded: ${describe(error)}`;
        setRecordedStatus({ phase: 'failed', message });
        throw new RecordedChoirError(message);
      },
    );
  }
  return loading;
}

/** Drops the builder (a failed or stuck one) so that the next `loadRecordedSource` builds a fresh one from the cached recordings. */
export function invalidateRecordedSource(): void {
  current?.builder.dispose();
  current = null;
}

/** The Try again button: starts over from the cached (or downloaded) recordings. Resolves when ready; rejects with the reason. */
export function retryRecordedSource(fetcher: BankFetcher = defaultFetcher): Promise<RecordedSource> {
  invalidateRecordedSource();
  return loadRecordedSource(fetcher);
}
