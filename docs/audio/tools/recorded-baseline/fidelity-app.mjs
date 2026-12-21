// Fidelity of the in-app instrument against the approved baseline renders, measured in headless Chromium.
// The page runs the app's own modules (Vite dev server): it imports the score, runs the real scheduler on a fake clock, hands every
// note to the Recorded Choir voice and renders the result with an OfflineAudioContext. The same passages were rendered by
// ceiling.py / render_baseline.py (approved baseline, 16 kHz WAV files). Both are compared here, per part and for All Parts.
//   node fidelity-app.mjs BASE_DIR OUT_JSON [ctxRate]
// BASE_DIR holds <passage>__phrase-baseline__<part>.wav and ...__satb.wav (render_baseline.py output). ctxRate: 16000 (default) renders
// without Web Audio resampling; 44100 shows what Chromium's own 16 kHz -> 44.1 kHz conversion adds.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startVite, repoRoot } from '../pw.mjs';
import { readWavInt16 } from './lib.mjs';
import { resamplePoly } from '../../../../src/audio/recordedChoir/resamplePoly.ts';

const [baseDir, outFile, rateArg] = process.argv.slice(2);
const ctxRate = Number(rateArg || 16000);
// TEMPI=60,120 renders Lift at those tempi instead (ids lift60, lift120), to check the port away from the approved render tempo:
// run ceiling.py on the same notes (NOTES_OUT, then render_baseline.py) and compare.
const PASSAGES = process.env.TEMPI
  ? process.env.TEMPI.split(',').map((t) => ({ id: `lift${t}`, file: 'public/library/lift-every-voice-and-sing-7606a3f0.mxl', tempo: Number(t) }))
  : [
      { id: 'lift', file: 'public/library/lift-every-voice-and-sing-7606a3f0.mxl', tempo: 72 },
      { id: 'lowalto', file: 'src/import/samples/alleluia.musicxml', tempo: 60, altoShift: -9, onlyPart: 1 },
    ];
const server = await startVite(5233);
const browser = await launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto('http://localhost:5233/');
const results = {};
for (const p of PASSAGES) {
  const bytes = Array.from(readFileSync(path.join(repoRoot, p.file)));
  const res = await page.evaluate(async ({ p, bytes, ctxRate }) => {
    const { runImportPipeline } = await import('/src/import/pipeline.ts');
    const { buildTimeline } = await import('/src/audio/timeline.ts');
    const { createScheduler } = await import('/src/audio/scheduler.ts');
    const { loadRecordedSource } = await import('/src/audio/recordedChoir/loader.ts');
    const { createRecordedChoirVoice } = await import('/src/audio/recordedChoir/voice.ts');
    const score = (await runImportPipeline(new File([new Uint8Array(bytes)], p.file.split('/').pop()))).value;
    let timeline = buildTimeline(score);
    if (p.altoShift !== undefined) {
      // The low-alto probe of report 12.2: only the alto line, nine semitones lower. A range test, not a score.
      timeline = { ...timeline, parts: timeline.parts.map((part) => (part.partIndex === p.onlyPart ? { ...part, notes: part.notes.map((n) => ({ ...n, frequency: n.frequency * 2 ** (p.altoShift / 12) })) } : { ...part, notes: [] })) };
    }
    const partVoices = score.parts.map((x) => x.voice);
    const source = await loadRecordedSource();
    // The real scheduler on a fake clock gives the notes exactly as the engine would receive them.
    const collect = () => {
      let now = 0;
      const timers = [];
      const notes = [];
      const scheduler = createScheduler({ timeline, clock: { now: () => now }, sink: { schedule: (n) => notes.push(n), cancelAll: () => {} }, setTimer: (run, ms) => (timers.push({ at: now + ms / 1000, run }), timers.length), clearTimer: () => {}, tempo: p.tempo, startDelay: 0 });
      scheduler.play();
      const total = (timeline.totalBeats * 60) / p.tempo + 2;
      while (now < total) {
        now += 0.025;
        const due = timers.splice(0).filter((t) => (t.at <= now ? true : (timers.push(t), false)));
        for (const t of due) t.run();
      }
      return notes;
    };
    const notes = collect();
    const seconds = Math.max(...notes.map((n) => n.startTime + n.duration)) + 0.7;
    // Records what the builder (in the worker, as in the app) chose for every unit: recording, run length and pitch shift.
    const choices = [];
    const recording = {
      start: (plan, jobs, rate, sink) => source.builder.start(plan, jobs, rate, { unit: (id, u) => { choices.push({ part: jobs[u.job].partIndex, singer: jobs[u.job].singer, firstNote: u.firstNote, noteCount: u.noteCount, file: u.file, kind: u.kind, shift: u.shift }); sink.unit(id, u); }, done: sink.done, error: sink.error }),
      stop: (plan) => source.builder.stop(plan),
      setHorizon: (plan, seconds) => source.builder.setHorizon(plan, seconds),
      setActive: (a) => source.builder.setActive(a),
      dispose: () => {},
    };
    const renderMix = async (gains, record = false) => {
      const ctx = new OfflineAudioContext(1, Math.ceil(seconds * ctxRate), ctxRate);
      const dests = gains.map((g) => { const n = ctx.createGain(); n.gain.value = g; n.connect(ctx.destination); return n; });
      const voice = createRecordedChoirVoice(ctx, dests, record ? recording : source.builder);
      const t0 = performance.now();
      await voice.prepare({ timeline, partVoices, bpm: p.tempo, loop: null, fromBeat: 0, lead: 1e9 });
      // lead 1e9 waits for the whole plan: the fidelity run needs every unit.
      const prepareMs = performance.now() - t0;
      voice.beginPass();
      for (const n of notes) voice.play(n);
      const missed = voice.takeMissed();
      const t1 = performance.now();
      const buffer = await ctx.startRendering();
      const renderMs = performance.now() - t1;
      const stats = voice.stats();
      voice.dispose();
      const data = buffer.getChannelData(0);
      const u8 = new Uint8Array(data.buffer.slice(0));
      let bin = '';
      for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return { b64: btoa(bin), prepareMs, renderMs, missed, stats, mode: source.mode };
    };
    const partsPresent = timeline.parts.map((part) => part.notes.length > 0);
    const { planPass } = await import('/src/audio/recordedChoir/plan.ts');
    const pass = planPass(timeline, p.tempo, null, 0);
    const out = { seconds, notes: notes.length, parts: {}, missedAny: false, passNotes: pass.parts.flatMap((list, partIndex) => list.map((n) => ({ partIndex, frequency: n.frequency, startTime: n.start, duration: n.duration }))) };
    out.satb = await renderMix(partsPresent.map(() => 1), true);
    out.choices = choices;
    for (let i = 0; i < partsPresent.length; i++) if (partsPresent[i]) out.parts[i] = await renderMix(partsPresent.map((_, j) => (j === i ? 1 : 0)));
    return out;
  }, { p, bytes, ctxRate });
  results[p.id] = res;
  if (process.env.NOTES_OUT) {
    // The exact notes the app planned (full precision), for running ceiling.py on the same input.
    const file = process.env.NOTES_OUT;
    let all = {};
    try { all = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first passage */ }
    all[p.id] = { title: p.id, tempo: p.tempo, seconds: res.seconds - 0.7 + 0.6, notes: res.passNotes };
    writeFileSync(file, JSON.stringify(all));
  }
  console.log(p.id, 'rendered', res.seconds.toFixed(1), 's', res.notes, 'notes; prepare', Math.round(res.satb.prepareMs), 'ms; offline render', Math.round(res.satb.renderMs), 'ms');
}
await browser.close();
await server.close();

// ---- compare in node -------------------------------------------------------------------------------------------------------
const f32 = (b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
const wav = (file) => { const w = readWavInt16(file); return Float64Array.from(w.data, (v) => v / 32768); };
const ACTIVE = (x, sr) => { const win = Math.floor(sr * 0.05); let act = 0, sm = 0; for (let s = 0; s + win <= x.length; s += win) { let e = 0; for (let i = s; i < s + win; i++) e += x[i] * x[i]; if (e / win > 1e-5) { act += win; sm += e; } } return act ? 20 * Math.log10(Math.sqrt(sm / act) + 1e-12) : -120; };
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
      const ur = re[i + k], ui = im[i + k];
      const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi, vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
      re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
    }
  }
}
/** Long-term average spectrum of a signal, in dB per band (Welch, 1024-point Hann frames), to compare the tone of two renders. */
function bands(x) {
  const N = 1024, acc = new Float64Array(N / 2);
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  let frames = 0;
  for (let s = 0; s + N <= x.length; s += N) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[s + i] * win[i];
    fft(re, im);
    for (let k = 0; k < N / 2; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
    frames++;
  }
  const edges = [100, 250, 500, 1000, 2000, 4000, 6000, 7500];
  return edges.slice(0, -1).map((lo, i) => { let sum = 0; for (let k = Math.ceil((lo / 16000) * N); k < Math.floor((edges[i + 1] / 16000) * N); k++) sum += acc[k]; return 10 * Math.log10(sum / frames + 1e-30); });
}
/** Frame by frame (1024 samples, 64 ms): waveform SNR, and the log-spectral distance over 100 Hz to 7.5 kHz (phase is ignored). */
function frames(app, ref, g) {
  const N = 1024, snrs = [], lsds = [];
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  for (let s = 0; s + N <= Math.min(app.length, ref.length); s += N) {
    let er = 0, ee = 0;
    for (let i = 0; i < N; i++) { er += ref[s + i] ** 2; ee += (g * app[s + i] - ref[s + i]) ** 2; }
    if (10 * Math.log10(er / N + 1e-20) < -55) continue;
    snrs.push(10 * Math.log10(er / (ee + 1e-30)));
    const a = [new Float64Array(N), new Float64Array(N)], b = [new Float64Array(N), new Float64Array(N)];
    for (let i = 0; i < N; i++) { a[0][i] = g * app[s + i] * win[i]; b[0][i] = ref[s + i] * win[i]; }
    fft(a[0], a[1]); fft(b[0], b[1]);
    const mag = (x, k) => Math.hypot(x[0][k], x[1][k]);
    let top = 0; for (let k = 0; k < N / 2; k++) top = Math.max(top, mag(b, k));
    let sum = 0, cnt = 0;
    for (let k = Math.ceil((100 / 16000) * N); k <= Math.floor((7500 / 16000) * N); k++) {
      const rb = mag(b, k); if (rb < top * 10 ** (-70 / 20)) continue;
      const d = 20 * Math.log10((mag(a, k) + 1e-12) / (rb + 1e-12)); sum += d * d; cnt++;
    }
    if (cnt) lsds.push(Math.sqrt(sum / cnt));
  }
  const q = (v, p) => { const t = [...v].sort((x, y) => x - y); return t[Math.min(t.length - 1, Math.floor(p * t.length))]; };
  return { frames: snrs.length, frameSnrMedianDb: +q(snrs, 0.5).toFixed(1), framesWithSnrOver40Db: +(100 * snrs.filter((v) => v > 40).length / snrs.length).toFixed(1), lsdMedianDb: +q(lsds, 0.5).toFixed(3), lsdP95Db: +q(lsds, 0.95).toFixed(2), lsdMaxDb: +Math.max(...lsds).toFixed(2) };
}
function compare(app, ref, fit) {
  const n = Math.min(app.length, ref.length);
  let aa = 0, ar = 0, rr = 0;
  for (let i = 0; i < n; i++) { aa += app[i] * app[i]; ar += app[i] * ref[i]; rr += ref[i] * ref[i]; }
  const g = fit ? ar / aa : 1;
  let e = 0;
  for (let i = 0; i < n; i++) { const d = g * app[i] - ref[i]; e += d * d; }
  // Best lag within +-5 ms (should be 0).
  let bestLag = 0, best = -Infinity;
  const L = Math.round(0.005 * 16000);
  for (let lag = -L; lag <= L; lag++) { let c = 0; for (let i = L; i < n - L; i += 7) c += app[i + lag] * ref[i]; if (c > best) { best = c; bestLag = lag; } }
  const ba = bands(Float64Array.from(app, (v) => g * v)), br = bands(ref);
  const toneDiff = Object.fromEntries(['100-250', '250-500', '500-1k', '1k-2k', '2k-4k', '4k-6k', '6k-7.5k'].map((n, i) => [n, +(ba[i] - br[i]).toFixed(2)]));
  return { ...frames(app, ref, g), toneDiffDb: toneDiff, gainApplied: +g.toFixed(4), snrDb: +(10 * Math.log10(rr / (e + 1e-30))).toFixed(1), bestLagSamples: bestLag, activeRmsDbApp: +ACTIVE(Float64Array.from(app, (v) => g * v), 16000).toFixed(2), activeRmsDbRef: +ACTIVE(ref, 16000).toFixed(2) };
}
const refChoices = JSON.parse(readFileSync(path.join(repoRoot, 'docs/audio/data/recorded-baseline/reference-choices.json'), 'utf8'));
/** Note by note: the in-app units against ceiling.py's segment list and per-note shifts (reference-choices.json). */
function compareChoices(pid, choices) {
  const names = ['soprano', 'alto', 'tenor', 'bass'];
  const voices = {};
  for (const [key, ref] of Object.entries(refChoices[pid] ?? {})) {
    const [part, singer] = key.split('__');
    const units = choices.filter((c) => names[c.part] === part && c.singer === Number(singer)).sort((a, b) => a.firstNote - b.firstNote);
    const segs = units.map((u) => [u.file, u.kind === 'phrase' ? `phrase x${u.noteCount}` : 'isolated']);
    const shifts = units.flatMap((u) => Array(u.noteCount).fill(Math.abs(u.shift)));
    const segMatch = segs.filter((s, i) => ref.segments[i] && s[0] === ref.segments[i][0] && s[1] === ref.segments[i][1]).length;
    const shiftErr = Math.max(0, ...shifts.map((s, i) => Math.abs(s - ref.shifts[i])));
    voices[key] = { singer: ref.singer, notes: ref.shifts.length, units: units.length, refUnits: ref.segments.length, unitsIdentical: segMatch, shiftsCompared: Math.min(shifts.length, ref.shifts.length), maxShiftDifference: +shiftErr.toExponential(2), notesBeyond1p5: shifts.filter((s) => s > 1.5 + 1e-6).length, maxShift: +Math.max(...shifts).toFixed(2) };
  }
  return voices;
}
const report = {};
for (const p of PASSAGES) {
  const r = results[p.id];
  const rows = {};
  const names = ['soprano', 'alto', 'tenor', 'bass'];
  const refFile = (name) => path.join(baseDir, `${p.id}__phrase-baseline__${name}.wav`);
  if (ctxRate === 16000 || ctxRate === 44100) {
    for (const [i, part] of Object.entries(r.parts)) {
      let app = f32(part.b64);
      if (ctxRate !== 16000) app = Float32Array.from(resamplePoly(app, 16000, ctxRate));
      rows[names[i]] = compare(app, wav(refFile(names[i])), true);
    }
    if (p.onlyPart === undefined) {
      let app = f32(r.satb.b64);
      if (ctxRate !== 16000) app = Float32Array.from(resamplePoly(app, 16000, ctxRate));
      rows.all_parts_fitted_gain = compare(app, wav(refFile('satb')), true);
      rows.all_parts_no_gain_fit = compare(app, wav(refFile('satb')), false);
      // All Parts versus the sum of the four parts rendered alone.
      const sum = new Float32Array(app.length);
      for (const part of Object.values(r.parts)) { const a = f32(part.b64); for (let k = 0; k < sum.length; k++) sum[k] += a[k]; }
      let worst = 0;
      const all = f32(r.satb.b64);
      for (let k = 0; k < all.length; k++) worst = Math.max(worst, Math.abs(all[k] - sum[k]));
      rows.allParts_minus_sumOfParts_maxAbs = worst;
    }
  }
  report[p.id] = { choices: compareChoices(p.id, r.choices), seconds: r.seconds, notes: r.notes, ctxRate, prepareMsAllParts: Math.round(r.satb.prepareMs), offlineRenderMs: Math.round(r.satb.renderMs), missed: r.satb.missed, stats: r.satb.stats, rows };
}
writeFileSync(outFile, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1).slice(0, 6000));
// Raw renders for the listening page and spectral analysis.
if (process.env.DUMP_DIR) for (const p of PASSAGES) {
  const r = results[p.id];
  const names = ['soprano', 'alto', 'tenor', 'bass'];
  for (const [i, part] of Object.entries(r.parts)) writeFileSync(path.join(process.env.DUMP_DIR, `${p.id}__${names[i]}.f32`), Buffer.from(part.b64, 'base64'));
  if (p.onlyPart === undefined) writeFileSync(path.join(process.env.DUMP_DIR, `${p.id}__satb.f32`), Buffer.from(r.satb.b64, 'base64'));
}
