// Choir Voice 2 (trial): a revised in-house formant synthesiser. It sits beside the original Choir
// Voice (choirVoice.ts, unchanged, the fallback) and shares its formant data, voice-type choice and envelope
// shape. What differs, and why (measured in docs/audio/CHOIR-VOICE-QUALITY-REPORT.md):
//
// 1. Vocal tract. The original summed five parallel BAND-PASS filters. A band-pass has no response at low
//    frequency, so the sung fundamental and the first harmonics were cut by 25-40 dB: a bass note sounded with
//    3.6 % of its energy below 250 Hz, every part had the same 700-800 Hz spectral centre, and the sound was
//    thin and nasal. Here the five formants are a CASCADE of second-order resonators (Web Audio `lowpass`
//    biquads with Q = f/bandwidth, the Klatt cascade), which is how an all-pole vocal tract behaves: the
//    fundamental and low harmonics pass at full level, each formant adds its own peak, and the relative formant
//    heights follow from the frequencies and bandwidths instead of from a separate dB table.
// 2. Ensemble. A part is three slightly detuned sawtooth voices (+-6 cents) with separate vibrato phases, not one
//    oscillator, so a part sounds like a few singers on one line. This is a small fixed spread, not a chorus
//    effect, and there is no reverb.
// 3. Loudness. Each note is scaled from the predicted RMS of the cascade (as the original did for its bank) to
//    a lower target, so four parts keep headroom: the original reached a master peak of -1.7 dBFS on a four-part
//    hymn, this one stays near -6 dBFS.
// Pitch is still the oscillator frequency, exact except for vibrato (5 cents) and a fixed offset of at most
// 1.5 cents per note. No sample files, no new dependency, nothing fetched at playback time.
import type { NoteHandle } from './synthesiser.ts';
import type { ChoirVowel } from './types.ts';
import {
  JOIN_TOLERANCE,
  MAX_VOICES,
  envelopeTimes,
  noteHash,
  vowelModel,
  type ChoirVoice,
  type VoiceType,
  type VowelModel,
} from './choirVoice.ts';

export { chooseVoiceType, voiceTypeFromMedian, VOICE_TYPES } from './choirVoice.ts';
export type { ChoirVoice, VoiceType } from './choirVoice.ts';

/** Predicted RMS of every note before the master gain. Chosen so the four-part hymn peaks near -6 dBFS (measured). */
export const TARGET_RMS = 0.11;
/** Level of the parallel "air" path (source above AIR_CORNER Hz, see the bank) relative to the unfiltered source. */
export const AIR_GAIN = 0.3;
export const AIR_CORNER = 3000;
export const MAX_SCALE = 12;
/** Voices per part and their fixed detune, in cents. */
export const ENSEMBLE_CENTS: readonly number[] = [-6, 0, 6];
/** Peak vibrato depth in cents, delay before it starts and its ramp. Slightly less than a soloist's. */
export const VIBRATO_CENTS = 5;
export const VIBRATO_DELAY = 0.25;
export const VIBRATO_RAMP = 0.35;
/** Vibrato rate of each part (Hz) and the factor that separates the voices of one part. */
const VIBRATO_RATES = [5.2, 5.5, 5.0, 5.35];
const VOICE_RATE_FACTORS = [0.94, 1, 1.07];
export const JITTER_CENTS = 1.5;

const ATTACK_CURVE_POINTS = 32;
const MIN_DURATION = 0.006;
const RETUNE = 0.03;
const STOP_FADE = 0.012;
const STOP_PAD = 0.02;
/** Partials above this fraction of the sample rate are not counted in the loudness prediction. */
const NYQUIST_FRACTION = 0.45;

type Complex = [number, number];
const cmul = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a: Complex, b: Complex): Complex => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};

/** Resonance of one formant as Web Audio's lowpass biquad wants it: Q in dB, 20 log10(f / bandwidth). */
export const resonanceDb = (freq: number, bandwidth: number): number => 20 * Math.log10(freq / bandwidth);

/** Complex gain of the whole tract (cascade of resonators, then the optional nasal cut) at `hz`. */
export function tractResponse(model: VowelModel, hz: number, limit = Infinity): Complex {
  let h: Complex = [1, 0];
  model.freq.forEach((f0, i) => {
    if (f0 > limit) return;
    const q = f0 / (model.bw[i] ?? 100);
    const w = hz / f0;
    // Analogue 2nd-order low-pass 1 / (1 - w^2 + j w / q), unity gain at DC, peak about q at w = 1.
    h = cmul(h, cdiv([1, 0], [1 - w * w, w / q]));
  });
  if (model.zero.db !== 0) {
    const a = Math.pow(10, model.zero.db / 40);
    const w = hz / model.zero.freq;
    h = cmul(h, cdiv([1 - w * w, (w * a) / model.zero.q], [1 - w * w, w / (a * model.zero.q)]));
  }
  return h;
}

/** RMS of a unit sawtooth at `f0` through the tract, harmonics up to `limit` Hz. */
export function predictedRms(model: VowelModel, f0: number, limit: number): number {
  let power = 0;
  for (let k = 1; k * f0 < limit; k++) {
    const [re, im] = tractResponse(model, k * f0, limit);
    const amp = 2 / (Math.PI * k);
    power += (amp * amp * (re * re + im * im)) / 2;
  }
  return Math.sqrt(power);
}

export function noteScale(model: VowelModel, f0: number, sampleRate: number): number {
  const rms = predictedRms(model, f0, sampleRate * NYQUIST_FRACTION);
  return rms > 0 ? Math.min(MAX_SCALE, TARGET_RMS / rms) : MAX_SCALE;
}

function makeCurve(rising: boolean): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(ATTACK_CURVE_POINTS);
  for (let i = 0; i < ATTACK_CURVE_POINTS; i++) {
    const x = i / (ATTACK_CURVE_POINTS - 1);
    const up = 0.5 - 0.5 * Math.cos(Math.PI * x);
    curve[i] = rising ? up : 1 - up;
  }
  return curve;
}
const ATTACK_CURVE = makeCurve(true);
const RELEASE_CURVE = makeCurve(false);

interface Bank {
  input: GainNode;
  resonators: BiquadFilterNode[];
  zero: BiquadFilterNode;
  output: GainNode;
  lfos: OscillatorNode[];
  lfoOuts: GainNode[];
  voiceType: VoiceType;
}

interface PendingNote {
  end: number;
  releaseAt: number;
  envelope: GainNode;
  oscillators: OscillatorNode[];
  live: { end: number };
}

/**
 * Upper formants (f3-f5) are widened by this factor. Their tabulated bandwidths (110-200 Hz) are narrower than
 * the spacing of the harmonics of a 300-400 Hz note, so a harmonic either hit a peak or missed it and the
 * brightness changed with every pitch. The wider peaks give the 2-4 kHz region (the "singer's formant" area)
 * a steady level.
 */
export const UPPER_BANDWIDTH_FACTOR = 2.2;

/** The Csound-table vowel with the wider upper formants. Frequencies are unchanged. */
export function tractModel(voice: VoiceType, vowel: ChoirVowel): VowelModel {
  const base = vowelModel(voice, vowel);
  return { ...base, bw: base.bw.map((b, i) => (i >= 2 ? b * UPPER_BANDWIDTH_FACTOR : b)) };
}

const NO_ZERO = { freq: 1200, q: 1.5, db: 0 } as const;

export function createChoirVoice(
  ctx: BaseAudioContext,
  destinations: readonly AudioNode[],
  voiceTypes: readonly VoiceType[],
  initialVowel: ChoirVowel,
  options: { cents?: readonly number[] } = {},
): ChoirVoice {
  const cents = options.cents ?? ENSEMBLE_CENTS;
  const limit = ctx.sampleRate * NYQUIST_FRACTION;
  let vowel = initialVowel;
  let skipped = 0;
  let nodes = 0;
  let live: { end: number }[] = [];
  const pending: PendingNote[][] = destinations.map(() => []);
  const banks: Bank[] = [];
  const make = <T extends AudioNode>(node: T): T => {
    nodes += 1;
    return node;
  };

  function tune(bank: Bank, immediate: boolean): void {
    const model = tractModel(bank.voiceType, vowel);
    const at = ctx.currentTime;
    const set = (param: AudioParam, value: number): void => {
      if (immediate) param.value = value;
      else param.setTargetAtTime(value, at, RETUNE);
    };
    bank.resonators.forEach((resonator, i) => {
      const f = Math.min(model.freq[i] ?? 1000, limit);
      set(resonator.frequency, f);
      set(resonator.Q, resonanceDb(f, model.bw[i] ?? 100));
    });
    set(bank.zero.frequency, model.zero.freq);
    set(bank.zero.gain, model.zero.db);
  }

  destinations.forEach((destination, index) => {
    const voiceType = voiceTypes[index] ?? 'alto';
    const input = make(ctx.createGain());
    const output = make(ctx.createGain());
    let previous: AudioNode = input;
    const resonators: BiquadFilterNode[] = [];
    for (let i = 0; i < 5; i++) {
      const resonator = make(ctx.createBiquadFilter());
      resonator.type = 'lowpass';
      previous.connect(resonator);
      previous = resonator;
      resonators.push(resonator);
    }
    const zero = make(ctx.createBiquadFilter());
    zero.type = 'peaking';
    zero.Q.value = NO_ZERO.q;
    previous.connect(zero);
    zero.connect(output);
    // Five cascaded resonators fall at 60 dB/octave above the fifth formant, which leaves nothing above about
    // 4 kHz and sounds muffled. A real voice keeps some high-frequency content (breath, glottal noise-like
    // detail), so a little of the source above 3 kHz bypasses the tract: a second-order high-pass, parallel.
    const air = make(ctx.createBiquadFilter());
    air.type = 'highpass';
    air.frequency.value = AIR_CORNER;
    air.Q.value = Math.SQRT1_2;
    const airGain = make(ctx.createGain());
    airGain.gain.value = AIR_GAIN;
    input.connect(air);
    air.connect(airGain);
    airGain.connect(output);
    output.connect(destination);
    const lfos: OscillatorNode[] = [];
    const lfoOuts: GainNode[] = [];
    cents.forEach((_, v) => {
      const lfo = make(ctx.createOscillator());
      lfo.type = 'sine';
      lfo.frequency.value = (VIBRATO_RATES[index % VIBRATO_RATES.length] ?? 5.25) * (VOICE_RATE_FACTORS[v % VOICE_RATE_FACTORS.length] ?? 1);
      const out = make(ctx.createGain());
      out.gain.value = 1;
      lfo.connect(out);
      lfo.start();
      lfos.push(lfo);
      lfoOuts.push(out);
    });
    const bank: Bank = { input, resonators, zero, output, lfos, lfoOuts, voiceType };
    tune(bank, true);
    banks.push(bank);
  });

  return {
    play(partIndex, frequency, startTime, duration): NoteHandle {
      const bank = banks[partIndex];
      const none: NoteHandle = { endTime: startTime, stop: () => undefined };
      if (bank === undefined || duration < MIN_DURATION) return none;
      const now = ctx.currentTime;
      live = live.filter((n) => n.end > now);
      const here = pending[partIndex] ?? [];
      const kept = here.filter((n) => n.releaseAt > now);
      here.length = 0;
      here.push(...kept);
      if (live.length >= MAX_VOICES) {
        skipped += 1;
        return none;
      }
      const { attack, release } = envelopeTimes(duration);
      const end = startTime + duration;

      const envelope = make(ctx.createGain());
      const killer = make(ctx.createGain());
      killer.gain.value = noteScale(tractModel(bank.voiceType, vowel), frequency, ctx.sampleRate) / Math.sqrt(cents.length);
      envelope.gain.setValueAtTime(0, startTime);
      envelope.gain.setValueCurveAtTime(ATTACK_CURVE, startTime, attack);
      envelope.gain.setValueAtTime(1, startTime + attack);
      for (let i = here.length - 1; i >= 0; i--) {
        const before = here[i];
        if (before === undefined || Math.abs(before.end - startTime) > JOIN_TOLERANCE) continue;
        before.envelope.gain.cancelScheduledValues(before.releaseAt);
        before.envelope.gain.setValueCurveAtTime(RELEASE_CURVE, startTime, attack);
        before.live.end = startTime + attack + STOP_PAD;
        for (const o of before.oscillators) {
          try {
            o.stop(before.live.end);
          } catch {
            // Already stopped.
          }
        }
        here.splice(i, 1);
      }
      envelope.gain.setValueCurveAtTime(RELEASE_CURVE, end - release, release);
      envelope.connect(killer);
      killer.connect(bank.input);

      const entry = { end: end + STOP_PAD };
      const oscillators: OscillatorNode[] = [];
      const depths: GainNode[] = [];
      cents.forEach((offset, v) => {
        const oscillator = make(ctx.createOscillator());
        oscillator.type = 'sawtooth';
        oscillator.frequency.value = frequency;
        oscillator.detune.value = offset + (noteHash(partIndex + 7 * (v + 1), startTime, frequency) * 2 - 1) * JITTER_CENTS;
        const depth = make(ctx.createGain());
        depth.gain.setValueAtTime(0, startTime);
        depth.gain.setValueAtTime(0, startTime + VIBRATO_DELAY);
        depth.gain.linearRampToValueAtTime(VIBRATO_CENTS, startTime + VIBRATO_DELAY + VIBRATO_RAMP);
        bank.lfoOuts[v]?.connect(depth);
        depth.connect(oscillator.detune);
        oscillator.connect(envelope);
        oscillator.start(startTime);
        oscillator.stop(entry.end);
        oscillators.push(oscillator);
        depths.push(depth);
      });
      live.push(entry);
      const record: PendingNote = { end, releaseAt: end - release, envelope, oscillators, live: entry };
      here.push(record);
      let remaining = oscillators.length;
      oscillators.forEach((oscillator, v) => {
        oscillator.onended = (): void => {
          const depth = depths[v];
          try {
            if (depth !== undefined) bank.lfoOuts[v]?.disconnect(depth);
          } catch {
            // Already disconnected.
          }
          oscillator.disconnect();
          depth?.disconnect();
          remaining -= 1;
          if (remaining > 0) return;
          envelope.disconnect();
          killer.disconnect();
        };
      });

      return {
        get endTime(): number {
          return entry.end;
        },
        stop(when: number): void {
          const at = here.indexOf(record);
          if (at >= 0) here.splice(at, 1);
          killer.gain.setTargetAtTime(0, when, STOP_FADE);
          for (const o of oscillators) {
            try {
              o.stop(Math.min(entry.end, when + 0.1));
            } catch {
              // Already stopped.
            }
          }
        },
      };
    },

    setVowel(next: ChoirVowel): void {
      vowel = next;
      for (const bank of banks) tune(bank, false);
    },

    stats: () => ({ nodes, banks: banks.length, skipped }),

    dispose(): void {
      for (const bank of banks) {
        for (const lfo of bank.lfos) {
          try {
            lfo.stop();
          } catch {
            // Already stopped.
          }
          lfo.disconnect();
        }
        for (const out of bank.lfoOuts) out.disconnect();
        bank.output.disconnect();
        bank.input.disconnect();
      }
      banks.length = 0;
    },
  };
}
