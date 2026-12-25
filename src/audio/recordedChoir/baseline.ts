// "Phrase (recorded transitions), baseline": the owner-approved recorded-choir renderer, ported from
// docs/audio/tools/recorded/ceiling.py (`build_voice(..., 'phrase')`, as run unchanged by phrase/render_baseline.py).
//
// This file is a faithful port, not a redesign. Constants, search order, random draws, fades, splices, level rule and
// every known weakness of the original are kept on purpose (owner decision, report section 13):
//   - a run of consecutive notes is taken from one recorded scale or arpeggio when its semitone steps match the hymn's
//     (within STEP_TOL, gap at most MAX_GAP, first note shifted by at most MAX_SHIFT); the longest run wins (greedy);
//   - every other note is an isolated recorded note whose pitch shift is NOT limited (large shifts are how the low alto
//     and low bass are "handled"); long notes are made by repeating whole pitch periods in splices of up to 0.12 s;
//   - no tempo handling, no repeated-note dips, no silent notes, no Viterbi search (those belong to the improved
//     engine, which the owner did not choose).
// Two singers per part, each with its own seed (1000 * part + 10 * singer + 7), summed.
//
// Differences from the Python original, all listed in the report: sample data come from `SourceAudio` (the shipped
// bank is 22.05 kHz and is upsampled on demand), and a note's audio is returned as a unit instead of being added
// into one long buffer, so that the app can schedule each unit as it plays.
import { PyRandom } from './pyRandom.ts';
import { rateShift } from './resamplePoly.ts';

export const SR = 44100;
/** Semitones allowed for the first note of a recorded run. Isolated notes ignore it (see above). */
export const MAX_SHIFT = 1.5;
/** Allowed mismatch, in semitones, between a recorded step and the hymn's step. */
export const STEP_TOL = 0.35;
/** Largest gap, in seconds, between two recorded notes that still counts as one connected run. */
export const MAX_GAP = 0.3;
/** Per-singer random onset offset, in seconds. */
export const JITTER = 0.012;

export type PartName = 'soprano' | 'alto' | 'tenor' | 'bass';
export const PART_NAMES: readonly PartName[] = ['soprano', 'alto', 'tenor', 'bass'];
/** The two recorded singers of each part (VocalSet ids), in the order the original uses them. */
export const SINGERS: Readonly<Record<PartName, readonly [string, string]>> = {
  soprano: ['f3', 'f1'],
  alto: ['f8', 'f5'],
  tenor: ['m9', 'm7'],
  bass: ['m3', 'm10'],
};

/** A held note of a recorded scale or arpeggio file (the original's `plat` record). Times are in seconds of the file. */
export interface PlatRecord {
  readonly file: string;
  /** Index of the note in its file. */
  readonly k: number;
  readonly start: number;
  readonly end: number;
  readonly midi: number;
}

/** Reads recorded audio at 44.1 kHz. `from` and `to` are sample indices of the file, like numpy slicing (clipped). */
export interface SourceAudio {
  slice(file: string, from: number, to: number): Float64Array;
}

export interface VoiceNote {
  /** Rounded MIDI note number. */
  readonly midi: number;
  readonly start: number;
  readonly duration: number;
}

export interface VoiceStat {
  shifts: number[];
  spliced: number;
  repeated: number;
  transitions: number;
  segments: [string, string][];
  notes: number;
}

/** One piece of a voice: where it starts (sample index at 44.1 kHz from the pass start) and which notes it covers. */
export interface VoiceUnit {
  readonly pos: number;
  readonly seg: Float64Array;
  readonly firstNote: number;
  readonly noteCount: number;
  readonly kind: 'phrase' | 'isolated';
  readonly file: string;
  /** Shift of this unit in semitones (the mean of the run's shifts for a phrase). */
  readonly shift: number;
}

/** Cooperative yield point (undefined) or a finished unit. */
export type VoiceStep = undefined | VoiceUnit;

// ---- small helpers that must behave like Python / numpy ----------------------------------------------------------------

/** Python's round(): ties go to the even integer. */
export function pyRound(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

/** numpy's pairwise summation (np.add.reduce over a contiguous float64 array). */
function pairwiseSum(a: readonly number[], lo: number, n: number): number {
  if (n < 8) {
    let res = 0;
    for (let i = 0; i < n; i++) res += a[lo + i] ?? 0;
    return res;
  }
  if (n <= 128) {
    const r = [0, 1, 2, 3, 4, 5, 6, 7].map((j) => a[lo + j] ?? 0);
    let i: number;
    for (i = 8; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] = (r[j] ?? 0) + (a[lo + i + j] ?? 0);
    let res = ((r[0] ?? 0) + (r[1] ?? 0) + ((r[2] ?? 0) + (r[3] ?? 0))) + ((r[4] ?? 0) + (r[5] ?? 0) + ((r[6] ?? 0) + (r[7] ?? 0)));
    for (; i < n; i++) res += a[lo + i] ?? 0;
    return res;
  }
  let n2 = Math.floor(n / 2);
  n2 -= n2 % 8;
  return pairwiseSum(a, lo, n2) + pairwiseSum(a, lo + n2, n - n2);
}
export const npMean = (a: readonly number[]): number => pairwiseSum(a, 0, a.length) / a.length;

const rms = (x: Float64Array): number => {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += (x[i] ?? 0) * (x[i] ?? 0);
  return Math.sqrt(s / x.length + 1e-20);
};

// ---- signal processing, line for line from ceiling.py -------------------------------------------------------------------

/**
 * Joins seg[:a] to seg[b:], b = a + delta, with a 3-period cross-fade. b is searched within one period of a + delta for
 * the best waveform match. delta > 0 removes material, delta < 0 repeats it. Returns the new segment and the change.
 */
function splice(seg: Float64Array, a: number, delta: number, period: number): [Float64Array, number] {
  const xf = pyRound(3 * period);
  const n = seg.length;
  if (a - xf < 0 || (a + delta - period - xf < 0 && delta < 0)) return [seg, 0];
  const bLo = Math.trunc(a + delta - period);
  const bHi = Math.trunc(a + delta + period);
  // Energy of the template and, by prefix sums, of every candidate window.
  let tt = 0;
  for (let i = 0; i < xf; i++) tt += (seg[a - xf + i] ?? 0) ** 2;
  const lo = Math.max(0, bLo - xf);
  const hi = Math.min(n, bHi);
  const prefix = new Float64Array(hi - lo + 1);
  for (let i = lo; i < hi; i++) prefix[i - lo + 1] = (prefix[i - lo] ?? 0) + (seg[i] ?? 0) ** 2;
  let best = -2;
  let bb = -1;
  const t = a - xf;
  const x4 = xf - (xf % 4);
  for (let b = bLo; b <= bHi; b++) {
    if (b - xf < 0 || b > n || b === a) continue;
    const o = b - xf;
    // Four partial sums: the summation order differs from numpy's BLAS by about 1e-16 relative, as every dot product does.
    let d0 = 0;
    let d1 = 0;
    let d2 = 0;
    let d3 = 0;
    let i = 0;
    for (; i < x4; i += 4) {
      d0 += seg[t + i]! * seg[o + i]!;
      d1 += seg[t + i + 1]! * seg[o + i + 1]!;
      d2 += seg[t + i + 2]! * seg[o + i + 2]!;
      d3 += seg[t + i + 3]! * seg[o + i + 3]!;
    }
    for (; i < xf; i++) d0 += seg[t + i]! * seg[o + i]!;
    const dot = d0 + d1 + (d2 + d3);
    const ww = (prefix[b - lo] ?? 0) - (prefix[o - lo] ?? 0);
    const c = dot / (Math.sqrt(tt * ww) + 1e-20);
    if (c > best) {
      best = c;
      bb = b;
    }
  }
  if (bb < 0) return [seg, 0];
  const out = new Float64Array(a - xf + xf + (n - bb));
  out.set(seg.subarray(0, a - xf), 0);
  const step = xf > 1 ? 1 / (xf - 1) : 0;
  for (let i = 0; i < xf; i++) {
    const f = i === xf - 1 && xf > 1 ? 1 : i * step;
    out[a - xf + i] = (seg[a - xf + i] ?? 0) * (1 - f) + (seg[bb - xf + i] ?? 0) * f;
  }
  out.set(seg.subarray(bb), a);
  return [out, bb - a];
}

/** Makes seg longer or shorter by `change` samples using splices inside [lo, hi], none larger than 0.12 s. */
function* fitRegion(seg: Float64Array, lo: number, hi: number, change: number, hz: number, stat: VoiceStat): Generator<VoiceStep, Float64Array> {
  const period = SR / hz;
  if (change === 0 || hi - lo < 8 * period) return seg;
  const step = Math.trunc(0.12 * SR);
  const k = Math.max(1, Math.ceil(Math.abs(change) / step));
  const per = pyRound(-change / k);
  for (let j = k; j > 0; j--) {
    const a = Math.trunc(lo + (j * (hi - lo)) / (k + 1));
    const [seg2, ch] = splice(seg, a, per, period);
    if (ch !== 0) {
      seg = seg2;
      stat.spliced += Math.abs(ch) / SR;
      if (ch < 0) stat.repeated += Math.abs(ch) / SR;
    }
    yield undefined;
  }
  return seg;
}

function fade(x: Float64Array, fadeIn: number, fadeOut: number): Float64Array {
  const y = Float64Array.from(x);
  const fin = Math.min(fadeIn, y.length >> 1);
  const fout = Math.min(fadeOut, y.length >> 1);
  for (let i = 0; i < fin; i++) y[i] = (y[i] ?? 0) * (0.5 - 0.5 * Math.cos((Math.PI * i) / fin));
  for (let i = 0; i < fout; i++) y[y.length - fout + i] = (y[y.length - fout + i] ?? 0) * (0.5 + 0.5 * Math.cos((Math.PI * i) / fout));
  return y;
}

/** Scales a segment so that its loudest 200 ms body has RMS 0.1 (one level for every singer and every source). */
function level(seg: Float64Array): Float64Array {
  const w = Math.trunc(0.2 * SR);
  let gain: number;
  if (seg.length < w) {
    gain = 0.1 / rms(seg);
  } else {
    let sum = 0;
    for (let i = 0; i < w; i++) sum += (seg[i] ?? 0) ** 2;
    let max = sum;
    for (let i = w; i < seg.length; i++) {
      sum += (seg[i] ?? 0) ** 2 - (seg[i - w] ?? 0) ** 2;
      if (sum > max) max = sum;
    }
    gain = 0.1 / Math.sqrt(max / w + 1e-20);
  }
  const out = new Float64Array(seg.length);
  for (let i = 0; i < seg.length; i++) out[i] = (seg[i] ?? 0) * gain;
  return out;
}

const hzOf = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** The singer's data the algorithm needs: its recorded notes in the original's order, and the file-grouped view. */
export class SingerBank {
  readonly byFile = new Map<string, PlatRecord[]>();
  readonly id: string;
  readonly plat: readonly PlatRecord[];
  readonly src: SourceAudio;
  constructor(id: string, plat: readonly PlatRecord[], src: SourceAudio) {
    this.id = id;
    this.plat = plat;
    this.src = src;
    for (const r of plat) {
      const list = this.byFile.get(r.file);
      if (list === undefined) this.byFile.set(r.file, [r]);
      else list.push(r);
    }
    for (const list of this.byFile.values()) list.sort((a, b) => a.k - b.k);
  }
}

function* isolatedNote(sg: SingerBank, t: number, d: number, rng: PyRandom, stat: VoiceStat): Generator<VoiceStep, Float64Array> {
  // Python's sorted() is stable and so is Array.prototype.sort.
  const cands = [...sg.plat].sort((p, q) => Math.abs(t - p.midi) - Math.abs(t - q.midi));
  const best = Math.abs(t - (cands[0]?.midi ?? 0));
  let pool = cands.filter((r) => Math.abs(t - r.midi) <= best + 0.3 && r.end - r.start >= 0.25).slice(0, 12);
  if (pool.length === 0) pool = cands.slice(0, 1);
  const rec = rng.choice(pool);
  const st = t - rec.midi;
  stat.shifts.push(Math.abs(st));
  const need = d + 0.12;
  const mid = (rec.start + rec.end) / 2;
  const take = need > 0 ? Math.min(rec.end - rec.start, need * 2 ** (st / 12)) : rec.end - rec.start;
  const a = mid - take / 2;
  const b = mid + take / 2;
  let seg = rateShift(sg.src.slice(rec.file, Math.trunc(a * SR), Math.trunc(b * SR)), st);
  const hz = hzOf(t);
  const want = Math.trunc(need * SR);
  if (seg.length !== want && seg.length > 0) {
    seg = yield* fitRegion(seg, Math.trunc(0.05 * SR), seg.length - Math.trunc(0.05 * SR), want - seg.length, hz, stat);
  }
  seg = level(seg);
  stat.segments.push([rec.file, 'isolated']);
  return fade(seg, Math.trunc(0.03 * SR), Math.trunc(0.1 * SR));
}

interface Chain {
  readonly length: number;
  readonly file: string;
  readonly index: number;
  readonly shift: number;
}

/** All runs that start at target note i, longest first (stable). */
function chains(sg: SingerBank, targets: readonly VoiceNote[], i: number, lim: number): Chain[] {
  const out: Chain[] = [];
  for (const [file, recs] of sg.byFile) {
    for (let ri = 0; ri < recs.length; ri++) {
      const r0 = recs[ri] as PlatRecord;
      const st = (targets[i] as VoiceNote).midi - r0.midi;
      if (Math.abs(st) > lim) continue;
      let len = 1;
      while (i + len < targets.length && ri + len < recs.length) {
        const prev = recs[ri + len - 1] as PlatRecord;
        const next = recs[ri + len] as PlatRecord;
        if (next.k !== prev.k + 1 || next.start - prev.end > MAX_GAP) break;
        if (Math.abs(next.midi - r0.midi - ((targets[i + len] as VoiceNote).midi - (targets[i] as VoiceNote).midi)) > STEP_TOL) break;
        len++;
      }
      out.push({ length: len, file, index: ri, shift: st });
    }
  }
  return out.sort((p, q) => q.length - p.length);
}

/**
 * Cuts the run's recording from its first note to its last, shifts it, and fits each note to its duration. The
 * transitions between the notes are left as recorded.
 */
function* phraseRun(sg: SingerBank, recs: readonly PlatRecord[], st: number, durs: readonly number[], stat: VoiceStat): Generator<VoiceStep, Float64Array> {
  const first = recs[0] as PlatRecord;
  const last = recs[recs.length - 1] as PlatRecord;
  const s0 = first.start;
  const e1 = last.end;
  let seg = rateShift(sg.src.slice(first.file, Math.trunc(s0 * SR), Math.trunc((e1 + 0.1) * SR)), st);
  const f = 2 ** (-st / 12);
  const bounds = recs.map((r) => [(r.start - s0) * f * SR, (r.end - s0) * f * SR] as const);
  const hz = hzOf(first.midi + st);
  for (let j = recs.length - 1; j >= 0; j--) {
    const gapPrev = j > 0 ? ((recs[j] as PlatRecord).start - (recs[j - 1] as PlatRecord).end) * f : 0;
    const gapNext = j + 1 < recs.length ? ((recs[j + 1] as PlatRecord).start - (recs[j] as PlatRecord).end) * f : 0.1 * f;
    let want = (durs[j] as number) - gapPrev / 2 - gapNext / 2;
    if (j === 0) want = (durs[j] as number) - gapNext / 2;
    const [b0, b1] = bounds[j] as readonly [number, number];
    const have = (b1 - b0) / SR;
    const lo = Math.trunc(b0 + 0.03 * SR);
    const hi = Math.trunc(b1 - 0.03 * SR);
    const newLen = Math.trunc(Math.max(want, 0.12) * SR);
    const change = newLen - Math.trunc(have * SR);
    seg = yield* fitRegion(seg, lo, hi, change, hz, stat);
  }
  for (let j = 0; j < recs.length; j++) stat.shifts.push(Math.abs(st));
  stat.transitions += recs.length - 1;
  stat.segments.push([first.file, `phrase x${recs.length}`]);
  return level(fade(seg, Math.trunc(0.03 * SR), Math.trunc(0.1 * SR)));
}

export const emptyStat = (notes: number): VoiceStat => ({ shifts: [], spliced: 0, repeated: 0, transitions: 0, segments: [], notes });

/** Seed of one singer's voice: the original uses the SATB index of the part and the singer's position in the pair. */
export const voiceSeed = (partIndexSatb: number, singer: number): number => 1000 * partIndexSatb + 10 * singer + 7;

/**
 * The baseline's `build_voice(sg, notes, 'phrase', seed)` as a generator. It yields `undefined` at points where a
 * caller may pause (after each splice) and each finished unit as soon as it is built. The original adds the units into
 * one buffer; `renderVoiceSync` below does the same for tests and for the fidelity comparison.
 */
export function* buildVoice(sg: SingerBank, notes: readonly VoiceNote[], seed: number, stat: VoiceStat): Generator<VoiceStep, void> {
  const rng = new PyRandom(seed);
  let i = 0;
  while (i < notes.length) {
    const target = notes[i] as VoiceNote;
    const cs = chains(sg, notes, i, MAX_SHIFT);
    if (cs.length > 0) {
      const top = (cs[0] as Chain).length;
      const pool = cs.filter((c) => c.length === top);
      const c = rng.choice(pool.slice(0, 6));
      if (c.length >= 2) {
        const recs = (sg.byFile.get(c.file) as PlatRecord[]).slice(c.index, c.index + c.length);
        const shift = npMean(recs.map((r, j) => (notes[i + j] as VoiceNote).midi - r.midi));
        const durs = recs.map((_, j) => (notes[i + j] as VoiceNote).duration);
        const seg = yield* phraseRun(sg, recs, shift, durs, stat);
        const pos = Math.max(0, Math.trunc((target.start + rng.uniform(-JITTER, JITTER)) * SR));
        yield { pos, seg, firstNote: i, noteCount: c.length, kind: 'phrase', file: c.file, shift };
        i += c.length;
        continue;
      }
    }
    const rec0 = stat.segments.length;
    const seg = yield* isolatedNote(sg, target.midi, target.duration, rng, stat);
    const pos = Math.max(0, Math.trunc((target.start + rng.uniform(-JITTER, JITTER)) * SR));
    yield { pos, seg, firstNote: i, noteCount: 1, kind: 'isolated', file: (stat.segments[rec0] as [string, string])[0], shift: stat.shifts[stat.shifts.length - 1] as number };
    i += 1;
  }
}

/** Runs the generator to the end and adds the units into one buffer of `length` samples, exactly like the original. */
export function renderVoiceSync(sg: SingerBank, notes: readonly VoiceNote[], seed: number, length: number): { signal: Float64Array; stat: VoiceStat; units: VoiceUnit[] } {
  const stat = emptyStat(notes.length);
  const signal = new Float64Array(length);
  const units: VoiceUnit[] = [];
  for (const step of buildVoice(sg, notes, seed, stat)) {
    if (step === undefined) continue;
    units.push(step);
    const n = Math.min(step.seg.length, length - step.pos);
    for (let i = 0; i < n; i++) signal[step.pos + i] = (signal[step.pos + i] ?? 0) + (step.seg[i] ?? 0);
  }
  return { signal, stat, units };
}
