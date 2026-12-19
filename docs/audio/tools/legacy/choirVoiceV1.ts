// Choir Voice prototype (D-105): an in-house formant synthesiser, vowel only, no lyrics.
// Loaded with `import('./choirVoice.ts')` the first time Choir Voice is chosen (D-013 style lazy load).
//
// Signal path per part:   note: sawtooth -> envelope -> stop gain -> [part bank input]
//                         bank:  input -> anti-resonance (peaking) -> 5 parallel band-pass -> output -> part gain
// The bank (one per part, shared by all of its notes) is the vocal tract; the sawtooth is the glottal source.
// Pitch is the oscillator frequency, so it is exact apart from vibrato and a tiny fixed per-note offset.
//
// Formant data: Csound manual, Appendix D "Formant Values" (https://csound.com/docs/manual/MiscFormants.html),
// tables for bass, tenor, alto and soprano, vowels "a" (Ah) and "u" (Oo). Frequency (Hz), amplitude (dB) and
// bandwidth (Hz) of f1..f5 are copied unchanged. The page states no licence; the values are measurements.
// "Mm" is not in that table. It is our own nasal model, see NASAL_MM below.
import type { NoteHandle } from '../../../../src/audio/synthesiser.ts';
import type { ChoirVowel } from '../../../../src/audio/types.ts';

export type VoiceType = 'bass' | 'tenor' | 'alto' | 'soprano';
export const VOICE_TYPES: readonly VoiceType[] = ['bass', 'tenor', 'alto', 'soprano'];

export interface FormantSet {
  /** Centre frequencies of f1..f5, Hz. */
  freq: readonly number[];
  /** Amplitude of each formant relative to f1, dB. */
  db: readonly number[];
  /** Bandwidth of each formant, Hz. */
  bw: readonly number[];
}

export interface VowelModel extends FormantSet {
  /** Anti-resonance (a notch) applied before the formants: centre Hz and depth dB (0 = none). */
  zero: { freq: number; q: number; db: number };
}

const NO_ZERO = { freq: 1200, q: 1.5, db: 0 } as const;

/** Csound manual, Appendix D, tables D.1-D.25 (bass, tenor, alto, soprano; a and u). */
export const CSOUND_FORMANTS: Record<VoiceType, { ah: FormantSet; oo: FormantSet }> = {
  bass: {
    ah: { freq: [600, 1040, 2250, 2450, 2750], db: [0, -7, -9, -9, -20], bw: [60, 70, 110, 120, 130] },
    oo: { freq: [350, 600, 2400, 2675, 2950], db: [0, -20, -32, -28, -36], bw: [40, 80, 100, 120, 120] },
  },
  tenor: {
    ah: { freq: [650, 1080, 2650, 2900, 3250], db: [0, -6, -7, -8, -22], bw: [80, 90, 120, 130, 140] },
    oo: { freq: [350, 600, 2700, 2900, 3300], db: [0, -20, -17, -14, -26], bw: [40, 60, 100, 120, 120] },
  },
  alto: {
    ah: { freq: [800, 1150, 2800, 3500, 4950], db: [0, -4, -20, -36, -60], bw: [80, 90, 120, 130, 140] },
    oo: { freq: [325, 700, 2530, 3500, 4950], db: [0, -12, -30, -40, -64], bw: [50, 60, 170, 180, 200] },
  },
  soprano: {
    ah: { freq: [800, 1150, 2900, 3900, 4950], db: [0, -6, -32, -20, -50], bw: [80, 90, 120, 130, 140] },
    oo: { freq: [325, 700, 2700, 3800, 4950], db: [0, -16, -35, -40, -60], bw: [50, 60, 170, 180, 200] },
  },
};

/**
 * "Mm" (closed lips, sound through the nose). Our own design, not from a table, and not yet checked by
 * listening. Features taken from the nasal-murmur literature as commonly described (one low, narrow
 * resonance, damped upper formants, an anti-resonance in the 1-1.5 kHz region):
 * - f1 270 Hz, 60 Hz wide: the low nasal resonance (merges the oral f1 and the nasal pole near 250 Hz, since
 *   the bank has five bands only);
 * - f2-f5 at 1000 / 2200 / 3200 / 4300 Hz, wide and 22-50 dB down: the closed mouth damps them;
 * - a 1200 Hz peaking cut of -18 dB (Q 1.5) in front of the bank stands in for the zero.
 * The same model is used for all four voice types.
 */
export const NASAL_MM: VowelModel = {
  freq: [270, 1000, 2200, 3200, 4300],
  db: [0, -22, -32, -40, -50],
  bw: [60, 150, 200, 250, 300],
  zero: { freq: 1200, q: 1.5, db: -18 },
};

export function vowelModel(voice: VoiceType, vowel: ChoirVowel): VowelModel {
  if (vowel === 'mm') return NASAL_MM;
  return { ...CSOUND_FORMANTS[voice][vowel], zero: NO_ZERO };
}

/**
 * Loudness. A sawtooth through a formant bank is louder or quieter depending on where its harmonics fall
 * relative to the formants, so a fixed gain would make some pitches several dB off. predictedRms() sums the
 * harmonics of the sawtooth (amplitude 2/(pi k)) through the bank's analogue response and each note is scaled
 * to TARGET_RMS. Measured in Chromium (OfflineAudioContext, sustained notes) the result is about 1.4 dB below the
 * Synth voice (RMS 0.144 before the master gain), which leaves headroom for four parts and chords. The scale is
 * capped, so a note far above the formants is not boosted without limit.
 */
export const TARGET_RMS = 0.15;
export const MAX_SCALE = 8;

type Complex = [number, number];
const cmul = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a: Complex, b: Complex): Complex => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};

/** Complex gain of the whole bank (zero filter, then the five weighted band-passes added) at `hz`. */
export function bankResponse(model: VowelModel, hz: number): Complex {
  let zero: Complex = [1, 0];
  if (model.zero.db !== 0) {
    // Analogue peaking filter: (s^2 + s A/Q + 1) / (s^2 + s/(A Q) + 1), A = 10^(dB/40), s = j w / w0.
    const a = Math.pow(10, model.zero.db / 40);
    const w = hz / model.zero.freq;
    zero = cdiv([1 - w * w, (w * a) / model.zero.q], [1 - w * w, w / (a * model.zero.q)]);
  }
  let sumRe = 0;
  let sumIm = 0;
  model.freq.forEach((f0, i) => {
    const q = f0 / (model.bw[i] ?? 100);
    const w = hz / f0;
    const band = cdiv([0, w / q], [1 - w * w, w / q]);
    const g = Math.pow(10, (model.db[i] ?? -60) / 20);
    sumRe += g * band[0];
    sumIm += g * band[1];
  });
  return cmul(zero, [sumRe, sumIm]);
}

/** RMS of a unit sawtooth at `f0` through the bank, harmonics up to `limit` Hz. */
export function predictedRms(model: VowelModel, f0: number, limit: number): number {
  let power = 0;
  for (let k = 1; k * f0 < limit; k++) {
    const [re, im] = bankResponse(model, k * f0);
    const amp = 2 / (Math.PI * k);
    power += (amp * amp * (re * re + im * im)) / 2;
  }
  return Math.sqrt(power);
}

export function noteScale(model: VowelModel, f0: number, sampleRate: number): number {
  const rms = predictedRms(model, f0, sampleRate * 0.45);
  return rms > 0 ? Math.min(MAX_SCALE, TARGET_RMS / rms) : MAX_SCALE;
}

// ---- voice type of a part -------------------------------------------------------------------------------

export type SatbName = 'Soprano' | 'Alto' | 'Tenor' | 'Bass';

/**
 * Median pitch limits between the four types, Hz. A part is a bass below 160 Hz (E3), a tenor below 233 Hz
 * (A#3), an alto below 349 Hz (F4), else a soprano. Judged from usual SATB ranges, not measured on a corpus.
 */
export const RANGE_LIMITS = { bass: 160, tenor: 233, alto: 349 } as const;

export function voiceTypeFromMedian(frequencies: readonly number[]): VoiceType {
  if (frequencies.length === 0) return 'alto';
  const sorted = [...frequencies].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  if (median < RANGE_LIMITS.bass) return 'bass';
  if (median < RANGE_LIMITS.tenor) return 'tenor';
  if (median < RANGE_LIMITS.alto) return 'alto';
  return 'soprano';
}

/** The part's identified SATB voice when there is one (D-043), else its median pitch. */
export function chooseVoiceType(satb: SatbName | null | undefined, frequencies: readonly number[]): VoiceType {
  switch (satb) {
    case 'Soprano':
      return 'soprano';
    case 'Alto':
      return 'alto';
    case 'Tenor':
      return 'tenor';
    case 'Bass':
      return 'bass';
    default:
      return voiceTypeFromMedian(frequencies);
  }
}

// ---- envelope --------------------------------------------------------------------------------------------

/** Raised-cosine attack and release: smooth, no instantaneous step, zero slope at both ends. */
export const ATTACK = 0.05;
/** The release ends at the written end of the note (so the D-094 gap before a repeated note stays silent). */
export const RELEASE = 0.08;
/**
 * Where a note starts at the written end of the previous note of the same part (a legato join), that note is
 * not released inside its own length: its fade is moved to start with the new note's attack and equal to it, so
 * the two cross over at a constant summed level, as in the Synth and Pipe Organ voices. Without this every
 * legato join dipped about 30 dB (measured). A rest or a repeated-note gap (D-094) keeps the release ending
 * at the written end. Notes that start within this many seconds of each other's end count as joined.
 */
export const JOIN_TOLERANCE = 0.002;
/** The attack and release share at most this fraction of a note each, so short notes still have a shape. */
const MAX_SHARE = 0.45;
const CURVE_POINTS = 32;
/** Notes shorter than this are not sounded: they are inaudible and a curve needs a positive duration. */
const MIN_DURATION = 0.006;

export function envelopeTimes(duration: number): { attack: number; release: number } {
  return { attack: Math.min(ATTACK, duration * MAX_SHARE), release: Math.min(RELEASE, duration * MAX_SHARE) };
}

function makeCurve(rising: boolean): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(CURVE_POINTS);
  for (let i = 0; i < CURVE_POINTS; i++) {
    const x = i / (CURVE_POINTS - 1);
    const up = 0.5 - 0.5 * Math.cos(Math.PI * x);
    curve[i] = rising ? up : 1 - up;
  }
  return curve;
}
const ATTACK_CURVE = makeCurve(true);
const RELEASE_CURVE = makeCurve(false);

// ---- vibrato and per-note variation ----------------------------------------------------------------------

/** Vibrato peak depth in cents, delayed onset, and the LFO rate of each part (Hz, 5.0-5.5). */
export const VIBRATO_CENTS = 6;
export const VIBRATO_DELAY = 0.2;
export const VIBRATO_RAMP = 0.3;
const VIBRATO_RATES = [5.0, 5.25, 5.5, 5.1, 5.35, 5.45];
/** Largest fixed pitch offset of a note, cents. Small enough to leave the pitch error far below 5 cents. */
export const JITTER_CENTS = 1.5;
/** Notes sounding or scheduled at once above which new ones are skipped (a CPU guard; 4 parts need about 24). */
export const MAX_VOICES = 48;
/** Time constant of retuning the bank when the vowel changes. */
const RETUNE = 0.03;
/** Time constant of the quick fade used when a note is stopped early. */
const STOP_FADE = 0.012;
/** The oscillator runs this long after the point where its envelope is silent. */
const STOP_PAD = 0.02;

/** Deterministic value in [0, 1) from three numbers, so a given note always gets the same variation. */
export function noteHash(partIndex: number, startTime: number, frequency: number): number {
  let h = Math.imul(partIndex + 1, 0x9e3779b1) ^ Math.imul(Math.round(startTime * 1000), 0x85ebca6b) ^ Math.imul(Math.round(frequency * 100), 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// ---- the bank ----------------------------------------------------------------------------------------------

interface Bank {
  input: GainNode;
  zero: BiquadFilterNode;
  bands: BiquadFilterNode[];
  bandGains: GainNode[];
  output: GainNode;
  lfo: OscillatorNode;
  lfoOut: GainNode;
  voiceType: VoiceType;
}

interface PendingNote {
  /** Written end of the note. */
  end: number;
  /** Time its own release would start. */
  releaseAt: number;
  envelope: GainNode;
  oscillator: OscillatorNode;
  live: { end: number };
}

export interface ChoirVoice {
  play(partIndex: number, frequency: number, startTime: number, duration: number): NoteHandle;
  setVowel(vowel: ChoirVowel): void;
  /** Counts for tests and the audio checks. */
  stats(): { nodes: number; banks: number; skipped: number };
  dispose(): void;
}

const dbToGain = (db: number): number => Math.pow(10, db / 20);

/**
 * Builds one bank per destination (the engine's per-part gain nodes), so Solo, My Part and the practice mix act
 * on the voice exactly as they do on the other instruments. `voiceTypes[i]` picks the formant table of part i.
 */
export function createChoirVoice(
  ctx: BaseAudioContext,
  destinations: readonly AudioNode[],
  voiceTypes: readonly VoiceType[],
  initialVowel: ChoirVowel,
): ChoirVoice {
  let vowel = initialVowel;
  let skipped = 0;
  let nodes = 0;
  let live: { end: number }[] = [];
  /** Notes whose release has not started yet, per part, so a legato join can still move it. */
  const pending: PendingNote[][] = destinations.map(() => []);
  const banks: Bank[] = [];
  const make = <T extends AudioNode>(node: T): T => {
    nodes += 1;
    return node;
  };

  function tune(bank: Bank, immediate: boolean): void {
    const model = vowelModel(bank.voiceType, vowel);
    const at = ctx.currentTime;
    const set = (param: AudioParam, value: number): void => {
      if (immediate) param.value = value;
      else param.setTargetAtTime(value, at, RETUNE);
    };
    set(bank.zero.frequency, model.zero.freq);
    set(bank.zero.gain, model.zero.db);
    bank.bands.forEach((band, i) => {
      const f = model.freq[i] ?? 1000;
      set(band.frequency, f);
      set(band.Q, f / (model.bw[i] ?? 100));
    });
    bank.bandGains.forEach((gain, i) => set(gain.gain, dbToGain(model.db[i] ?? -60)));
  }

  destinations.forEach((destination, index) => {
    const voiceType = voiceTypes[index] ?? 'alto';
    const input = make(ctx.createGain());
    const zero = make(ctx.createBiquadFilter());
    zero.type = 'peaking';
    zero.Q.value = NO_ZERO.q;
    const output = make(ctx.createGain());
    input.connect(zero);
    const bands: BiquadFilterNode[] = [];
    const bandGains: GainNode[] = [];
    for (let i = 0; i < 5; i++) {
      const band = make(ctx.createBiquadFilter());
      band.type = 'bandpass';
      const gain = make(ctx.createGain());
      zero.connect(band);
      band.connect(gain);
      gain.connect(output);
      bands.push(band);
      bandGains.push(gain);
    }
    output.connect(destination);
    // One vibrato oscillator per part: a singer's vibrato runs on across notes, and it costs no node per note.
    const lfo = make(ctx.createOscillator());
    lfo.type = 'sine';
    lfo.frequency.value = VIBRATO_RATES[index % VIBRATO_RATES.length] ?? 5.25;
    const lfoOut = make(ctx.createGain());
    lfoOut.gain.value = 1;
    lfo.connect(lfoOut);
    lfo.start();
    const bank: Bank = { input, zero, bands, bandGains, output, lfo, lfoOut, voiceType };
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
      const hash = noteHash(partIndex, startTime, frequency);
      const { attack, release } = envelopeTimes(duration);
      const end = startTime + duration;

      const oscillator = make(ctx.createOscillator());
      oscillator.type = 'sawtooth';
      oscillator.frequency.value = frequency;
      oscillator.detune.value = (hash * 2 - 1) * JITTER_CENTS;

      const depth = make(ctx.createGain());
      depth.gain.setValueAtTime(0, startTime);
      depth.gain.setValueAtTime(0, startTime + VIBRATO_DELAY);
      depth.gain.linearRampToValueAtTime(VIBRATO_CENTS, startTime + VIBRATO_DELAY + VIBRATO_RAMP);
      bank.lfoOut.connect(depth);
      depth.connect(oscillator.detune);

      const envelope = make(ctx.createGain());
      const killer = make(ctx.createGain());
      killer.gain.value = noteScale(vowelModel(bank.voiceType, vowel), frequency, ctx.sampleRate);
      envelope.gain.setValueAtTime(0, startTime);
      envelope.gain.setValueCurveAtTime(ATTACK_CURVE, startTime, attack);
      envelope.gain.setValueAtTime(1, startTime + attack);
      // Previous notes of the part that end here fade out over this note's attack instead of before it.
      for (let i = here.length - 1; i >= 0; i--) {
        const before = here[i];
        if (before === undefined || Math.abs(before.end - startTime) > JOIN_TOLERANCE) continue;
        before.envelope.gain.cancelScheduledValues(before.releaseAt);
        before.envelope.gain.setValueCurveAtTime(RELEASE_CURVE, startTime, attack);
        before.live.end = startTime + attack + STOP_PAD;
        try {
          before.oscillator.stop(before.live.end);
        } catch {
          // Already stopped; its release has finished.
        }
        here.splice(i, 1);
      }
      envelope.gain.setValueCurveAtTime(RELEASE_CURVE, end - release, release);

      oscillator.connect(envelope);
      envelope.connect(killer);
      killer.connect(bank.input);

      const entry = { end: end + STOP_PAD };
      oscillator.start(startTime);
      oscillator.stop(entry.end);
      live.push(entry);
      const record: PendingNote = { end, releaseAt: end - release, envelope, oscillator, live: entry };
      here.push(record);
      oscillator.onended = (): void => {
        try {
          bank.lfoOut.disconnect(depth);
        } catch {
          // Already disconnected.
        }
        oscillator.disconnect();
        depth.disconnect();
        envelope.disconnect();
        killer.disconnect();
      };

      return {
        get endTime(): number {
          return entry.end;
        },
        stop(when: number): void {
          // A stopped note must not be joined to later: its envelope is left alone from now on.
          const at = here.indexOf(record);
          if (at >= 0) here.splice(at, 1);
          killer.gain.setTargetAtTime(0, when, STOP_FADE);
          try {
            oscillator.stop(Math.min(entry.end, when + 0.1));
          } catch {
            // Already stopped.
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
        try {
          bank.lfo.stop();
        } catch {
          // Already stopped.
        }
        bank.lfo.disconnect();
        bank.lfoOut.disconnect();
        bank.output.disconnect();
        bank.input.disconnect();
      }
      banks.length = 0;
    },
  };
}
