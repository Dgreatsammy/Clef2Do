// Leaving ACAPELLA releases the worker and the decoded bank (review MEDIUM 1), cancels a load in flight cleanly, and the status line
// is announced and keeps focus (MEDIUM 4). Production build. node release.mjs ROOT
import { launch, startPreview, tracker } from './lib.mjs';
const [root] = process.argv.slice(2);
const server = await startPreview(root, 5640 + Math.floor(Math.random() * 20));
const base = `http://localhost:${server.config.preview.port}/#library=lift-every-voice-and-sing`;
const browser = await launch();
const R = 'recorded-choir-baseline';
const out = {};
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text().slice(0, 120)); });
await p.addInitScript(tracker);
const cdp = await ctx.newCDPSession(p);
await cdp.send('Performance.enable');
const heapMB = async () => {
  await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage');
  const m = (await cdp.send('Performance.getMetrics')).metrics.find((x) => x.name === 'JSHeapUsedSize').value;
  return +(m / 1e6).toFixed(2);
};
const workerTargets = async () => (await (await fetch(`http://127.0.0.1:9341/json/list`)).json()).filter((t) => t.type === 'worker').length;
const statusText = async () => (await p.locator('.playback__credit[role=status]').allTextContents()).map((t) => t.replace(/\s+/g, ' ').slice(0, 90));
const bufferStarts = () => p.evaluate(() => window.__T.starts.filter((s) => s.kind === 'buffer').length);
const ready = () => p.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('ACAPELLA is ready')), null, { timeout: 60000 });
const select = (v) => p.getByLabel('Instrument').selectOption(v);

await p.goto(base);
await p.getByRole('button', { name: 'Play' }).first().waitFor();
await p.waitForTimeout(1000);
out.heapBeforeAcapellaMB = await heapMB();
out.workersBefore = await workerTargets();

// 1. first selection (download), play, pause
await select(R); await ready();
out.afterSelect = { workers: await workerTargets(), status: await statusText(), live: await p.locator('.playback__live').first().getAttribute('aria-live', { timeout: 1500 }).catch(() => null) };
await p.getByRole('button', { name: 'Play' }).first().click();
for (let i = 0; i < 200 && (await bufferStarts()) === 0; i++) await p.waitForTimeout(100);
await p.waitForTimeout(1500);
out.heapWhileAcapellaPlayingMB = await heapMB();
out.workersWhilePlaying = await workerTargets();
await p.getByRole('button', { name: 'Pause' }).first().click().catch(() => p.getByRole('button', { name: 'Stop' }).first().click());

// 2. switch away: no worker, no stale audio, heap back near the start
await select('default');
await p.waitForTimeout(800);
const startsAway = await bufferStarts();
out.afterSwitchAway = { workers: await workerTargets(), heapMB: await heapMB(), status: await statusText() };
await p.getByRole('button', { name: 'Play' }).first().click();
await p.waitForTimeout(2500);
out.afterSwitchAway.bufferStartsWhileSynthPlays = (await bufferStarts()) - startsAway;
await p.getByRole('button', { name: /Pause|Stop/ }).first().click();
await p.waitForTimeout(300);

// 3. switch back (bank is in Cache Storage): time to ready and to first sound, at 1x
out.back = [];
for (let round = 0; round < 3; round++) {
  const before = await bufferStarts();
  const t0 = Date.now();
  await select(R);
  await ready();
  const tReady = Date.now() - t0;
  await p.getByRole('button', { name: 'Play' }).first().click();
  let tSound = null;
  for (let i = 0; i < 600; i++) { if ((await bufferStarts()) > before) { tSound = Date.now() - t0; break; } await p.waitForTimeout(25); }
  out.back.push({ round, readyMs: tReady, firstSoundMsFromSelect: tSound, workers: await workerTargets() });
  await p.getByRole('button', { name: /Pause|Stop/ }).first().click();
  await select('pipe-organ'); await p.waitForTimeout(600);
  out.back[round].workersAfterLeaving = await workerTargets();
}
out.heapAfterRoundsMB = await heapMB();
if (process.env.ONLY_BACK) { console.log(JSON.stringify(out, null, 1)); await browser.close(); await server.close(); process.exit(0); }
// Control: the same page with Synth only (no ACAPELLA ever selected), to see what the audio engine alone costs in heap.
const ctl = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await ctl.addInitScript(tracker);
const cdpC = await ctl.context().newCDPSession(ctl);
await cdpC.send('Performance.enable');
await ctl.goto(base); await ctl.getByRole('button', { name: 'Play' }).first().click(); await ctl.waitForTimeout(2500);
await ctl.getByRole('button', { name: /Pause|Stop/ }).first().click(); await ctl.waitForTimeout(500);
await cdpC.send('HeapProfiler.collectGarbage'); await cdpC.send('HeapProfiler.collectGarbage');
out.controlSynthOnlyHeapMB = +((await cdpC.send('Performance.getMetrics')).metrics.find((x) => x.name === 'JSHeapUsedSize').value / 1e6).toFixed(2);
await ctl.close();

// 4. leave in the middle of a load: no error, no status left, no worker; then choose again and it works
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } }); // a new context: no service worker yet, so the routes below see the bank request
const fresh = await ctx2.newPage();
await fresh.addInitScript(tracker);
fresh.on('pageerror', (e) => errors.push('fresh: ' + e.message));
await fresh.route('**/recorded-choir-baseline.bin', async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue(); });
await fresh.goto(base);
await fresh.getByRole('button', { name: 'Play' }).first().waitFor();
await fresh.evaluate(() => caches.keys().then((k) => Promise.all(k.map((n) => caches.delete(n)))));
await fresh.getByLabel('Instrument').selectOption(R);
await fresh.waitForTimeout(400);
await fresh.getByLabel('Instrument').selectOption('default');
await fresh.waitForTimeout(3500);
out.leftMidLoad = { workers: await workerTargets(), status: (await fresh.locator('.playback__live').allTextContents()).join('|'), errorShown: await fresh.locator('.playback__error').count() };
await fresh.getByLabel('Instrument').selectOption(R);
await fresh.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('ACAPELLA is ready')), null, { timeout: 60000 });
out.leftMidLoad.reselectedReady = true;
await fresh.close();

// 5. Try again keeps focus on the status line, and the old banner goes
const ctx3 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const q = await ctx3.newPage();
await q.setViewportSize({ width: 360, height: 740 });
await q.addInitScript(tracker);
q.on('pageerror', (e) => errors.push('q: ' + e.message));
await q.goto(base);
await q.getByRole('button', { name: 'Play' }).first().waitFor();
await q.route('**/recorded-choir-baseline.bin', (r) => r.abort());
await q.getByLabel('Instrument').selectOption(R);
await q.waitForSelector('.playback__error', { timeout: 8000 }).catch(async () => { console.log('NO ERROR; live=', await q.locator('.playback__live').allTextContents(), 'instr=', await q.getByLabel('Instrument').inputValue()); process.exit(1); });
await q.getByRole('button', { name: 'Play' }).first().click();
await q.waitForTimeout(1200);
const bannersBefore = await q.locator('.playback__error').count();
await q.unroute('**/recorded-choir-baseline.bin');
await q.route('**/recorded-choir-baseline.bin', async (r) => { await new Promise((x) => setTimeout(x, 800)); await r.continue(); });
await q.getByRole('button', { name: 'Try again' }).click();
out.tryAgain = { bannersBefore, focusRightAfterClick: await q.evaluate(() => document.activeElement?.className ?? null), alertRole: await q.locator('.playback__error[role=alert]').count() };
await q.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('ACAPELLA is ready')), null, { timeout: 60000 });
await q.waitForTimeout(300);
out.tryAgain.focusAfterReady = await q.evaluate(() => document.activeElement?.className ?? null);
out.tryAgain.bannersAfterRetry = await q.locator('.playback__error').count();
out.tryAgain.overflow360 = await q.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: innerWidth }));
// the announced text changes only at milestones: sample the live region's sr-only text while a slow download runs
await q.evaluate(() => caches.keys().then((k) => Promise.all(k.map((n) => caches.delete(n)))));
await q.unroute('**/recorded-choir-baseline.bin');
await q.route('**/recorded-choir-baseline.bin', async (r) => { await new Promise((x) => setTimeout(x, 300)); await r.continue(); });
await q.getByLabel('Instrument').selectOption('default');
await q.evaluate(() => { window.__spoken = []; const live = () => document.querySelector('.playback__live'); const obs = new MutationObserver(() => { const t = live()?.querySelector('.sr-only')?.textContent ?? live()?.textContent ?? ''; const l = window.__spoken; if (l[l.length - 1] !== t) l.push(t); }); const iv = setInterval(() => { const el = live(); if (el) { obs.disconnect(); obs.observe(el, { subtree: true, childList: true, characterData: true }); clearInterval(iv); } }, 20); });
await q.getByLabel('Instrument').selectOption(R);
await q.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('ACAPELLA is ready')), null, { timeout: 60000 });
out.spokenSequence = await q.evaluate(() => window.__spoken);
out.liveRegionIsPersistent = await q.evaluate(() => { const el = document.querySelector('.playback__live'); return { role: el?.getAttribute('role'), live: el?.getAttribute('aria-live'), visibleHeight: el?.getBoundingClientRect().height }; });
out.overflowAfter = await q.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: innerWidth }));
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
await browser.close(); await server.close();
