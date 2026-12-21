// Where does the shipped bank (22.05 kHz) make the port differ from the original files? The segment choices and shifts are
// identical (fidelity-bank.mjs). The only source of difference is the best-correlation offset of a splice: the bank's samples
// differ from the original by rounding and band-limiting (about -65 dB), and when two candidate offsets correlate almost
// equally the other one can win. This script lists every unit whose length differs from the original's and by how much.
//   node splice-deviation.mjs VS_DIR BANK_BIN PASSAGES_JSON passage
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WavSource, platFromInventory, PARTS } from './lib.mjs';
import { decodeBank } from '../../../../src/audio/recordedChoir/bank.ts';
import { SingerBank, renderVoiceSync, voiceSeed, pyRound, SINGERS } from '../../../../src/audio/recordedChoir/baseline.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const [vs, binFile, pj, pid] = process.argv.slice(2);
const inv = JSON.parse(readFileSync(path.join(here, '../../data/recorded-choir/vocalset-inventory.json'), 'utf8'));
const P = JSON.parse(readFileSync(pj, 'utf8'));
const buf = readFileSync(binFile);
const bank = await decodeBank(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const wav = new WavSource(vs);
const length = Math.round((P[pid].seconds + 0.6) * 44100);
let units = 0, differing = 0, maxDiff = 0, total = 0;
const diffs = [];
for (let pi = 0; pi < 4; pi++) {
  const part = PARTS[pi];
  const ns = P[pid].notes.filter((n) => n.partIndex === pi).sort((a, b) => a.startTime - b.startTime);
  if (!ns.length) continue;
  const notes = ns.map((n) => ({ midi: pyRound(69 + 12 * Math.log2(n.frequency / 440)), start: n.startTime, duration: n.duration }));
  for (let si = 0; si < 2; si++) {
    const id = SINGERS[part][si];
    const a = renderVoiceSync(new SingerBank(id, platFromInventory(inv, id), wav), notes, voiceSeed(pi, si), length);
    const b = renderVoiceSync(bank.singer(id), notes, voiceSeed(pi, si), length);
    for (let u = 0; u < a.units.length; u++) {
      units++;
      total += a.units[u].seg.length;
      const d = b.units[u].seg.length - a.units[u].seg.length;
      if (d !== 0) { differing++; maxDiff = Math.max(maxDiff, Math.abs(d)); diffs.push(Math.abs(d)); }
    }
  }
}
console.log(JSON.stringify({ passage: pid, units, unitsWithDifferentLength: differing, maxLengthDifferenceSamples: maxDiff, maxLengthDifferenceMs: +(maxDiff / 44.1).toFixed(2), medianDifferenceSamples: diffs.sort((x, y) => x - y)[diffs.length >> 1] ?? 0 }));
