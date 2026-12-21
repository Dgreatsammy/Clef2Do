// Sounding range per identified voice in every score of the app's library (for sample coverage planning).
//   node docs/audio/tools/library-ranges.mjs
import { readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startVite, repoRoot } from './pw.mjs';
const files = readdirSync(path.join(repoRoot, 'public/library')).filter((f) => /\.(mxl|musicxml)$/.test(f));
const server = await startVite(5199);
const browser = await launch();
const page = await browser.newPage();
await page.goto('http://localhost:5199/');
const out = await page.evaluate(async (files) => {
  const { runImportPipeline } = await import('/src/import/pipeline.ts');
  const { buildTimeline } = await import('/src/audio/timeline.ts');
  const res = {};
  for (const f of files) {
    const buf = await (await fetch(`/library/${f}`)).arrayBuffer();
    const r = await runImportPipeline(new File([buf], f));
    if (!r.ok) { res[f] = 'import failed'; continue; }
    const tl = buildTimeline(r.value);
    res[f] = tl.parts.map((p, i) => {
      const m = p.notes.map((n) => 69 + 12 * Math.log2(n.frequency / 440));
      return { voice: r.value.parts[i].voice, name: r.value.parts[i].name ?? null, n: m.length, min: m.length ? +Math.min(...m).toFixed(1) : null, max: m.length ? +Math.max(...m).toFixed(1) : null };
    });
  }
  return res;
}, files);
writeFileSync(path.join(repoRoot, 'docs/audio/data/library-ranges.json'), JSON.stringify(out, null, 1) + '\n');
for (const [f, parts] of Object.entries(out)) console.log(f, JSON.stringify(parts));
await browser.close(); await server.close();
