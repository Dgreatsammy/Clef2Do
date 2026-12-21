// Evaluation passages for the phrase-choir comparison, and the renders of the app's own choir instruments
// (Choir Voice original, Choir Voice 2, Choir Samples) for them. Same loudness rule as make-samples.mjs:
// active-frame RMS -22 dBFS for All Parts, -28 dBFS (6 dB lower) for one part.
//   node docs/audio/tools/phrase/render-app.mjs WORK_DIR
// Writes WORK_DIR/passages.json (note lists, shared with the Python phrase renderer) and
// WORK_DIR/app/<passage>__<engine>__<part>.wav (16 kHz mono, 16-bit).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startVite, repoRoot } from '../pw.mjs';

const work = path.resolve(process.argv[2] || 'work');
mkdirSync(path.join(work, 'app'), { recursive: true });
const PASSAGES = [
  // id, file, tempo (quarter notes per minute), title, transpose of the alto line in semitones (diagnostic only)
  { id: 'lift', file: 'public/library/lift-every-voice-and-sing-7606a3f0.mxl', tempo: 72, title: 'Lift Every Voice and Sing, whole hymn (library, CC0)' },
  { id: 'alleluia', file: 'src/import/samples/alleluia.musicxml', tempo: 60, title: 'Alleluia (importer sample, original composition for Solfa Studio)' },
  { id: 'lowalto', file: 'src/import/samples/alleluia.musicxml', tempo: 60, altoShift: -9, onlyPart: 1,
    title: 'Low-alto probe: the Alleluia alto line transposed down 9 semitones (F3-D4). A range test, not a score.' },
];
const server = await startVite(5197);
const browser = await launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto('http://localhost:5197/');
const passages = {};
for (const p of PASSAGES) {
  const bytes = Array.from(readFileSync(path.join(repoRoot, p.file)));
  const res = await page.evaluate(async ({ p, bytes }) => {
    const lib = await import('/docs/audio/tools/render-lib.js');
    const { runImportPipeline } = await import('/src/import/pipeline.ts');
    const { buildTimeline } = await import('/src/audio/timeline.ts');
    const score = (await runImportPipeline(new File([new Uint8Array(bytes)], p.file.split('/').pop()))).value;
    const voices = score.parts.map((x) => x.voice);
    let notes = lib.collectNotes(buildTimeline(score), { tempo: p.tempo, seconds: 1000 });
    if (p.altoShift) notes = notes.filter((n) => n.partIndex === 1).map((n) => ({ ...n, frequency: n.frequency * 2 ** (p.altoShift / 12) }));
    const seconds = Math.max(...notes.map((n) => n.startTime + n.duration)) + 0.1;
    const out = notes.map((n) => ({ partIndex: n.partIndex, frequency: +n.frequency.toFixed(3), startTime: +n.startTime.toFixed(4), duration: +n.duration.toFixed(4) }));
    const jobs = [];
    const parts = p.onlyPart === undefined ? [null, 0, 1, 2, 3] : [p.onlyPart];
    for (const impl of ['choir-v1', 'choir-v2', 'choir-samples']) for (const part of parts) jobs.push([impl, part]);
    const files = {};
    for (const [impl, part] of jobs) {
      const sig = await lib.render({ instrument: impl, notes: out, partVoices: voices, parts: part === null ? null : [part], seconds, sampleRate: 44100 });
      const a = lib.analyse(sig, 44100);
      const gain = 10 ** (((part === null ? -22 : -28) - a.rmsDbfs) / 20);
      const scaled = Float32Array.from(sig, (v) => v * gain);
      files[`${impl}__${part === null ? 'satb' : ['soprano', 'alto', 'tenor', 'bass'][part]}`] = Array.from(lib.wavBytes(lib.downsample(scaled, 44100, 16000), 16000));
    }
    return { title: p.title, tempo: p.tempo, seconds, voices, notes: out, files };
  }, { p, bytes });
  for (const [k, b] of Object.entries(res.files)) writeFileSync(path.join(work, 'app', `${p.id}__${k}.wav`), Buffer.from(b));
  delete res.files;
  passages[p.id] = res;
  console.log(p.id, res.seconds.toFixed(1), 's', res.notes.length, 'notes');
}
writeFileSync(path.join(work, 'passages.json'), JSON.stringify(passages));
await browser.close();
await server.close();
