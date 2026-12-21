// Practice-workflow checks of Recorded Choir (Baseline) in the PRODUCTION build (vite preview of dist/), headless Chromium, at desktop
// (1280 px) and phone (360 px) widths. Every number printed here comes from this run.
//   pnpm run build && node workflow.mjs OUT_JSON [quick]
// Checks (numbers refer to the owner's list): 1 whole hymn, 2 each part alone, 3 low alto (probe score imported as MusicXML),
// 4 low bass (A-flat 2), 5 long and repeated notes, 6 tempos 60/72/96/120, 7 loop, 8 Solo and My Part, 9 highlight timing,
// 10 switching, 11 offline, 12 layout and CPU throttling. Also asset size, memory, and time to start.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { launch, repoRoot } from '../pw.mjs';

const out = process.argv[2] || 'workflow.json';
const quick = process.argv[3] === 'quick';
const { preview } = await import(createRequire(path.join(repoRoot, 'package.json')).resolve('vite'));
const PORT = 5240;
const server = await preview({ root: repoRoot, preview: { port: PORT, strictPort: true }, logLevel: 'error' });
const DEBUG_PORT = 9339;
const browser = await launch(['--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--js-flags=--expose-gc', `--remote-debugging-port=${DEBUG_PORT}`]);
/**
 * CPU throttling through the page's CDP session slows the page's main thread. The Recorded Choir builder runs in a dedicated worker,
 * so the same rate is also applied to every worker target through the browser's DevTools endpoint. Returns what was throttled.
 */
async function throttleWorkers(rate) {
  const version = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => { const m = JSON.parse(event.data); if (m.id !== undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params = {}, sessionId) => new Promise((resolve) => { const k = ++id; pending.set(k, resolve); ws.send(JSON.stringify({ id: k, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const targets = (await send('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'worker');
  const done = [];
  for (const t of targets) {
    const attached = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    const sessionId = attached.result?.sessionId;
    const r = await send('Emulation.setCPUThrottlingRate', { rate }, sessionId);
    done.push({ url: t.url.split('/').pop(), ok: !r.error, error: r.error?.message });
  }
  // The session stays open while measuring: a detached session drops its emulation settings.
  return { done, close: () => ws.close() };
}
const URL_BASE = `http://localhost:${PORT}/`;
const RECORDED = 'recorded-choir-baseline';
const report = { desktop: {}, phone: {}, shared: {} };

/** Installed before the app: records every source start, which part it feeds, the context time, and a tap on the output level. */
function tracker() {
  const T = { starts: [], marks: [], ctxs: [], highlights: [], longtasks: [], workers: [] };
  window.__T = T;
  const W = window.Worker;
  window.Worker = class extends W {
    constructor(url, ...rest) {
      super(url, ...rest);
      T.workers.push(String(url));
    }
  };
  const AC = window.AudioContext;
  window.AudioContext = class extends AC {
    constructor(...a) {
      super(...a);
      this.__gains = [];
      T.ctxs.push(this);
      const analyser = this.createAnalyser();
      analyser.fftSize = 2048;
      this.__analyser = analyser;
    }
    createGain() {
      const g = super.createGain();
      this.__gains.push(g);
      return g;
    }
  };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    this.__to = dest;
    const r = connect.call(this, dest, ...rest);
    if (dest instanceof AudioDestinationNode && this.context.__analyser && this !== this.context.__analyser) connect.call(this, this.context.__analyser);
    return r;
  };
  for (const C of [OscillatorNode, AudioBufferSourceNode]) {
    const start = C.prototype.start;
    C.prototype.start = function (when, offset) {
      const ctx = this.context;
      let kind;
      if (this instanceof OscillatorNode) kind = this.type === 'sine' && this.frequency.value < 20 ? 'lfo' : `osc:${this.type}`;
      else kind = this.buffer && this.buffer.sampleRate === ctx.sampleRate ? 'recorded' : `buffer@${this.buffer?.sampleRate}`;
      const unitGain = this.__to;
      const partGain = unitGain && unitGain.__to;
      T.starts.push({ kind, when: when ?? ctx.currentTime, at: ctx.currentTime, wall: performance.now(), partGain, ctx, offset: offset ?? 0, dur: this.buffer ? this.buffer.duration : 0 });
      return start.apply(this, arguments);
    };
  }
  try {
    new PerformanceObserver((list) => { for (const e of list.getEntries()) T.longtasks.push({ start: e.startTime, duration: e.duration }); }).observe({ type: 'longtask', buffered: true });
  } catch { /* not supported */ }
  // Highlight changes on the audio clock.
  new MutationObserver(() => {
    const cells = [...document.querySelectorAll('[aria-current="true"]')].map((e) => (e.textContent || '').trim().slice(0, 8)).join('|');
    const ctx = T.ctxs[0];
    if (cells !== T.lastCells) { T.lastCells = cells; T.highlights.push({ cells, wall: performance.now(), audio: ctx ? ctx.currentTime : null }); }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['aria-current'], childList: true });
}

const rmsNow = () => {
  const T = window.__T;
  const ctx = T.ctxs[0];
  if (!ctx) return null;
  const buf = new Float32Array(ctx.__analyser.fftSize);
  let peak = 0;
  let sum = 0;
  let n = 0;
  return { sample: () => { ctx.__analyser.getFloatTimeDomainData(buf); for (const v of buf) { sum += v * v; n += 1; peak = Math.max(peak, Math.abs(v)); } }, result: () => ({ rms: Math.sqrt(sum / Math.max(1, n)), peak }) };
};

async function open(browserContext, hash, viewportLabel) {
  const page = await browserContext.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (['error'].includes(m.type())) errors.push(m.text()); });
  page.errors = errors;
  await page.goto(`${URL_BASE}${hash}`);
  await page.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 30000 });
  page.viewportLabel = viewportLabel;
  return page;
}
const select = (page) => page.getByLabel('Instrument');
async function chooseRecorded(page) {
  await select(page).selectOption(RECORDED);
  await page.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('is ready')), null, { timeout: 120000 });
}
async function startPlay(page) {
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Play' }).first().click();
  await page.waitForFunction(() => document.querySelector('[aria-current="true"]') !== null, null, { timeout: 120000 });
  return Date.now() - t0;
}
const stop = async (page) => { await page.locator('button[aria-label="Stop"]:not([aria-disabled="true"]):not([disabled]), button:has-text("Stop"):not([aria-disabled="true"]):not([disabled])').first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(300); };
const summary = (page, since = 0) => page.evaluate((since) => {
  const c = {};
  const parts = {};
  const T = window.__T;
  for (const s of T.starts) {
    if (s.wall < since || s.kind === 'lfo') continue;
    c[s.kind] = (c[s.kind] ?? 0) + 1;
    if (s.kind === 'recorded' && s.partGain) {
      const idx = s.ctx.__gains.indexOf(s.partGain) - 1;
      parts[idx] = parts[idx] ?? { sources: 0, gain: s.partGain.gain.value };
      parts[idx].sources += 1;
      parts[idx].gain = s.partGain.gain.value;
    }
  }
  return { kinds: c, parts };
}, since);
const wall = (page) => page.evaluate(() => performance.now());
/** The page's JS heap after a full garbage collection (MB). The worker's heap is separate and not included. */
const heap = (page) => page.evaluate(() => { if (typeof window.gc === 'function') { window.gc(); window.gc(); } return performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6 * 10) / 10 : null; });
/**
 * Highlight timing against sound: for each highlight change after `since`, the nearest start (on the audio clock) of a source of
 * `kind` within 0.25 s; positive = the highlight changes after the sound starts. Recorded units start at the first note of a recorded
 * run only, so later notes of a run have no source start near them and are skipped by the 0.25 s window when no unit starts there.
 */
const syncToSources = (page, kind, since) => page.evaluate(({ kind, since }) => {
  const T = window.__T;
  const starts = T.starts.filter((s) => s.kind === kind && s.wall >= since).map((s) => s.when);
  const lags = [];
  for (const h of T.highlights) {
    if (h.wall < since || h.cells === '' || h.audio === null) continue;
    let best = null;
    for (const w of starts) if (Math.abs(h.audio - w) <= 0.25 && (best === null || Math.abs(h.audio - w) < Math.abs(h.audio - best))) best = w;
    if (best !== null) lags.push((h.audio - best) * 1000);
  }
  lags.sort((a, b) => a - b);
  const q = (p) => (lags.length ? +lags[Math.min(lags.length - 1, Math.floor(p * lags.length))].toFixed(1) : null);
  return { kind, matched: lags.length, medianMs: q(0.5), p05Ms: q(0.05), p95Ms: q(0.95) };
}, { kind, since });
const metrics = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

const VIEWPORTS = (process.env.VIEWPORTS || 'desktop,phone').split(',');
for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 360, height: 740 }]].filter(([l]) => VIEWPORTS.includes(l))) {
  const R = report[label];
  const bctx = await browser.newContext({ viewport, serviceWorkers: 'allow' });
  await bctx.addInitScript(tracker);
  let page = await open(bctx, '#library=lift-every-voice-and-sing', label);
  const cdp = await bctx.newCDPSession(page);
  await cdp.send('Performance.enable');

  if (process.env.ONLY === 'sync') {
    // Highlight against sound for Recorded Choir and, as a control, Synth (same score, tempo and page); page heap after GC.
    R.heapMB = { beforeChoosing: await heap(page) };
    await chooseRecorded(page);
    R.heapMB.afterBankLoaded = await heap(page);
    R.sync = {};
    for (const [inst, kind] of [[RECORDED, 'recorded'], ['default', 'osc:triangle']]) {
      await select(page).selectOption(inst);
      if (inst === RECORDED) await page.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('is ready')), null, { timeout: 60000 });
      await page.locator('input[type=range]').first().fill('72');
      const w = await wall(page);
      await startPlay(page);
      if (inst === RECORDED) {
        R.heapMB.duringHymn = [];
        for (let k = 0; k < 11; k++) { await page.waitForTimeout(5000); R.heapMB.duringHymn.push(await heap(page)); }
      } else await page.waitForTimeout(25000);
      if (inst === RECORDED) R.heapMB.atEndOfHymnBeforeStop = await heap(page);
      R.sync[inst] = await syncToSources(page, kind, w);
      await stop(page);
    }
    R.heapMB.afterStop = await heap(page);
    await page.close();
    await bctx.close();
    continue;
  }
  if (process.env.ONLY === 'throttleFull') {
    // The whole hymn at 72 BPM under CPU throttling: does the planner keep ahead of playback, and what does the main thread do?
    await chooseRecorded(page);
    R.throttleFull = {};
    for (const rate of (process.env.RATES || '1,4,6').split(',').map(Number)) {
      const p2 = await open(bctx, '#library=lift-every-voice-and-sing', label);
      await chooseRecorded(p2);
      const c2 = await bctx.newCDPSession(p2);
      await c2.send('Performance.enable');
      await c2.send('Emulation.setCPUThrottlingRate', { rate });
      const wth = process.env.WORKER_THROTTLE === '0' ? { done: 'not applied', close: () => {} } : await throttleWorkers(rate);
      const workerThrottle = wth.done;
      await p2.locator('input[type=range]').first().fill('72');
      await p2.evaluate(() => { window.__T.longtasks.length = 0; });
      const wt = await wall(p2);
      const mm0 = await metrics(c2);
      const ms = await startPlay(p2);
      const statusSeen = [];
      for (let i = 0; i < 70; i++) {
        await p2.waitForTimeout(1000);
        const t = await p2.evaluate(() => [...document.querySelectorAll('.playback__credit, .playback__error')].map((e) => e.textContent).filter((x) => /Preparing|could not keep up|could not be/.test(x)).map((x) => x.slice(0, 80)));
        if (t.length) statusSeen.push([i, ...t]);
        if (await p2.evaluate(() => !document.querySelector('[aria-current="true"]'))) break;
      }
      const mm1 = await metrics(c2);
      const lt = await p2.evaluate((wt) => window.__T.longtasks.filter((l) => l.start >= wt).map((l) => Math.round(l.duration)), wt);
      const s2 = await summary(p2, wt);
      R.throttleFull[`${rate}x`] = { workerThrottle, workers: await p2.evaluate(() => window.__T.workers), timeToFirstHighlightMs: ms, recordedSources: s2.kinds.recorded ?? 0, expectedSources: 507, longTasks: lt.length, longestMs: lt.length ? Math.max(...lt) : 0, over100ms: lt.filter((x) => x > 100).length, statusSeen: statusSeen.slice(0, 6), mainThreadBusySeconds: +(mm1.TaskDuration - mm0.TaskDuration).toFixed(1), wallSeconds: +(((await wall(p2)) - wt) / 1000).toFixed(1), errors: [...p2.errors] };
      console.log(rate + 'x', JSON.stringify(R.throttleFull[`${rate}x`]));
      await c2.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      wth.close();
      await p2.close();
    }
    await page.close();
    await bctx.close();
    continue;
  }
  // ---- 12: layout, and what the instrument shows -------------------------------------------------------------------------
  const heap0 = await heap(page);
  await chooseRecorded(page);
  const heap1 = await heap(page);
  R.layout = await page.evaluate(() => {
    const sel = document.querySelector('select[id$="-instrument"]');
    const credit = document.querySelector('.playback__credit');
    return {
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
      selectWidth: Math.round(sel.getBoundingClientRect().width), selectedLabel: sel.selectedOptions[0].textContent,
      selectTextFits: sel.scrollWidth <= sel.clientWidth + 1,
      creditVisible: !!credit && credit.getBoundingClientRect().width > 0, creditText: credit ? credit.textContent.slice(0, 120) : null,
      statusLines: [...document.querySelectorAll('.playback__credit, .playback__error')].map((e) => e.textContent.slice(0, 70)),
      rangeNotice: document.querySelector('[data-testid="recorded-range-notice"]')?.textContent ?? null,
      workers: window.__T.workers,
    };
  });
  await page.screenshot({ path: path.join(path.dirname(out), `workflow-${label}-recorded-selected.png`), fullPage: false });
  R.heapMB = { beforeChoosing: heap0, afterBankDecoded: heap1 };

  // ---- 1 + 9: the whole hymn (All Parts), highlight timing, long tasks, CPU --------------------------------------------------
  const tempoHymn = quick ? 120 : (label === 'desktop' ? 72 : 120);
  await page.locator('input[type=range]').first().fill(String(tempoHymn));
  const m0 = await metrics(cdp);
  const w0 = await wall(page);
  const level = await page.evaluate(() => { window.__lvl = null; return true; });
  const startMs = await startPlay(page);
  const startWall = await wall(page);
  await page.evaluate(() => { const r = (window.__r = (() => { const T = window.__T; const ctx = T.ctxs[0]; const buf = new Float32Array(ctx.__analyser.fftSize); let sum = 0, n = 0, peak = 0; const id = setInterval(() => { ctx.__analyser.getFloatTimeDomainData(buf); for (const v of buf) { sum += v * v; n++; peak = Math.max(peak, Math.abs(v)); } window.__lvl = { rms: Math.sqrt(sum / n), peak }; }, 50); window.__lvlStop = () => clearInterval(id); })()); });
  const seconds = (await page.evaluate(() => 0)) || 0;
  // Wait for the end of the hymn (the Play button returns), at most 80 s.
  await page.waitForFunction(() => !document.querySelector('[aria-current="true"]'), null, { timeout: 120000, polling: 500 }).catch(() => {});
  const m1 = await metrics(cdp);
  const hymn = await page.evaluate(() => {
    window.__lvlStop();
    const T = window.__T;
    return { startsRecorded: T.starts.filter((s) => s.kind === 'recorded').length, otherKinds: [...new Set(T.starts.filter((s) => s.kind !== 'recorded' && s.kind !== 'lfo').map((s) => s.kind))], level: window.__lvl, longtasks: T.longtasks.filter((l) => l.start >= 0), highlights: T.highlights.length };
  });
  R.hymn = {
    tempo: tempoHymn, timeToFirstHighlightMs: startMs, wallSeconds: +(((await wall(page)) - w0) / 1000).toFixed(1), ...hymn,
    mainThreadBusySeconds: +(m1.TaskDuration - m0.TaskDuration).toFixed(2), scriptSeconds: +(m1.ScriptDuration - m0.ScriptDuration).toFixed(2),
    heapMBAfter: await heap(page), errors: [...page.errors],
  };
  // highlight sync: highlight changes against the beat grid on the audio clock
  R.highlightSync = await page.evaluate((tempo) => {
    const T = window.__T;
    const first = T.starts.find((s) => s.kind === 'recorded');
    if (!first) return null;
    const spb = 60 / tempo;
    const hs = T.highlights.filter((h) => h.cells !== '' && h.audio !== null);
    const t0 = hs[0].audio;
    // Beat times are on a grid from the first highlight; the lag of every later change against that grid (positive = late).
    const lags = hs.slice(1).map((h) => { const k = Math.round((h.audio - t0) / spb); return (h.audio - t0 - k * spb) * 1000; });
    lags.sort((a, b) => a - b);
    return { changes: hs.length, tempo, firstSourceAudioTime: first.when, firstHighlightAudioTime: t0, medianLagMs: lags.length ? +lags[lags.length >> 1].toFixed(1) : null, p95AbsLagMs: lags.length ? +[...lags.map(Math.abs)].sort((a, b) => a - b)[Math.floor(0.95 * lags.length)].toFixed(1) : null, maxAbsLagMs: lags.length ? +Math.max(...lags.map(Math.abs)).toFixed(1) : null };
  }, tempoHymn);
  R.highlightVsSounds = await syncToSources(page, 'recorded', startWall - 2000);
  await stop(page);
  R.heapMB.afterHymnAndStop = await heap(page);

  // ---- 2 + 8: each part alone, Solo and My Part ---------------------------------------------------------------------------
  R.partsAlone = {};
  await page.locator('input[type=range]').first().fill('120');
  for (const name of ['Soprano', 'Alto', 'Tenor', 'Bass']) {
    await page.getByRole('button', { name: `Solo ${name}`, exact: true }).click();
    const w = await wall(page);
    await startPlay(page);
    await page.waitForTimeout(4000);
    R.partsAlone[name] = await summary(page, w);
    await stop(page);
    await page.getByRole('button', { name: `Solo ${name}`, exact: true }).click();
  }
  R.myPart = {};
  for (const name of ['Alto', 'Bass']) {
    await page.getByRole('button', { name, exact: true }).click();
    const w = await wall(page);
    await startPlay(page);
    await page.waitForTimeout(3000);
    R.myPart[name] = await summary(page, w);
    await stop(page);
    await page.getByRole('button', { name, exact: true }).click();
  }

  // ---- 6: tempos ------------------------------------------------------------------------------------------------------------
  R.tempos = {};
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).first().waitFor();
  for (const bpm of [60, 72, 96, 120]) {
    await page.locator('input[type=range]').first().fill(String(bpm));
    const w = await wall(page);
    const ms = await startPlay(page);
    await page.waitForTimeout(6000);
    const s = await summary(page, w);
    const status = await page.evaluate(() => [...document.querySelectorAll('.playback__credit')].map((e) => e.textContent.slice(0, 40)).filter((t) => /Preparing/.test(t)));
    R.tempos[bpm] = { timeToFirstHighlightMs: ms, sourcesIn6s: s.kinds.recorded ?? 0, other: Object.keys(s.kinds).filter((k) => k !== 'recorded'), preparingShownAfterStart: status.length > 0 };
    await stop(page);
  }

  // ---- 7: loop --------------------------------------------------------------------------------------------------------------
  await page.locator('input[type=range]').first().fill('120');
  await page.locator('label:has-text("Loop") input[type=checkbox]').first().check();
  await page.getByLabel('Loop from').selectOption({ index: 2 });
  await page.getByLabel('Loop to').selectOption({ index: 3 });
  const lw = await wall(page);
  await startPlay(page);
  await page.waitForTimeout(quick ? 9000 : 14000);
  R.loop = await page.evaluate((lw) => {
    const T = window.__T;
    const rec = T.starts.filter((s) => s.kind === 'recorded' && s.wall >= lw);
    const when = rec.map((s) => s.when).sort((a, b) => a - b);
    // Pass length: gap in time between the first source and the next source that starts at the beginning of the region again (largest repeat distance).
    const firstWhen = when[0];
    const gaps = when.filter((w) => w > firstWhen + 1).slice(0, 1);
    return { sources: rec.length, passesVisible: when.length, firstStart: firstWhen, secondPassFirst: gaps[0] ?? null };
  }, lw);
  R.loop.errors = [...page.errors];
  await stop(page);

  // ---- 10: switching while playing ------------------------------------------------------------------------------------------
  R.switching = [];
  await page.locator('label:has-text("Loop") input[type=checkbox]').first().uncheck();
  const IDS = ['default', 'pipe-organ', 'choir-voice', 'choir-voice-2', 'choir-samples', RECORDED];
  const kindOf = { default: 'osc:triangle', 'pipe-organ': 'osc:sine', 'choir-voice': 'osc:sawtooth', 'choir-voice-2': 'osc:sawtooth', 'choir-samples': 'buffer@22050', [RECORDED]: 'recorded' };
  const pairs = [['default', RECORDED], [RECORDED, 'default'], ['pipe-organ', RECORDED], [RECORDED, 'pipe-organ'], ['choir-samples', RECORDED], [RECORDED, 'choir-samples'], ['choir-voice', RECORDED], [RECORDED, 'choir-voice-2']];
  for (const [from, to] of pairs) {
    await select(page).selectOption(from);
    if (from === RECORDED) await page.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('is ready')), null, { timeout: 60000 });
    await page.waitForTimeout(400);
    await startPlay(page);
    await page.waitForTimeout(2500);
    await select(page).selectOption(to);
    const sw = await wall(page);
    await page.waitForTimeout(to === RECORDED || to === 'choir-samples' ? 7000 : 3500);
    const after = await summary(page, sw + 1200);
    const wanted = kindOf[to];
    const oldKind = kindOf[from];
    R.switching.push({ from, to, startedAfterSettle: after.kinds, onlyNewInstrument: Object.keys(after.kinds).every((k) => k === wanted || (wanted === 'osc:sawtooth' && k === 'osc:sine')) && (after.kinds[oldKind] ?? 0) === 0 || oldKind === wanted });
    await stop(page);
  }
  // Loudness after repeated cycles: the same bars, before and after eight switches through every instrument.
  await select(page).selectOption(RECORDED);
  await page.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('is ready')), null, { timeout: 60000 });
  await page.locator('input[type=range]').first().fill('120');
  await page.locator('label:has-text("Loop") input[type=checkbox]').first().check();
  await page.getByLabel('Loop from').selectOption({ index: 0 });
  await page.getByLabel('Loop to').selectOption({ index: 3 });
  const measureLevel = async () => {
    await startPlay(page);
    await page.waitForTimeout(1500);
    const v = await page.evaluate(() => new Promise((resolve) => { const T = window.__T; const ctx = T.ctxs[0]; const buf = new Float32Array(ctx.__analyser.fftSize); let sum = 0, n = 0, peak = 0; const id = setInterval(() => { ctx.__analyser.getFloatTimeDomainData(buf); for (const x of buf) { sum += x * x; n++; peak = Math.max(peak, Math.abs(x)); } }, 40); setTimeout(() => { clearInterval(id); resolve({ rmsDb: 20 * Math.log10(Math.sqrt(sum / n) + 1e-12), peak }); }, 6000); }));
    await stop(page);
    return v;
  };
  const before = await measureLevel();
  for (let i = 0; i < 8; i++) {
    await startPlay(page);
    await page.waitForTimeout(700);
    await select(page).selectOption(IDS[i % 5]);
    await page.waitForTimeout(500);
    await select(page).selectOption(RECORDED);
    await page.waitForTimeout(700);
    await stop(page);
  }
  const afterCycles = await measureLevel();
  R.loudnessAfterCycles = { beforeDb: +before.rmsDb.toFixed(2), afterDb: +afterCycles.rmsDb.toFixed(2), differenceDb: +(afterCycles.rmsDb - before.rmsDb).toFixed(2), peakBefore: +before.peak.toFixed(3), peakAfter: +afterCycles.peak.toFixed(3) };
  R.errorsSoFar = [...page.errors];
  await page.close();

  // ---- 3, 4, 5: low alto (probe score), low bass, long and repeated notes -------------------------------------------------------
  page = await open(bctx, '#sample=alleluia', label);
  await chooseRecorded(page);
  const probe = readFileSync(path.join(repoRoot, 'docs/audio/data/recorded-baseline/low-alto-probe.musicxml'));
  R.alleluia = {};
  {
    // 5: long and repeated notes, original Alleluia sample at its own tempo (60)
    await page.locator('input[type=range]').first().fill('60');
    const w = await wall(page);
    await startPlay(page);
    await page.waitForTimeout(quick ? 8000 : 20000);
    R.alleluia = { longAndRepeatedNotes: await summary(page, w) };
    await stop(page);
  }
  // 3: the low-alto probe score, imported as MusicXML
  await page.locator('input[type=file]').first().setInputFiles({ name: 'low-alto-probe.musicxml', mimeType: 'application/xml', buffer: probe });
  await page.waitForFunction(() => document.body.textContent.includes('Low-alto probe') || document.title.includes('Low-alto'), null, { timeout: 30000 }).catch(() => {});
  await page.getByRole('button', { name: 'Play' }).first().waitFor();
  await select(page).selectOption(RECORDED).catch(() => {});
  await page.locator('input[type=range]').first().fill('60');
  await page.getByRole('button', { name: 'Solo Alto', exact: true }).click();
  const w3 = await wall(page);
  await startPlay(page);
  await page.waitForTimeout(quick ? 8000 : 16000);
  R.lowAlto = { title: await page.evaluate(() => document.body.textContent.includes('Low-alto probe')), soloAlto: await summary(page, w3), rangeNotice: await page.evaluate(() => document.querySelector('[data-testid="recorded-range-notice"]')?.textContent ?? null), errors: [...page.errors] };
  await stop(page);
  await page.close();

  // ---- 4: low bass: the A-flat 2 of Lift Every Voice and Sing ---------------------------------------------------------------------
  page = await open(bctx, '#library=lift-every-voice-and-sing', label);
  await chooseRecorded(page);
  // Find the measure of the lowest bass note in the score itself (fixed here: found by playing the bass alone through its low passage).
  await page.getByRole('button', { name: 'Solo Bass', exact: true }).click();
  await page.locator('input[type=range]').first().fill('120');
  const wb = await wall(page);
  await startPlay(page);
  await page.waitForTimeout(quick ? 10000 : 32000);
  R.lowBass = { soloBass: await summary(page, wb), note: 'Bass alone through the hymn; its lowest note is A-flat 2 (44). The shift amounts of that note are in the fidelity table (report 13.5).' };
  await stop(page);
  await page.close();

  // ---- 11: offline ------------------------------------------------------------------------------------------------------------------
  page = await open(bctx, '#library=lift-every-voice-and-sing', label);
  await page.waitForTimeout(1500);
  const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { registered: !!r, active: !!(r && r.active) }; });
  await chooseRecorded(page);
  const cached = await page.evaluate(async () => { const keys = await caches.keys(); const c = await caches.open('solfa-recorded-choir-baseline-v1'); const reqs = await c.keys(); const res = reqs.length ? await c.match(reqs[0]) : null; return { cacheNames: keys, entries: reqs.map((r) => r.url), bytes: res ? (await res.clone().arrayBuffer()).byteLength : 0 }; });
  await bctx.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 30000 });
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  const selected = await select(page).inputValue();
  if (selected !== RECORDED) await select(page).selectOption(RECORDED);
  await page.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('is ready')), null, { timeout: 60000 });
  const wo = await wall(page);
  await page.locator('input[type=range]').first().fill('120');
  await startPlay(page);
  await page.waitForTimeout(5000);
  R.offline = { serviceWorker: sw, cache: cached, instrumentRestoredAfterReload: selected === RECORDED, playedOffline: (await summary(page, wo)).kinds.recorded ?? 0, binRequestsWhileOffline: requests.filter((u) => u.endsWith('.bin')), errors: [...page.errors] };
  await stop(page);
  await bctx.setOffline(false);
  // The failure path in the real app: a context with the cache removed and the network cut shows the error and plays nothing.
  await page.evaluate(async () => { await caches.delete('solfa-recorded-choir-baseline-v1'); });
  await bctx.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  const failText = await page.evaluate(() => [...document.querySelectorAll('.playback__error')].map((e) => e.textContent.slice(0, 200)));
  const wf = await wall(page);
  await page.getByRole('button', { name: 'Play' }).first().click();
  await page.waitForTimeout(2500);
  R.failurePath = { shown: failText, alertAfterPlay: await page.evaluate(() => [...document.querySelectorAll('[role=alert]')].map((e) => e.textContent.slice(0, 200))), sourcesStarted: (await summary(page, wf)).kinds };
  await bctx.setOffline(false);
  await page.close();

  // ---- assets blocked (online, the recordings' URL refused): a clear error, nothing plays, the selection stays ----------------------
  {
    const bx = await browser.newContext({ viewport, serviceWorkers: 'block' });
    await bx.addInitScript(tracker);
    await bx.route('**/recorded-choir-baseline.bin', (route) => route.abort('blockedbyclient'));
    const pb = await open(bx, '#library=lift-every-voice-and-sing', label);
    await select(pb).selectOption(RECORDED);
    await pb.waitForFunction(() => document.querySelector('.playback__error') !== null, null, { timeout: 30000 }).catch(() => {});
    const shown = await pb.evaluate(() => [...document.querySelectorAll('.playback__error')].map((e) => e.textContent.slice(0, 240)));
    const wb2 = await wall(pb);
    await pb.getByRole('button', { name: 'Play' }).first().click();
    await pb.waitForTimeout(3000);
    R.assetsBlocked = { shown, alertAfterPlay: await pb.evaluate(() => [...document.querySelectorAll('[role=alert]')].map((e) => e.textContent.slice(0, 240))), sourcesStarted: (await summary(pb, wb2)).kinds, selectionAfter: await select(pb).inputValue(), errors: [...pb.errors] };
    await bx.close();
  }

  // ---- 12: CPU throttling (4x, 6x): main-thread long tasks around Play --------------------------------------------------------------
  R.throttle = {};
  for (const rate of quick ? [4] : [4, 6]) {
    page = await open(bctx, '#library=lift-every-voice-and-sing', label);
    await chooseRecorded(page);
    const c2 = await bctx.newCDPSession(page);
    await c2.send('Emulation.setCPUThrottlingRate', { rate });
    const wth = await throttleWorkers(rate);
    const workerThrottle = wth.done;
    await page.locator('input[type=range]').first().fill('72');
    await page.evaluate(() => { window.__T.longtasks.length = 0; });
    const wt = await wall(page);
    const ms = await startPlay(page);
    await page.waitForTimeout(12000);
    const lt = await page.evaluate((wt) => window.__T.longtasks.filter((l) => l.start >= wt).map((l) => Math.round(l.duration)), wt);
    const s = await summary(page, wt);
    const status = await page.evaluate(() => [...document.querySelectorAll('.playback__credit, .playback__error')].map((e) => e.textContent.slice(0, 60)));
    R.throttle[`${rate}x`] = { workerThrottle, timeToFirstHighlightMs: ms, longTasks: lt.length, longestMs: lt.length ? Math.max(...lt) : 0, longTasksMs: lt.slice(0, 30), recordedSourcesIn12s: s.kinds.recorded ?? 0, statusAfter: status, errors: [...page.errors] };
    await stop(page);
    await c2.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    wth.close();
    await page.close();
  }
  await bctx.close();
}
report.shared.assetBytes = readFileSync(path.join(repoRoot, 'dist/audio/recorded-choir/recorded-choir-baseline.bin')).length;
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await browser.close();
await server.close();
