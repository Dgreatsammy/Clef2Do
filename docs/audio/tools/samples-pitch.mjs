// Choir Samples: pitch accuracy and coverage. For every semitone of a practical range per part, render one
// 1.2 s note, measure its median pitch, and report the shift used and whether it was beyond MAX_SHIFT_SEMITONES.
//   node docs/audio/tools/samples-pitch.mjs [out.json]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startVite, repoRoot } from './pw.mjs';
const server = await startVite(5199);
const browser = await launch();
const page = await browser.newPage();
await page.goto('http://localhost:5199/');
const result = await page.evaluate(async () => {
  const lib = await import('/docs/audio/tools/render-lib.js');
  const vm = await import('/docs/audio/tools/voice-metrics.js');
  const cs = await import('/src/audio/choirSamples.ts');
  const set = await cs.loadChoirSamples(async () => (await fetch('/audio/choir-samples/choir-samples.bin')).arrayBuffer());
  // Practical hymn ranges (MIDI): S C4-G5, A G3-D5, T C3-G4, B E2-D4.
  const ranges = { Soprano: [60, 79], Alto: [55, 74], Tenor: [48, 67], Bass: [40, 62] };
  const out = {};
  for (const [voice, [lo, hi]] of Object.entries(ranges)) {
    const type = voice.toLowerCase();
    const rows = [];
    for (let m = lo; m <= hi; m++) {
      const f = 440 * 2 ** ((m - 69) / 12);
      const { choices, outOfRange } = cs.chooseSamples(set.voices[type], f);
      const sig = await lib.render({ instrument: 'choir-samples', notes: [{ partIndex: 0, frequency: f, startTime: 0.05, duration: 1.2 }], partVoices: [voice], seconds: 1.3, sampleRate: 44100, tailSeconds: 0.1 });
      const st = vm.steadyMetrics(sig, 44100, { trimStart: 0.2, trimEnd: 0.15 });
      rows.push({ midi: m, layers: choices.length, maxShiftSemitones: +Math.max(...choices.map((c) => Math.abs(c.shift))).toFixed(2), outOfRange, medianErrorCents: st ? +(1200 * Math.log2(st.medianHz / f)).toFixed(1) : null });
    }
    out[voice] = rows;
  }
  out.recordedPitches = Object.fromEntries(Object.entries(set.voices).map(([k, ls]) => [k, ls.map((l) => ({ singer: l.singer, midi: l.samples.map((s) => +s.midi.toFixed(1)) }))]));
  return out;
});
const file = process.argv[2] ?? path.join(repoRoot, 'docs/audio/data/samples-pitch.json');
writeFileSync(file, JSON.stringify(result, null, 1) + '\n');
for (const [v, rows] of Object.entries(result)) {
  if (v === 'recordedPitches') continue;
  const errs = rows.map((r) => Math.abs(r.medianErrorCents ?? 999));
  console.log(v, 'notes', rows.length, 'outOfRange', rows.filter((r) => r.outOfRange).map((r) => r.midi).join(','), 'oneLayer', rows.filter((r) => r.layers === 1).map((r) => r.midi).join(','), 'max|err|', Math.max(...errs), 'median|err|', errs.sort((a, b) => a - b)[errs.length >> 1]);
}
console.log(JSON.stringify(result.recordedPitches));
await browser.close(); await server.close();
