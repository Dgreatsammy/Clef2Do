// @vitest-environment happy-dom
// ACAPELLA's bank decode: an allocation failure keeps the cached file (a new download would not help) and says "out of memory"; a damaged or
// buggy bank forgets the cached copy and is reported in its own words. Try again goes through the real retryRecordedSource.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BankInfo } from '../recordedChoir/bank.ts';
import { getRecordedSource, loadRecordedSource, releaseRecordedSource, retryRecordedSource } from '../recordedChoir/loader.ts';
import { getRecordedStatus, RECORDED_MEMORY_MESSAGE, RecordedChoirError, RecordedMemoryError } from '../recordedChoir/status.ts';

const decode = vi.hoisted(() => vi.fn());
vi.mock('../recordedChoir/bank.ts', async (original) => ({ ...(await original<typeof import('../recordedChoir/bank.ts')>()), inspectBank: (): BankInfo => ({}) as BankInfo, decodeBank: decode }));
vi.mock('../recordedChoir/builder.ts', () => ({ UnitBuilder: class { dispose(): void {} } }));

const deleted: string[] = [];
const fetcher = vi.fn(() => Promise.resolve(new ArrayBuffer(8)));

beforeEach(() => {
  deleted.length = 0;
  fetcher.mockClear();
  decode.mockReset();
  vi.stubGlobal('Worker', undefined);
  vi.stubGlobal('caches', { open: () => Promise.resolve({ match: () => Promise.resolve(new Response('x')), delete: (url: string) => (deleted.push(url), Promise.resolve(true)) }) });
});
afterEach(() => {
  releaseRecordedSource();
  vi.unstubAllGlobals();
});

describe('the bank cannot be decoded', () => {
  it('for lack of memory: RecordedMemoryError, the memory message, the cached file is kept, nothing is fetched twice', async () => {
    decode.mockRejectedValue(new RangeError('Array buffer allocation failed'));
    await expect(loadRecordedSource(fetcher)).rejects.toBeInstanceOf(RecordedMemoryError);
    expect(getRecordedStatus()).toMatchObject({ phase: 'failed', message: RECORDED_MEMORY_MESSAGE });
    expect(deleted).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(getRecordedSource()).toBeNull();
  });

  it('Try again (the real retryRecordedSource) decodes the kept copy again and works once memory is there', async () => {
    decode.mockRejectedValueOnce(new RangeError('Array buffer allocation failed')).mockResolvedValue({ info: {} });
    await expect(loadRecordedSource(fetcher)).rejects.toBeInstanceOf(RecordedMemoryError);
    const source = await retryRecordedSource(fetcher);
    expect(source.mode).toBe('page');
    expect(getRecordedStatus().phase).toBe('ready');
    expect(deleted).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('a damaged bank: the cached copy is forgotten, fetched once more, and the failure is reported in its own words', async () => {
    decode.mockRejectedValue(new Error('the recordings are damaged (bad table)'));
    const error = await loadRecordedSource(fetcher).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RecordedChoirError);
    expect(error).not.toBeInstanceOf(RecordedMemoryError);
    expect(getRecordedStatus().message).toContain('ACAPELLA could not be loaded');
    expect(getRecordedStatus().message).not.toBe(RECORDED_MEMORY_MESSAGE);
    expect(deleted.length).toBeGreaterThanOrEqual(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('a bug that only looks like one (RangeError "Invalid typed array length: -5", a TypeError about "memory") is a damaged-bank path: forgotten, not "out of memory"', async () => {
    for (const bug of [new RangeError('Invalid typed array length: -5'), new TypeError("Cannot read properties of undefined (reading 'memory')")]) {
      releaseRecordedSource();
      deleted.length = 0;
      decode.mockReset().mockRejectedValue(bug);
      const error = await loadRecordedSource(fetcher).catch((e: unknown) => e);
      expect(error).not.toBeInstanceOf(RecordedMemoryError);
      expect((error as Error).message).toContain(bug.message);
      expect(getRecordedStatus().message).not.toBe(RECORDED_MEMORY_MESSAGE);
      expect(deleted.length).toBeGreaterThanOrEqual(1);
    }
  });
});
