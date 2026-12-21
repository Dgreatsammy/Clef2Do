// Fetching, caching and decoding the Recorded Choir (Baseline) bank, once per page.
//  - Lazy: nothing is fetched until the instrument is chosen.
//  - The file is kept in its own Cache API cache, so it is downloaded once and then works offline; an app update
//    leaves it alone (the cache name does not start with the app cache prefix).
//  - A damaged download or cached copy is rejected by the decoder (never played as noise); a bad cached copy is
//    removed and fetched again once.
//  - A failure is reported (status 'failed') and thrown as RecordedChoirError. Nothing else plays in its place.
import { BANK_CACHE_NAME, BANK_PATH, decodeBank, type RecordedBank } from './bank.ts';
import { RECORDED_BANK_BYTES, RecordedChoirError, setRecordedStatus } from './status.ts';

let current: RecordedBank | null = null;
let loading: Promise<RecordedBank> | null = null;

export const getRecordedBank = (): RecordedBank | null => current;

/** For tests and the listening page, which supply the bank themselves. */
export function setRecordedBank(bank: RecordedBank | null): void {
  current = bank;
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

/** Loads and decodes the bank once. A failure is not remembered, so the next call tries again. */
export function loadRecordedBank(fetcher: BankFetcher = defaultFetcher): Promise<RecordedBank> {
  if (current !== null) return Promise.resolve(current);
  if (loading === null) {
    const url = bankUrl();
    setRecordedStatus({ phase: 'loading', progress: 0 });
    loading = (async () => {
      let buffer = await fetcher(url, (p) => setRecordedStatus({ phase: 'loading', progress: p * 0.8 }), false);
      let bank: RecordedBank;
      try {
        bank = await decodeBank(buffer, (p) => setRecordedStatus({ phase: 'loading', progress: 0.8 + p * 0.2 }));
      } catch (first) {
        // A damaged cached copy: remove it and fetch again once. A damaged download fails the same way and is reported.
        await forget(url);
        buffer = await fetcher(url, (p) => setRecordedStatus({ phase: 'loading', progress: p * 0.8 }), true);
        try {
          bank = await decodeBank(buffer);
        } catch {
          throw first;
        }
      }
      return bank;
    })().then(
      (bank) => {
        current = bank;
        loading = null;
        setRecordedStatus({ phase: 'ready' });
        return bank;
      },
      (error: unknown) => {
        loading = null;
        const message = `Recorded Choir (Baseline) could not be loaded: ${describe(error)}`;
        setRecordedStatus({ phase: 'failed', message });
        throw new RecordedChoirError(message);
      },
    );
  }
  return loading;
}
