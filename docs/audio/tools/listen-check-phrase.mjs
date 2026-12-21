// Opens the phrase-choir listening page (file:// by default, or a URL given as the first argument), presses every button,
// checks the audio element really plays (time advances) and, over http(s), that each file decodes through the Web Audio
// decoder, has a plausible length and is not silent (the audio element reports only the buffered length for a streamed Ogg, so the
// decoded length is the one to trust). Prints one JSON summary; exit code 1 if any button failed.
//   node docs/audio/tools/listen-check-phrase.mjs [url]
import path from 'node:path';
import { launch, repoRoot } from './pw.mjs';
const url = process.argv[2] ?? 'file://' + path.join(repoRoot, 'docs/audio/listen/phrase.html');
const browser = await launch(['--autoplay-policy=no-user-gesture-required']);
const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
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
  await page.waitForTimeout(600);
  const r = await page.evaluate(() => { const a = window.__listenPlaying(); return a ? { t: a.currentTime, d: a.duration, paused: a.paused, err: !!a.error } : null; });
  if (r && !r.paused && !r.err && r.t > 0.2 && r.d > 1) played++;
  else bad.push({ i, label: await buttons.nth(i).getAttribute('aria-label'), r });
  await buttons.nth(i).click();
}
let decoded = null;
if (url.startsWith('http')) {
  decoded = await page.evaluate(async () => {
    const out = [], ctx = new (window.AudioContext || window.webkitAudioContext)();
    for (const b of document.querySelectorAll('button[data-src]')) {
      const u = b.getAttribute('data-src');
      const t0 = performance.now();
      const buf = await ctx.decodeAudioData(await (await fetch(u)).arrayBuffer());
      const ms = performance.now() - t0;
      const d = buf.getChannelData(0); let e = 0, pk = 0;
      for (let i = 0; i < d.length; i++) { e += d[i] * d[i]; pk = Math.max(pk, Math.abs(d[i])); }
      out.push({ u, sec: +buf.duration.toFixed(2), rms: +(20 * Math.log10(Math.sqrt(e / d.length) + 1e-12)).toFixed(1), peak: +pk.toFixed(2), decodeMs: Math.round(ms) });
    }
    return out;
  });
}
const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
console.log(JSON.stringify({ url, buttons: n, played, bad, errors, decodedFiles: decoded && decoded.length,
  silent: decoded && decoded.filter((x) => x.rms < -60).map((x) => x.u), shortest: decoded && Math.min(...decoded.map((x) => x.sec)), longest: decoded && Math.max(...decoded.map((x) => x.sec)),
  decodeMsMax: decoded && Math.max(...decoded.map((x) => x.decodeMs)), decodeMsTotal: decoded && decoded.reduce((a, x) => a + x.decodeMs, 0), pageOverflowsAt360px: horizontalOverflow }, null, 1));
await browser.close();
if (played !== n || errors.length || bad.length) process.exit(1);
