// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { decompressMxl } from '../decompressMxl.ts';
import { ImportError } from '../errors.ts';
import { buildZip, containerXml, enc, eocdOffset, deflateRaw, insertBytes, utf16 } from './zipFixtures.ts';
import type { FixtureEntry } from './zipFixtures.ts';

const SCORE = '<?xml version="1.0" encoding="UTF-8"?><score-partwise><part-list/></score-partwise>';

function archive(extra: FixtureEntry[] = [], root = 'score.xml'): Promise<ArrayBuffer> {
  return buildZip([
    { name: 'META-INF/container.xml', data: enc(containerXml(root)) },
    { name: 'score.xml', data: enc(SCORE) },
    ...extra,
  ]);
}

async function errorOf(promise: Promise<unknown>): Promise<ImportError> {
  try {
    await promise;
  } catch (e) {
    if (e instanceof ImportError) return e;
    throw e;
  }
  throw new Error('expected the promise to reject');
}

/** Offset of the first central-directory header of a buildZip archive. */
function firstCentral(buf: ArrayBuffer): number {
  return new DataView(buf).getUint32(eocdOffset(buf) + 16, true);
}

describe('decompressMxl: success', () => {
  it('(a) returns the rootfile content as a string (deflate)', async () => {
    await expect(decompressMxl(await archive())).resolves.toBe(SCORE);
  });

  it('(a) reads stored (method 0) entries', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')), method: 0 },
      { name: 'score.xml', data: enc(SCORE), method: 0 },
    ]);
    await expect(decompressMxl(buf)).resolves.toBe(SCORE);
  });

  it('(a) follows a rootfile in a sub-folder', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('music/piece.xml')) },
      { name: 'music/piece.xml', data: enc(SCORE) },
    ]);
    await expect(decompressMxl(buf)).resolves.toBe(SCORE);
  });

  it('(l) uses the first of several rootfile elements', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('first.xml', 'second.xml')) },
      { name: 'first.xml', data: enc('<score-partwise>first</score-partwise>') },
      { name: 'second.xml', data: enc('<score-partwise>second</score-partwise>') },
    ]);
    await expect(decompressMxl(buf)).resolves.toBe('<score-partwise>first</score-partwise>');
  });

  it('reads a namespaced container.xml (OASIS container namespace) and uses its first rootfile', async () => {
    const container =
      '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
      '<rootfiles><rootfile full-path="first.xml"/><rootfile full-path="second.xml"/></rootfiles></container>';
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(container) },
      { name: 'first.xml', data: enc('<score-partwise>first</score-partwise>') },
      { name: 'second.xml', data: enc('<score-partwise>second</score-partwise>') },
    ]);
    await expect(decompressMxl(buf)).resolves.toBe('<score-partwise>first</score-partwise>');
  });

  it('strips a UTF-8 byte-order mark', async () => {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc(SCORE)]);
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('bom.xml')) },
      { name: 'bom.xml', data: bom },
    ]);
    await expect(decompressMxl(buf)).resolves.toBe(SCORE);
  });

  it('re-encodes a document that declares ISO-8859-1', async () => {
    const latin = new Uint8Array([
      ...enc('<?xml version="1.0" encoding="ISO-8859-1"?><score-partwise><t>caf'),
      0xe9,
      ...enc('</t></score-partwise>'),
    ]);
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('l.xml')) },
      { name: 'l.xml', data: latin },
    ]);
    const text = await decompressMxl(buf);
    expect(text).toContain('<t>café</t>');
    expect(text).toContain('encoding="UTF-8"');
  });

  it('rejects an unknown declared encoding with XML_MALFORMED', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('x.xml')) },
      { name: 'x.xml', data: enc('<?xml version="1.0" encoding="NOPE-9"?><score-partwise/>') },
    ]);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('XML_MALFORMED');
    expect(err.message).toMatch(/encoding/);
  });
});

describe('decompressMxl: container errors', () => {
  it('(b) missing container.xml -> MXL_MISSING_CONTAINER', async () => {
    const buf = await buildZip([{ name: 'score.xml', data: enc(SCORE) }]);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_MISSING_CONTAINER' });
  });

  it('(c) container without rootfile -> MXL_NO_ROOTFILE', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc('<container><rootfiles/></container>') },
      { name: 'score.xml', data: enc(SCORE) },
    ]);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_NO_ROOTFILE' });
  });

  it('(c) rootfile with empty full-path -> MXL_NO_ROOTFILE', async () => {
    const buf = await archive([], '');
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_NO_ROOTFILE' });
  });

  it('(d) rootfile path not in the archive -> MXL_ROOTFILE_NOT_FOUND', async () => {
    const buf = await archive([], 'missing.xml');
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_ROOTFILE_NOT_FOUND' });
  });
});

describe('decompressMxl: not a ZIP', () => {
  it('(e) arbitrary bytes -> MXL_INVALID_ZIP', async () => {
    await expect(decompressMxl(enc('this is plainly not a zip file at all').buffer)).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });

  it('(e) empty and tiny buffers -> MXL_INVALID_ZIP', async () => {
    await expect(decompressMxl(new ArrayBuffer(0))).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
    await expect(decompressMxl(new ArrayBuffer(10))).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });
});

describe('decompressMxl: ZIP safety', () => {
  it('(f) output above 50 MB with understated header sizes -> MXL_INVALID_ZIP (size limit)', async () => {
    const big = new Uint8Array(51 * 1024 * 1024);
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('big.xml')) },
      { name: 'big.xml', data: big, declaredSize: 100 },
    ]);
    expect(buf.byteLength).toBeLessThan(1024 * 1024);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/50 MB/);
  });

  it('(g) unsupported compression method -> MXL_INVALID_ZIP naming compression', async () => {
    const buf = await archive([{ name: 'odd.bin', data: enc('x'), method: 12 }]);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/unsupported compression/);
  });

  it('(h) ZIP64 sentinel size -> MXL_INVALID_ZIP stating ZIP64', async () => {
    const buf = await archive();
    new DataView(buf).setUint32(firstCentral(buf) + 20, 0xffffffff, true);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/ZIP64/);
  });

  it('(h) ZIP64 sentinel entry count -> MXL_INVALID_ZIP stating ZIP64', async () => {
    const buf = await archive();
    const v = new DataView(buf);
    v.setUint16(eocdOffset(buf) + 10, 0xffff, true);
    const err = await errorOf(decompressMxl(buf));
    expect(err.message).toMatch(/ZIP64/);
  });

  it('(h) ZIP64 end-of-central-directory locator -> MXL_INVALID_ZIP stating ZIP64', async () => {
    const buf = await archive();
    const at = eocdOffset(buf);
    const bytes = new Uint8Array(buf);
    const locator = new Uint8Array(20);
    new DataView(locator.buffer).setUint32(0, 0x07064b50, true);
    const patched = new Uint8Array(bytes.length + 20);
    patched.set(bytes.subarray(0, at), 0);
    patched.set(locator, at);
    patched.set(bytes.subarray(at), at + 20);
    const err = await errorOf(decompressMxl(patched.buffer));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/ZIP64/);
  });

  it('(i) entry count larger than the directory can hold', async () => {
    const buf = await archive();
    const v = new DataView(buf);
    const e = eocdOffset(buf);
    v.setUint16(e + 8, 500, true);
    v.setUint16(e + 10, 500, true);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });

  it('(i) central-directory offset beyond the buffer', async () => {
    const buf = await archive();
    new DataView(buf).setUint32(eocdOffset(buf) + 16, buf.byteLength + 1000, true);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });

  it('(i) central-directory size beyond the buffer', async () => {
    const buf = await archive();
    new DataView(buf).setUint32(eocdOffset(buf) + 12, buf.byteLength + 1000, true);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });

  it('(i) EOCD comment length beyond the buffer', async () => {
    const buf = await archive();
    new DataView(buf).setUint16(eocdOffset(buf) + 20, 40, true);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });

  it('(i) local-header offset beyond the buffer', async () => {
    const buf = await archive();
    new DataView(buf).setUint32(firstCentral(buf) + 42, buf.byteLength + 5, true);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });

  it('(i) entry name length beyond the directory', async () => {
    const buf = await archive();
    new DataView(buf).setUint16(firstCentral(buf) + 28, 60000, true);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });

  it('(i) entry extra-field length beyond the directory', async () => {
    const buf = await archive();
    new DataView(buf).setUint16(firstCentral(buf) + 30, 60000, true);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });

  it('(i) local name/extra length pushing data past the end of the file', async () => {
    const buf = await archive();
    // Local header of the first entry sits at offset 0; extra length field is at +28.
    new DataView(buf).setUint16(28, 60000, true);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_INVALID_ZIP' });
  });

  it('(j) corrupt deflate data -> MXL_INVALID_ZIP (corrupt or truncated)', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('bad.xml')) },
      { name: 'bad.xml', data: enc(SCORE), rawPayload: new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff]) },
    ]);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/corrupt or truncated/);
  });

  it('(j) truncated deflate data -> MXL_INVALID_ZIP (corrupt or truncated)', async () => {
    let text = '';
    for (let i = 0; i < 400; i++) text += `<note n="${i * 7919 % 1013}">${i}</note>`;
    const full = await deflateRaw(enc(text));
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('t.xml')) },
      { name: 't.xml', data: enc(text), rawPayload: full.subarray(0, Math.floor(full.length / 2)) },
    ]);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/corrupt or truncated/);
  });

  it('(k) encrypted entry -> MXL_INVALID_ZIP naming encryption', async () => {
    const buf = await archive([{ name: 'secret.bin', data: enc('x'), flags: 1 }]);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/encrypted/);
  });

  it('(h) ZIP64 sentinel in uncompressedSize -> ZIP64 message', async () => {
    const buf = await archive();
    new DataView(buf).setUint32(firstCentral(buf) + 24, 0xffffffff, true);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/ZIP64/);
  });

  it('(h) ZIP64 sentinel in localOffset -> ZIP64 message', async () => {
    const buf = await archive();
    new DataView(buf).setUint32(firstCentral(buf) + 42, 0xffffffff, true);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/ZIP64/);
  });

  it('(h) ZIP64 end-of-central-directory record (no locator) -> ZIP64 message', async () => {
    const buf = await archive();
    const at = eocdOffset(buf);
    const record = new Uint8Array(56);
    new DataView(record.buffer).setUint32(0, 0x06064b50, true);
    const err = await errorOf(decompressMxl(insertBytes(buf, at, record)));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/ZIP64/);
  });

  it('zero entries -> MXL_INVALID_ZIP (no files)', async () => {
    const err = await errorOf(decompressMxl(await buildZip([])));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/no files/);
  });

  it('stored entry whose declared size differs from its payload -> corrupt', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('s.xml')), method: 0 },
      { name: 's.xml', data: enc(SCORE), method: 0, declaredSize: 5 },
    ]);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/corrupt or truncated/);
  });

  it('deflate output whose size differs from the declared size -> corrupt', async () => {
    for (const declared of [5, SCORE.length + 10]) {
      const buf = await buildZip([
        { name: 'META-INF/container.xml', data: enc(containerXml('d.xml')) },
        { name: 'd.xml', data: enc(SCORE), declaredSize: declared },
      ]);
      const err = await errorOf(decompressMxl(buf));
      expect(err.code).toBe('MXL_INVALID_ZIP');
      expect(err.message).toMatch(/corrupt or truncated/);
    }
  });

  it('an entry declaring more than 50 MB is rejected early with the size-limit message', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('b.xml')) },
      { name: 'b.xml', data: enc(SCORE), declaredSize: 60 * 1024 * 1024 },
    ]);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/50 MB/);
  });

  it('the 50 MB budget is shared by container.xml and the root entry', async () => {
    const half = 26 * 1024 * 1024;
    const container = enc(containerXml('big.xml') + ' '.repeat(half));
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: container },
      { name: 'big.xml', data: new Uint8Array(half) },
    ]);
    const err = await errorOf(decompressMxl(buf));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/50 MB/);
  });

  it('a missing DecompressionStream -> MXL_INVALID_ZIP saying the browser cannot open .mxl files', async () => {
    const buf = await archive();
    const err = await errorOf(withoutDecompression(() => decompressMxl(buf)));
    expect(err.code).toBe('MXL_INVALID_ZIP');
    expect(err.message).toMatch(/browser cannot open \.mxl/);
  });

  it('(f-k) every MXL_INVALID_ZIP cause has its own message of at most 200 characters', async () => {
    const messages: string[] = [];
    const collect = async (b: Promise<ArrayBuffer> | ArrayBuffer | Uint8Array): Promise<void> => {
      const data = await b;
      const err = await errorOf(decompressMxl(data instanceof Uint8Array ? data.slice().buffer : data));
      expect(err.code).toBe('MXL_INVALID_ZIP');
      messages.push(err.message);
    };
    // not a ZIP
    await collect(enc('not a zip, definitely not'));
    // unsupported compression, encrypted
    await collect(archive([{ name: 'o', data: enc('x'), method: 12 }]));
    await collect(archive([{ name: 's', data: enc('x'), flags: 1 }]));
    // ZIP64
    const z64 = await archive();
    new DataView(z64).setUint32(firstCentral(z64) + 20, 0xffffffff, true);
    await collect(z64);
    // truncated comment
    const comment = await archive();
    new DataView(comment).setUint16(eocdOffset(comment) + 20, 40, true);
    await collect(comment);
    // multi-part
    const multi = await archive();
    new DataView(multi).setUint16(eocdOffset(multi) + 4, 1, true);
    await collect(multi);
    // no files
    await collect(buildZip([]));
    // directory outside the file
    const outside = await archive();
    new DataView(outside).setUint32(eocdOffset(outside) + 16, outside.byteLength + 1000, true);
    await collect(outside);
    // entry count too large
    const count = await archive();
    new DataView(count).setUint16(eocdOffset(count) + 8, 500, true);
    new DataView(count).setUint16(eocdOffset(count) + 10, 500, true);
    await collect(count);
    // damaged directory entry
    const damaged = await archive();
    new DataView(damaged).setUint32(firstCentral(damaged), 0, true);
    await collect(damaged);
    // name length beyond the directory
    const nameLen = await archive();
    new DataView(nameLen).setUint16(firstCentral(nameLen) + 28, 60000, true);
    await collect(nameLen);
    // local offset outside the archive
    const localOff = await archive();
    new DataView(localOff).setUint32(firstCentral(localOff) + 42, localOff.byteLength + 5, true);
    await collect(localOff);
    // damaged local header
    const localSig = await archive();
    new DataView(localSig).setUint32(0, 0, true);
    await collect(localSig);
    // data past the end of the file
    const pastEnd = await archive();
    new DataView(pastEnd).setUint16(28, 60000, true);
    await collect(pastEnd);
    // corrupt deflate data
    await collect(
      buildZip([
        { name: 'META-INF/container.xml', data: enc(containerXml('bad.xml')) },
        { name: 'bad.xml', data: enc(SCORE), rawPayload: new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff]) },
      ]),
    );
    // size limit
    await collect(
      buildZip([
        { name: 'META-INF/container.xml', data: enc(containerXml('b.xml')) },
        { name: 'b.xml', data: enc(SCORE), declaredSize: 60 * 1024 * 1024 },
      ]),
    );
    // no DecompressionStream
    const plain = await archive();
    const noDs = await errorOf(withoutDecompression(() => decompressMxl(plain)));
    messages.push(noDs.message);

    expect(messages).toHaveLength(17);
    expect(new Set(messages).size).toBe(messages.length);
    for (const m of messages) expect(m.length).toBeLessThanOrEqual(200);
  });
});

describe('decompressMxl: document encoding and container details', () => {
  const withScore = (name: string, data: Uint8Array<ArrayBuffer>, root = name): Promise<ArrayBuffer> =>
    buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml(root)) },
      { name, data },
    ]);
  const BODY = '<score-partwise><part-list/></score-partwise>';

  it('decodes UTF-16LE with a byte-order mark', async () => {
    const text = `<?xml version="1.0" encoding="UTF-16"?>${BODY}`;
    const out = await decompressMxl(await withScore('s.xml', utf16(text, false, true)));
    expect(out).toBe(`<?xml version="1.0" encoding="UTF-8"?>${BODY}`);
  });

  it('decodes UTF-16BE with a byte-order mark', async () => {
    const text = `<?xml version="1.0" encoding="UTF-16"?>${BODY}`;
    const out = await decompressMxl(await withScore('s.xml', utf16(text, true, true)));
    expect(out).toBe(`<?xml version="1.0" encoding="UTF-8"?>${BODY}`);
  });

  it('a document that declares UTF-16 but has no BOM and is really UTF-8 is read as UTF-8', async () => {
    for (const label of ['UTF-16', 'UTF-16LE', 'utf-16be']) {
      const text = `<?xml version="1.0" encoding="${label}"?><score-partwise><t>caf\u00e9</t></score-partwise>`;
      const out = await decompressMxl(await withScore('s.xml', enc(text)));
      expect(out).toBe('<?xml version="1.0" encoding="UTF-8"?><score-partwise><t>café</t></score-partwise>');
    }
  });

  it('bytes that are not valid UTF-8 under a UTF-8 declaration -> XML_MALFORMED', async () => {
    const bytes = new Uint8Array([...enc('<?xml version="1.0" encoding="UTF-8"?><score-partwise><t>'), 0xff, 0xfe, ...enc('</t></score-partwise>')]);
    await expect(decompressMxl(await withScore('s.xml', bytes))).rejects.toMatchObject({ code: 'XML_MALFORMED' });
  });

  it('a container.xml that is not well-formed XML -> MXL_NO_ROOTFILE', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc('<container><rootfiles><rootfile full-path="score.xml"></container>') },
      { name: 'score.xml', data: enc(SCORE) },
    ]);
    await expect(decompressMxl(buf)).rejects.toMatchObject({ code: 'MXL_NO_ROOTFILE' });
  });

  it('full-path "./score.xml" and "/score.xml" resolve to score.xml', async () => {
    for (const path of ['./score.xml', '/score.xml']) {
      await expect(decompressMxl(await archive([], path))).resolves.toBe(SCORE);
    }
  });
});

/** Runs fn with DecompressionStream replaced by a constructor that throws, then restores it. */
async function withoutDecompression<T>(fn: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'DecompressionStream');
  Object.defineProperty(globalThis, 'DecompressionStream', {
    configurable: true,
    writable: true,
    value: function Unsupported(): never {
      throw new TypeError('unsupported');
    },
  });
  try {
    return await fn();
  } finally {
    if (original === undefined) Reflect.deleteProperty(globalThis, 'DecompressionStream');
    else Object.defineProperty(globalThis, 'DecompressionStream', original);
  }
}

describe('decompressMxl: CRC-32 check (D2)', () => {
  const rootOf = (entry: Partial<FixtureEntry>): Promise<ArrayBuffer> =>
    buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')) },
      { name: 'score.xml', data: enc(SCORE), ...entry },
    ]);

  it('rejects a stored entry whose bytes were altered', async () => {
    const buf = new Uint8Array(await rootOf({ method: 0 }));
    const at = buf.findIndex((_, i) => String.fromCharCode(...buf.subarray(i, i + 12)) === 'score-partwi');
    expect(at).toBeGreaterThan(0);
    buf[at + 6] = (buf[at + 6] as number) ^ 0x01; // flips one letter of the payload, the size is unchanged
    const e = await errorOf(decompressMxl(buf.buffer));
    expect(e.code).toBe('MXL_INVALID_ZIP');
    expect(e.message).toContain('checksum mismatch');
  });

  it('rejects a stored or deflated entry with a wrong recorded CRC', async () => {
    for (const method of [0, 8]) {
      const e = await errorOf(decompressMxl(await rootOf({ method, crc: 0x12345678 })));
      expect(e.code).toBe('MXL_INVALID_ZIP');
      expect(e.message).toContain('checksum mismatch');
    }
  });

  it('rejects a damaged container.xml too', async () => {
    const buf = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')), crc: 1 },
      { name: 'score.xml', data: enc(SCORE) },
    ]);
    expect((await errorOf(decompressMxl(buf))).message).toContain('checksum mismatch');
  });

  it('accepts valid entries that carry a data descriptor (flag bit 3)', async () => {
    for (const method of [0, 8]) {
      await expect(decompressMxl(await rootOf({ method, flags: 8 }))).resolves.toBe(SCORE);
    }
  });
});
