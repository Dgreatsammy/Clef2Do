// Fetching, caching and starting the Recorded Choir (Baseline) bank, once per page.
//  - Lazy: nothing is fetched until the instrument is chosen.
//  - The file is kept in its own Cache API cache, so it is downloaded once and then works offline; an app update
//    leaves it alone (the cache name does not start with the app cache prefix).
//  - The bank is decoded by a Web Worker where the browser has module workers (the page stays free for the controls and
//    the highlight); otherwise, or if the worker cannot start, by the page itself, in small slices.
//  - A damaged download or cached copy is rejected by the decoder (never played as noise); a bad cached copy is
//    removed and fetched again once.
//  - A failure is reported (status 'failed') and thrown as RecordedChoirError. Nothing else plays in its place.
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

export type BankFetcher = (url: string, onProgress: (fraction: number) => void, forceNetwork: boolean) => Promise<ArrayBuffer>;

async function readWithProgress(response: Response, onProgress: (fraction: number) => void): Promise<ArrayBuffer> {
  const total = Number(response.headers.get('content-length')) || RECORDED_BANK_BYTES;
  const reader = response.body?.getReader();
  if (reader === undefined) return response.arrayBuffer();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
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

export const defaultFetcher: BankFetcher = async (url, onProgress, forceNetwork) => {
  let store: Cache | null = null;
  try {
    if (typeof caches !== 'undefined') {
      store = await caches.open(BANK_CACHE_NAME);
      if (!forceNetwork) {
        const hit = await store.match(url);
        if (hit !== undefined) return await hit.arrayBuffer();
      }
    }
  } catch {
    store = null;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const copy = store === null ? null : response.clone();
  const buffer = await readWithProgress(response, onProgress);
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

/** Starts the builder for a downloaded bank: in a worker if possible, else on the page. Throws if the bank is damaged. */
async function startBuilder(buffer: ArrayBuffer): Promise<RecordedSource> {
  const info = inspectBank(buffer);
  if (typeof Worker !== 'undefined') {
    try {
      const { WorkerBuilder } = await import('./workerBuilder.ts');
      return { builder: await WorkerBuilder.create(buffer), mode: 'worker', info };
    } catch {
      // No module workers here, or the worker failed to start or to decode: build on the page (a damaged bank fails again below).
    }
  }
  const bank = await decodeBank(buffer, (p) => setRecordedStatus({ phase: 'loading', progress: 0.8 + p * 0.2 }));
  return { builder: new UnitBuilder(bank), mode: 'page', info: bank.info };
}

/** Loads the bank and starts its builder once. A failure is not remembered, so the next call tries again. */
export function loadRecordedSource(fetcher: BankFetcher = defaultFetcher): Promise<RecordedSource> {
  if (current !== null) return Promise.resolve(current);
  if (loading === null) {
    const url = bankUrl();
    setRecordedStatus({ phase: 'loading', progress: 0 });
    loading = (async () => {
      let buffer = await fetcher(url, (p) => setRecordedStatus({ phase: 'loading', progress: p * 0.8 }), false);
      try {
        return await startBuilder(buffer);
      } catch (first) {
        // A damaged cached copy: remove it and fetch again once. A damaged download fails the same way and is reported.
        await forget(url);
        buffer = await fetcher(url, (p) => setRecordedStatus({ phase: 'loading', progress: p * 0.8 }), true);
        try {
          return await startBuilder(buffer);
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
        const message = `Recorded Choir (Baseline) could not be loaded: ${describe(error)}`;
        setRecordedStatus({ phase: 'failed', message });
        throw new RecordedChoirError(message);
      },
    );
  }
  return loading;
}
