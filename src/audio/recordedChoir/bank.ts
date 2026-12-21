// The recorded material of Recorded Choir (Baseline): file format, decoding, and `SourceAudio` over it.
//
// Source: VocalSet, Wilkins, Seetharaman, Wahl and Pardo, ISMIR 2018, https://doi.org/10.5281/zenodo.1193957, CC BY 4.0.
// docs/audio/tools/recorded-baseline/build_bank.py cuts the scale and arpeggio recordings of eight singers to the span
// that the baseline reads, stores them at 22.05 kHz, 16 bit, with a lossless coder (second-order predictor, Rice codes).
// The baseline works at 44.1 kHz, so a slice is upsampled by 2 on demand; the bank itself stays at 22.05 kHz in memory
// (Int16Array, about 13 MB for all eight singers) and is never duplicated at 44.1 kHz.
import { SingerBank, SINGERS, type PartName, type PlatRecord, type SourceAudio } from './baseline.ts';
import { resamplePoly } from './resamplePoly.ts';

export const BANK_PATH = 'audio/recorded-choir/recorded-choir-baseline.bin';
/** Its own cache, not prefixed like the app cache, so an app update leaves the recordings alone. */
export const BANK_CACHE_NAME = 'solfa-recorded-choir-baseline-v1';
const MAGIC = 'SFRC';
const CONTEXT = 16;

interface FileEntry {
  readonly name: string;
  /** Index (at 44.1 kHz) in the original file of the first stored sample. Even. */
  readonly origin: number;
  readonly length22: number;
  readonly length44: number;
  readonly offset: number;
  readonly bytes: number;
}

interface Header {
  version: number;
  rate: number;
  codec: string;
  block: number;
  files: [string, number, number, number, number, number][];
  singers: Record<string, [number, number, number, number, number][]>;
  source: string;
  license: string;
  changes: string;
}

/** Sample-exact inverse of build_bank.py `encode`. Throws if the data does not end where the header says. */
export function riceDecode(bytes: Uint8Array, count: number, block: number): Int16Array {
  const out = new Int16Array(count);
  let pos = 0; // byte index
  let acc = 0; // pending bits (at most 31)
  let nbits = 0;
  const need = (n: number): void => {
    while (nbits < n) {
      if (pos >= bytes.length) throw new Error('Recorded choir bank: data ends early');
      acc = ((acc << 8) | (bytes[pos++] as number)) >>> 0;
      nbits += 8;
    }
  };
  const bits = (n: number): number => {
    if (n === 0) return 0;
    need(n);
    const v = (acc >>> (nbits - n)) & (n === 32 ? 0xffffffff : (1 << n) - 1);
    nbits -= n;
    acc = nbits === 0 ? 0 : acc & ((1 << nbits) - 1);
    return v >>> 0;
  };
  let p1 = 0;
  let p2 = 0;
  for (let i = 0; i < count; i += block) {
    const k = bits(5);
    if (k > 19) throw new Error('Recorded choir bank: bad parameter');
    const end = Math.min(count, i + block);
    for (let j = i; j < end; j++) {
      let q = 0;
      for (;;) {
        if (nbits === 0) need(1);
        // Count leading zeros of the pending bits.
        const window = acc & ((1 << nbits) - 1);
        if (window === 0) {
          q += nbits;
          nbits = 0;
          acc = 0;
          if (q > 1 << 20) throw new Error('Recorded choir bank: bad code');
          continue;
        }
        const zeros = nbits - 32 + Math.clz32(window);
        q += zeros;
        nbits -= zeros + 1;
        acc = nbits === 0 ? 0 : acc & ((1 << nbits) - 1);
        break;
      }
      const u = q * (1 << k) + bits(k);
      const e = u & 1 ? -((u + 1) / 2) : u / 2;
      // Order-2 fixed predictor: x[n] = e[n] + 2 x[n-1] - x[n-2], the first two samples having zero history.
      const x = e + 2 * p1 - p2;
      if (x < -32768 || x > 32767) throw new Error('Recorded choir bank: sample out of range');
      out[j] = x;
      p2 = p1;
      p1 = x;
    }
  }
  return out;
}

export interface BankInfo {
  readonly rate: number;
  readonly source: string;
  readonly license: string;
  readonly changes: string;
  readonly samples: number;
  /** Per singer (VocalSet id): the MIDI pitch of every recorded scale and arpeggio note, for the out-of-range notice. */
  readonly singerMidis: Readonly<Record<string, readonly number[]>>;
}

const singerMidisOf = (header: Header): Record<string, number[]> =>
  Object.fromEntries(Object.entries(header.singers).map(([id, list]) => [id, list.map((r) => r[4])]));

export class RecordedBank implements SourceAudio {
  readonly info: BankInfo;
  private readonly files: readonly FileEntry[];
  private readonly data: readonly Int16Array[];
  private readonly platBySinger: ReadonlyMap<string, readonly PlatRecord[]>;
  private readonly singerCache = new Map<string, SingerBank>();

  constructor(header: Header, files: readonly FileEntry[], data: readonly Int16Array[]) {
    this.files = files;
    this.data = data;
    this.info = { rate: header.rate, source: header.source, license: header.license, changes: header.changes, samples: data.reduce((n, d) => n + d.length, 0), singerMidis: singerMidisOf(header) };
    const byId = new Map<string, readonly PlatRecord[]>();
    for (const [id, list] of Object.entries(header.singers)) {
      byId.set(
        id,
        list.map(([file, k, start, end, midi]) => ({ file: (files[file] as FileEntry).name, k, start, end, midi })),
      );
    }
    this.platBySinger = byId;
    this.fileIndex = new Map(files.map((f, i) => [f.name, i]));
  }

  private readonly fileIndex: ReadonlyMap<string, number>;

  /** x[from:to] of the original 44.1 kHz file, with numpy's clipping; zero where the bank holds no samples. */
  slice(file: string, from: number, to: number): Float64Array {
    const index = this.fileIndex.get(file);
    if (index === undefined) throw new Error(`Recorded choir bank: unknown file ${file}`);
    const entry = this.files[index] as FileEntry;
    const lo = Math.max(0, from);
    const hi = Math.min(to, entry.length44);
    if (hi <= lo) return new Float64Array(0);
    const samples = this.data[index] as Int16Array;
    const m0 = Math.floor((lo - entry.origin) / 2) - CONTEXT;
    const m1 = Math.ceil((hi - entry.origin) / 2) + CONTEXT;
    const input = new Float64Array(m1 - m0);
    for (let m = m0; m < m1; m++) if (m >= 0 && m < samples.length) input[m - m0] = (samples[m] as number) / 32768;
    const up = resamplePoly(input, 2, 1);
    // up[j] is at 44.1 kHz index entry.origin + 2 * m0 + j.
    const start = lo - (entry.origin + 2 * m0);
    return up.slice(start, start + (hi - lo));
  }

  singer(id: string): SingerBank {
    let bank = this.singerCache.get(id);
    if (bank === undefined) {
      const plat = this.platBySinger.get(id);
      if (plat === undefined) throw new Error(`Recorded choir bank: no singer ${id}`);
      bank = new SingerBank(id, plat, this);
      this.singerCache.set(id, bank);
    }
    return bank;
  }
}

/** Yields to the event loop so that decoding 44 files never blocks the page for long. */
const tick = (): Promise<void> => new Promise((resolve) => globalThis.setTimeout(resolve, 0));

interface Parsed {
  header: Header;
  payload: Uint8Array;
  files: FileEntry[];
}

function parse(buffer: ArrayBuffer): Parsed {
  if (buffer.byteLength < 12) throw new Error('Recorded choir bank: file too short');
  const view = new DataView(buffer);
  if (new TextDecoder().decode(new Uint8Array(buffer, 0, 4)) !== MAGIC) throw new Error('Recorded choir bank: not a bank file');
  if (view.getUint32(4, true) !== 1) throw new Error('Recorded choir bank: unsupported version');
  const headerLength = view.getUint32(8, true);
  if (headerLength <= 0 || 12 + headerLength > buffer.byteLength) throw new Error('Recorded choir bank: bad header length');
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 12, headerLength))) as Header;
  if (header.version !== 1 || header.rate !== 22050 || header.codec !== 'rice2') throw new Error('Recorded choir bank: unsupported format');
  const payload = new Uint8Array(buffer, 12 + headerLength);
  const files: FileEntry[] = header.files.map(([name, origin, length22, length44, offset, bytes]) => ({ name, origin, length22, length44, offset, bytes }));
  let end = 0;
  for (const f of files) {
    if (f.offset < 0 || f.offset + f.bytes > payload.length || f.length22 < 64 || f.origin % 2 !== 0) throw new Error('Recorded choir bank: bad file bounds');
    end = Math.max(end, f.offset + f.bytes);
  }
  if (files.length === 0 || end !== payload.length) throw new Error('Recorded choir bank: the file is incomplete');
  for (const part of Object.values(SINGERS)) {
    for (const id of part) if (header.singers[id] === undefined || header.singers[id].length === 0) throw new Error(`Recorded choir bank: no notes for singer ${id}`);
  }
  return { header, payload, files };
}

/** A quick check that the file is a complete bank (header, bounds, length) without decoding the audio. Throws if it is not. */
export function inspectBank(buffer: ArrayBuffer): BankInfo {
  const { header, files } = parse(buffer);
  return { rate: header.rate, source: header.source, license: header.license, changes: header.changes, samples: files.reduce((n, f) => n + f.length22, 0), singerMidis: singerMidisOf(header) };
}

/** Parses and decodes the bank. Throws on any damage, so a bad download never plays as noise. */
export async function decodeBank(buffer: ArrayBuffer, onProgress?: (fraction: number) => void): Promise<RecordedBank> {
  const { header, payload, files } = parse(buffer);
  const data: Int16Array[] = [];
  for (const [i, f] of files.entries()) {
    data.push(riceDecode(payload.subarray(f.offset, f.offset + f.bytes), f.length22, header.block));
    onProgress?.((i + 1) / files.length);
    await tick();
  }
  return new RecordedBank(header, files, data);
}

export type { PartName };
