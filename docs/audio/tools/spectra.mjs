// Plots the long-term spectrum (1/6-octave smoothed) of the passage for several implementations to a PNG.
//   node docs/audio/tools/spectra.mjs <out.png> <condition: satb|soprano|alto|tenor|bass> <impl,impl,...>
import { writeFileSync } from 'node:fs';
import { launch, startVite } from './pw.mjs';

const [outPng, condition = 'satb', implList = 'synth,organ,choir-v1,choir-v2'] = process.argv.slice(2);
const server = await startVite(5199);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 900, height: 520 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto('http://localhost:5199/');
await page.evaluate(async ({ condition, impls }) => {
  const lib = await import('/docs/audio/tools/render-lib.js');
  const { runImportPipeline } = await import('/src/import/pipeline.ts');
  const { buildTimeline } = await import('/src/audio/timeline.ts');
  const buf = await (await fetch('/library/lift-every-voice-and-sing-7606a3f0.mxl')).arrayBuffer();
  const score = (await runImportPipeline(new File([buf], 'l.mxl'))).value;
  const voices = score.parts.map((p) => p.voice);
  const notes = lib.collectNotes(buildTimeline(score), { tempo: 72, seconds: 9 });
  const parts = condition === 'satb' ? null : [lib.SATB.map((s) => s.toLowerCase()).indexOf(condition)];
  const sr = 44100;
  document.body.innerHTML = '<canvas id="c" width="880" height="500"></canvas>';
  document.body.style.margin = '0';
  const c = document.getElementById('c').getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, 880, 500);
  const X = (hz) => 50 + (Math.log10(hz) - Math.log10(50)) / (Math.log10(12000) - Math.log10(50)) * 800;
  const Y = (db) => 450 - (db + 100) / 100 * 420;
  c.strokeStyle = '#ddd'; c.fillStyle = '#444'; c.font = '11px sans-serif';
  for (const hz of [100, 200, 500, 1000, 2000, 5000, 10000]) { c.beginPath(); c.moveTo(X(hz), 20); c.lineTo(X(hz), 450); c.stroke(); c.fillText(hz >= 1000 ? hz / 1000 + 'k' : String(hz), X(hz) - 8, 466); }
  for (let db = -100; db <= 0; db += 20) { c.beginPath(); c.moveTo(50, Y(db)); c.lineTo(850, Y(db)); c.stroke(); c.fillText(db + ' dB', 8, Y(db) + 4); }
  const colours = { synth: '#2a9d2a', organ: '#8a5a00', 'choir-v1': '#d33', 'choir-v2': '#1560d6' };
  let ly = 34;
  for (const impl of impls) {
    const signal = await lib.render({ instrument: impl, notes, partVoices: voices, parts, seconds: 9, sampleRate: sr });
    const { power, binHz } = lib.powerSpectrum(signal, sr, 16384);
    c.strokeStyle = colours[impl]; c.fillStyle = colours[impl]; c.lineWidth = 2; c.beginPath();
    let first = true;
    for (let f = 60; f < 11000; f *= 2 ** (1 / 12)) {
      let p = 0, n = 0;
      for (let k = Math.ceil(f / 2 ** (1 / 12) / binHz); k * binHz < f * 2 ** (1 / 12); k++) { p += power[k]; n++; }
      const db = 10 * Math.log10(p / Math.max(n, 1) + 1e-20) - 10 * Math.log10(power.length);
      if (first) { c.moveTo(X(f), Y(db)); first = false; } else c.lineTo(X(f), Y(db));
    }
    c.stroke();
    c.fillText(impl, 700, ly); ly += 16;
  }
  c.fillStyle = '#000'; c.font = '13px sans-serif';
  c.fillText(`Long-term spectrum, ${condition}, Lift Every Voice and Sing, first 9 s (1/6-octave bands, relative dB)`, 50, 14);
}, { condition, impls: implList.split(',') });
writeFileSync(outPng, await page.screenshot({ clip: { x: 0, y: 0, width: 880, height: 500 } }));
await browser.close();
await server.close();
