// Offline rendering and signal analysis for the Choir Voice quality work. Runs in a browser page (it needs
// OfflineAudioContext) and imports the app's own audio modules, so what is rendered is what the app plays.
//
// Timing comes from the real scheduler (src/audio/scheduler.ts) driven by a fake clock, so note starts,
// durations and the repeated-note gap are exactly what Play schedules. Routing mirrors engine.ts: one gain
// node per part (partGains from mix.ts) -> master gain 0.8 -> destination.
import { createScheduler } from '/src/audio/scheduler.ts';
import { partGains } from '/src/audio/mix.ts';
import { playNote } from '/src/audio/synthesiser.ts';
import { playOrganNote } from '/src/audio/organ.ts';
import * as choirNow from '/src/audio/choirVoice.ts';
import * as choirV2 from '/src/audio/choirVoice2.ts';
import * as choirSamples from '/src/audio/choirSamples.ts';
import * as choirV1 from '/docs/audio/tools/legacy/choirVoiceV1.ts';

export const MASTER_GAIN = 0.8; // engine.ts MASTER_GAIN

/** Where the Choir Samples file comes from. The listening page replaces `load` (it embeds the file, see listen-entry.js). */
export const sampleSource = { load: async () => (await fetch('/audio/choir-samples/choir-samples.bin')).arrayBuffer() };
export const SATB = ['Soprano', 'Alto', 'Tenor', 'Bass'];

/** Notes as the engine's scheduler would hand them to its sink, from beat `fromBeat` for `seconds`. */
export function collectNotes(timeline, { tempo = 72, fromBeat = 0, seconds = 8 } = {}) {
  let now = 0;
  const notes = [];
  const timers = [];
  const scheduler = createScheduler({
    timeline,
    clock: { now: () => now },
    sink: { schedule: (n) => notes.push(n), cancelAll: () => undefined },
    setTimer: (cb, ms) => { const h = { cb, at: now * 1000 + ms, live: true }; timers.push(h); return h; },
    clearTimer: (h) => { if (h && typeof h === 'object') h.live = false; },
    tempo,
  });
  scheduler.play(fromBeat);
  const origin = 0.05; // the scheduler's startDelay: notes start at 0.05 s
  while (now < seconds + origin + 0.5) {
    now += 0.005;
    for (const t of timers) if (t.live && t.at <= now * 1000) { t.live = false; t.cb(); }
  }
  scheduler.stop();
  return notes
    .map((n) => ({ ...n, startTime: n.startTime - origin }))
    .filter((n) => n.startTime < seconds)
    .map((n) => ({ ...n, duration: Math.min(n.duration, seconds - n.startTime) }));
}

/** 'synth' | 'organ' | 'choir-now' | 'choir-v1' | 'choir-v2' | 'choir-samples'. Returns mono Float32Array. */
export async function render({ instrument, notes, partVoices, parts = null, myPart = null, vowel = 'ah', sampleRate = 44100, seconds, tailSeconds = 0.6, choirOptions }) {
  const partCount = partVoices.length;
  const length = Math.ceil((seconds + tailSeconds) * sampleRate);
  const ctx = new OfflineAudioContext(1, length, sampleRate);
  const master = ctx.createGain();
  master.gain.value = MASTER_GAIN;
  master.connect(ctx.destination);
  const states = partVoices.map((_, i) => ({ soloed: parts !== null && parts.length > 0 && parts.includes(i) }));
  const gains = partGains(states, myPart);
  const nodes = gains.map((g) => {
    const n = ctx.createGain();
    n.gain.value = g;
    n.connect(master);
    return n;
  });
  const shifted = notes.map((n) => ({ ...n }));
  if (instrument === 'synth') for (const n of shifted) playNote(ctx, nodes[n.partIndex], n.frequency, n.startTime + 0.02, n.duration);
  else if (instrument === 'organ') for (const n of shifted) playOrganNote(ctx, nodes[n.partIndex], n.frequency, n.startTime + 0.02, n.duration);
  else {
    if (instrument === 'choir-samples') await choirSamples.loadChoirSamples(() => sampleSource.load());
    const module = instrument === 'choir-v1' ? choirV1 : instrument === 'choir-v2' ? choirV2 : instrument === 'choir-samples' ? choirSamples : choirNow;
    const types = nodes.map((_, i) => module.chooseVoiceType(partVoices[i], notes.filter((n) => n.partIndex === i).map((n) => n.frequency)));
    const voice = choirOptions === undefined ? module.createChoirVoice(ctx, nodes, types, vowel) : module.createChoirVoice(ctx, nodes, types, vowel, choirOptions);
    for (const n of shifted) voice.play(n.partIndex, n.frequency, n.startTime + 0.02, n.duration);
  }
  const buffer = await ctx.startRendering();
  return buffer.getChannelData(0);
}

// ---- analysis -------------------------------------------------------------------------------------------

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = i + k + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/** Average power spectrum (Hann, 8192 points, 50% overlap) of the loud part of the signal. */
export function powerSpectrum(signal, sampleRate, size = 8192) {
  const half = size / 2;
  const acc = new Float64Array(half);
  const win = new Float64Array(size);
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  let frames = 0;
  for (let start = 0; start + size <= signal.length; start += half) {
    let e = 0;
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < size; i++) { const v = signal[start + i] * win[i]; re[i] = v; e += v * v; }
    if (e / size < 1e-7) continue; // skip silence
    fft(re, im);
    for (let k = 0; k < half; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
    frames++;
  }
  for (let k = 0; k < half; k++) acc[k] /= Math.max(frames, 1);
  return { power: acc, binHz: sampleRate / size, frames };
}

const BANDS = [['<250', 0, 250], ['250-500', 250, 500], ['500-1k', 500, 1000], ['1-2k', 1000, 2000], ['2-4k', 2000, 4000], ['4-8k', 4000, 8000], ['>8k', 8000, 24000]];

/** Time and spectral measurements of a rendered signal. Levels in dBFS, shares in percent of total power. */
export function analyse(signal, sampleRate) {
  let sum = 0, peak = 0, clipped = 0, active = 0, sumActive = 0;
  const win = Math.round(sampleRate * 0.05);
  for (let i = 0; i < signal.length; i++) {
    const a = Math.abs(signal[i]);
    sum += signal[i] * signal[i];
    if (a > peak) peak = a;
    if (a >= 0.999) clipped++;
  }
  // RMS over frames louder than -50 dBFS, so a silent tail does not lower the figure.
  for (let s = 0; s + win <= signal.length; s += win) {
    let e = 0;
    for (let i = 0; i < win; i++) e += signal[s + i] * signal[s + i];
    if (e / win > 1e-5) { active += win; sumActive += e; }
  }
  const rmsActive = active ? Math.sqrt(sumActive / active) : 0;
  const { power, binHz } = powerSpectrum(signal, sampleRate);
  let total = 0, centroidNum = 0;
  for (let k = 1; k < power.length; k++) { total += power[k]; centroidNum += power[k] * k * binHz; }
  const shares = {};
  for (const [name, lo, hi] of BANDS) {
    let p = 0;
    for (let k = Math.ceil(lo / binHz); k < power.length && k * binHz < hi; k++) p += power[k];
    shares[name] = +((100 * p) / total).toFixed(2);
  }
  // Spectral tilt: least-squares slope of the 1/3-octave band levels between 200 Hz and 6 kHz, dB per octave.
  const pts = [];
  for (let c = 200; c * 2 ** (1 / 6) <= 6000; c *= 2 ** (1 / 3)) {
    let p = 0, n = 0;
    for (let k = Math.ceil((c / 2 ** (1 / 6)) / binHz); k * binHz < c * 2 ** (1 / 6); k++) { p += power[k]; n++; }
    if (n) pts.push([Math.log2(c), 10 * Math.log10(p + 1e-20)]);
  }
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const tilt = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  return {
    rmsDbfs: +(20 * Math.log10(rmsActive + 1e-12)).toFixed(1),
    peakDbfs: +(20 * Math.log10(peak + 1e-12)).toFixed(1),
    crestDb: +(20 * Math.log10((peak + 1e-12) / (rmsActive + 1e-12))).toFixed(1),
    clippedSamples: clipped,
    centroidHz: Math.round(centroidNum / total),
    bandSharePct: shares,
    tiltDbPerOct: +tilt.toFixed(1),
  };
}

/** Largest sample-to-sample jump relative to the signal peak: a click or an abrupt note start shows as a spike. */
export function discontinuity(signal) {
  let peak = 0, maxStep = 0;
  for (let i = 1; i < signal.length; i++) {
    peak = Math.max(peak, Math.abs(signal[i]));
    maxStep = Math.max(maxStep, Math.abs(signal[i] - signal[i - 1]));
  }
  return +(maxStep / (peak || 1)).toFixed(3);
}

/** Level (dBFS RMS, 50 ms frames) at the instants of the given times, for dips at note joins. */
export function envelopeDb(signal, sampleRate, times, span = 0.03) {
  return times.map((t) => {
    const a = Math.max(0, Math.round((t - span / 2) * sampleRate)), b = Math.min(signal.length, Math.round((t + span / 2) * sampleRate));
    let e = 0;
    for (let i = a; i < b; i++) e += signal[i] * signal[i];
    return +(10 * Math.log10(e / Math.max(1, b - a) + 1e-14)).toFixed(1);
  });
}

/** 16-bit mono PCM WAV. */
export function wavBytes(signal, sampleRate, { peakTarget = null } = {}) {
  let gain = 1;
  if (peakTarget !== null) {
    let p = 0;
    for (const v of signal) p = Math.max(p, Math.abs(v));
    gain = p > 0 ? peakTarget / p : 1;
  }
  const out = new Uint8Array(44 + signal.length * 2);
  const dv = new DataView(out.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + signal.length * 2, true); w(8, 'WAVEfmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, signal.length * 2, true);
  for (let i = 0; i < signal.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, signal[i] * gain)) * 32767, true);
  return out;
}

/** Linear down-sampling with a short FIR low-pass, for small files (not for analysis). */
export function downsample(signal, from, to) {
  if (from === to) return signal;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(signal.length / ratio));
  const taps = 24;
  const cutoff = 0.45 / ratio;
  for (let i = 0; i < out.length; i++) {
    const c = i * ratio;
    let s = 0, wsum = 0;
    for (let t = -taps; t <= taps; t++) {
      const idx = Math.round(c) + t;
      if (idx < 0 || idx >= signal.length) continue;
      const x = idx - c;
      const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
      const win = 0.5 + 0.5 * Math.cos((Math.PI * (idx - c)) / (taps + 1));
      s += signal[idx] * sinc * win; wsum += sinc * win;
    }
    out[i] = wsum ? s / wsum : 0;
  }
  return out;
}
