// A port of scipy.signal.resample_poly (SciPy 1.17, default Kaiser window beta 5, zero padding) and of the rational
// approximation `Fraction(x).limit_denominator(400)` that the approved baseline uses to change pitch by resampling.
// Pure number crunching on Float64Array, no DOM, so it runs in tests, on the main thread and in a worker alike.

/** Zeroth-order modified Bessel function of the first kind (power series; exact to double precision for x <= 5). */
function besselI0(x: number): number {
  const q = (x * x) / 4;
  let term = 1;
  let sum = 1;
  for (let k = 1; k < 60; k++) {
    term *= q / (k * k);
    sum += term;
    if (term < sum * 1e-17) break;
  }
  return sum;
}

function sinc(x: number): number {
  // numpy: sin(pi * x) / (pi * x), with x == 0 replaced by 1e-20 (the result is 1).
  const y = Math.PI * (x === 0 ? 1e-20 : x);
  return Math.sin(y) / y;
}

/** scipy.signal.firwin(numtaps, cutoff, window=('kaiser', 5.0)): low-pass, unity gain at DC, symmetric Kaiser window. */
export function firwinKaiser(numtaps: number, cutoff: number, beta = 5): Float64Array {
  const h = new Float64Array(numtaps);
  const alpha = 0.5 * (numtaps - 1);
  const denom = besselI0(beta);
  let sum = 0;
  for (let n = 0; n < numtaps; n++) {
    const m = n - alpha;
    const r = alpha === 0 ? 0 : (n - alpha) / alpha;
    const w = besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / denom;
    const v = cutoff * sinc(cutoff * m) * w;
    h[n] = v;
    sum += v;
  }
  for (let n = 0; n < numtaps; n++) h[n] = (h[n] ?? 0) / sum;
  return h;
}

const filterCache = new Map<number, Float64Array>();

function filterFor(maxRate: number): Float64Array {
  let h = filterCache.get(maxRate);
  if (h === undefined) {
    h = firwinKaiser(2 * (10 * maxRate) + 1, 1 / maxRate);
    // The cache holds a few dozen filters of up to 8 001 taps (the distinct rational pitch ratios in use).
    if (filterCache.size > 64) filterCache.clear();
    filterCache.set(maxRate, h);
  }
  return h;
}

function gcd(a: number, b: number): number {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}

/** scipy.signal.resample_poly(x, up, down) with the default window and zero padding. */
export function resamplePoly(x: Float64Array | Float32Array, upIn: number, downIn: number): Float64Array {
  const g = gcd(upIn, downIn);
  const up = upIn / g;
  const down = downIn / g;
  if (up === 1 && down === 1) return Float64Array.from(x);
  const nIn = x.length;
  let nOut = nIn * up;
  nOut = Math.floor(nOut / down) + (nOut % down !== 0 ? 1 : 0);
  const maxRate = Math.max(up, down);
  const halfLen = 10 * maxRate;
  const base = filterFor(maxRate);
  const lenH = base.length;
  // h is scaled by `up`; the filter is zero-padded in front so that output samples fall on the filter centre.
  const prePad = down - (halfLen % down);
  const preRemove = Math.floor((halfLen + prePad) / down);
  const out = new Float64Array(nOut);
  for (let o = 0; o < nOut; o++) {
    const n = o + preRemove;
    // y[n] = sum_i x[i] * hpad[n*down - i*up], hpad[k] = up * h[k - prePad]
    const top = n * down - prePad; // index into h for i = 0
    // valid i: 0 <= top - i*up <= lenH - 1
    const iMin = Math.max(0, Math.ceil((top - (lenH - 1)) / up));
    const iMax = Math.min(nIn - 1, Math.floor(top / up));
    let acc = 0;
    let k = top - iMin * up;
    for (let i = iMin; i <= iMax; i++, k -= up) acc += (x[i] ?? 0) * (base[k] ?? 0);
    out[o] = acc * up;
  }
  return out;
}

/**
 * The part of `resamplePoly(S, up, down)` that a signal `x` contributes when it sits in a longer signal S at index `offset`
 * (S[offset + j] = x[j], zero elsewhere). The result is on the output grid of S: `first` is the index of its first sample.
 * Summing this over every unit of a voice gives the voice's `resamplePoly`, sample for sample (resampling is linear), so a unit
 * can be converted on its own and still land on the global 16 kHz grid that the approved files were written on.
 */
export function resamplePolyAt(x: Float64Array | Float32Array, upIn: number, downIn: number, offset: number): { first: number; samples: Float64Array } {
  const g = gcd(upIn, downIn);
  const up = upIn / g;
  const down = downIn / g;
  const nx = x.length;
  if (up === 1 && down === 1) return { first: offset, samples: Float64Array.from(x) };
  const maxRate = Math.max(up, down);
  const halfLen = 10 * maxRate;
  const base = filterFor(maxRate);
  const lenH = base.length;
  const prePad = down - (halfLen % down);
  const preRemove = Math.floor((halfLen + prePad) / down);
  const lo = Math.max(0, Math.ceil((prePad + offset * up) / down) - preRemove);
  const hi = Math.floor((prePad + offset * up + (nx - 1) * up + lenH - 1) / down) - preRemove;
  const out = new Float64Array(Math.max(0, hi - lo + 1));
  for (let o = lo; o <= hi; o++) {
    const top = (o + preRemove) * down - prePad - offset * up;
    const iMin = Math.max(0, Math.ceil((top - (lenH - 1)) / up));
    const iMax = Math.min(nx - 1, Math.floor(top / up));
    let acc = 0;
    let k = top - iMin * up;
    for (let i = iMin; i <= iMax; i++, k -= up) acc += (x[i] ?? 0) * (base[k] ?? 0);
    out[o - lo] = acc * up;
  }
  return { first: lo, samples: out };
}

// ---- Fraction(float).limit_denominator(max) ---------------------------------------------------------------------------

/** The exact value of a finite positive double as numerator / denominator (a power of two), like float.as_integer_ratio. */
function asIntegerRatio(value: number): [bigint, bigint] {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 0x7ffn);
  let mantissa = bits & 0xfffffffffffffn;
  let e: number;
  if (exponent === 0) {
    e = -1074;
  } else {
    mantissa |= 1n << 52n;
    e = exponent - 1075;
  }
  let num = mantissa;
  let den = 1n;
  if (e >= 0) num <<= BigInt(e);
  else den <<= BigInt(-e);
  // Reduce by the common power of two.
  while (num % 2n === 0n && den % 2n === 0n && den > 1n) {
    num >>= 1n;
    den >>= 1n;
  }
  return [num, den];
}

/** `Fraction(value).limit_denominator(maxDenominator)` as [numerator, denominator], following CPython's algorithm. */
export function limitDenominator(value: number, maxDenominator: number): [number, number] {
  const [selfNum, selfDen] = asIntegerRatio(value);
  const max = BigInt(maxDenominator);
  if (selfDen <= max) return [Number(selfNum), Number(selfDen)];
  let p0 = 0n;
  let q0 = 1n;
  let p1 = 1n;
  let q1 = 0n;
  let n = selfNum;
  let d = selfDen;
  for (;;) {
    const a = n / d;
    const q2 = q0 + a * q1;
    if (q2 > max) break;
    [p0, q0, p1, q1] = [p1, q1, p0 + a * p1, q2];
    [n, d] = [d, n - a * d];
  }
  const k = (max - q0) / q1;
  if (2n * d * (q0 + k * q1) <= selfDen) return [Number(p1), Number(q1)];
  return [Number(p0 + k * p1), Number(q0 + k * q1)];
}

/** The baseline's `rate_shift`: pitch change by `semitones` through resampling (duration changes with it, like a sampler). */
export function rateShift(x: Float64Array | Float32Array, semitones: number): Float64Array {
  const [num, den] = limitDenominator(2 ** (semitones / 12), 400);
  return resamplePoly(x, den, num);
}
