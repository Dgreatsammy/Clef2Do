import { describe, it, expect } from 'vitest';
import { readFile, MAX_FILE_SIZE_BYTES } from '../readFile.ts';

function fileWithSize(name: string, size: number): File {
  const f = new File(['x'], name);
  Object.defineProperty(f, 'size', { value: size });
  return f;
}

describe('readFile', () => {
  it('reads .mxl as binary', async () => {
    const result = await readFile(new File([new Uint8Array([1, 2, 3])], 'a.mxl'));
    expect(result.kind).toBe('binary');
    expect(result.extension).toBe('mxl');
    if (result.kind === 'binary') expect(new Uint8Array(result.data)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('reads .musicxml and .xml as text', async () => {
    const a = await readFile(new File(['<score-partwise/>'], 'a.musicxml'));
    expect(a).toEqual({ kind: 'text', data: '<score-partwise/>', extension: 'musicxml' });
    const b = await readFile(new File(['<x/>'], 'b.xml'));
    expect(b).toEqual({ kind: 'text', data: '<x/>', extension: 'xml' });
  });

  it('checks the extension case-insensitively', async () => {
    const r = await readFile(new File([new Uint8Array([1])], 'SONG.MXL'));
    expect(r.kind).toBe('binary');
    const t = await readFile(new File(['<x/>'], 'Song.XmL'));
    expect(t.extension).toBe('xml');
  });

  it('rejects unsupported or missing extensions', async () => {
    await expect(readFile(new File(['x'], 'a.pdf'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
    await expect(readFile(new File(['x'], 'noext'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
    await expect(readFile(new File(['x'], 'a.mxl.txt'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
  });

  it('rejects an empty file', async () => {
    await expect(readFile(new File([], 'a.xml'))).rejects.toMatchObject({ code: 'FILE_EMPTY' });
  });

  it('rejects files over 20 MB but accepts exactly 20 MB', async () => {
    await expect(readFile(fileWithSize('a.mxl', MAX_FILE_SIZE_BYTES + 1))).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    const ok = await readFile(fileWithSize('a.xml', MAX_FILE_SIZE_BYTES));
    expect(ok.kind).toBe('text');
  });

  it('checks the extension before emptiness, and emptiness before size', async () => {
    await expect(readFile(new File([], 'a.pdf'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
    await expect(readFile(fileWithSize('a.xml', 0))).rejects.toMatchObject({ code: 'FILE_EMPTY' });
  });

  it('never calls fetch', async () => {
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (): Promise<Response> => {
      calls++;
      return Promise.reject(new Error('fetch must not be called'));
    };
    try {
      await readFile(new File(['<x/>'], 'a.xml'));
      await readFile(new File([new Uint8Array([1])], 'a.mxl'));
    } finally {
      globalThis.fetch = original;
    }
    expect(calls).toBe(0);
  });
});
