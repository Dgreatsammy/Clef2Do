// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { decompressMxl } from '../decompressMxl.ts';
import { ImportError } from '../errors.ts';
import { buildZip, containerXml, enc, eocdOffset, deflateRaw } from './zipFixtures.ts';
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

  it('(f-k) every ZIP failure message is distinct and at most 200 characters', async () => {
    const messages: string[] = [];
    const collect = async (b: Promise<ArrayBuffer> | ArrayBuffer): Promise<void> => {
      messages.push((await errorOf(decompressMxl(await b))).message);
    };
    await collect(archive([{ name: 'o', data: enc('x'), method: 12 }]));
    await collect(archive([{ name: 's', data: enc('x'), flags: 1 }]));
    const z = await archive();
    new DataView(z).setUint32(firstCentral(z) + 20, 0xffffffff, true);
    await collect(z);
    await collect(enc('not a zip, definitely not').buffer);
    expect(new Set(messages).size).toBe(messages.length);
    for (const m of messages) expect(m.length).toBeLessThanOrEqual(200);
  });
});
