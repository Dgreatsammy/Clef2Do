// A cappella evidence for Choir Voice: what sources exist, whether All Parts is exactly the sum of the four
// voice-only parts, and why a synthesised voice can still sound like an "instrument".
//   node docs/audio/tools/acappella.mjs [out.json] [--ref label=path.wav ...]
// 1. Inventory: the real engine (src/audio/engine.ts) on a real AudioContext, every Web Audio source node tracked.
// 2. Sum test: All Parts rendered offline, then each part alone; the difference must be zero.
// 3. Timbre: one sustained note per instrument (and any --ref recording) measured with the same code,
//    plus a spectrogram image.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startVite, repoRoot } from './pw.mjs';

const args = process.argv.slice(2);
const refs = [];
const positional = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--ref') { const [label, p] = args[++i].split('='); refs.push({ label, path: p }); } else positional.push(args[i]);
}
const outFile = positional[0] ?? path.join(repoRoot, 'docs/audio/data/acappella.json');
const INSTRUMENTS = (process.env.INSTRUMENTS ?? 'default,pipe-organ,choir-voice,choir-voice-2').split(',');
const RENDER_IDS = { default: 'synth', 'pipe-organ': 'organ', 'choir-voice': 'choir-v1', 'choir-voice-2': 'choir-v2', 'choir-samples': 'choir-samples' };

function readWav(p) {
  const b = readFileSync(p);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 12, fmt = null, data = null;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { ch: dv.getUint16(o + 10, true), sr: dv.getUint32(o + 12, true), bits: dv.getUint16(o + 22, true) };
    if (id === 'data') data = { at: o + 8, size };
    o += 8 + size + (size & 1);
  }
  const bytes = fmt.bits / 8, frames = Math.floor(data.size / (bytes * fmt.ch));
  const out = new Array(frames);
  for (let i = 0; i < frames; i++) {
    const at = data.at + i * bytes * fmt.ch;
    out[i] = bytes === 2 ? dv.getInt16(at, true) / 32768 : ((b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)) << 8 >> 8) / 8388608;
  }
  return { sr: fmt.sr, signal: out };
}

const PORT = 5199;
const server = await startVite(PORT);
const browser = await launch(['--autoplay-policy=no-user-gesture-required']);

// ---- 1. inventory with the real engine, one fresh page per instrument ---------------------------------------
const inventory = {};
for (const instrument of INSTRUMENTS) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.addInitScript(() => {
    const T = { src: [], edges: new Map(), created: {} };
    window.__T = T;
    const kindOf = (n) => {
      if (n instanceof OscillatorNode) return `oscillator:${n.type}`;
      if (n instanceof AudioBufferSourceNode) return 'bufferSource';
      if (n instanceof ConstantSourceNode) return 'constantSource';
      return n.constructor.name;
    };
    for (const C of [OscillatorNode, AudioBufferSourceNode, ConstantSourceNode]) {
      const start = C.prototype.start;
      C.prototype.start = function (when) {
        const rec = { node: this, kind: kindOf(this), hz: this.frequency?.value ?? null, startAt: when ?? 0, ended: false };
        T.src.push(rec);
        this.addEventListener('ended', () => { rec.ended = true; });
        return start.apply(this, arguments);
      };
    }
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (dest) {
      if (dest instanceof AudioNode) { if (!T.edges.has(this)) T.edges.set(this, new Set()); T.edges.get(this).add(dest); }
      return connect.apply(this, arguments);
    };
    const disconnect = AudioNode.prototype.disconnect;
    AudioNode.prototype.disconnect = function (dest) {
      if (dest === undefined) T.edges.delete(this); else if (dest instanceof AudioNode) T.edges.get(this)?.delete(dest);
      return disconnect.apply(this, arguments);
    };
    for (const name of Object.getOwnPropertyNames(BaseAudioContext.prototype).filter((n) => /^create[A-Z]/.test(n))) {
      const orig = BaseAudioContext.prototype[name];
      BaseAudioContext.prototype[name] = function () { T.created[name] = (T.created[name] ?? 0) + 1; return orig.apply(this, arguments); };
    }
  });
  await page.goto(`http://localhost:${PORT}/`);
  inventory[instrument] = await page.evaluate(async (instrument) => {
    const T = window.__T;
    const { createEngine } = await import('/src/audio/engine.ts');
    const { runImportPipeline } = await import('/src/import/pipeline.ts');
    const { buildTimeline } = await import('/src/audio/timeline.ts');
    const buf = await (await fetch('/library/lift-every-voice-and-sing-7606a3f0.mxl')).arrayBuffer();
    const score = (await runImportPipeline(new File([buf], 'l.mxl'))).value;
    const timeline = buildTimeline(score);
    const ctx = new AudioContext();
    await ctx.resume();
    const reaches = (from, target, seen = new Set()) => {
      if (from === target) return true;
      if (seen.has(from)) return false;
      seen.add(from);
      for (const next of T.edges.get(from) ?? []) if (reaches(next, target, seen)) return true;
      return false;
    };
    const engine = createEngine(ctx);
    engine.load(timeline, score.parts.length, score.parts.map((p) => p.voice));
    engine.setTempo(100);
    engine.setInstrument(instrument);
    await engine.play();
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const label = (r) => (r.kind === 'oscillator:sine' && r.hz < 20 ? 'oscillator:sine (vibrato LFO, below 20 Hz, silent control signal)' : r.kind);
    const peak = {};
    const peakAll = {};
    const t0 = performance.now();
    let unreachable = 0;
    while (performance.now() - t0 < 4000) {
      const now = ctx.currentTime;
      const alive = T.src.filter((r) => !r.ended && r.startAt <= now);
      const counts = {};
      for (const r of alive) {
        counts[label(r)] = (counts[label(r)] ?? 0) + 1;
        if (!reaches(r.node, ctx.destination) && !label(r).includes('LFO')) unreachable++;
      }
      for (const [k, v] of Object.entries(counts)) peak[k] = Math.max(peak[k] ?? 0, v);
      await sleep(40);
    }
    engine.stop();
    await sleep(500);
    const after = T.src.filter((r) => !r.ended).map(label);
    const afterCounts = {};
    for (const k of after) afterCounts[k] = (afterCounts[k] ?? 0) + 1;
    void peakAll;
    engine.dispose();
    return { mostSoundingAtOnce: peak, nodesCreatedByMethod: T.created, soundingSourcesNotReachingOutput: unreachable, aliveHalfSecondAfterStop: afterCounts, parts: score.parts.length };
  }, instrument);
  await page.close();
  console.log('inventory', instrument, JSON.stringify(inventory[instrument].mostSoundingAtOnce), 'after stop', JSON.stringify(inventory[instrument].aliveHalfSecondAfterStop));
}

// ---- 2 and 3: offline renders ----------------------------------------------------------------------------------
const refData = refs.map((r) => ({ label: r.label, ...readWav(r.path) }));
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(`http://localhost:${PORT}/`);
const result = await page.evaluate(async ({ INSTRUMENTS, RENDER_IDS, refData }) => {
  const lib = await import('/docs/audio/tools/render-lib.js');
  const vm = await import('/docs/audio/tools/voice-metrics.js');
  const passage = await (await fetch('/docs/audio/data/passage.json')).json();
  const SR = 44100;
  const out = { sumTest: {}, timbre: {} };
  const diffDb = (a, b) => {
    let e = 0, p = 0;
    for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; e += d * d; p += a[i] * a[i]; }
    return { residualRmsDbRelativeToSignal: p > 0 ? +(10 * Math.log10((e + 1e-30) / p)).toFixed(1) : null };
  };
  for (const id of INSTRUMENTS) {
    const impl = RENDER_IDS[id];
    const base = { instrument: impl, notes: passage.notes, partVoices: passage.voices, seconds: passage.seconds, sampleRate: SR };
    const all = await lib.render({ ...base, parts: null });
    const solos = [];
    for (let i = 0; i < 4; i++) solos.push(await lib.render({ ...base, parts: [i] }));
    const sum = new Float32Array(all.length);
    for (const s of solos) for (let i = 0; i < sum.length; i++) sum[i] += s[i];
    let maxAbs = 0, peak = 0;
    for (let i = 0; i < all.length; i++) { maxAbs = Math.max(maxAbs, Math.abs(all[i] - sum[i])); peak = Math.max(peak, Math.abs(all[i])); }
    out.sumTest[id] = {
      allPartsPeak: +peak.toFixed(4),
      maxAbsDifferenceAllMinusSumOfSolos: maxAbs,
      ...diffDb(all, sum),
      soloPeaks: solos.map((s) => +s.reduce((m, v) => Math.max(m, Math.abs(v)), 0).toFixed(4)),
    };
  }
  // Sustained note: part 2 (Tenor) at G3, 3.6 s, one note.
  const note = [{ partIndex: 2, frequency: 196, startTime: 0.1, duration: 3.5 }];
  const items = [];
  for (const id of INSTRUMENTS) {
    const sig = await lib.render({ instrument: RENDER_IDS[id], notes: note, partVoices: [null, null, 'Tenor', null], parts: [2], seconds: 3.7, sampleRate: SR, tailSeconds: 0.2 });
    out.timbre[id] = { ...vm.steadyMetrics(sig, SR), onsetMs: vm.onsetMs(sig, SR), spectralMotionDb: vm.spectralMotionDb(sig, SR) };
    items.push({ label: id, signal: sig, sr: SR });
  }
  for (const r of refData) {
    const sig = Float32Array.from(r.signal);
    out.timbre[`recording:${r.label}`] = { ...vm.steadyMetrics(sig, r.sr), onsetMs: vm.onsetMs(sig, r.sr), spectralMotionDb: vm.spectralMotionDb(sig, r.sr) };
    items.push({ label: `recording: ${r.label}`, signal: sig.subarray(0, Math.min(sig.length, Math.round(3.7 * r.sr))), sr: r.sr });
  }
  out.png = vm.drawSpectrograms(items);
  return out;
}, { INSTRUMENTS, RENDER_IDS, refData });

const png = result.png;
delete result.png;
writeFileSync(path.join(path.dirname(outFile), 'spectrogram-sustained-note.png'), Buffer.from(png.split(',')[1], 'base64'));
writeFileSync(outFile, JSON.stringify({ inventory, ...result }, null, 1) + '\n');
console.log(JSON.stringify(result, null, 1));
await browser.close();
await server.close();
