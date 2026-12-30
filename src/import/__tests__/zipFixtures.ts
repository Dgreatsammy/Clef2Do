// In-memory ZIP builders for tests only. Not imported by production code.
import { crc32 } from '../crc32.ts';

export interface FixtureEntry {
  name: string;
  data: Uint8Array;
  /** 0 = stored, 8 = deflate (default 8). Any other value stores the bytes unchanged. */
  method?: number;
  /** Replaces the header-declared uncompressed size */
  declaredSize?: number;
  /** General-purpose flag bits */
  flags?: number;
  /** Use these bytes as the stored payload instead of compressing `data` */
  rawPayload?: Uint8Array;
  /** Replaces the CRC-32 (default: the CRC of `data`) */
  crc?: number;
}

export const enc = (s: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(s);

export async function deflateRaw(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  void writer.write(data).then(() => writer.close());
  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export async function buildZip(entries: FixtureEntry[], comment = ''): Promise<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const method = e.method ?? 8;
    const name = enc(e.name);
    const payload = e.rawPayload ?? (method === 8 ? await deflateRaw(new Uint8Array(e.data)) : e.data);
    const flags = e.flags ?? 0;
    const size = e.declaredSize ?? e.data.byteLength;
    const crc = e.crc ?? crc32(e.data);

    const local = new Uint8Array(30 + name.byteLength);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.byteLength, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.byteLength, true);
    local.set(name, 30);

    const cd = new Uint8Array(46 + name.byteLength);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.byteLength, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.byteLength, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);

    parts.push(local, payload);
    central.push(cd);
    offset += local.byteLength + payload.byteLength;
  }
  const cdSize = central.reduce((n, c) => n + c.byteLength, 0);
  const commentBytes = enc(comment);
  const eocd = new Uint8Array(22 + commentBytes.byteLength);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, commentBytes.byteLength, true);
  eocd.set(commentBytes, 22);

  const all = [...parts, ...central, eocd];
  const out = new Uint8Array(all.reduce((n, p) => n + p.byteLength, 0));
  let pos = 0;
  for (const p of all) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out.buffer;
}

export function containerXml(...paths: string[]): string {
  const roots = paths.map((p) => `<rootfile full-path="${p}" media-type="application/vnd.recordare.musicxml+xml"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><container><rootfiles>${roots}</rootfiles></container>`;
}

/** Offsets inside a buffer built by buildZip, for corruption tests. */
export function eocdOffset(buf: ArrayBuffer): number {
  const v = new DataView(buf);
  for (let p = buf.byteLength - 22; p >= 0; p--) if (v.getUint32(p, true) === 0x06054b50) return p;
  throw new Error('no EOCD');
}

/** Returns a copy of `buf` with `bytes` inserted at offset `at`. */
export function insertBytes(buf: ArrayBuffer, at: number, bytes: Uint8Array): ArrayBuffer {
  const src = new Uint8Array(buf);
  const out = new Uint8Array(src.byteLength + bytes.byteLength);
  out.set(src.subarray(0, at), 0);
  out.set(bytes, at);
  out.set(src.subarray(at), at + bytes.byteLength);
  return out.buffer;
}

/** Encodes text as UTF-16, with an optional byte-order mark. */
export function utf16(text: string, bigEndian: boolean, bom: boolean): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array((text.length + (bom ? 1 : 0)) * 2);
  const v = new DataView(out.buffer);
  let o = 0;
  if (bom) {
    v.setUint16(o, 0xfeff, !bigEndian);
    o += 2;
  }
  for (let i = 0; i < text.length; i++) {
    v.setUint16(o, text.charCodeAt(i), !bigEndian);
    o += 2;
  }
  return out;
}
