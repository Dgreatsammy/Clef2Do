// Drives the real app UI in headless Chromium (D2 isolation checks): instrument select, Play, Stop, Solo, and
// reports which voice classes are actually sounding. Oscillator type classes: triangle = Synth, sawtooth = Choir
// Voice v1 note, sine >= 20 Hz = Pipe Organ partial or Choir Voice v2 partial source, sine < 20 Hz = vibrato LFO.
//   node docs/audio/tools/ui-check.mjs [out.json]
import { writeFileSync } from 'node:fs';
import { launch, startVite } from './pw.mjs';

const server = await startVite(5199);
const browser = await launch();
const ctxPage = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctxPage.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.addInitScript(() => {
  const T = { osc: [], edges: new Map(), dests: new Set(), ctxs: 0 };
  window.__T = T;
  const classify = (o, f) => (o.type === 'triangle' ? 'synth' : o.type === 'sawtooth' ? 'choir' : o.type === 'sine' && f < 20 ? 'lfo' : 'organ');
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when) {
    const rec = { node: this, cls: classify(this, this.frequency.value), startAt: when ?? 0, ended: false };
    T.osc.push(rec);
    this.addEventListener('ended', () => { rec.ended = true; });
    return start.call(this, when);
  };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioNode) {
      if (!T.edges.has(this)) T.edges.set(this, new Set());
      T.edges.get(this).add(dest);
      if (dest instanceof AudioDestinationNode) T.dests.add(dest);
    }
    return connect.call(this, dest, ...rest);
  };
  const disconnect = AudioNode.prototype.disconnect;
  AudioNode.prototype.disconnect = function (dest, ...rest) {
    if (dest === undefined) T.edges.delete(this);
    else if (dest instanceof AudioNode) T.edges.get(this)?.delete(dest);
    return disconnect.call(this, dest, ...rest);
  };
  const reaches = (from, seen = new Set()) => {
    if (from instanceof AudioDestinationNode) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    for (const n of T.edges.get(from) ?? []) if (reaches(n, seen)) return true;
    return false;
  };
  /** Sounding now: started, not ended, connected to a destination. Gains of 0 are reported separately. */
  T.snapshot = () => {
    const out = { synth: 0, choir: 0, organ: 0, lfo: 0 };
    for (const o of T.osc) {
      if (o.ended || o.startAt > o.node.context.currentTime) continue;
      if (o.cls === 'lfo') { out.lfo++; continue; }
      if (reaches(o.node)) out[o.cls]++;
    }
    return out;
  };
  T.created = () => T.osc.length;
  T.contexts = () => new Set(T.osc.map((o) => o.node.context)).size;
});

const base = 'http://localhost:5199/';
await page.goto(`${base}#library=lift-every-voice-and-sing`);
const play = page.getByRole('button', { name: /^(Play|Pause)$/ }).first();
await play.waitFor({ timeout: 15000 });
const instrument = page.getByLabel('Instrument');
const stop = page.getByRole('button', { name: 'Stop' }).first();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const snap = () => page.evaluate(() => window.__T.snapshot());

/** Max over a window of the voice-class counts. */
async function watch(ms) {
  const max = { synth: 0, choir: 0, organ: 0, lfo: 0 };
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snap();
    for (const k of Object.keys(max)) max[k] = Math.max(max[k], s[k]);
    await sleep(60);
  }
  return max;
}
const out = { scenarios: {} };

for (const choice of ['default', 'pipe-organ', 'choir-voice', 'choir-voice-2']) {
  await instrument.selectOption(choice);
  await page.getByRole('button', { name: 'Play' }).first().click();
  await sleep(600);
  const during = await watch(2500);
  await stop.click();
  await sleep(700);
  out.scenarios[`${choice} alone`] = { duringPlay: during, afterStop: await snap() };
}

// Switch while playing.
for (const [from, to] of [['pipe-organ', 'choir-voice'], ['choir-voice', 'pipe-organ'], ['default', 'choir-voice'], ['choir-voice', 'default'], ['choir-voice', 'choir-voice-2'], ['choir-voice-2', 'pipe-organ'], ['default', 'choir-voice-2']]) {
  await instrument.selectOption(from);
  await page.getByRole('button', { name: 'Play' }).first().click();
  await sleep(1500);
  await instrument.selectOption(to);
  const samples = [];
  for (let i = 0; i < 40; i++) { samples.push(await snap()); await sleep(50); }
  const lateOld = samples.slice(20); // from 1 s after the switch
  const key = { default: 'synth', 'pipe-organ': 'organ', 'choir-voice': 'choir', 'choir-voice-2': 'choir' };
  out.scenarios[`switch ${from} -> ${to} while playing`] = {
    oldVoiceStillSoundingAfter1s: lateOld.some((s) => s[key[from]] > 0),
    newVoiceSounding: samples.some((s) => s[key[to]] > 0),
  };
  await stop.click();
  await sleep(700);
  out.scenarios[`switch ${from} -> ${to} while playing`].afterStop = await snap();
}

// Repeated cycles.
const cycles = [];
const order = ['default', 'pipe-organ', 'choir-voice', 'choir-voice-2'];
for (let i = 0; i < 24; i++) {
  await instrument.selectOption(order[i % 4]);
  await page.getByRole('button', { name: 'Play' }).first().click();
  await sleep(350);
  await stop.click();
  if (i % 4 === 3) await sleep(800);
}
await sleep(1000);
out.scenarios['24 play/stop/switch cycles'] = { afterAll: await snap(), oscillatorsCreated: await page.evaluate(() => window.__T.created()), audioContexts: await page.evaluate(() => window.__T.contexts()) };

// Solo with Choir Voice.
await instrument.selectOption('choir-voice-2');
await page.getByRole('button', { name: 'Solo Bass' }).click();
await page.getByRole('button', { name: 'Play' }).first().click();
await sleep(1500);
out.scenarios['choir-voice-2, Solo Bass pressed'] = { sounding: await watch(1500), note: 'oscillators of muted parts still run into a gain of 0; level is measured offline (measure.mjs)' };
await stop.click();
out.pageErrors = errors;
const text = JSON.stringify(out, null, 2);
if (process.argv[2]) writeFileSync(process.argv[2], text + '\n');
console.log(text);
await browser.close();
await server.close();
