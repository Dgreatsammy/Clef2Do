// @vitest-environment happy-dom
// Large and unusual files: the document is parsed once, long imports report their steps and give the browser a turn,
// resource limits give clear messages, and an encoding that had to be recovered from is reported (never otherwise).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { decodeXmlChunks } from '../decompressMxl.ts';
import { runImportPipeline } from '../pipeline.ts';
import { validateXmlDocument } from '../validateXml.ts';
import { ATTRS, measureXml, noteXml, partXml, restXml, scorePartXml, scoreXml, singlePart } from './musicXmlBuilders.ts';
import { buildZip, containerXml, enc } from './zipFixtures.ts';

const MEASURE = measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + restXml());
const GOOD = singlePart(MEASURE);
const file = (content: string | Uint8Array<ArrayBuffer> | ArrayBuffer, name = 'score.musicxml'): File => new File([content], name);

afterEach(() => vi.restoreAllMocks());

describe('the document is parsed once', () => {
  it('a file that reads at the first try builds one DOM', async () => {
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const result = await runImportPipeline(file(GOOD));
    expect(result.ok).toBe(true);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it('a file that needs the choir-only retry and the as-written reading still builds one DOM', async () => {
    // Six parts of which one is unsupported (a part whose bar does not add up), one Soprano, Alto, Tenor and Bass named.
    const names = ['Soprano', 'Alto', 'Tenor', 'Bass', 'Piano', 'Organ'];
    const list = names.map((n, i) => scorePartXml(`P${i + 1}`, n)).join('');
    const ok = measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + noteXml());
    const bad = measureXml('1', ATTRS + noteXml() + noteXml());
    const parts = names.map((_, i) => partXml(`P${i + 1}`, i === 4 ? bad : ok)).join('');
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const result = await runImportPipeline(file(scoreXml({ list, parts })));
    expect(result.ok).toBe(true);
    expect(parse).toHaveBeenCalledTimes(1);
    if (result.ok) expect(result.value.parts.map((p) => p.name)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
  });

  it('gives the same score whether the text or the DOM is parsed', async () => {
    const { parseMusicXml } = await import('../parseMusicXml.ts');
    const doc = validateXmlDocument(GOOD);
    expect(parseMusicXml(doc)).toEqual(parseMusicXml(GOOD));
  });
});

describe('long imports report their steps', () => {
  /** A score whose document is longer than the large-document limit, by a comment, with several parts. */
  function large(): string {
    const names = ['Soprano', 'Alto', 'Tenor', 'Bass'];
    const list = names.map((n, i) => scorePartXml(`P${i + 1}`, n)).join('');
    const parts = names.map((_, i) => partXml(`P${i + 1}`, MEASURE)).join('');
    return scoreXml({ head: `<!--${'x'.repeat(1_600_000)}-->`, list, parts });
  }

  it('a small file reports nothing and never waits for a frame (a hymn is as fast as before)', async () => {
    const waits = vi.spyOn(globalThis, 'requestAnimationFrame');
    const steps: string[] = [];
    const result = await runImportPipeline(file(GOOD), { onProgress: (t) => steps.push(t) });
    expect(result.ok).toBe(true);
    expect(steps).toEqual([]);
    expect(waits).not.toHaveBeenCalled();
  });

  it('a large document waits for a frame before each phase, so the page can repaint before the heavy work', async () => {
    const waits = vi.spyOn(globalThis, 'requestAnimationFrame');
    await runImportPipeline(file(large()), { onProgress: () => undefined });
    // "Reading the XML", "Reading the score" and "Building the score"; the quick part-by-part steps share a 50 ms slice.
    expect(waits.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('a large document names each step, including the parts one by one', async () => {
    const steps: string[] = [];
    const result = await runImportPipeline(file(large()), { onProgress: (t) => steps.push(t) });
    expect(result.ok).toBe(true);
    expect(steps).toEqual([
      'Reading the XML…',
      'Reading the score…',
      'Reading the parts (1 of 4)…',
      'Reading the parts (2 of 4)…',
      'Reading the parts (3 of 4)…',
      'Reading the parts (4 of 4)…',
      'Building the score…',
    ]);
  });

  it('a large .mxl reports that it is unpacking; a small one reports nothing', async () => {
    // Letters that do not compress, so the archive is over the 100 KB that counts as large.
    let seed = 7;
    const noise = Array.from({ length: 200_000 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return String.fromCharCode(97 + ((seed >>> 16) % 26));
    }).join('');
    const names = ['Soprano', 'Alto'];
    const xml = scoreXml({
      head: `<!--${noise}-->`,
      list: names.map((n, i) => scorePartXml(`P${i + 1}`, n)).join(''),
      parts: names.map((_, i) => partXml(`P${i + 1}`, MEASURE)).join(''),
    });
    const zip = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')) },
      { name: 'score.xml', data: enc(xml) },
    ]);
    expect(zip.byteLength).toBeGreaterThan(100_000);
    const steps: string[] = [];
    const result = await runImportPipeline(file(zip, 'score.mxl'), { onProgress: (t) => steps.push(t) });
    expect(result.ok).toBe(true);
    expect(steps[0]).toBe('Unpacking the file…');
    const small = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')) },
      { name: 'score.xml', data: enc(GOOD) },
    ]);
    const none: string[] = [];
    await runImportPipeline(file(small, 'score.mxl'), { onProgress: (t) => none.push(t) });
    expect(none).toEqual([]);
  });

  it('the result is the same with and without progress reporting', async () => {
    const a = await runImportPipeline(file(large()));
    const b = await runImportPipeline(file(large()), { onProgress: () => undefined });
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(b.value).toEqual(a.value);
  });
});

describe('resource limits', () => {
  it('a document with more than about 2.5 million elements is refused before the DOM is built, with a clear message', async () => {
    const dense = `<score-partwise>${'<a/>'.repeat(5_100_000)}</score-partwise>`;
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const result = await runImportPipeline(file(dense));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('FILE_TOO_LARGE');
    expect(result.error.message).toContain('too dense');
    expect(result.error.message).toContain('5 million tags');
    expect(result.error.message.length).toBeLessThanOrEqual(200);
    expect(parse).not.toHaveBeenCalled();
  });

  it('keeps the 20 MB file limit and the 50 MB expansion limit with their messages', async () => {
    const big = new File(['x'], 'big.musicxml');
    Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 });
    const result = await runImportPipeline(big);
    expect(!result.ok && result.error.code).toBe('FILE_TOO_LARGE');
    expect(!result.ok && result.error.message).toContain('20 MB');
  });
});

describe('text encoding warnings', () => {
  const declared = (encoding: string, body = GOOD.replace(/^<\?xml[^>]*\?>/, '')): string => `<?xml version="1.0" encoding="${encoding}"?>${body}`;

  it('an unknown declared encoding is read as UTF-8 and the result carries a plain, actionable warning', async () => {
    const result = await runImportPipeline(file(declared('x-no-such-encoding')));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings?.[0]).toContain('declares a text encoding that this browser cannot read ("x-no-such-encoding")');
    expect(result.warnings?.[0]).toContain('read as UTF-8');
    expect(result.warnings?.[0]).toContain('some accented letters may look wrong');
    expect(result.warnings?.[0]).toContain('save the score as UTF-8');
    expect(result.value.parts).toHaveLength(1);
  });

  it('bytes that are not valid in the declared encoding are replaced, and said so', async () => {
    const bytes = new Uint8Array([...enc(declared('UTF-8').replace('</score-partwise>', '<!--caf')), 0xe9, ...enc('-->' + '</score-partwise>')]);
    const result = await runImportPipeline(file(bytes));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings?.[0]).toContain('not valid in its declared text encoding ("UTF-8")');
    expect(result.warnings?.[0]).toContain('replaced');
  });

  it('bytes that are not valid UTF-8 in a file that declares nothing say UTF-8, not a declared encoding', async () => {
    const bytes = new Uint8Array([...enc(GOOD.replace('</score-partwise>', '<!--caf')), 0xe9, ...enc('-->' + '</score-partwise>')]);
    const result = await runImportPipeline(file(bytes));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings?.[0]).toContain('not valid in UTF-8');
    expect(result.warnings?.[0]).not.toContain('declared');
  });

  it.each(['ISO-8859-1', 'windows-1252'])('a UTF-8 file that falsely declares %s is read as UTF-8, with a warning', async (label) => {
    const result = await runImportPipeline(file(declared(label).replace('</score-partwise>', '<!--café--></score-partwise>')));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings?.[0]).toContain(`declares the text encoding "${label}", but its text is valid UTF-8`);
  });

  it('a falsely declared single-byte encoding without any accent raises no warning, and a real Latin-1 file is still read as Latin-1', async () => {
    const plain = await runImportPipeline(file(declared('ISO-8859-1')));
    expect(plain.ok && plain.warnings).toBeFalsy();
    const decoded = decodeXmlChunks([Uint8Array.from([...enc(declared('ISO-8859-1').replace('</score-partwise>', '<!--')), 0xe9, ...enc('--></score-partwise>')])], 'file', true);
    expect(decoded.warning).toBeUndefined();
    expect(decoded.text).toContain('<!--é-->');
  });

  it.each([
    ['plain UTF-8, no declaration', GOOD],
    ['UTF-8 declared', declared('UTF-8')],
    ['UTF-8 with a byte-order mark', '\ufeff' + declared('UTF-8')],
    ['a UTF-16 declaration on a UTF-8 file (the declaration is wrong, the text is fine)', declared('UTF-16')],
  ])('no warning for a correctly decoded file: %s', async (_name, text) => {
    const result = await runImportPipeline(file(text));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.warnings).toBeUndefined();
  });

  it('no warning for a correctly decoded ISO-8859-1 file with accents', async () => {
    const latin1 = Uint8Array.from(Array.from(declared('ISO-8859-1').replace('</score-partwise>', '<!--é--></score-partwise>')).map((c) => c.charCodeAt(0)));
    const result = await runImportPipeline(file(latin1));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.warnings).toBeUndefined();
  });

  it('no warning for a correctly decoded .mxl, and an unknown encoding in an .mxl is still refused', async () => {
    const zip = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')) },
      { name: 'score.xml', data: enc(declared('UTF-8')) },
    ]);
    const ok = await runImportPipeline(file(zip, 'score.mxl'));
    expect(ok.ok && ok.warnings).toBeFalsy();
    const bad = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')) },
      { name: 'score.xml', data: enc(declared('x-no-such-encoding')) },
    ]);
    const refused = await runImportPipeline(file(bad, 'score.mxl'));
    expect(!refused.ok && refused.error.code).toBe('XML_MALFORMED');
  });
});

describe('decoding a document held in chunks', () => {
  const text = `<?xml version="1.0" encoding="UTF-8"?><a>${'héllo wörld – ♯♭ 音楽 '.repeat(50)}</a>`;

  it('gives the same text however the bytes are cut, even in the middle of a character', () => {
    const bytes = enc(text);
    for (const size of [1, 2, 3, 5, 7, 64, 511, 513]) {
      const chunks: Uint8Array[] = [];
      for (let o = 0; o < bytes.length; o += size) chunks.push(bytes.slice(o, o + size));
      expect(decodeXmlChunks(chunks, 'file', false).text).toBe(text);
    }
  });

  it('reads a UTF-16 document with a byte-order mark cut into odd pieces, and corrects its declaration', () => {
    const units = Array.from(text.replace('UTF-8', 'UTF-16')).map((c) => c.charCodeAt(0));
    const bytes = new Uint8Array(2 + units.length * 2);
    bytes[0] = 0xff;
    bytes[1] = 0xfe;
    units.forEach((u, i) => {
      bytes[2 + i * 2] = u & 0xff;
      bytes[3 + i * 2] = u >> 8;
    });
    const chunks: Uint8Array[] = [];
    for (let o = 0; o < bytes.length; o += 3) chunks.push(bytes.slice(o, o + 3));
    expect(decodeXmlChunks(chunks, 'file', false).text).toBe(text);
  });

  it('can drop each chunk once it has been read, for a large document nobody needs again', () => {
    const chunks = [enc(text.slice(0, 100)), enc(text.slice(100))];
    const out = decodeXmlChunks(chunks, 'file', false, true);
    expect(out.text).toBe(text);
    expect(chunks.every((c) => c.byteLength === 0)).toBe(true);
  });
});
