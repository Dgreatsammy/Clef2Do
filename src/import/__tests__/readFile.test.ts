import { describe, it, expect } from 'vitest';
import { readFile, MAX_FILE_SIZE_BYTES } from '../readFile.ts';
import { utf16 } from './zipFixtures.ts';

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
    'Clef2Do cannot read PDF sheet music. It reads MusicXML files, so the PDF needs to be converted first.';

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

describe('readFile: text encodings of a plain .xml file (D3)', () => {
  const latin1 = (s: string): Uint8Array =>
    Uint8Array.from(Array.from(s, (c) => c.charCodeAt(0))); // every char used is below U+0100
  const doc = (decl: string, body: string): string => `<?xml version="1.0" encoding="${decl}"?><score-partwise><t>${body}</t></score-partwise>`;
  const textOf = async (bytes: Uint8Array, name = 'a.xml') => readFile(new File([bytes as Uint8Array<ArrayBuffer>], name));

  it('reads ISO-8859-1 accented lyrics as written, and rewrites the declaration', async () => {
    const r = await textOf(latin1(doc('ISO-8859-1', 'Grüße café Señor')));
    expect(r).toEqual({ kind: 'text', data: doc('UTF-8', 'Grüße café Señor'), extension: 'xml' });
  });

  it('reads windows-1252 (euro sign) when the browser supports it', async () => {
    const euro = new Uint8Array([...latin1('<?xml version="1.0" encoding="windows-1252"?><a>'), 0x80, ...latin1('</a>')]);
    const e = await textOf(euro);
    expect(e.kind === 'text' && e.data).toContain('<a>€</a>');
  });

  it('reads UTF-16 with a BOM, little and big endian', async () => {
    for (const big of [false, true]) {
      const r = await textOf(utf16(doc('UTF-16', 'Grüße ♯'), big, true));
      expect(r).toEqual({ kind: 'text', data: doc('UTF-8', 'Grüße ♯'), extension: 'xml' });
    }
  });

  it('strips a UTF-8 BOM and keeps UTF-8 text unchanged', async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(doc('UTF-8', 'Grüße'))]);
    expect(await textOf(bytes)).toEqual({ kind: 'text', data: doc('UTF-8', 'Grüße'), extension: 'xml' });
    const noDecl = '<score-partwise>é</score-partwise>';
    expect(await textOf(new TextEncoder().encode(noDecl))).toEqual({ kind: 'text', data: noDecl, extension: 'xml' });
  });

  it('falls back to UTF-8 with a warning for an unknown encoding label', async () => {
    const r = await textOf(new TextEncoder().encode(doc('x-no-such-charset', 'Grüße')), 'b.musicxml');
    expect(r.kind === 'text' && r.data).toBe(doc('UTF-8', 'Grüße'));
    expect(r.kind === 'text' && r.warning).toContain('x-no-such-charset');
  });
});
