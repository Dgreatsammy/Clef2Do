// Time to first sound for ACAPELLA / Recorded Choir, cold and warm cache, with CPU throttle.
//   node coldstart.mjs ROOT LABEL [rate=1] [select=recorded-choir-baseline]
import { launch, startPreview, throttleWorkers, tracker } from './lib.mjs';
const [root, label = 'run', rate = '1', instrument = 'recorded-choir-baseline'] = process.argv.slice(2);
const port = 5260 + Math.floor(Math.random() * 30);
const server = await startPreview(root, port);
const browser = await launch(['--enable-precise-memory-info']);
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const results = [];
async function run(name, { reload }) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(tracker);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(rate) });
  await page.goto(`http://localhost:${port}/#library=${process.env.SCORE ?? "lift-every-voice-and-sing"}`);
  await page.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 60000 });
  const tSel = Date.now();
  await page.getByLabel('Instrument').selectOption(instrument);
  const trace = [];
  const sample = async () => (await page.locator('.playback__credit[role=status], .playback__error').allTextContents()).map((t) => t.replace(/\s+/g, ' ').slice(0, 70)).join(' / ');
  // After selecting, wait (<= 40 s) for a prefetch to settle, to see what happens before Play.
  let ready = !!process.env.IMMEDIATE;
  for (let i = 0; i < 160 && !ready; i++) {
    const s = await sample();
    if (trace[trace.length - 1]?.s !== s) trace.push({ ms: Date.now() - tSel, s });
    ready = /is ready|ACAPELLA is ready/.test(s);
    if (!ready) await page.waitForTimeout(250);
  }
  const prefetchMs = Date.now() - tSel;
  if (rate !== '1') await throttleWorkers(Number(rate)).catch(() => null);
  const t0 = process.env.IMMEDIATE ? tSel : Date.now();
  await page.getByRole('button', { name: 'Play' }).first().click();
  let firstSound = null;
  let stall = null;
  let last = '';
  let lastChange = Date.now();
  for (let i = 0; i < 480; i++) {
    const n = await page.evaluate(() => window.__T.starts.filter((s) => s.kind === 'buffer' || s.kind === 'osc').length);
    if (n > 0) { firstSound = Date.now() - t0; break; }
    const s = await sample();
    if (s !== last) { last = s; lastChange = Date.now(); trace.push({ ms: Date.now() - tSel, s }); }
    if (Date.now() - lastChange > 8000 && !stall) stall = { atMs: Date.now() - t0, text: s };
    await page.waitForTimeout(100);
  }
  const mem = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  const T = await page.evaluate(() => ({ workers: window.__T.workers.length, long: window.__T.longtasks.length, longMax: Math.max(0, ...window.__T.longtasks.map((l) => l.duration)), longSum: window.__T.longtasks.reduce((a, l) => a + l.duration, 0) }));
  results.push({ name, rate, prefetchMs, firstSoundMs: firstSound, stall, heapMB: mem ? +(mem / 1e6).toFixed(1) : null, ...T, errors, trace: trace.slice(-8) });
  await page.getByRole('button', { name: 'Stop' }).first().click().catch(() => null);
  await page.close();
}
await run(`${label}:cold`, {});
await run(`${label}:warm`, {});
console.log(JSON.stringify(results, null, 1));
await browser.close(); await server.close();
