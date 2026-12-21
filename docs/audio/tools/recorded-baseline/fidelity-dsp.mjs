// Fidelity of the TypeScript port against ceiling.py, voice by voice, on the original 44.1 kHz files (no shipped bank).
//   node fidelity-dsp.mjs VS_DIR REF_DIR PASSAGES_JSON passage [part]
// REF_DIR comes from dump_reference.py. Prints, per singer voice: identical segment choices, identical shifts, and the
// SNR of the raw 44.1 kHz voice signal against the original's.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WavSource, platFromInventory, f64, SINGERS, PARTS } from './lib.mjs';
import { SingerBank, renderVoiceSync, voiceSeed, pyRound } from '../../../../src/audio/recordedChoir/baseline.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const [vs, refDir, pj, pid, only] = process.argv.slice(2);
const inv = JSON.parse(readFileSync(path.join(here, '../../data/recorded-choir/vocalset-inventory.json'), 'utf8'));
const P = JSON.parse(readFileSync(pj, 'utf8'));
const ref = JSON.parse(readFileSync(path.join(refDir, 'reference.json'), 'utf8'));
const src = new WavSource(vs);
const length = Math.round((P[pid].seconds + 0.6) * 44100);
const rows = [];
for (let pi = 0; pi < 4; pi++) {
  const part = PARTS[pi];
  if (only && only !== part) continue;
  const ns = P[pid].notes.filter((n) => n.partIndex === pi).sort((a, b) => a.startTime - b.startTime);
  if (!ns.length) continue;
  const notes = ns.map((n) => ({ midi: pyRound(69 + 12 * Math.log2(n.frequency / 440)), start: n.startTime, duration: n.duration }));
  for (let si = 0; si < 2; si++) {
    const t0 = performance.now();
    const sg = new SingerBank(SINGERS[part][si], platFromInventory(inv, SINGERS[part][si]), src);
    const r = renderVoiceSync(sg, notes, voiceSeed(pi, si), length);
    const ms = performance.now() - t0;
    const refSig = f64(path.join(refDir, `${pid}__${part}__${si}.f64`));
    const rs = ref[pid].voices[`${part}__${si}`];
    let e = 0, p = 0, mx = 0;
    const n = Math.min(refSig.length, r.signal.length);
    for (let i = 0; i < n; i++) { const d = r.signal[i] - refSig[i]; e += d * d; p += refSig[i] ** 2; mx = Math.max(mx, Math.abs(d)); }
    rows.push({
      passage: pid, part, singer: si, segments: rs.segments.length,
      segmentsIdentical: JSON.stringify(r.stat.segments) === JSON.stringify(rs.segments),
      shiftsIdentical: r.stat.shifts.length === rs.shifts.length && r.stat.shifts.every((v, i) => Math.abs(v - rs.shifts[i]) < 1e-9),
      snrDb: +(10 * Math.log10(p / (e + 1e-30))).toFixed(1), maxAbsDiff: +mx.toExponential(2), ms: Math.round(ms),
    });
  }
}
console.table(rows);
console.log(JSON.stringify(rows));
