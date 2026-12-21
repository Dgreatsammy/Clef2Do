// Shared helpers for the baseline fidelity tools. Runs the app's own TypeScript (Node type stripping) on the original
// 44.1 kHz VocalSet files, so the port can be compared with ceiling.py without the shipped bank in between.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const SINGERS = { soprano: ['f3', 'f1'], alto: ['f8', 'f5'], tenor: ['m9', 'm7'], bass: ['m3', 'm10'] };
export const PARTS = ['soprano', 'alto', 'tenor', 'bass'];

/** The original's `Singer.plat` for one singer: scale and arpeggio notes in inventory order. */
export function platFromInventory(inv, singer) {
  const out = [];
  for (const [name, v] of Object.entries(inv)) {
    if (name.split('_')[0] !== singer || v.kind === 'excerpt' || v.kind === 'long') continue;
    v.notes.forEach((n, k) => out.push({ file: name, k, start: n.start, end: n.end, midi: n.midi }));
  }
  return out;
}

export function readWavInt16(file) {
  const b = readFileSync(file);
  let p = 12;
  let fmt = null;
  while (p < b.length) {
    const id = b.toString('ascii', p, p + 4);
    const size = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { channels: b.readUInt16LE(p + 10), rate: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') {
      const n = size / 2 / fmt.channels;
      const out = new Int16Array(n);
      for (let i = 0; i < n; i++) out[i] = b.readInt16LE(p + 8 + i * 2 * fmt.channels);
      return { rate: fmt.rate, data: out };
    }
    p += 8 + size + (size & 1);
  }
  throw new Error('no data chunk');
}

/** SourceAudio from the original WAV files (44.1 kHz int16 / 32768), the same as ceiling.load. */
export class WavSource {
  constructor(dir) {
    this.dir = dir;
    this.cache = new Map();
  }
  get(name) {
    let x = this.cache.get(name);
    if (x === undefined) {
      const w = readWavInt16(path.join(this.dir, name));
      if (w.rate !== 44100) throw new Error(`${name}: ${w.rate} Hz`);
      x = Float64Array.from(w.data, (v) => v / 32768);
      this.cache.set(name, x);
    }
    return x;
  }
  slice(file, from, to) {
    const x = this.get(file);
    return x.slice(Math.max(0, from), Math.max(0, Math.min(to, x.length)));
  }
}

export const f64 = (file) => {
  const b = readFileSync(file);
  return new Float64Array(b.buffer, b.byteOffset, b.length / 8);
};
