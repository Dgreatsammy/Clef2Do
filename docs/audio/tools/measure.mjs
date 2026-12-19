// Renders the test passage under every listening-test condition (D2) with OfflineAudioContext in headless
// Chromium, analyses each rendering, and optionally writes full-rate WAV files.
//   node docs/audio/tools/measure.mjs <out.json> [wavDir] [--impls=synth,organ,choir-v1,choir-v2]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startVite } from './pw.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flag = (name, dflt) => (process.argv.find((a) => a.startsWith(`--${name}=`)) ?? `--${name}=${dflt}`).split('=')[1];
const impls = flag('impls', 'synth,organ,choir-v1,choir-v2').split(',');
const seconds = Number(flag('seconds', 9));
const tempo = Number(flag('tempo', 72));
const outJson = args[0];
const wavDir = args[1];

const server = await startVite(5199);
const browser = await launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console.error', m.text()); });
await page.goto('http://localhost:5199/');

const result = await page.evaluate(async ({ impls, seconds, tempo, wantWav }) => {
  const lib = await import('/docs/audio/tools/render-lib.js');
  const { runImportPipeline } = await import('/src/import/pipeline.ts');
  const { buildTimeline } = await import('/src/audio/timeline.ts');
  const buf = await (await fetch('/library/lift-every-voice-and-sing-7606a3f0.mxl')).arrayBuffer();
  const imported = await runImportPipeline(new File([buf], 'lift.mxl'));
  if (!imported.ok) throw new Error(imported.error.message);
  const score = imported.value;
  const timeline = buildTimeline(score);
  const voices = score.parts.map((p) => p.voice);
  const notes = lib.collectNotes(timeline, { tempo, seconds });
  const conditions = [
    { name: 'satb', parts: null },
    ...lib.SATB.map((n, i) => ({ name: n.toLowerCase(), parts: [i] })),
  ];
  const sr = 44100;
  const rows = [];
  const wavs = {};
  for (const impl of impls) {
    for (const cond of conditions) {
      const signal = await lib.render({ instrument: impl, notes, partVoices: voices, parts: cond.parts, seconds, sampleRate: sr });
      const a = lib.analyse(signal, sr);
      rows.push({ impl, condition: cond.name, ...a, maxStepRatio: lib.discontinuity(signal) });
      if (wantWav) wavs[`${impl}-${cond.name}`] = Array.from(lib.wavBytes(signal, sr));
    }
  }
  const pitchRange = lib.SATB.map((n, i) => {
    const f = notes.filter((x) => x.partIndex === i).map((x) => x.frequency);
    return { part: n, lowHz: Math.round(Math.min(...f)), highHz: Math.round(Math.max(...f)), notes: f.length };
  });
  return { passage: { title: 'Lift Every Voice and Sing (music21 corpus, CC0)', tempo, seconds, noteCount: notes.length, pitchRange }, rows, wavs };
}, { impls, seconds, tempo, wantWav: wavDir !== undefined });

if (wavDir) {
  mkdirSync(wavDir, { recursive: true });
  for (const [name, bytes] of Object.entries(result.wavs)) writeFileSync(path.join(wavDir, `${name}.wav`), Buffer.from(bytes));
}
delete result.wavs;
const text = JSON.stringify(result, null, 2);
if (outJson) writeFileSync(outJson, text + '\n');
console.log(result.passage);
console.table(result.rows.map((r) => ({ impl: r.impl, cond: r.condition, rms: r.rmsDbfs, peak: r.peakDbfs, crest: r.crestDb, clip: r.clippedSamples, centroid: r.centroidHz, tilt: r.tiltDbPerOct, '<250': r.bandSharePct['<250'], '250-1k': +(r.bandSharePct['250-500'] + r.bandSharePct['500-1k']).toFixed(1), '1-4k': +(r.bandSharePct['1-2k'] + r.bandSharePct['2-4k']).toFixed(1), '>4k': +(r.bandSharePct['4-8k'] + r.bandSharePct['>8k']).toFixed(1), step: r.maxStepRatio })));
await browser.close();
await server.close();
