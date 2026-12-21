// Choir Samples (experimental): Soprano, Alto, Tenor and Bass played from short recordings of people singing "ah",
// pitch-shifted by playback rate and looped for long notes. There is no oscillator anywhere in this instrument: the
// only audible sources are AudioBufferSourceNodes, one per sample layer of a sounding note.
//
// Source material: VocalSet, Wilkins, Seetharaman, Wahl and Pardo, ISMIR 2018, https://doi.org/10.5281/zenodo.1193957,
// licence Creative Commons Attribution 4.0 (CC BY 4.0). Held notes were cut from straight-tone scale and long-tone
// recordings of eight singers, made into seamless loops and stored as 4-bit IMA ADPCM at 22.05 kHz by
// docs/audio/tools/samples/build_samples.py. Attribution is in the app (choirSamplesCredit.ts, shown under the instrument selector) and in
// docs/audio/CHOIR-VOICE-SAMPLES-REPORT.md.
//
// Each part is two real singers (two layers). For a written note, each layer plays its nearest recorded pitch
// shifted to the exact frequency; a layer whose nearest sample is more than MAX_SHIFT_SEMITONES away is left out when
// another layer is within range. If none is, the nearest one is used anyway and the note is counted as out of range
// (stats().outOfRange), so a limit is never hidden.
import type { NoteHandle } from './synthesiser.ts';
import { noteHash, type ChoirVoice, type VoiceType } from './choirVoice.ts';

export { chooseVoiceType, voiceTypeFromMedian, VOICE_TYPES } from './choirVoice.ts';
export type { ChoirVoice, VoiceType } from './choirVoice.ts';

export { CHOIR_SAMPLES_CREDIT_TEXT, VOCALSET_URL, CC_BY_4_URL } from './choirSamplesCredit.ts';

/** Largest pitch shift applied to a recorded sample before the note is reported as out of range. */
export const MAX_SHIFT_SEMITONES = 3;
export const ATTACK = 0.07;
export const RELEASE = 0.12;
/** Share of the note length that the attack or release may take, so short notes keep a shape. */
const MAX_SHARE = 0.45;
export const LAYER_GAIN = 0.6;
export const MAX_VOICES = 24;
const MIN_DURATION = 0.006;
const STOP_FADE = 0.012;
const STOP_PAD = 0.03;

export const SAMPLE_CACHE_NAME = 'solfa-choir-samples-v1';
export const SAMPLE_PATH = 'audio/choir-samples/choir-samples.bin';

export interface SampleEntry {
  /** Measured pitch of the loop as a (fractional) MIDI note number. */
  readonly midi: number;
  readonly hz: number;
  readonly data: Float32Array;
}
export interface SampleLayer {
  readonly singer: string;
  /** Ascending by pitch. */
  readonly samples: readonly SampleEntry[];
}
export interface SampleSet {
  readonly rate: number;
  readonly voices: Readonly<Record<VoiceType, readonly SampleLayer[]>>;
}

// ---- file format: u32 header length, JSON header, ADPCM bytes ---------------------------------------------------------

const IMA_STEP = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173,
  190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
  2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818,
  18500, 20350, 22385, 24623, 27086, 29794, 32767,
];
const IMA_INDEX = [-1, -1, -1, -1, 2, 4, 6, 8];

/** 4-bit IMA ADPCM, low nibble first. The start state is stored with each loop so that its first samples are not a ramp from silence. */
export function adpcmDecode(bytes: Uint8Array, count: number, pred0 = 0, index0 = 0): Float32Array {
  const out = new Float32Array(count);
  let pred = pred0;
  let index = index0;
  for (let i = 0; i < count; i++) {
    const byte = bytes[i >> 1] ?? 0;
    const code = i & 1 ? byte >> 4 : byte & 15;
    const step = IMA_STEP[index] ?? 7;
    let diff = step >> 3;
    if (code & 4) diff += step;
    if (code & 2) diff += step >> 1;
    if (code & 1) diff += step >> 2;
    pred = Math.max(-32768, Math.min(32767, code & 8 ? pred - diff : pred + diff));
    index = Math.max(0, Math.min(88, index + (IMA_INDEX[code & 7] ?? 0)));
    out[i] = pred / 32768;
  }
  return out;
}

interface Header {
  version: number;
  rate: number;
  voices: Record<string, { singer: string; samples: { midi: number; hz: number; length: number; offset: number; bytes: number; pred?: number; idx?: number }[] }[]>;
}

/** Throws on a file that is not a valid sample set, so a damaged download never plays as noise. */
export function decodeChoirSamples(buffer: ArrayBuffer): SampleSet {
  const view = new DataView(buffer);
  if (buffer.byteLength < 8) throw new Error('Choir samples: file too short');
  const headerLength = view.getUint32(0, true);
  if (headerLength <= 0 || 4 + headerLength > buffer.byteLength) throw new Error('Choir samples: bad header length');
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as Header;
  if (header.version !== 1 || !(header.rate >= 8000)) throw new Error('Choir samples: unsupported version');
  const payload = new Uint8Array(buffer, 4 + headerLength);
  const voices = {} as Record<VoiceType, SampleLayer[]>;
  for (const type of ['soprano', 'alto', 'tenor', 'bass'] as const) {
    const layers = header.voices[type];
    if (layers === undefined || layers.length === 0) throw new Error(`Choir samples: no ${type} layers`);
    voices[type] = layers.map((layer) => ({
      singer: layer.singer,
      samples: layer.samples
        .map((s) => {
          if (s.offset < 0 || s.offset + s.bytes > payload.length || s.length < 64 || s.bytes * 2 < s.length) throw new Error('Choir samples: bad sample bounds');
          return { midi: s.midi, hz: s.hz, data: adpcmDecode(payload.subarray(s.offset, s.offset + s.bytes), s.length, s.pred ?? 0, s.idx ?? 0) };
        })
        .sort((a, b) => a.midi - b.midi),
    }));
  }
  return { rate: header.rate, voices };
}

// ---- loading and caching ------------------------------------------------------------------------------------------

let current: SampleSet | null = null;
let loading: Promise<SampleSet> | null = null;

/** For tests and the listening page, which supply the data themselves. */
export function setChoirSamples(set: SampleSet | null): void {
  current = set;
}

export function sampleUrl(): string {
  return `${import.meta.env.BASE_URL}${SAMPLE_PATH}`;
}

/** Fetches the file once and keeps it in the Cache API (its own cache, so app updates leave it alone). */
async function fetchBytes(url: string): Promise<ArrayBuffer> {
  let store: Cache | null;
  try {
    store = typeof caches === 'undefined' ? null : await caches.open(SAMPLE_CACHE_NAME);
    const hit = await store?.match(url);
    if (hit !== undefined) return await hit.arrayBuffer();
  } catch {
    store = null;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Choir samples: HTTP ${response.status}`);
  if (store !== null) {
    try {
      await store.put(url, response.clone());
    } catch {
      // Storage full or refused: playback still works this visit.
    }
  }
  return response.arrayBuffer();
}

/** Loads and decodes the samples once. A failure is not remembered, so the next call tries again. */
export function loadChoirSamples(bytes: (url: string) => Promise<ArrayBuffer> = fetchBytes): Promise<SampleSet> {
  if (current !== null) return Promise.resolve(current);
  if (loading === null) {
    loading = bytes(sampleUrl()).then(
      (buffer) => {
        const set = decodeChoirSamples(buffer);
        current = set;
        loading = null;
        return set;
      },
      (error: unknown) => {
        loading = null;
        throw error instanceof Error ? error : new Error('Choir samples: load failed');
      },
    );
  }
  return loading;
}

// ---- playback -----------------------------------------------------------------------------------------------------------

const midiOf = (hz: number): number => 69 + 12 * Math.log2(hz / 440);

export interface LayerChoice {
  readonly layer: number;
  readonly sample: SampleEntry;
  /** Pitch shift in semitones (positive = the sample is played faster / higher). */
  readonly shift: number;
}

/** Nearest recorded pitch of each layer, within the limit when any layer can manage it. Pure, for tests and reports. */
export function chooseSamples(layers: readonly SampleLayer[], frequency: number): { choices: LayerChoice[]; outOfRange: boolean } {
  const target = midiOf(frequency);
  const nearest: LayerChoice[] = [];
  layers.forEach((layer, index) => {
    let best: SampleEntry | undefined;
    for (const sample of layer.samples) if (best === undefined || Math.abs(sample.midi - target) < Math.abs(best.midi - target)) best = sample;
    if (best !== undefined) nearest.push({ layer: index, sample: best, shift: target - best.midi });
  });
  const within = nearest.filter((c) => Math.abs(c.shift) <= MAX_SHIFT_SEMITONES);
  if (within.length > 0) return { choices: within, outOfRange: false };
  const closest = [...nearest].sort((a, b) => Math.abs(a.shift) - Math.abs(b.shift))[0];
  return { choices: closest === undefined ? [] : [closest], outOfRange: true };
}

interface Live {
  end: number;
}

/** A ChoirVoice whose stats also count notes that needed more than MAX_SHIFT_SEMITONES of shift. */
export interface SampleVoice extends ChoirVoice {
  stats(): { nodes: number; banks: number; skipped: number; outOfRange: number };
}

export function createChoirVoice(
  ctx: BaseAudioContext,
  destinations: readonly AudioNode[],
  // No vowel parameter: the recordings are all "ah". Callers may still pass one (the shared ChoirVoice signature).
  voiceTypes: readonly VoiceType[],
): SampleVoice {
  const set = current;
  if (set === null) throw new Error('Choir samples are not loaded');
  // One AudioBuffer per sample, created once for this context.
  const buffers = new Map<SampleEntry, AudioBuffer>();
  const bufferOf = (sample: SampleEntry): AudioBuffer => {
    let buffer = buffers.get(sample);
    if (buffer === undefined) {
      buffer = ctx.createBuffer(1, sample.data.length, set.rate);
      buffer.getChannelData(0).set(sample.data);
      buffers.set(sample, buffer);
    }
    return buffer;
  };
  let live: Live[] = [];
  let skipped = 0;
  let outOfRange = 0;
  let nodes = 0;
  let disposed = false;
  const make = <T extends AudioNode>(node: T): T => {
    nodes += 1;
    return node;
  };

  return {
    play(partIndex, frequency, startTime, duration): NoteHandle {
      const none: NoteHandle = { endTime: startTime, stop: () => undefined };
      const destination = destinations[partIndex];
      if (disposed || destination === undefined || duration < MIN_DURATION || !(frequency > 0)) return none;
      const now = ctx.currentTime;
      live = live.filter((n) => n.end > now);
      if (live.length >= MAX_VOICES) {
        skipped += 1;
        return none;
      }
      const layers = set.voices[voiceTypes[partIndex] ?? 'alto'];
      const { choices, outOfRange: beyond } = chooseSamples(layers, frequency);
      if (choices.length === 0) return none;
      if (beyond) outOfRange += 1;

      const attack = Math.min(ATTACK, duration * MAX_SHARE);
      const release = RELEASE;
      const end = startTime + duration;
      const level = LAYER_GAIN / Math.sqrt(choices.length);
      const envelope = make(ctx.createGain());
      envelope.gain.setValueAtTime(0, startTime);
      envelope.gain.linearRampToValueAtTime(level, startTime + attack);
      envelope.gain.setValueAtTime(level, end);
      envelope.gain.linearRampToValueAtTime(0, end + release);
      envelope.connect(destination);

      const entry: Live = { end: end + release + STOP_PAD };
      const sources: AudioBufferSourceNode[] = [];
      choices.forEach((choice, k) => {
        const source = make(ctx.createBufferSource());
        const buffer = bufferOf(choice.sample);
        source.buffer = buffer;
        source.loop = true;
        source.loopStart = 0;
        source.loopEnd = buffer.duration;
        // Exact pitch: the loop's measured pitch is moved to the written frequency. A hash-based change of at most
        // 0.1 % (1.7 cents) keeps repeated notes from being sample-identical.
        const wobble = (noteHash(partIndex + 11 * (k + 1), startTime, frequency) * 2 - 1) * 0.001;
        source.playbackRate.value = (frequency / choice.sample.hz) * (1 + wobble);
        // Start somewhere inside the loop, differently for each note and layer.
        const offset = noteHash(partIndex + 3 * (k + 1), frequency, startTime) * buffer.duration;
        source.connect(envelope);
        source.start(startTime, offset);
        source.stop(entry.end);
        sources.push(source);
      });
      live.push(entry);
      let remaining = sources.length;
      for (const source of sources) {
        source.onended = (): void => {
          source.disconnect();
          remaining -= 1;
          if (remaining === 0) envelope.disconnect();
        };
      }

      return {
        get endTime(): number {
          return entry.end;
        },
        stop(when: number): void {
          envelope.gain.cancelScheduledValues(when);
          envelope.gain.setTargetAtTime(0, when, STOP_FADE);
          for (const source of sources) {
            try {
              source.stop(Math.min(entry.end, when + 0.1));
            } catch {
              // Already stopped.
            }
          }
        },
      };
    },

    // The recordings are all "ah". The vowel control is not shown for this instrument.
    setVowel(): void {},

    stats: () => ({ nodes, banks: destinations.length, skipped, outOfRange }),

    dispose(): void {
      disposed = true;
      buffers.clear();
    },
  };
}
