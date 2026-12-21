// What does Chromium do to a 16 kHz AudioBuffer played in a 44.1 / 48 kHz context? Plays band-limited noise (0 to 7.5 kHz) and
// reports the gain per band and the energy that appears above 8 kHz (images), relative to the input. Used to decide whether the
// 16 kHz units need a compensation filter (report section 13).
import { launch } from '../pw.mjs';
const browser = await launch();
const page = await browser.newPage();
const res = await page.evaluate(async () => {
  const out = {};
  const N = 16000 * 8;
  // Noise made band-limited by building it from random-phase sines every 20 Hz up to 7.5 kHz.
  const x = new Float32Array(N);
  let seed = 1;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let f = 100; f <= 7500; f += 20) { const ph = rnd() * 2 * Math.PI; for (let i = 0; i < N; i++) x[i] += Math.sin(2 * Math.PI * f * i / 16000 + ph); }
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v)); for (let i = 0; i < N; i++) x[i] /= peak * 1.1;
  // Power per band by direct DFT at selected frequencies (cheap Goertzel).
  const power = (sig, fs, f) => { const w = 2 * Math.PI * f / fs; let re = 0, im = 0; for (let i = 0; i < sig.length; i++) { re += sig[i] * Math.cos(w * i); im -= sig[i] * Math.sin(w * i); } return (re * re + im * im) / sig.length; };
  const bands = [500, 1000, 2000, 3000, 4000, 5000, 6000, 7000];
  const images = [8500, 9500, 10500, 12000];
  const inP = bands.map((f) => power(x, 16000, f));
  for (const rate of [44100, 48000]) {
    const ctx = new OfflineAudioContext(1, rate * 7, rate);
    const b = ctx.createBuffer(1, N, 16000); b.getChannelData(0).set(x);
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0.1234567);
    const y = (await ctx.startRendering()).getChannelData(0).subarray(rate * 0.2, rate * 6.8);
    const x2 = x.subarray(16000 * 0.2, 16000 * 6.8);
    out[rate] = {
      gainDb: Object.fromEntries(bands.map((f, i) => [f, +(10 * Math.log10(power(y, rate, f) / power(x2, 16000, f))).toFixed(1)])),
      imageDbBelowInput: Object.fromEntries(images.map((f) => [f, +(10 * Math.log10(power(y, rate, f) / power(x2, 16000, 5000))).toFixed(1)])),
    };
  }
  return out;
});
console.log(JSON.stringify(res, null, 1));
await browser.close();
