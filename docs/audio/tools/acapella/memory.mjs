// ACAPELLA memory: production build, headless Chromium. Page JS heap (after gc), worker JS heap (CDP), renderer RSS (ps; a dedicated worker is a thread of it).
//   node memory.mjs ROOT SCENARIOS [viewport: desktop|phone]
// SCENARIOS (comma list): hymn (per score: choose ACAPELLA, play, sample, stop, leave ACAPELLA), stress (30 score/instrument switches with Play and Stop),
//   loop (a loop over a region for LOOP_S seconds, default 180, sampled every 30 s), parts (Solo, My Part, seek, tempo and loop changes: units built per change).
// Environment: STRESS_N (default 30), LOOP_S, HYMNS (comma list of library ids), LOW_MEMORY=1 (navigator.deviceMemory reads 1), PLAY_MS (per hymn, default 70000).
// Prints one JSON line per sample. RSS is the whole renderer (page and worker), so differences between rows are what counts.
import { execSync } from 'node:child_process';
import { launch, startPreview, DEBUG_PORT } from './lib.mjs';

const [root, list = 'hymn', viewportName = 'desktop'] = process.argv.slice(2);
const scenarios = list.split(',');
const viewport = viewportName === 'phone' ? { width: 360, height: 740 } : { width: 1280, height: 800 };
const RECORDED = 'recorded-choir-baseline';
const rss = () => Math.round(execSync("ps -eo rss,args | grep chrome-headless-shell | grep -- '--type=renderer' | grep -v grep | awk '{s+=$1} END {print s}'").toString().trim() / 1024);
const server = await startPreview(root, 5800 + Math.floor(Math.random() * 90));
const base = `http://localhost:${server.config.preview.port}/`;
const browser = await launch(['--enable-precise-memory-info', '--js-flags=--expose-gc']);
const ctx = await browser.newContext({ viewport, serviceWorkers: 'allow' });
await ctx.addInitScript((low) => {
  if (low) Object.defineProperty(navigator, 'deviceMemory', { get: () => 1 });
  const T = { starts: [], ctxs: [], workers: 0, status: [] };
  window.__T = T;
  const W = window.Worker;
  window.Worker = class extends W { constructor(...a) { super(...a); T.workers += 1; } };
  const AC = window.AudioContext;
  window.AudioContext = class extends AC { constructor(...a) { super(...a); T.ctxs.push(this); } };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when, offset) { T.starts.push({ when: when ?? 0, wall: performance.now(), osc: false }); return start.apply(this, arguments); };
  const oscStart = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when) { T.starts.push({ when: when ?? 0, wall: performance.now(), osc: true }); return oscStart.apply(this, arguments); };
  const read = () => { const el = document.querySelector('.playback__live'); const text = el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : ''; const last = T.status[T.status.length - 1]; if (!last || last.text !== text) T.status.push({ t: performance.now(), text }); };
  new MutationObserver(read).observe(document, { subtree: true, childList: true, characterData: true });
}, process.env.LOW_MEMORY === '1');
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('crash', () => { console.log(JSON.stringify({ crashed: true, at: new Date().toISOString(), rssMB: rss() })); });
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_BLOCKED|favicon/.test(m.text())) errors.push(m.text().slice(0, 120)); });
const cdp = await ctx.newCDPSession(page);

/** JS heap (MB) of every dedicated worker, collected first. */
async function workerHeapMB() {
  const version = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => { const m = JSON.parse(event.data); if (m.id !== undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params = {}, sessionId) => new Promise((resolve) => { const k = ++id; pending.set(k, resolve); ws.send(JSON.stringify({ id: k, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const targets = (await send('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'worker');
  let total = 0;
  for (const t of targets) {
    const a = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    const sid = a.result?.sessionId;
    await send('HeapProfiler.collectGarbage', {}, sid);
    const u = await send('Runtime.getHeapUsage', {}, sid);
    total += (u.result?.usedSize ?? 0) + (u.result?.backingStorageSize ?? 0);
    await send('Target.detachFromTarget', { sessionId: sid });
  }
  ws.close();
  return { workers: targets.length, heapMB: Math.round(total / 1e5) / 10 };
}
const pageHeapMB = () => page.evaluate(() => { gc(); gc(); return Math.round(performance.memory.usedJSHeapSize / 1e5) / 10; });
async function sample(label, extra = {}) {
  const w = await workerHeapMB();
  const row = { label, pageHeapMB: await pageHeapMB(), workerHeapMB: w.heapMB, workers: w.workers, rssMB: rss(), ...extra };
  console.log(JSON.stringify(row));
  return row;
}

const playBtn = () => page.getByRole('button', { name: 'Play' }).and(page.locator(':not([aria-disabled="true"])')).first();
const stop = async () => { await page.locator('button[aria-label="Stop"]').first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); };
const tempo = (bpm) => page.locator('input[type=range]').first().fill(String(bpm));
const startsCount = () => page.evaluate(() => window.__T.starts.length);
const ready = () => page.waitForFunction(() => document.querySelector('.playback__live')?.textContent.includes('ACAPELLA is ready'), null, { timeout: 180000 });
async function clickPlay() {
  const n = await startsCount();
  await playBtn().click();
  await page.waitForFunction((n) => window.__T.starts.length > n, n, { timeout: 120000, polling: 20 });
  return page.evaluate((n) => window.__T.starts[n].wall, n);
}
/** Times the status line began to say "Preparing" after wall time `since` (the first sound of a Play). */
const preparingAfter = (since) => page.evaluate((since) => window.__T.status.filter((x, i, all) => x.t > since && /Preparing/.test(x.text) && !/Preparing/.test(all[i - 1]?.text ?? '')).length, since);
const status = () => page.evaluate(() => (document.querySelector('.playback__live')?.textContent ?? '').replace(/\s+/g, ' ').trim());
const TITLES = { 'lift-every-voice-and-sing': 'Lift Every Voice', 'amazing-grace': 'Amazing Grace', 'silent-night': 'Silent Night', 'at-calvary': 'At Calvary', 'where-you-lead': 'Where You Lead', 'good-king-wenceslas': 'Good King Wenceslas' };
/** Opens a library score. In an open page the hash change asks "Replace the score on screen?" and Load answers it; the score on screen is then checked by its title. */
async function openScore(id) {
  if (!page.url().startsWith(base)) await page.goto(base + `#library=${id}`);
  else {
    await page.evaluate((id) => { location.hash = `#library=${id}`; }, id);
    const confirm = page.locator('[data-testid=link-confirm] button', { hasText: 'Load' });
    await confirm.waitFor({ timeout: 4000 }).then(() => confirm.click()).catch(() => undefined);
  }
  await playBtn().waitFor({ timeout: 30000 });
  await page.waitForFunction((t) => document.body.innerText.includes(t), TITLES[id], { timeout: 15000 }).catch(() => errors.push(`score "${id}" not on screen`));
}

await page.goto(base + '#library=lift-every-voice-and-sing');
await playBtn().waitFor({ timeout: 30000 });
await sample('page loaded, Synth');

if (scenarios.includes('hymn')) {
  const ids = (process.env.HYMNS ?? 'lift-every-voice-and-sing,amazing-grace,at-calvary,where-you-lead').split(',');
  const playMs = Number(process.env.PLAY_MS ?? 70000);
  for (const id of ids) {
    await openScore(id);
    await page.getByLabel('Instrument').selectOption('default');
    await page.waitForTimeout(500);
    const idle = await sample(`${id}: Synth, before ACAPELLA`);
    await page.getByLabel('Instrument').selectOption(RECORDED);
    await ready();
    const chosen = await sample(`${id}: ACAPELLA chosen (bank decoded in the worker)`);
    await tempo(72);
    await clickPlay();
    await page.waitForTimeout(8000);
    let peak = 0;
    const t0 = Date.now();
    const early = await sample(`${id}: playing, 8 s`);
    while (Date.now() - t0 < playMs) {
      peak = Math.max(peak, rss());
      if (process.env.GC_EVERY_LOOP) await page.evaluate(() => gc());
      const over = await page.evaluate(() => { const c = window.__T.ctxs[0]; const s = window.__T.starts.filter((x) => !x.osc); const l = s[s.length - 1]; return !!l && c.currentTime > l.when + 3 && (document.querySelector('.transport .pb-button--primary')?.textContent ?? '').includes('Play'); });
      if (over) break;
      await page.waitForTimeout(500);
    }
    const late = await sample(`${id}: after ${Math.round((Date.now() - t0) / 1000)} s of playing`, { rssPeakWhilePlayingMB: peak });
    await stop();
    const stopped = await sample(`${id}: stopped (plan kept for Replay)`);
    await page.getByLabel('Instrument').selectOption('default');
    await page.waitForTimeout(800);
    const left = await sample(`${id}: left ACAPELLA (worker and bank released)`);
    console.log(JSON.stringify({ summary: id, pageHeapAddedMB: Math.round((late.pageHeapMB - chosen.pageHeapMB) * 10) / 10, workerMB: chosen.workerHeapMB, rssChosenToPeakMB: peak - chosen.rssMB, rssAfterLeaveMinusBeforeMB: left.rssMB - idle.rssMB, heapAfterLeaveMinusBeforeMB: Math.round((left.pageHeapMB - idle.pageHeapMB) * 10) / 10 }));
  }
}

if (scenarios.includes('stress')) {
  const n = Number(process.env.STRESS_N ?? 30);
  const scores = ['lift-every-voice-and-sing', 'amazing-grace', 'silent-night', 'at-calvary', 'good-king-wenceslas'];
  const instruments = [RECORDED, 'pipe-organ', RECORDED, 'default', RECORDED, RECORDED];
  await openScore(scores[0]);
  const rows = [];
  const plays = [];
  let preparingAfterSound = 0;
  rows.push(await sample('stress: start'));
  const w0 = await page.evaluate(() => window.__T.workers);
  for (let i = 1; i <= n; i++) {
    await openScore(scores[i % scores.length]);
    const inst = instruments[i % instruments.length];
    await page.getByLabel('Instrument').selectOption(inst);
    if (inst === RECORDED) await ready().catch(() => undefined);
    const t = Date.now();
    const firstSound = await clickPlay();
    plays.push(Date.now() - t);
    await page.waitForTimeout(1200 + (i % 4) * 500);
    if (inst === RECORDED) preparingAfterSound += await preparingAfter(firstSound + 1);
    await stop();
    if (process.env.VERBOSE) console.log(JSON.stringify({ cycle: i, scoreIndex: i % scores.length, inst, rssMB: rss() }));
    if (i % Number(process.env.SAMPLE_EVERY ?? 5) === 0) rows.push(await sample(`stress: after ${i} cycles`, { instrument: inst, lastPlayMs: plays[plays.length - 1] }));
  }
  const contexts = await page.evaluate(() => window.__T.ctxs.length);
  await page.getByLabel('Instrument').selectOption('default');
  await page.waitForTimeout(800);
  rows.push(await sample('stress: end, Synth'));
  console.log(JSON.stringify({ summary: 'stress', cycles: n, preparingAfterFirstSound: preparingAfterSound, errors, contexts, workersCreated: (await page.evaluate(() => window.__T.workers)) - w0, heapFirstToLastMB: [rows[1]?.pageHeapMB, rows[rows.length - 2]?.pageHeapMB], rssFirstToLastMB: [rows[1]?.rssMB, rows[rows.length - 2]?.rssMB], rssEndMB: rows[rows.length - 1].rssMB, heapEndMB: rows[rows.length - 1].pageHeapMB, startHeapMB: rows[0].pageHeapMB, startRssMB: rows[0].rssMB }));
}

if (scenarios.includes('loop')) {
  const seconds = Number(process.env.LOOP_S ?? 180);
  await openScore('lift-every-voice-and-sing');
  await page.getByLabel('Instrument').selectOption(RECORDED);
  await ready();
  await tempo(144);
  await page.locator('label:has-text("Loop") input[type=checkbox]').first().check();
  await page.getByLabel('Loop from').selectOption({ index: 0 });
  await page.getByLabel('Loop to').selectOption({ index: 8 });
  const before = await sample('loop: before');
  await clickPlay();
  const rows = [];
  for (let t = 30; t <= seconds; t += 30) {
    await page.waitForTimeout(30000);
    rows.push(await sample(`loop: ${t} s`, { status: await status(), sources: await startsCount() }));
  }
  await stop();
  console.log(JSON.stringify({ summary: 'loop', seconds, heapFirstToLastMB: [rows[0]?.pageHeapMB, rows[rows.length - 1]?.pageHeapMB], rssFirstToLastMB: [rows[0]?.rssMB, rows[rows.length - 1]?.rssMB], heapBeforeMB: before.pageHeapMB }));
}

console.log(JSON.stringify({ done: true, errors }));
await browser.close();
await server.close();
