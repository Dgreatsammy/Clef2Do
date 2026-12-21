// Fidelity of the port running on the SHIPPED bank (22.05 kHz, lossless) against ceiling.py on the original files.
//   node fidelity-bank.mjs BANK_BIN REF_DIR PASSAGES_JSON passage [part]
// Per singer voice: identical segment choices and shifts, and the SNR of the raw 44.1 kHz voice and of the voice after the
// 16 kHz conversion that the approved listening files went through.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { f64, PARTS } from './lib.mjs';
import { decodeBank } from '../../../../src/audio/recordedChoir/bank.ts';
import { renderVoiceSync, voiceSeed, pyRound, SINGERS } from '../../../../src/audio/recordedChoir/baseline.ts';
import { resamplePoly } from '../../../../src/audio/recordedChoir/resamplePoly.ts';

const [binFile, refDir, pj, pid, only] = process.argv.slice(2);
const P = JSON.parse(readFileSync(pj, 'utf8'));
const ref = JSON.parse(readFileSync(path.join(refDir, 'reference.json'), 'utf8'));
const buf = readFileSync(binFile);
let t = performance.now();
const bank = await decodeBank(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
console.log('bank decoded in', Math.round(performance.now() - t), 'ms;', bank.info.samples, 'samples');
const length = Math.round((P[pid].seconds + 0.6) * 44100);
const snr = (a, b) => { let e = 0, p = 0; for (let i = 0; i < a.length; i++) { e += (a[i] - b[i]) ** 2; p += a[i] ** 2; } return +(10 * Math.log10(p / (e + 1e-30))).toFixed(1); };
const rows = [];
for (let pi = 0; pi < 4; pi++) {
  const part = PARTS[pi];
  if (only && only !== part) continue;
  const ns = P[pid].notes.filter((n) => n.partIndex === pi).sort((a, b) => a.startTime - b.startTime);
  if (!ns.length) continue;
  const notes = ns.map((n) => ({ midi: pyRound(69 + 12 * Math.log2(n.frequency / 440)), start: n.startTime, duration: n.duration }));
  for (let si = 0; si < 2; si++) {
    t = performance.now();
    const r = renderVoiceSync(bank.singer(SINGERS[part][si]), notes, voiceSeed(pi, si), length);
    const ms = performance.now() - t;
    const refSig = f64(path.join(refDir, `${pid}__${part}__${si}.f64`));
    const rs = ref[pid].voices[`${part}__${si}`];
    rows.push({
      part, singer: si, segments: rs.segments.length,
      segmentsIdentical: JSON.stringify(r.stat.segments) === JSON.stringify(rs.segments),
      shiftsIdentical: r.stat.shifts.length === rs.shifts.length && r.stat.shifts.every((v, i) => Math.abs(v - rs.shifts[i]) < 1e-9),
      snrRawDb: snr(refSig, r.signal), snr16kDb: snr(resamplePoly(refSig, 160, 441), resamplePoly(r.signal, 160, 441)), ms: Math.round(ms),
    });
  }
}
console.table(rows);
