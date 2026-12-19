// Single-note and join checks for Choir Voice implementations (technical signal analysis, not listening).
//   node docs/audio/tools/checks.mjs <out.json>
// a) pitch error of a sustained note (autocorrelation, 2 s), b) level of a sustained note across the range of
// each voice type, c) level dip at a legato join and at a repeated-note gap, d) loudest sample step at note starts.
import { writeFileSync } from 'node:fs';
import { launch, startVite } from './pw.mjs';

const server = await startVite(5199);
const browser = await launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto('http://localhost:5199/');
const out = await page.evaluate(async () => {
  const lib = await import('/docs/audio/tools/render-lib.js');
  const sr = 44100;
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const voices = ['Soprano', 'Alto', 'Tenor', 'Bass'];
  const rms = (sig, a, b) => { let e = 0; for (let i = a; i < b; i++) e += sig[i] * sig[i]; return Math.sqrt(e / (b - a)); };
  const f0 = (sig, expected) => {
    // Autocorrelation around the expected period, parabolic peak interpolation.
    const start = Math.round(0.8 * sr), n = Math.round(0.8 * sr);
    const lo = Math.floor(sr / (expected * 1.06)), hi = Math.ceil(sr / (expected * 0.94));
    let best = lo, bestV = -Infinity; const vals = {};
    for (let lag = lo - 1; lag <= hi + 1; lag++) {
      let s = 0; for (let i = 0; i < n; i++) s += sig[start + i] * sig[start + i + lag];
      vals[lag] = s; if (lag >= lo && lag <= hi && s > bestV) { bestV = s; best = lag; }
    }
    const a = vals[best - 1], b = vals[best], c = vals[best + 1];
    const d = (a - c) / (2 * (a - 2 * b + c));
    return sr / (best + d);
  };
  const result = {};
  for (const impl of ['choir-v1', 'choir-v2']) {
    const row = { pitch: [], level: [], joins: null };
    for (let vi = 0; vi < 4; vi++) {
      const range = [[60, 84], [55, 77], [48, 69], [40, 62]][vi];
      for (let m = range[0]; m <= range[1]; m += 3) {
        const f = hz(m);
        const notes = [{ partIndex: vi, frequency: f, startTime: 0, duration: 2 }];
        const partVoices = ['Soprano', 'Alto', 'Tenor', 'Bass'];
        const sig = await lib.render({ instrument: impl, notes, partVoices, parts: [vi], seconds: 2, sampleRate: sr, tailSeconds: 0.3 });
        const est = f0(sig, f);
        row.pitch.push({ voice: voices[vi], midi: m, hz: +f.toFixed(1), centsError: +(1200 * Math.log2(est / f)).toFixed(1) });
        row.level.push({ voice: voices[vi], midi: m, rmsDbfs: +(20 * Math.log10(rms(sig, Math.round(0.8 * sr), Math.round(1.8 * sr)))).toFixed(1) });
      }
    }
    // Joins: legato A4-B4-A4 (each 0.6 s, joined), then A4 A4 repeated with the scheduler's gap.
    const f = hz(69), g = hz(71);
    const legato = [
      { partIndex: 1, frequency: f, startTime: 0.1, duration: 0.6 },
      { partIndex: 1, frequency: g, startTime: 0.7, duration: 0.6 },
      { partIndex: 1, frequency: f, startTime: 1.3, duration: 0.6 },
    ];
    const sig = await lib.render({ instrument: impl, notes: legato, partVoices: voices, parts: [1], seconds: 2, sampleRate: sr, tailSeconds: 0.2 });
    const steady = rms(sig, Math.round(0.45 * sr), Math.round(0.65 * sr));
    const dips = lib.envelopeDb(sig, sr, [0.7, 1.3]).map((v) => +(v - 20 * Math.log10(steady) * 1).toFixed(1));
    row.joins = { legatoJoinLevelRelativeToSteadyDb: dips, maxStepRatio: lib.discontinuity(sig) };
    result[impl] = row;
  }
  return result;
});
const summary = {};
for (const [impl, r] of Object.entries(out)) {
  const abs = r.pitch.map((p) => Math.abs(p.centsError));
  const lv = r.level.map((l) => l.rmsDbfs);
  summary[impl] = { maxAbsPitchCents: Math.max(...abs), meanAbsPitchCents: +(abs.reduce((a, b) => a + b, 0) / abs.length).toFixed(2), levelMinDbfs: Math.min(...lv), levelMaxDbfs: Math.max(...lv), levelSpreadDb: +(Math.max(...lv) - Math.min(...lv)).toFixed(1), joins: r.joins };
}
console.log(JSON.stringify(summary, null, 2));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ summary, detail: out }, null, 2) + '\n');
await browser.close();
await server.close();
