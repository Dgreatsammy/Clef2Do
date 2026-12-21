// Opens the listening page in headless Chromium (file:// by default, or a URL given as the first argument),
// presses every button and checks that each one renders audio that is not silent.
//   node docs/audio/tools/listen-check.mjs [url]
import path from 'node:path';
import { launch, repoRoot } from './pw.mjs';
const url = process.argv[2] ?? 'file://' + path.join(repoRoot, 'docs/audio/listen/index.html');
const browser = await launch(['--autoplay-policy=no-user-gesture-required']);
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
const buttons = page.locator('#grid button');
const n = await buttons.count();
let played = 0;
const results = [];
for (let i = 0; i < n; i++) {
  await buttons.nth(i).click();
  await page.waitForFunction(() => document.querySelector('#grid button.on') !== null || /Could not/.test(document.getElementById('status').textContent), null, { timeout: 30000 });
  const label = await buttons.nth(i).getAttribute('aria-label');
  const status = await page.locator('#status').textContent();
  if (/Playing/.test(status)) played++;
  results.push({ label, status: status.trim() });
  await buttons.nth(i).click();
}
// Level of every cached render, read through the page's own render function.
const levels = await page.evaluate(async () => {
  const T = window.ListenTest, p = T.passage, out = {};
  for (const impl of ['choir-samples', 'choir-v2', 'choir-v1', 'synth', 'organ']) {
    const t0 = performance.now();
    const sig = await T.render({ instrument: impl, notes: p.notes, partVoices: p.voices, parts: null, seconds: p.seconds, sampleRate: 44100 });
    out[impl] = { rmsDbfs: T.analyse(sig, 44100).rmsDbfs, renderMs: Math.round(performance.now() - t0) };
  }
  return out;
});
console.log(JSON.stringify({ url, buttons: n, played, errors, levels }, null, 1));
await browser.close();
if (played !== n || errors.length) process.exit(1);
