// Measurements that say how "voice-like" a single sustained note is, and a spectrogram drawing. Runs in a browser
// page (canvas). Used by acappella.mjs to compare the app's instruments with a real recorded singer using the same
// code on both. These are signal measurements, not listening results.

/** Normalised autocorrelation pitch track: [{t, f0, r}] with r = periodicity 0..1 (1 = perfectly periodic). */
export function f0Track(signal, sr, { fmin = 70, fmax = 1200, frame = 0.046, hop = 0.01 } = {}) {
  const n = Math.round(frame * sr);
  const step = Math.round(hop * sr);
  const lagMin = Math.floor(sr / fmax);
  const lagMax = Math.min(n - 1, Math.ceil(sr / fmin));
  const out = [];
  const ac = new Float64Array(lagMax + 2);
  for (let s = 0; s + n + lagMax <= signal.length; s += step) {
    let e0 = 0;
    for (let i = 0; i < n; i++) e0 += signal[s + i] * signal[s + i];
    if (e0 / n < 1e-8) { out.push({ t: s / sr, f0: 0, r: 0 }); continue; }
    let best = -1, bestLag = 0;
    for (let lag = lagMin; lag <= lagMax; lag++) {
      let c = 0, e1 = 0;
      for (let i = 0; i < n; i++) { c += signal[s + i] * signal[s + i + lag]; e1 += signal[s + i + lag] * signal[s + i + lag]; }
      const r = c / Math.sqrt(e0 * e1 + 1e-20);
      ac[lag] = r;
      if (r > best) { best = r; bestLag = lag; }
    }
    // Prefer the shortest lag whose peak is close to the best one (avoids octave-down errors).
    for (let lag = lagMin + 1; lag < bestLag; lag++) {
      if (ac[lag] > 0.9 * best && ac[lag] >= ac[lag - 1] && ac[lag] >= ac[lag + 1]) { bestLag = lag; best = ac[lag]; break; }
    }
    const a = ac[bestLag - 1], b = ac[bestLag], c = ac[bestLag + 1];
    const denom = a - 2 * b + c;
    const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
    out.push({ t: s / sr, f0: sr / (bestLag + shift), r: Math.min(0.999, best) });
  }
  return out;
}

const pct = (arr, p) => { const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };

/** Pitch movement and noisiness of the steady part (trim seconds from both ends of the sounding part). */
export function steadyMetrics(signal, sr, { trimStart = 0.6, trimEnd = 0.3 } = {}) {
  const track = f0Track(signal, sr).filter((p) => p.f0 > 0);
  if (track.length < 20) return null;
  const t0 = track[0].t, t1 = track[track.length - 1].t;
  const body = track.filter((p) => p.t >= t0 + trimStart && p.t <= t1 - trimEnd && p.r > 0.5);
  if (body.length < 10) return null;
  const med = pct(body.map((p) => p.f0), 50);
  const cents = body.map((p) => 1200 * Math.log2(p.f0 / med));
  const mean = cents.reduce((s, v) => s + v, 0) / cents.length;
  const std = Math.sqrt(cents.reduce((s, v) => s + (v - mean) ** 2, 0) / cents.length);
  // Fast roughness: frame-to-frame jump of the pitch track (cycle-to-cycle irregularity shows here, slow vibrato does not).
  let jump = 0;
  for (let i = 1; i < cents.length; i++) jump += (cents[i] - cents[i - 1]) ** 2;
  const rough = Math.sqrt(jump / (cents.length - 1) / 2);
  const hnr = body.map((p) => 10 * Math.log10(p.r / (1 - p.r)));
  // Vibrato rate: dominant period of the cents track (autocorrelation of the detrended track at 10 ms hop, 3-9 Hz).
  const x = cents.map((v) => v - mean);
  let bestR = 0, bestHz = 0;
  const e0 = x.reduce((s, v) => s + v * v, 0) + 1e-9;
  for (let lag = 11; lag <= 33; lag++) {
    let c = 0;
    for (let i = 0; i + lag < x.length; i++) c += x[i] * x[i + lag];
    if (c / e0 > bestR) { bestR = c / e0; bestHz = 100 / lag; }
  }
  return {
    medianHz: +med.toFixed(1),
    pitchStdCents: +std.toFixed(1),
    pitchP5toP95Cents: +(pct(cents, 95) - pct(cents, 5)).toFixed(1),
    frameJitterCents: +rough.toFixed(2),
    medianHnrDb: +pct(hnr, 50).toFixed(1),
    vibratoRateHz: bestR > 0.3 ? +bestHz.toFixed(1) : null,
  };
}

/** Time from 10 % to 90 % of the peak 10 ms RMS envelope, at the first rise, in milliseconds. */
export function onsetMs(signal, sr) {
  const w = Math.round(0.01 * sr);
  const env = [];
  for (let s = 0; s + w <= signal.length; s += w) {
    let e = 0;
    for (let i = 0; i < w; i++) e += signal[s + i] ** 2;
    env.push(Math.sqrt(e / w));
  }
  const peak = Math.max(...env.slice(0, Math.round(1.2 * 100)));
  const i10 = env.findIndex((v) => v > 0.1 * peak);
  const i90 = env.findIndex((v, i) => i >= i10 && v > 0.9 * peak);
  return i10 < 0 || i90 < 0 ? null : (i90 - i10) * 10;
}

function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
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

/** Log-magnitude spectrogram frames (dB) for 0..maxHz. */
export function stft(signal, sr, { size = 4096, hop = 0.02, maxHz = 6000 } = {}) {
  const step = Math.round(hop * sr);
  const bins = Math.floor((maxHz / sr) * size);
  const win = new Float64Array(size);
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  const frames = [];
  for (let s = 0; s + size <= signal.length; s += step) {
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = signal[s + i] * win[i];
    fftInPlace(re, im);
    const mag = new Float32Array(bins);
    for (let k = 0; k < bins; k++) mag[k] = 10 * Math.log10(re[k] * re[k] + im[k] * im[k] + 1e-12);
    frames.push(mag);
  }
  return { frames, binHz: sr / size, hopSec: hop };
}

/** Mean frame-to-frame change (dB) of the spectrum below 5 kHz over the steady part: 0 = a frozen spectrum. */
export function spectralMotionDb(signal, sr, { trimStart = 0.6, trimEnd = 0.3 } = {}) {
  const { frames, hopSec } = stft(signal, sr, { size: 2048, hop: 0.05, maxHz: 5000 });
  const a = Math.round(trimStart / hopSec), b = frames.length - Math.round(trimEnd / hopSec);
  let sum = 0, n = 0;
  for (let f = a + 1; f < b; f++) {
    const p = frames[f - 1], q = frames[f];
    let top = -1e9;
    for (const v of q) top = Math.max(top, v);
    let d = 0, c = 0;
    for (let k = 0; k < q.length; k++) if (q[k] > top - 40) { d += Math.abs(q[k] - p[k]); c++; }
    if (c) { sum += d / c; n++; }
  }
  return n ? +(sum / n).toFixed(2) : null;
}

/** Draws spectrograms (rows) of `items` [{label, signal, sr}] on one canvas and returns a PNG data URL. */
export function drawSpectrograms(items, { seconds = 3.2, maxHz = 5000, width = 640, rowHeight = 170 } = {}) {
  const canvas = document.createElement('canvas');
  const label = 22, pad = 36;
  canvas.width = width + pad;
  canvas.height = items.length * (rowHeight + label) + 4;
  const g = canvas.getContext('2d');
  g.fillStyle = '#111'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.font = '13px sans-serif';
  items.forEach((item, row) => {
    const y0 = row * (rowHeight + label) + label;
    const { frames, binHz, hopSec } = stft(item.signal, item.sr, { size: 4096, hop: 0.02, maxHz });
    let top = -1e9;
    for (const f of frames) for (const v of f) top = Math.max(top, v);
    const cols = Math.min(frames.length, Math.round(seconds / hopSec));
    const bins = frames[0].length;
    const img = g.createImageData(width, rowHeight);
    for (let x = 0; x < width; x++) {
      const f = frames[Math.min(cols - 1, Math.floor((x / width) * cols))];
      for (let y = 0; y < rowHeight; y++) {
        const k = Math.min(bins - 1, Math.floor(((rowHeight - 1 - y) / rowHeight) * bins));
        const v = Math.max(0, Math.min(1, (f[k] - (top - 70)) / 70));
        const i = (y * width + x) * 4;
        img.data[i] = 255 * Math.min(1, v * 2); img.data[i + 1] = 255 * Math.max(0, v * 2 - 0.7); img.data[i + 2] = 255 * (v < 0.5 ? v * 1.4 : 1 - v); img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, pad, y0);
    g.fillStyle = '#eee'; g.fillText(item.label, pad, y0 - 7);
    g.fillStyle = '#aaa'; g.font = '10px sans-serif';
    for (const hz of [0, 1000, 2000, 3000, 4000, 5000]) {
      if (hz > maxHz) continue;
      const y = y0 + rowHeight - (hz / maxHz) * rowHeight;
      g.fillText(hz === 0 ? '0' : `${hz / 1000}k`, 4, Math.min(y0 + rowHeight - 2, y + 4));
      g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(pad, y, width, 1); g.fillStyle = '#aaa';
    }
    g.font = '13px sans-serif';
    void binHz;
  });
  return canvas.toDataURL('image/png');
}
