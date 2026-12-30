// Fetching, caching and starting the ACAPELLA bank, once per page.
//  - Lazy: nothing is fetched until the instrument is chosen.
//  - The file is kept in its own Cache API cache, so it is downloaded once and then works offline; an app update
//    leaves it alone (the cache name does not start with the app cache prefix).
//  - The bank is decoded by a Web Worker where the browser has module workers (the page stays free for the controls and
//    the highlight); otherwise, or if the worker cannot start, by the page itself, in small slices.
//  - The default fetcher checks the bytes (the exact size, the bank's structure, and its SHA-256) BEFORE they are cached, so a truncated
//    or wrong file is never stored; a cached copy that fails the same check is removed and fetched again once. The decoder still rejects
//    any damage that is left (never played as noise).
//  - `releaseRecordedSource` (leaving ACAPELLA, closing the engine, leaving the page) cancels a load in flight, terminates the worker and
//    drops the decoded bank (about 13 MB). The file stays in Cache Storage, so choosing ACAPELLA again decodes it from there.
//  - The downloaded bytes are handed to the worker (transferred, not copied) and decoded once; the decoded bank stays in the worker while
//    ACAPELLA is the chosen instrument and is reused by every play, tempo change and score (`current`), until `releaseRecordedSource`.
//  - Every wait has a watchdog (no bytes, no reply from the worker), so nothing can wait for ever.
//  - A failure is reported (status 'failed') and thrown as RecordedChoirError. Nothing else plays in its place. `loadRecordedSource`
//    tries again on the next call; `retryRecordedSource` drops what was built and starts over (the Try again button).
import { BANK_CACHE_NAME, BANK_PATH, decodeBank, inspectBank, type BankInfo, type RecordedBank } from './bank.ts';
import { UnitBuilder, type Builder } from './builder.ts';
import { isMemoryFailure, RECORDED_BANK_BYTES, RECORDED_BANK_SHA256, RECORDED_MEMORY_MESSAGE, RecordedCancelled, RecordedChoirError, RecordedMemoryError, setRecordedStatus } from './status.ts';

export interface RecordedSource {
  readonly builder: Builder;
  /** Where the units are built: a worker, or the page. */
  readonly mode: 'worker' | 'page';
  /** The bank's header facts (source, licence, the recorded pitches of each singer). */
  readonly info: BankInfo;
}

let current: RecordedSource | null = null;
let loading: Promise<RecordedSource> | null = null;
/** Bumped by every release; a load that started under an older number is cancelled and throws its result away. */
let generation = 0;
let abort: AbortController | null = null;

const cancelled = (): RecordedCancelled => new RecordedCancelled('ACAPELLA loading was cancelled.');

export const getRecordedSource = (): RecordedSource | null => current;

/** For tests and the listening page, which supply the decoded bank themselves (units are then built on the page). */
export function setRecordedBank(bank: RecordedBank | null): void {
  current?.builder.dispose();
  current = bank === null ? null : { builder: new UnitBuilder(bank), mode: 'page', info: bank.info };
  setRecordedStatus(bank === null ? { phase: 'idle' } : { phase: 'ready' });
}

/** For tests: makes `builder` the shared source (a fake that delivers units at a chosen speed). */
export function setRecordedBuilder(builder: Builder, info: BankInfo): void {
  current?.builder.dispose();
  current = { builder, mode: 'page', info };
  setRecordedStatus({ phase: 'ready' });
}

export const bankUrl = (): string => `${import.meta.env.BASE_URL}${BANK_PATH}`;

/** `onSource` is told where the bytes come from: this device's cache ('cache') or the network. */
export type BankFetcher = (url: string, onProgress: (fraction: number) => void, forceNetwork: boolean, onSource?: (from: 'cache' | 'network') => void, signal?: AbortSignal) => Promise<ArrayBuffer>;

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

/**
 * Checks the released bank before it is cached or used: exact size, the bank's structure (header, file table, lengths), and its
 * SHA-256 (where the browser offers `crypto.subtle`, which needs a secure context). Throws a message in words on any mismatch.
 */
export async function verifyBank(buffer: ArrayBuffer): Promise<void> {
  if (buffer.byteLength !== RECORDED_BANK_BYTES) throw new Error(`the recordings are incomplete or the wrong file (${buffer.byteLength} of ${RECORDED_BANK_BYTES} bytes)`);
  inspectBank(buffer);
  const subtle = typeof crypto === 'undefined' ? undefined : crypto.subtle;
  if (subtle === undefined) return;
  const digest = new Uint8Array(await subtle.digest('SHA-256', buffer));
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  if (hex !== RECORDED_BANK_SHA256) throw new Error('the recordings are damaged (checksum mismatch)');
}

export const defaultFetcher: BankFetcher = async (url, onProgress, forceNetwork, onSource, signal) => {
  let store: Cache | null = null;
  try {
    if (typeof caches !== 'undefined') {
      store = await caches.open(BANK_CACHE_NAME);
      if (!forceNetwork) {
        const hit = await store.match(url);
        if (hit !== undefined) {
          const bytes = await hit.arrayBuffer();
          try {
            await verifyBank(bytes);
            onSource?.('cache');
            return bytes;
          } catch {
            // A truncated or damaged copy from an earlier visit: forget it and download again (once, below).
            await store.delete(url);
          }
        }
      }
    }
  } catch {
    store = null;
  }
  if (signal?.aborted === true) throw cancelled();
  onSource?.('network');
  const controller = new AbortController();
  const onAbort = (): void => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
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
    // Checked before anything is stored: a truncated or wrong file is never cached.
    try {
      await verifyBank(buffer);
    } catch (error: unknown) {
      void copy?.body?.cancel().catch(() => undefined);
      throw error;
    }
    if (store !== null && copy !== null && !(signal?.aborted as boolean | undefined)) {
      try {
        await store.put(url, copy);
      } catch {
        // Storage full or refused: the instrument still works for this visit, but will download again next time.
      }
    }
    return buffer;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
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

/** True when the bank is in Cache Storage, so that the bytes can be had again without a download. */
async function isCached(url: string): Promise<boolean> {
  try {
    return typeof caches !== 'undefined' && (await (await caches.open(BANK_CACHE_NAME)).match(url)) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Starts the builder for a downloaded bank: in a worker if possible (the bytes are transferred to it, so the page does not keep a
 * second copy), else on the page. Throws if the bank is damaged. `again` gives the bytes a second time (from the cache) if the
 * worker could not use the first ones.
 * Where the bank is NOT in Cache Storage (storage refused or unavailable), `again` would download 8 MB a second time. There the worker
 * gets a copy and the page keeps the original until the worker has answered (two copies for a few seconds, only in that case), so the
 * page-side fallback never downloads again.
 */
async function startBuilder(buffer: ArrayBuffer, again: () => Promise<ArrayBuffer>, local: boolean, signal: AbortSignal, url: string): Promise<RecordedSource> {
  const info = inspectBank(buffer);
  let bytes: ArrayBuffer | null = buffer;
  if (typeof Worker !== 'undefined') {
    const keep = !(await isCached(url));
    if (signal.aborted) throw cancelled();
    try {
      const { WorkerBuilder } = await import('./workerBuilder.ts');
      if (signal.aborted) throw cancelled();
      // Handed over: `buffer` is empty from here on (unless a copy was made for the worker, see above).
      if (!keep) bytes = null;
      const sent = keep ? buffer.slice(0) : buffer;
      return { builder: await WorkerBuilder.create(sent, WORKER_START_MS, signal), mode: 'worker', info };
    } catch {
      if (signal.aborted) throw new RecordedCancelled('ACAPELLA loading was cancelled.');
      // No module workers here, or the worker failed to start, to decode or to answer in time: build on the page (a damaged bank fails again below).
    }
  }
  bytes ??= await again();
  const bank = await decodeBank(bytes, (p) => {
    if (!signal.aborted) setRecordedStatus({ phase: 'loading', local, progress: 0.8 + p * 0.2 });
  });
  if (signal.aborted) throw cancelled();
  return { builder: new UnitBuilder(bank), mode: 'page', info: bank.info };
}

/** Loads the bank and starts its builder once. A failure is not remembered, so the next call tries again. */
export function loadRecordedSource(fetcher: BankFetcher = defaultFetcher): Promise<RecordedSource> {
  if (current !== null) return Promise.resolve(current);
  if (loading === null) {
    const url = bankUrl();
    const mine = generation;
    const controller = new AbortController();
    abort = controller;
    const { signal } = controller;
    let local = false;
    const note = (from: 'cache' | 'network'): void => {
      local = from === 'cache';
    };
    const fetchBank = (forceNetwork: boolean): Promise<ArrayBuffer> =>
      fetcher(
        url,
        (p) => {
          if (!signal.aborted) setRecordedStatus({ phase: 'loading', local, progress: p * 0.8 });
        },
        forceNetwork,
        note,
        signal,
      );
    // After every wait: a release in between cancels this load (and a source built meanwhile is disposed by the handler below).
    const still = (): void => {
      if (generation !== mine) throw cancelled();
    };
    setRecordedStatus({ phase: 'loading', progress: 0 });
    const run = (async () => {
      let buffer = await fetchBank(false);
      still();
      setRecordedStatus({ phase: 'loading', local, progress: 0.8 });
      try {
        return await startBuilder(buffer, () => fetchBank(false), local, signal, url);
      } catch (first) {
        still();
        // Out of memory says nothing about the file: keep it (a new download would not help).
        if (isMemoryFailure(first)) throw first;
        // A damaged cached copy: remove it and fetch again once. A damaged download fails the same way and is reported.
        await forget(url);
        buffer = await fetchBank(true);
        still();
        try {
          return await startBuilder(buffer, () => fetchBank(false), local, signal, url);
        } catch {
          still();
          throw first;
        }
      }
    })();
    loading = run.then(
      (source) => {
        if (generation !== mine) {
          // Released while the last step was finishing: nobody wants this builder.
          source.builder.dispose();
          throw cancelled();
        }
        current = source;
        loading = null;
        abort = null;
        setRecordedStatus({ phase: 'ready' });
        return source;
      },
      async (error: unknown) => {
        // A cancelled load says nothing: the release already reset the status, and a newer load may be running.
        if (generation !== mine) throw error instanceof RecordedCancelled ? error : cancelled();
        loading = null;
        abort = null;
        if (!isMemoryFailure(error)) await forget(url);
        if (generation !== mine) throw cancelled();
        // The bank could not be decoded for lack of memory (in the worker or on the page): say so, with the same advice as a failure while playing.
        if (isMemoryFailure(error)) {
          setRecordedStatus({ phase: 'failed', message: RECORDED_MEMORY_MESSAGE });
          throw new RecordedMemoryError(RECORDED_MEMORY_MESSAGE);
        }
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

/**
 * Leaving ACAPELLA, closing the engine or leaving the page: cancels a load that is still running, terminates the worker, drops the
 * decoded bank and clears the status. The bank file stays in Cache Storage; choosing ACAPELLA again decodes it from there. Safe to call at any time.
 */
export function releaseRecordedSource(): void {
  generation += 1;
  abort?.abort();
  abort = null;
  loading = null;
  invalidateRecordedSource();
  setRecordedStatus({ phase: 'idle' });
}

/** The Try again button: starts over from the cached (or downloaded) recordings. Resolves when ready; rejects with the reason. */
export function retryRecordedSource(fetcher: BankFetcher = defaultFetcher): Promise<RecordedSource> {
  invalidateRecordedSource();
  return loadRecordedSource(fetcher);
}
