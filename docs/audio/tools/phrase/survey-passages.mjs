// Lists, for each SATB score in the repo (library + importer samples), the per-part range, length, longest notes
// and repeated-note counts, so the long evaluation passages can be chosen from data.
//   node docs/audio/tools/phrase/survey-passages.mjs
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startVite, repoRoot } from '../pw.mjs';

const files = ['public/library/lift-every-voice-and-sing-7606a3f0.mxl', 'src/import/samples/alleluia.musicxml', 'src/import/samples/evening-song.musicxml',
  'src/import/__tests__/fixtures/alleluia-closed-score.musicxml', 'src/import/__tests__/fixtures/evening-song-closed-score.musicxml', 'src/import/__tests__/fixtures/hark-style-closed-score.musicxml'];
const server = await startVite(5198);
const browser = await launch();
const page = await browser.newPage();
await page.goto('http://localhost:5198/');
const out = [];
for (const f of files) {
  const bytes = Array.from(readFileSync(path.join(repoRoot, f)));
  out.push(await page.evaluate(async ({ f, bytes }) => {
    const lib = await import('/docs/audio/tools/render-lib.js');
    const { runImportPipeline } = await import('/src/import/pipeline.ts');
    const { buildTimeline } = await import('/src/audio/timeline.ts');
    const r = await runImportPipeline(new File([new Uint8Array(bytes)], f.split('/').pop()));
    if (!r.value) return { f, error: JSON.stringify(r).slice(0, 200) };
    const score = r.value;
    const notes = lib.collectNotes(buildTimeline(score), { tempo: 60, seconds: 1000 });
    const parts = score.parts.map((p, i) => {
      const ns = notes.filter((n) => n.partIndex === i);
      const midi = ns.map((n) => Math.round(69 + 12 * Math.log2(n.frequency / 440)));
      let rep = 0;
      for (let k = 1; k < midi.length; k++) if (midi[k] === midi[k - 1]) rep++;
      return { voice: p.voice, name: p.name, n: ns.length, min: Math.min(...midi), max: Math.max(...midi), repeats: rep, longest: +Math.max(...ns.map((n) => n.duration)).toFixed(2), end: +Math.max(...ns.map((n) => n.startTime + n.duration)).toFixed(1) };
    });
    return { f, title: score.title, parts };
  }, { f, bytes }));
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
await server.close();
