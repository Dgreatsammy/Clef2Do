// Opens the recorded-choir listening page (file:// by default, or a URL given as the first argument), presses every
// button, checks the audio element really plays (time advances) and, over http(s), that each file decodes through the
// Web Audio decoder, has the expected length and is not silent.
//   node docs/audio/tools/listen-check-recorded.mjs [url]
import path from 'node:path';
import { launch, repoRoot } from './pw.mjs';
const url = process.argv[2] ?? 'file://' + path.join(repoRoot, 'docs/audio/listen/recorded.html');
const browser = await launch(['--autoplay-policy=no-user-gesture-required']);
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('requestfailed', (r) => errors.push('request failed ' + r.url()));
page.on('response', (r) => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
await page.goto(url);
const buttons = page.locator('button[data-src]');
const n = await buttons.count();
let played = 0;
const bad = [];
for (let i = 0; i < n; i++) {
  await buttons.nth(i).click();
  await page.waitForTimeout(700);
  const r = await page.evaluate(() => { const a = window.__listenPlaying(); return a ? { t: a.currentTime, d: a.duration, paused: a.paused, err: !!a.error } : null; });
  if (r && !r.paused && !r.err && r.t > 0.3 && r.d > 1.5) played++;
  else bad.push({ i, label: await buttons.nth(i).getAttribute('aria-label'), r });
  await buttons.nth(i).click();
}
let decoded = null;
if (url.startsWith('http')) {
  decoded = await page.evaluate(async () => {
    const out = [], ctx = new (window.AudioContext || window.webkitAudioContext)();
    for (const b of document.querySelectorAll('button[data-src]')) {
      const u = b.getAttribute('data-src');
      const buf = await ctx.decodeAudioData(await (await fetch(u)).arrayBuffer());
      const d = buf.getChannelData(0); let e = 0, pk = 0;
      for (let i = 0; i < d.length; i++) { e += d[i] * d[i]; pk = Math.max(pk, Math.abs(d[i])); }
      out.push({ u, sec: +buf.duration.toFixed(2), rms: +(20 * Math.log10(Math.sqrt(e / d.length) + 1e-12)).toFixed(1), peak: +pk.toFixed(2) });
    }
    return out;
  });
}
console.log(JSON.stringify({ url, buttons: n, played, bad, errors, decodedFiles: decoded && decoded.length, silent: decoded && decoded.filter((x) => x.rms < -60 || x.sec < 2 || x.sec > 5).length }, null, 1));
await browser.close();
if (played !== n || errors.length || bad.length) process.exit(1);
