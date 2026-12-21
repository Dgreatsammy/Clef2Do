// Writes the committed listening-test material: the passage note list (docs/audio/data/passage.json) and
// short WAV files under docs/audio/samples/: all parts for every instrument, and each part alone for the three
// choir options, level-matched.
//   node docs/audio/tools/make-samples.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startVite, repoRoot } from './pw.mjs';

const SECONDS = 4;
const TEMPO = 84;
const RATE = 16000;
const TARGET_RMS_DB = -22;
const server = await startVite(5199);
const browser = await launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto('http://localhost:5199/');
const data = await page.evaluate(async ({ SECONDS, TEMPO, RATE, TARGET_RMS_DB }) => {
  const lib = await import('/docs/audio/tools/render-lib.js');
  const { runImportPipeline } = await import('/src/import/pipeline.ts');
  const { buildTimeline } = await import('/src/audio/timeline.ts');
  const buf = await (await fetch('/library/lift-every-voice-and-sing-7606a3f0.mxl')).arrayBuffer();
  const score = (await runImportPipeline(new File([buf], 'l.mxl'))).value;
  const voices = score.parts.map((p) => p.voice);
  const notes = lib.collectNotes(buildTimeline(score), { tempo: TEMPO, seconds: SECONDS }).map((n) => ({
    partIndex: n.partIndex, frequency: +n.frequency.toFixed(3), startTime: +n.startTime.toFixed(4), duration: +n.duration.toFixed(4),
  }));
  const files = {};
  const jobs = [];
  for (const impl of ['synth', 'organ', 'choir-v1', 'choir-v2', 'choir-samples']) jobs.push([impl, null]);
  // Single parts for the three choir options (the a cappella comparison), 6 dB below the all-parts level.
  for (const impl of ['choir-v1', 'choir-v2', 'choir-samples']) for (let i = 0; i < 4; i++) jobs.push([impl, i]);
  for (const [impl, part] of jobs) {
    const sig = await lib.render({ instrument: impl, notes, partVoices: voices, parts: part === null ? null : [part], seconds: SECONDS, sampleRate: 44100 });
    const a = lib.analyse(sig, 44100);
    const gain = 10 ** ((TARGET_RMS_DB - (part === null ? 0 : 6) - a.rmsDbfs) / 20);
    const scaled = Float32Array.from(sig, (v) => v * gain);
    files[`${impl}|${part === null ? 'satb' : ['soprano', 'alto', 'tenor', 'bass'][part]}`] = { bytes: Array.from(lib.wavBytes(lib.downsample(scaled, 44100, RATE), RATE)), before: a };
  }
  return { notes, voices, files };
}, { SECONDS, TEMPO, RATE, TARGET_RMS_DB });

const out = path.join(repoRoot, 'docs/audio');
mkdirSync(path.join(out, 'samples'), { recursive: true });
writeFileSync(path.join(out, 'data/passage.json'), JSON.stringify({ title: 'Lift Every Voice and Sing (J. Rosamond Johnson), library file lift-every-voice-and-sing-7606a3f0.mxl, CC0', tempo: TEMPO, seconds: SECONDS, voices: data.voices, notes: data.notes }) + '\n');
for (const [key, f] of Object.entries(data.files)) {
  const [impl, part] = key.split('|');
  const name = { synth: 'synth', organ: 'pipe-organ', 'choir-v1': 'choir-voice-original', 'choir-v2': 'choir-voice-2-trial', 'choir-samples': 'choir-samples-trial' }[impl];
  writeFileSync(path.join(out, 'samples', `${part}-${name}.wav`), Buffer.from(f.bytes));
  console.log(part, name, f.bytes.length, 'bytes', JSON.stringify(f.before));
}
await browser.close();
await server.close();
