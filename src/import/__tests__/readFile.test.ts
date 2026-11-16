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
    await expect(readFile(new File(['x'], 'a.docx'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
    await expect(readFile(new File(['x'], 'a.png'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
    await expect(readFile(new File(['x'], 'noext'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
    await expect(readFile(new File(['x'], 'a.mxl.txt'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
  });

  it('keeps the generic message for other unsupported files, naming the extension', async () => {
    const error = await readFile(new File(['x'], 'score.docx')).catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: 'FILE_UNSUPPORTED_EXTENSION',
      message: 'This file type is not supported (".docx"). Please choose a .mxl, .musicxml or .xml file.',
    });
    expect(await readFile(new File(['x'], 'noext')).catch((e: unknown) => e)).toMatchObject({
      message: 'This file type is not supported (no extension). Please choose a .mxl, .musicxml or .xml file.',
    });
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
    await expect(readFile(new File([], 'a.docx'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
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

describe('readFile: PDF files (D-041)', () => {
  const PDF_MESSAGE =
    'Solfa Studio cannot read PDF sheet music. It reads MusicXML files, so the PDF needs to be converted first.';

  it('a .pdf gets FILE_PDF_NOT_SUPPORTED with the PDF message, in any letter case', async () => {
    for (const name of ['hymn.pdf', 'HYMN.PDF', 'Hymn.Pdf', 'my.score.pdf']) {
      await expect(readFile(new File(['%PDF-1.7'], name))).rejects.toMatchObject({ code: 'FILE_PDF_NOT_SUPPORTED', message: PDF_MESSAGE });
    }
  });

  it('a file whose MIME type is application/pdf is treated as a PDF even without a .pdf name', async () => {
    await expect(readFile(new File(['%PDF-1.7'], 'scan', { type: 'application/pdf' }))).rejects.toMatchObject({ code: 'FILE_PDF_NOT_SUPPORTED' });
  });

  it('a supported extension wins over a PDF MIME type, so MusicXML handling is unchanged', async () => {
    const r = await readFile(new File(['<x/>'], 'b.xml', { type: 'application/pdf' }));
    expect(r).toEqual({ kind: 'text', data: '<x/>', extension: 'xml' });
  });

  it('an empty or oversized PDF still gets the PDF guidance (the type is checked first)', async () => {
    await expect(readFile(new File([], 'a.pdf'))).rejects.toMatchObject({ code: 'FILE_PDF_NOT_SUPPORTED' });
    await expect(readFile(fileWithSize('a.pdf', MAX_FILE_SIZE_BYTES + 1))).rejects.toMatchObject({ code: 'FILE_PDF_NOT_SUPPORTED' });
  });

  it('never reads the PDF content', async () => {
    const pdf = new File(['%PDF-1.7'], 'hymn.pdf');
    let reads = 0;
    Object.defineProperty(pdf, 'arrayBuffer', { value: () => { reads++; return Promise.resolve(new ArrayBuffer(0)); } });
    Object.defineProperty(pdf, 'text', { value: () => { reads++; return Promise.resolve(''); } });
    await expect(readFile(pdf)).rejects.toMatchObject({ code: 'FILE_PDF_NOT_SUPPORTED' });
    expect(reads).toBe(0);
  });

  it('the PDF message fits the 200-character limit', () => {
    expect(PDF_MESSAGE.length).toBeLessThanOrEqual(200);
  });

  it('a name that only contains "pdf" is not a PDF', async () => {
    await expect(readFile(new File(['x'], 'a.pdf.txt'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
    await expect(readFile(new File(['x'], 'pdf'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
  });
});
