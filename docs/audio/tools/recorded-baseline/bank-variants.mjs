// How much does a smaller bank change the output? Runs the port on degraded copies of the source files and reports the
// SNR of the raw voice against the exact (44.1 kHz) render, and the SNR after the 16 kHz conversion that the approved
// listening files went through. Used to choose the bank format (report section 13.4).
//   node bank-variants.mjs VS_DIR PASSAGES_JSON passage part singerIndex [rate...]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WavSource, platFromInventory, SINGERS, PARTS } from './lib.mjs';
import { SingerBank, renderVoiceSync, voiceSeed, pyRound } from '../../../../src/audio/recordedChoir/baseline.ts';
import { resamplePoly } from '../../../../src/audio/recordedChoir/resamplePoly.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const [vs, pj, pid, part, si] = process.argv.slice(2);
const inv = JSON.parse(readFileSync(path.join(here, '../../data/recorded-choir/vocalset-inventory.json'), 'utf8'));
const P = JSON.parse(readFileSync(pj, 'utf8'));
const STEP = [7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767];
const IDX = [-1, -1, -1, -1, 2, 4, 6, 8];
function adpcm(y) {
  let pred = 0, index = 0;
  const out = new Float64Array(y.length);
  for (let i = 0; i < y.length; i++) {
    const step = STEP[index];
    let d = y[i] - pred, code = 0;
    if (d < 0) { code = 8; d = -d; }
    let diff = step >> 3;
    if (d >= step) { code |= 4; d -= step; diff += step; }
    if (d >= step >> 1) { code |= 2; d -= step >> 1; diff += step >> 1; }
    if (d >= step >> 2) { code |= 1; diff += step >> 2; }
    pred = Math.max(-32768, Math.min(32767, code & 8 ? pred - diff : pred + diff));
    index = Math.max(0, Math.min(88, index + IDX[code & 7]));
    out[i] = pred;
  }
  return out;
}
class Degraded {
  constructor(base, kind) { this.base = base; this.kind = kind; this.cache = new Map(); }
  get(name) {
    let x = this.cache.get(name);
    if (x) return x;
    const full = this.base.get(name);
    const [up, down, codec] = { pcm22: [1, 2, 'pcm'], adpcm22: [1, 2, 'adpcm'], pcm16: [160, 441, 'pcm'], adpcm16: [160, 441, 'adpcm'], pcm32: [320, 441, 'pcm'] }[this.kind];
    const y = resamplePoly(full, up, down).map((v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))));
    const z = codec === 'adpcm' ? adpcm(y) : y;
    x = resamplePoly(z.map((v) => v / 32768), down, up);
    this.cache.set(name, x);
    return x;
  }
  slice(file, a, b) { const x = this.get(file); return x.slice(Math.max(0, a), Math.max(0, Math.min(b, x.length))); }
}
const exact = new WavSource(vs);
const pi = PARTS.indexOf(part);
const ns = P[pid].notes.filter((n) => n.partIndex === pi).sort((a, b) => a.startTime - b.startTime);
const notes = ns.map((n) => ({ midi: pyRound(69 + 12 * Math.log2(n.frequency / 440)), start: n.startTime, duration: n.duration }));
const length = Math.round((P[pid].seconds + 0.6) * 44100);
const id = SINGERS[part][+si];
const mk = (src) => renderVoiceSync(new SingerBank(id, platFromInventory(inv, id), src), notes, voiceSeed(pi, +si), length).signal;
const ref = mk(exact);
const ref16 = resamplePoly(ref, 160, 441);
const snr = (a, b) => { let e = 0, p = 0; for (let i = 0; i < a.length; i++) { e += (a[i] - b[i]) ** 2; p += a[i] ** 2; } return +(10 * Math.log10(p / e)).toFixed(1); };
for (const kind of ['pcm22', 'adpcm22', 'pcm16', 'adpcm16']) {
  const y = mk(new Degraded(exact, kind));
  console.log(pid, part, si, kind, 'raw SNR', snr(ref, y), 'dB; after 16 kHz conversion', snr(ref16, resamplePoly(y, 160, 441)), 'dB');
}
