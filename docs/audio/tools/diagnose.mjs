// Routing and isolation diagnostics for the real playback engine (src/audio/engine.ts) in headless Chromium.
// Runs the engine on a real AudioContext (the audio clock advances; headless has no speakers), taps the
// master output with a ScriptProcessor, and tracks every oscillator and connection through patched Web Audio
// prototypes. Voice classes are recognised from oscillator type: triangle = Synth note, sawtooth = Choir Voice
// note, sine at 20 Hz or more = Pipe Organ partial, sine under 20 Hz = Choir Voice vibrato LFO.
//   node docs/audio/tools/diagnose.mjs [out.json]
import { writeFileSync } from 'node:fs';
import { launch, startVite } from './pw.mjs';

const PORT = 5199;
const server = await startVite(PORT);
const browser = await launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));

await page.addInitScript(() => {
  const T = { osc: [], edges: new Map(), created: { gain: 0, osc: 0, biquad: 0 }, nodeIds: new WeakMap() };
  window.__T = T;
  const classify = (o, f) => (o.type === 'triangle' ? 'synth' : o.type === 'sawtooth' ? 'choir' : o.type === 'sine' && f < 20 ? 'lfo' : 'organ');
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when) {
    const rec = { node: this, cls: classify(this, this.frequency.value), startAt: when ?? 0, stopAt: Infinity, ended: false };
    T.osc.push(rec);
    this.addEventListener('ended', () => { rec.ended = true; });
    return start.call(this, when);
  };
  const stop = OscillatorNode.prototype.stop;
  OscillatorNode.prototype.stop = function (when) {
    const rec = T.osc.find((r) => r.node === this);
    if (rec !== undefined) rec.stopAt = Math.min(rec.stopAt, when ?? 0);
    return stop.call(this, when);
  };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioNode) {
      if (!T.edges.has(this)) T.edges.set(this, new Set());
      T.edges.get(this).add(dest);
    }
    return connect.call(this, dest, ...rest);
  };
  const disconnect = AudioNode.prototype.disconnect;
  AudioNode.prototype.disconnect = function (dest, ...rest) {
    if (dest === undefined) T.edges.delete(this);
    else if (dest instanceof AudioNode) T.edges.get(this)?.delete(dest);
    return disconnect.call(this, dest, ...rest);
  };
  const wrap = (name, key) => {
    const orig = BaseAudioContext.prototype[name];
    BaseAudioContext.prototype[name] = function (...a) { T.created[key] += 1; return orig.apply(this, a); };
  };
  wrap('createGain', 'gain');
  wrap('createOscillator', 'osc');
  wrap('createBiquadFilter', 'biquad');
});

await page.goto(`http://localhost:${PORT}/`);

const results = await page.evaluate(async () => {
  const T = window.__T;
  const { createEngine } = await import('/src/audio/engine.ts');
  const { runImportPipeline } = await import('/src/import/pipeline.ts');
  const { buildTimeline } = await import('/src/audio/timeline.ts');

  const buf = await (await fetch('/library/lift-every-voice-and-sing-7606a3f0.mxl')).arrayBuffer();
  const imported = await runImportPipeline(new File([buf], 'lift-every-voice-and-sing.mxl'));
  if (!imported.ok) throw new Error(imported.error.message);
  const score = imported.value;
  const timeline = buildTimeline(score);
  const voices = score.parts.map((p) => p.voice);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** A real context whose destination is a recorder, so the engine's master output can be measured. */
  function makeContext() {
    const real = new AudioContext();
    const rec = real.createScriptProcessor(4096, 1, 1);
    const chunks = { on: false, data: [] };
    rec.onaudioprocess = (e) => { if (chunks.on) chunks.data.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
    rec.connect(real.destination);
    const proxy = new Proxy(real, {
      get: (t, k) => (k === 'destination' ? rec : typeof t[k] === 'function' ? t[k].bind(t) : t[k]),
    });
    return { real, proxy, rec, chunks };
  }
  const stats = (chunks) => {
    const all = chunks.data;
    let sum = 0, n = 0, peak = 0, clipped = 0;
    for (const c of all) for (const x of c) { sum += x * x; n++; const a = Math.abs(x); if (a > peak) peak = a; if (a >= 0.999) clipped++; }
    return { rms: n ? +Math.sqrt(sum / n).toFixed(4) : 0, peak: +peak.toFixed(4), clipped, samples: n };
  };
  const reaches = (from, target, seen = new Set()) => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    for (const next of T.edges.get(from) ?? []) if (reaches(next, target, seen)) return true;
    return false;
  };
  const activeCounts = (ctx, rec) => {
    const now = ctx.currentTime;
    const counts = { synth: 0, choir: 0, organ: 0, lfo: 0 };
    const audible = { synth: 0, choir: 0, organ: 0 };
    for (const o of T.osc) {
      if (o.node.context !== ctx || o.ended || o.startAt > now) continue;
      counts[o.cls] += 1;
      if (o.cls !== 'lfo' && reaches(o.node, rec)) audible[o.cls] += 1;
    }
    return { counts, audible };
  };
  let currentCtx = null;
  const totalLive = () => T.osc.filter((o) => o.node.context === currentCtx && !o.ended).length;

  async function withEngine(fn, tempo = 100) {
    const c = makeContext();
    await c.real.resume();
    currentCtx = c.real;
    const engine = createEngine(c.proxy);
    engine.load(timeline, score.parts.length, voices);
    engine.setTempo(tempo);
    engine.setLoop({ startMeasure: 0, endMeasure: 3 });
    try { return await fn(engine, c); } finally { engine.dispose(); await sleep(150); }
  }

  const out = { score: { parts: score.parts.map((p) => p.name ?? p.voice), voices, title: 'Lift Every Voice and Sing (CC0)' } };

  // A. each instrument alone for 5 s: which voice classes sound, and the master level.
  out.single = {};
  for (const instrument of ['default', 'pipe-organ', 'choir-voice']) {
    out.single[instrument] = await withEngine(async (engine, c) => {
      engine.setInstrument(instrument);
      await engine.play();
      c.chunks.on = true;
      const seen = { synth: 0, choir: 0, organ: 0, lfo: 0 };
      const audibleSeen = { synth: 0, choir: 0, organ: 0 };
      const t0 = performance.now();
      while (performance.now() - t0 < 5000) {
        const a = activeCounts(c.real, c.rec);
        for (const k of Object.keys(seen)) seen[k] = Math.max(seen[k], a.counts[k]);
        for (const k of Object.keys(audibleSeen)) audibleSeen[k] = Math.max(audibleSeen[k], a.audible[k]);
        await sleep(40);
      }
      c.chunks.on = false;
      const level = stats(c.chunks);
      engine.stop();
      await sleep(300);
      return { maxSimultaneousOscillators: seen, maxAudibleToMaster: audibleSeen, level, liveAfterStop: totalLive() };
    });
  }

  // B. switching while playing: how long does the old voice keep sounding?
  out.switch = {};
  for (const [from, to] of [['pipe-organ', 'choir-voice'], ['default', 'choir-voice'], ['choir-voice', 'pipe-organ'], ['choir-voice', 'default'], ['default', 'pipe-organ']]) {
    out.switch[`${from} -> ${to}`] = await withEngine(async (engine, c) => {
      // Slow tempo so that notes are long, as in a hymn: the worst case for a note that was already scheduled.
      engine.setInstrument(from);
      await engine.play();
      await sleep(1500);
      const oldCls = { 'default': 'synth', 'pipe-organ': 'organ', 'choir-voice': 'choir' }[from];
      const newCls = { 'default': 'synth', 'pipe-organ': 'organ', 'choir-voice': 'choir' }[to];
      const tSwitch = c.real.currentTime;
      engine.setInstrument(to);
      let lastOld = null;
      let firstNew = null;
      const t0 = performance.now();
      while (performance.now() - t0 < 4000) {
        const a = activeCounts(c.real, c.rec);
        const t = +(c.real.currentTime - tSwitch).toFixed(2);
        if (a.audible[oldCls] > 0) lastOld = t;
        if (a.audible[newCls] > 0 && firstNew === null) firstNew = t;
        await sleep(20);
      }
      engine.stop();
      return { oldVoiceAudibleUntil_s_after_switch: lastOld, newVoiceFirstAudible_s: firstNew };
    }, 60);
  }

  // C. repeated play / stop / switch cycles: do nodes or loudness accumulate?
  out.cycles = await withEngine(async (engine, c) => {
    const order = ['default', 'pipe-organ', 'choir-voice'];
    const rows = [];
    for (let i = 0; i < 18; i++) {
      const instrument = order[i % 3];
      engine.setInstrument(instrument);
      engine.setMix(score.parts.map(() => ({ soloed: false })), null);
      await engine.play();
      c.chunks.on = true; c.chunks.data = [];
      await sleep(1200);
      c.chunks.on = false;
      const level = stats(c.chunks);
      engine.stop();
      await sleep(600);
      const live = T.osc.filter((o) => o.node.context === c.real && !o.ended);
      rows.push({
        cycle: i, instrument, rms: level.rms, peak: level.peak,
        liveOscillators: live.length, liveByClass: live.reduce((m, o) => ({ ...m, [o.cls]: (m[o.cls] ?? 0) + 1 }), {}),
        edgeSources: T.edges.size,
        graphNodesCreated: { ...T.created },
      });
    }
    return rows;
  });

  // D. solo and My part with Choir Voice: which parts' oscillators reach the output at an audible gain?
  out.parts = {};
  const gainOf = (node, rec) => {
    // The part gain node is the node whose only successor is the master gain, which feeds the recorder.
    return node;
  };
  void gainOf;
  for (let solo = -1; solo < score.parts.length; solo++) {
    out.parts[solo < 0 ? 'all' : score.parts[solo].name ?? `part${solo}`] = await withEngine(async (engine, c) => {
      engine.setInstrument('choir-voice');
      engine.setMix(score.parts.map((_, i) => ({ soloed: i === solo })), null);
      await engine.play();
      await sleep(500);
      c.chunks.on = true;
      await sleep(3000);
      c.chunks.on = false;
      const level = stats(c.chunks);
      const a = activeCounts(c.real, c.rec);
      engine.stop();
      return { level, audibleChoirOscillatorsNow: a.audible.choir, note: 'sounding oscillators reach the master even when their part gain is 0; level shows the real result' };
    });
  }
  return out;
});

const file = process.argv[2];
const text = JSON.stringify(results, null, 2);
if (file) writeFileSync(file, text + '\n');
console.log(text);
await browser.close();
await server.close();
