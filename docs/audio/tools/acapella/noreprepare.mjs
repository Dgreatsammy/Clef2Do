// "Preparing the choir" must never interrupt a hymn: production build, headless Chromium, status text recorded with timestamps.
//   node noreprepare.mjs ROOT SCENARIOS [slowFactor] [viewport: desktop|phone]
// SCENARIOS: comma list of first,pauses,replay,hymn,parts,tempo,loop,switch,probe,offline,long,stopwait,switchwait,loopseq,veryslow (or "all": the first eleven;
// the last four are for a slowed worker: stopwait, switchwait and veryslow need factor >= 14, which makes the first-sound wait long enough to act in).
// The worker is slowed for real: the built worker script is rewritten on the way in (Playwright route) so that after every slice of
// work it spins for (factor - 1) times as long as the slice took (a slice is at most 20 ms; idle time is not counted). factor 1 = unmodified. Prints one JSON line per scenario.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { launch, startPreview } from './lib.mjs';
/** Resident memory (MB) of the renderer process(es) of this browser: the page and its worker (a dedicated worker is a thread of it). */
const rss = () => Math.round(execSync("ps -eo rss,args | grep chrome-headless-shell | grep -- '--type=renderer' | grep -v grep | awk '{s+=$1} END {print s}'").toString().trim() / 1024);

const [root, list = 'all', factorArg = '1', viewportName = 'desktop'] = process.argv.slice(2);
const FACTOR = Number(factorArg);
const scenarios = list === 'all' ? ['first', 'pauses', 'replay', 'hymn', 'parts', 'tempo', 'loop', 'switch', 'probe', 'offline', 'long'] : list.split(',');
const viewport = viewportName === 'phone' ? { width: 360, height: 740 } : { width: 1280, height: 800 };
const RECORDED = 'recorded-choir-baseline';
const server = await startPreview(root, 5700 + Math.floor(Math.random() * 90));
const base = `http://localhost:${server.config.preview.port}/`;
const browser = await launch(['--enable-precise-memory-info', '--js-flags=--expose-gc' + (process.env.OLD_SPACE ? ` --max-old-space-size=${process.env.OLD_SPACE}` : '')]);
const ctx = await browser.newContext({ viewport, serviceWorkers: 'allow' });

if (FACTOR > 1) {
  await ctx.route('**/assets/worker-*.js', async (route) => {
    const res = await route.fetch();
    let body = await res.text();
    const spin = `e=>{const n=performance.now();const w=Math.min(n-(globalThis.__resumed??n),40)*${FACTOR - 1};const t=n+w;while(performance.now()<t);globalThis.setTimeout(()=>{globalThis.__resumed=performance.now();e()},0)}`;
    const patched = body.replace('yieldNow??(()=>new Promise(e=>globalThis.setTimeout(e,0)))', `yieldNow??(()=>new Promise(${spin}))`);
    if (patched === body) throw new Error('worker yield not found; cannot slow the worker');
    await route.fulfill({ response: res, body: patched });
  });
}

/** Before the app: records audio source starts and stops, the AudioContext(s), and every change of the status line, with timestamps. */
function instrument() {
  const T = { starts: [], stops: 0, ctxs: [], workers: 0, status: [], longtasks: 0 };
  window.__T = T;
  const W = window.Worker;
  window.Worker = class extends W { constructor(...a) { super(...a); T.workers += 1; } };
  const AC = window.AudioContext;
  window.AudioContext = class extends AC { constructor(...a) { super(...a); T.ctxs.push(this); } };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when, offset) {
    T.starts.push({ when: when ?? 0, offset: offset ?? 0, dur: this.buffer ? this.buffer.duration : 0, at: this.context.currentTime, wall: performance.now() });
    return start.apply(this, arguments);
  };
  const oscStart = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when) {
    T.starts.push({ osc: true, when: when ?? 0, offset: 0, dur: 0, at: this.context.currentTime, wall: performance.now() });
    return oscStart.apply(this, arguments);
  };
  const stop = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.stop = function () { T.stops += 1; return stop.apply(this, arguments); };
  const read = () => {
    const el = document.querySelector('.playback__live');
    const text = el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
    const last = T.status[T.status.length - 1];
    if (!last || last.text !== text) T.status.push({ t: performance.now(), text });
  };
  new MutationObserver(read).observe(document, { subtree: true, childList: true, characterData: true });
  document.addEventListener('DOMContentLoaded', read);
}
await ctx.addInitScript(instrument);

const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_BLOCKED|favicon/.test(m.text())) errors.push(m.text().slice(0, 120)); });
const cdp = await ctx.newCDPSession(page);
await cdp.send('Performance.enable');

const playBtn = () => page.getByRole('button', { name: 'Play' }).and(page.locator(':not([aria-disabled="true"])')).first();
const pauseBtn = () => page.getByRole('button', { name: 'Pause' }).first();
const wall = () => page.evaluate(() => performance.now());
const T = (fn, arg) => page.evaluate(fn, arg);
const open = async (hash) => { await page.goto('about:blank'); await page.goto(base + hash); await playBtn().waitFor({ timeout: 30000 }); };
const ready = () => page.waitForFunction(() => document.querySelector('.playback__live')?.textContent.includes('ACAPELLA is ready'), null, { timeout: 180000 });
async function choose() {
  await page.getByLabel('Instrument').selectOption(RECORDED);
  await ready();
}
const tempo = (bpm) => page.locator('input[type=range]').first().fill(String(bpm));
const stop = async () => { await page.locator('button[aria-label="Stop"]').first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); };
const heapMB = async () => T(() => { gc(); gc(); return performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e5) / 10 : null; });
/** Clicks Play; returns { ttfs } (ms to the first source that starts after the click). */
async function clickPlay(button = playBtn()) {
  const n = await T(() => window.__T.starts.length);
  const w = await wall();
  await button.click();
  await page.waitForFunction((n) => window.__T.starts.length > n, n, { timeout: Number(process.env.PLAY_TIMEOUT || 240000), polling: 20 }).catch(async (e) => {
    console.log(JSON.stringify({ stuck: true, status: ((await page.locator('.playback__live').first().textContent({ timeout: 1000 }).catch(() => '')) ?? '').slice(0, 120), alerts: await page.locator('[role=alert], .playback__error').allTextContents(), buttons: await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent.trim().slice(0, 12)).filter((t) => /Play|Pause|Stop/.test(t)).join('|')) }));
    throw e;
  });
  const first = await T((n) => window.__T.starts[n].wall, n);
  return { ttfs: Math.round(first - w), firstIndex: n, clickWall: w };
}
/** What happened to the status line after `since` (wall ms): every distinct text, and how many were "Preparing". */
const statusSince = (since) => T((s) => { const all = window.__T.status; const e = all.filter((x) => x.t >= s); const appear = e.filter((x) => /Preparing/.test(x.text) && !/Preparing/.test(all[all.indexOf(x) - 1]?.text ?? '')); return { preparing: appear.length, errors: e.filter((x) => /could not|stopped|failed/i.test(x.text)).length, texts: [...new Set(e.map((x) => x.text.replace(/\d+%/, 'n%')))] }; }, since);
/** Gaps: sources that started later than their scheduled time (a late start is audible), counted from index `from`. Early stops count too. */
const audioSince = (from) => T((from) => {
  const all = window.__T.starts.slice(from);
  const s = all.filter((x) => !x.osc);
  const late = s.filter((x) => x.when > 0 && x.when < x.at - 0.01).length;
  return { sources: s.length, oscillators: all.length - s.length, lateStarts: late, stops: window.__T.stops };
}, from);
const sound = async (since, from, extra = {}) => ({ ...(await statusSince(since)), ...(await audioSince(from)), ...extra });
const text = () => page.locator('.playback__live').first().textContent();
const out = {};
const emit = (name, value) => { out[name] = value; console.log(JSON.stringify({ scenario: name, factor: FACTOR, viewport: viewportName, ...value })); };

/** Plays until the hymn ends (the Play button is back) or `maxMs`. Records Preparing after the first sound. */
let peakRss = 0;
async function playThrough(maxMs = 120000) {
  const p = await clickPlay();
  const t0 = Date.now();
  await page.waitForTimeout(1500);
  let idle = 0;
  peakRss = 0;
  while (Date.now() - t0 < maxMs && idle < 3) {
    peakRss = Math.max(peakRss, rss());
    // The hymn is over when the audio clock has passed the end of the last scheduled source (and a little more).
    const over = await T(() => { const c = window.__T.ctxs[0]; const s = window.__T.starts.filter((x) => !x.osc); const last = s[s.length - 1]; return !!last && c.currentTime > last.when - last.offset + last.dur + 1; });
    idle = over ? idle + 1 : 0;
    await page.waitForTimeout(500);
  }
  // Give the engine time to report the end.
  return { p, ms: Date.now() - t0 };
}

await open('#library=lift-every-voice-and-sing');
const rssPlain = rss();
const t0 = await wall();
if (scenarios.includes('first')) {
  const h0 = await heapMB();
  const w = await wall();
  await choose();
  const loaded = Math.round((await wall()) - w);
  const p = await clickPlay();
  await page.waitForTimeout(8000);
  const st = await statusSince(p.clickWall);
  // Preparing before the first sound is allowed; after it, never.
  const firstSoundWall = await T((n) => window.__T.starts[n].wall, p.firstIndex);
  const after = await statusSince(firstSoundWall + 1);
  emit('first', { loadedMs: loaded, ttfsMs: p.ttfs, preparingBeforeSoundOrAfter: st.preparing, preparingAfterFirstSound: after.preparing, heapBeforeMB: h0, heapAfterMB: await heapMB(), workers: await T(() => window.__T.workers), contexts: await T(() => window.__T.ctxs.length) });
  await stop();
} else {
  await choose();
}
await tempo(72);

if (scenarios.includes('pauses')) {
  const w = await wall();
  const from = await T(() => window.__T.starts.length);
  const first = await clickPlay();
  const resumes = [];
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(1800);
    await pauseBtn().click();
    await page.waitForTimeout(400);
    const r = await clickPlay();
    resumes.push(r.ttfs);
  }
  await page.waitForTimeout(2000);
  const firstSound = await T((n) => window.__T.starts[n].wall, first.firstIndex);
  emit('pauses', { firstTtfs: first.ttfs, resumeTtfsMs: resumes, ...(await sound(firstSound + 1, from)), workers: await T(() => window.__T.workers), contexts: await T(() => window.__T.ctxs.length), ctxState: await T(() => window.__T.ctxs[0].state) });
  await stop();
}

if (scenarios.includes('replay')) {
  const from = await T(() => window.__T.starts.length);
  const ttfs = [];
  let preparing = 0;
  for (let i = 0; i < 3; i++) {
    const r = await clickPlay();
    ttfs.push(r.ttfs);
    await page.waitForTimeout(3000);
    preparing += (await statusSince(r.clickWall)).preparing;
    await stop();
  }
  emit('replay', { replayTtfsMs: ttfs, preparingShownAnywhere: preparing, ...(await audioSince(from)) });
}

if (scenarios.includes('hymn')) {
  // Lift at 72 BPM, start to end. The sources of the whole hymn: 507.
  const heapBefore = await heapMB();
  const rssBefore = rss();
  const from = await T(() => window.__T.starts.length);
  const { p, ms } = await playThrough();
  const firstSound = await T((n) => window.__T.starts[n].wall, p.firstIndex);
  const s = await sound(firstSound + 1, from, { ttfsMs: p.ttfs, playedMs: ms });
  const m = await cdp.send('Performance.getMetrics');
  const gaps = await T((from) => {
    // Per source: the audio-clock start must not be earlier than the clock when it was scheduled, and the first source starts the hymn.
    const st = window.__T.starts.slice(from).filter((x) => x.when > 0);
    st.sort((a, b) => a.when - b.when);
    let maxLead = 0; let minLead = Infinity;
    for (const x of st) { maxLead = Math.max(maxLead, x.when - x.at); minLead = Math.min(minLead, x.when - x.at); }
    return { first: +st[0].when.toFixed(3), last: +st[st.length - 1].when.toFixed(3), span: +(st[st.length - 1].when - st[0].when).toFixed(2), minScheduledAheadS: +minLead.toFixed(3), maxScheduledAheadS: +maxLead.toFixed(3) };
  }, from);
  emit('hymn', { rssBeforePlayMB: rssBefore, rssPeakDuringPlayMB: peakRss, rssAfterMB: rss(), rssPageOnlyMB: rssPlain, ...s, ...gaps, jsHeapAfterMB: await heapMB(), jsHeapBeforeMB: heapBefore, metrics: Object.fromEntries(m.metrics.filter((x) => ['JSHeapUsedSize', 'JSHeapTotalSize', 'Nodes'].includes(x.name)).map((x) => [x.name, Math.round(x.value / 1e5) / 10])) });
}

if (scenarios.includes('parts')) {
  const res = {};
  await tempo(120);
  const runs = [['all', null, null]];
  for (const n of ['Soprano', 'Alto', 'Tenor', 'Bass']) runs.push([`solo-${n}`, `Solo ${n}`, null]);
  for (const n of ['Alto', 'Bass']) runs.push([`mypart-${n}`, null, n]);
  for (const [name, solo, mine] of runs) {
    if (solo) await page.getByRole('button', { name: solo, exact: true }).click();
    if (mine) await page.getByRole('button', { name: mine, exact: true }).click();
    const from = await T(() => window.__T.starts.length);
    const p = await clickPlay();
    await page.waitForTimeout(7000);
    const firstSound = await T((n) => window.__T.starts[n].wall, p.firstIndex);
    res[name] = await sound(firstSound + 1, from, { ttfsMs: p.ttfs });
    await stop();
    if (solo) await page.getByRole('button', { name: solo, exact: true }).click();
    if (mine) await page.getByRole('button', { name: mine, exact: true }).click();
  }
  emit('parts', res);
  await tempo(72);
}

if (scenarios.includes('tempo')) {
  const res = {};
  for (const bpm of [60, 72, 96, 120]) {
    await tempo(bpm);
    const from = await T(() => window.__T.starts.length);
    const p = await clickPlay();
    await page.waitForTimeout(6000);
    const firstSound = await T((n) => window.__T.starts[n].wall, p.firstIndex);
    res[bpm] = await sound(firstSound + 1, from, { ttfsMs: p.ttfs });
    await stop();
  }
  // A tempo change while playing: the sound stops and plans again (Preparing may show while it is silent), then plays on without it.
  await tempo(72);
  const p = await clickPlay();
  await page.waitForTimeout(3000);
  const changeAt = await wall();
  await tempo(96);
  await page.waitForFunction((n) => window.__T.starts.length > n + 3, await T(() => window.__T.starts.length), { timeout: 120000 });
  await page.waitForTimeout(500);
  const resumedAt = await T(() => window.__T.starts[window.__T.starts.length - 1].wall);
  res.changeWhilePlaying = { preparingAfterChange: (await statusSince(changeAt)).preparing, silentMs: Math.round(resumedAt - changeAt) };
  await page.waitForTimeout(4000);
  res.changeWhilePlaying.preparingAfterResumed = (await statusSince(resumedAt + 100)).preparing;
  await stop();
  emit('tempo', res);
  await tempo(72);
}

if (scenarios.includes('loop')) {
  await tempo(120);
  await page.locator('label:has-text("Loop") input[type=checkbox]').first().check();
  await page.getByLabel('Loop from').selectOption({ index: 2 });
  await page.getByLabel('Loop to').selectOption({ index: 3 });
  const from = await T(() => window.__T.starts.length);
  const p = await clickPlay();
  await page.waitForTimeout(25000);
  const firstSound = await T((n) => window.__T.starts[n].wall, p.firstIndex);
  emit('loop', await sound(firstSound + 1, from, { ttfsMs: p.ttfs }));
  await stop();
  await page.locator('label:has-text("Loop") input[type=checkbox]').first().uncheck();
  await tempo(72);
}

if (scenarios.includes('switch')) {
  const res = [];
  const select = page.getByLabel('Instrument');
  for (let i = 0; i < 2; i++) {
    for (const inst of ['pipe-organ', 'default']) {
      await select.selectOption(inst);
      const p = await clickPlay();
      await page.waitForTimeout(1500);
      await stop();
      res.push(inst);
    }
    // Back to ACAPELLA while a hymn is playing in another instrument: it continues in ACAPELLA after its preparation.
    await select.selectOption('pipe-organ');
    await clickPlay();
    await page.waitForTimeout(1500);
    const w = await wall();
    const from = await T(() => window.__T.starts.length);
    await select.selectOption(RECORDED);
    await page.waitForFunction((n) => window.__T.starts.length > n + 10, from, { timeout: 120000 });
    const resumedAt = await T((n) => window.__T.starts[n].wall, from);
    await page.waitForTimeout(8000);
    res.push({ backToAcapella: await sound(resumedAt + 100, from), preparingWhileSwitching: (await statusSince(w)).preparing, texts: (await statusSince(w)).texts });
    await stop();
  }
  emit('switch', { res, contexts: await T(() => window.__T.ctxs.length), workers: await T(() => window.__T.workers) });
}

if (scenarios.includes('probe') || scenarios.includes('long')) {
  const importProbe = async () => {
    await page.locator('input[type=file]').first().setInputFiles({ name: 'probe.musicxml', mimeType: 'application/xml', buffer: readFileSync(new URL('../../data/recorded-baseline/low-alto-probe.musicxml', import.meta.url)) });
    await page.waitForFunction(() => document.body.textContent.includes('Low-alto'), null, { timeout: 30000 });
  };
  if (scenarios.includes('probe')) {
    await importProbe();
    await choose().catch(() => undefined);
    await tempo(60);
    const from = await T(() => window.__T.starts.length);
    const { p, ms } = await playThrough(90000);
    const firstSound = await T((n) => window.__T.starts[n].wall, p.firstIndex);
    emit('probe', await sound(firstSound + 1, from, { ttfsMs: p.ttfs, playedMs: ms }));
    await stop();
    // Bass alone (A-flat 2 in Lift).
    await open('#library=lift-every-voice-and-sing');
    await choose();
    await tempo(72);
    await page.getByRole('button', { name: 'Solo Bass', exact: true }).click();
    const from2 = await T(() => window.__T.starts.length);
    const b = await playThrough(90000);
    const fs2 = await T((n) => window.__T.starts[n].wall, b.p.firstIndex);
    emit('bass', await sound(fs2 + 1, from2, { ttfsMs: b.p.ttfs, playedMs: b.ms }));
    await stop();
  }
  if (scenarios.includes('long')) {
    for (const id of ['where-you-lead-8f016518', 'at-calvary-0a1954a2']) {
      await open(`#library=${id.replace(/-[0-9a-f]{8}$/, '')}`);
      await choose();
      await tempo(72);
      const h0 = await heapMB();
      const from = await T(() => window.__T.starts.length);
      const p = await clickPlay();
      const fsw = await T((n) => window.__T.starts[n].wall, p.firstIndex);
      await page.waitForTimeout(Number(process.env.LONG_MS || 100000));
      const stats = await sound(fsw + 1, from, { ttfsMs: p.ttfs, heapBeforeMB: h0, heapDuringMB: await heapMB(), rssMB: rss() });
      // Pause and resume in the middle of the long hymn: no new Preparing.
      await pauseBtn().click();
      await page.waitForTimeout(500);
      const w = await wall();
      const r = await clickPlay();
      await page.waitForTimeout(2500);
      emit(`long-${id}`, { ...stats, resumeTtfsMs: r.ttfs, preparingOnResume: (await statusSince(w)).preparing });
      await stop();
    }
  }
}

const primaryLabel = () => page.locator('.transport .pb-button--primary').first().textContent();
const liveText = async () => ((await page.locator('.playback__live').first().textContent({ timeout: 2000 }).catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
const alerts = () => page.locator('[role=alert], .playback__error').allTextContents();

if (scenarios.includes('stopwait') || scenarios.includes('switchwait')) {
  // A Play whose first-sound wait is still going, then Stop (or another instrument): the banner must clear and the page must be stopped.
  for (const kind of ['stopwait', 'switchwait'].filter((k) => scenarios.includes(k))) {
    await open('#library=lift-every-voice-and-sing');
    await choose();
    await tempo(72);
    const from = await T(() => window.__T.starts.length);
    await playBtn().click();
    await page.waitForTimeout(4000);
    const during = await liveText();
    const w = await wall();
    if (kind === 'stopwait') await page.locator('button[aria-label="Stop"]').first().click({ timeout: 5000 });
    else await page.getByLabel('Instrument').selectOption('default');
    await page.waitForTimeout(1500);
    const after = await liveText();
    const label = await primaryLabel();
    const stopDisabled = await page.locator('button[aria-label="Stop"]').first().isDisabled().catch(() => null);
    await page.waitForTimeout(32000);
    const later = await liveText();
    const result = { duringWait: during, afterStop: after, primaryButtonAfter: label, stopDisabledAfter: stopDisabled, textAfter32s: later, alertsAfter32s: await alerts(), soundsAfter: (await audioSince(from)).sources, preparingAfterStop: (await statusSince(w)).preparing };
    if (kind === 'stopwait') {
      // The plan and its build were kept: the next Play reuses them.
      await page.getByRole('button', { name: 'Play' }).first().click();
      const n = await T(() => window.__T.starts.length);
      const w2 = await wall();
      await page.waitForFunction((n) => window.__T.starts.length > n, n, { timeout: 120000, polling: 20 });
      result.nextPlayTtfsMs = Math.round((await T((n) => window.__T.starts[n].wall, n)) - w2);
      result.workers = await T(() => window.__T.workers);
    }
    emit(kind, result);
    await stop();
  }
}

if (scenarios.includes('loopseq')) {
  // Tempo change at beat X > 0, then Loop over the default range, played through the wrap.
  await open('#library=lift-every-voice-and-sing');
  await choose();
  await tempo(72);
  const from = await T(() => window.__T.starts.length);
  const p = await clickPlay();
  await page.waitForTimeout(4000);
  await tempo(144);
  await page.waitForTimeout(3000);
  await page.locator('label:has-text("Loop") input[type=checkbox]').first().check();
  const w = await wall();
  const n0 = await T(() => window.__T.starts.length);
  await page.waitForTimeout(Number(process.env.LOOP_MS || 50000));
  const s = await statusSince(w);
  const firstSound = await T((n) => window.__T.starts[n].wall, p.firstIndex);
  emit('loopseq', { ...s, sourcesAfterLoopOn: (await T(() => window.__T.starts.length)) - n0, ...(await audioSince(from)), ttfsMs: p.ttfs, firstSoundWall: Math.round(firstSound), workers: await T(() => window.__T.workers) });
  await stop();
  await page.locator('label:has-text("Loop") input[type=checkbox]').first().uncheck();
  await tempo(72);
}

if (scenarios.includes('veryslow')) {
  await open('#library=lift-every-voice-and-sing');
  await choose();
  await tempo(72);
  const from = await T(() => window.__T.starts.length);
  const w = await wall();
  await playBtn().click();
  const outcome = await Promise.race([
    page.waitForFunction((n) => window.__T.starts.length > n, from, { timeout: 180000, polling: 50 }).then(() => 'sound'),
    page.waitForFunction(() => /Try again/.test(document.body.textContent), null, { timeout: 180000, polling: 50 }).then(() => 'error'),
  ]).catch(() => 'neither');
  const waitedMs = Math.round((await wall()) - w);
  const result = { outcome, waitedMs, status: await liveText(), alerts: await alerts(), primaryButton: await primaryLabel(), tryAgainButton: await page.getByRole('button', { name: 'Try again' }).count() };
  if (outcome === 'sound') {
    // It started: now watch it for a while: every silence must be short and explained, or end with the error.
    const watchStart = await wall();
    const erred = await page.waitForFunction(() => /Try again/.test(document.body.textContent), null, { timeout: Number(process.env.WATCH_MS || 90000), polling: 50 }).then(() => true, () => false);
    result.errorAfterFirstSoundMs = erred ? Math.round((await wall()) - w - waitedMs) : null;
    result.watchedMs = Math.round((await wall()) - watchStart);
    Object.assign(result, { afterWatch: await liveText(), alertsAfterWatch: await alerts(), statusTexts: (await statusSince(w)).texts, sounds: (await audioSince(from)).sources });
  }
  emit('veryslow', result);
  // Try again works (the page is not stuck): the error goes and a new Play can start.
  if (outcome === 'error') {
    await page.getByRole('button', { name: 'Try again' }).first().click();
    await ready();
    emit('veryslow-retry', { status: await liveText(), primaryButton: await primaryLabel() });
  }
  await stop();
}

if (scenarios.includes('offline')) {
  await open('#library=lift-every-voice-and-sing');
  await page.waitForTimeout(1500);
  await choose();
  await ctx.setOffline(true);
  await page.reload();
  await playBtn().waitFor({ timeout: 30000 });
  if ((await page.getByLabel('Instrument').inputValue()) !== RECORDED) await page.getByLabel('Instrument').selectOption(RECORDED);
  await ready();
  const from = await T(() => window.__T.starts.length);
  const p = await clickPlay();
  await page.waitForTimeout(12000);
  const fsw = await T((n) => window.__T.starts[n].wall, p.firstIndex);
  emit('offline', await sound(fsw + 1, from, { ttfsMs: p.ttfs }));
  await ctx.setOffline(false);
}

console.log(JSON.stringify({ done: true, errors }));
await browser.close();
await server.close();
