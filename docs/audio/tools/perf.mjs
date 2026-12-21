// Performance figures in headless Chromium (desktop-class CPU; not a phone): Choir Samples decode time and
// memory, and offline render speed of a whole hymn for every instrument (x real time; higher is cheaper).
// Also renders under 6x CPU throttling through the DevTools protocol, a rough stand-in for a slow phone.
//   node docs/audio/tools/perf.mjs [out.json]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startVite, repoRoot } from './pw.mjs';
const server = await startVite(5199);
const browser = await launch();
const result = {};
for (const throttle of [1, 6]) {
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);
  await page.goto('http://localhost:5199/');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  result[`cpuThrottle${throttle}x`] = await page.evaluate(async () => {
    const lib = await import('/docs/audio/tools/render-lib.js');
    const cs = await import('/src/audio/choirSamples.ts');
    const { runImportPipeline } = await import('/src/import/pipeline.ts');
    const { buildTimeline } = await import('/src/audio/timeline.ts');
    const bytes = await (await fetch('/audio/choir-samples/choir-samples.bin')).arrayBuffer();
    let t0 = performance.now();
    const set = cs.decodeChoirSamples(bytes);
    const decodeMs = performance.now() - t0;
    let samples = 0, frames = 0;
    for (const layers of Object.values(set.voices)) for (const l of layers) for (const s of l.samples) { samples++; frames += s.data.length; }
    const buf = await (await fetch('/library/lift-every-voice-and-sing-7606a3f0.mxl')).arrayBuffer();
    const score = (await runImportPipeline(new File([buf], 'l.mxl'))).value;
    const seconds = 60;
    const notes = lib.collectNotes(buildTimeline(score), { tempo: 84, seconds });
    const voices = score.parts.map((p) => p.voice);
    const render = {};
    for (const impl of ['synth', 'organ', 'choir-v1', 'choir-v2', 'choir-samples']) {
      await lib.render({ instrument: impl, notes: notes.slice(0, 20), partVoices: voices, seconds: 2, sampleRate: 44100 }); // warm-up
      t0 = performance.now();
      await lib.render({ instrument: impl, notes, partVoices: voices, seconds, sampleRate: 44100 });
      const ms = performance.now() - t0;
      render[impl] = { ms: Math.round(ms), xRealTime: +((seconds * 1000) / ms).toFixed(1) };
    }
    return {
      fileBytes: bytes.byteLength, samples, decodedFrames: frames,
      decodedFloat32Bytes: frames * 4,
      note: 'Memory: the decoded Float32 copy, plus one AudioBuffer copy per context while Choir Samples is selected (same size).',
      decodeMs: Math.round(decodeMs), notesInPassage: notes.length, passageSeconds: seconds, render,
    };
  });
  await page.close();
}
const out = process.argv[2] ?? path.join(repoRoot, 'docs/audio/data/perf.json');
writeFileSync(out, JSON.stringify(result, null, 1) + '\n');
console.log(JSON.stringify(result, null, 1));
await browser.close(); await server.close();
