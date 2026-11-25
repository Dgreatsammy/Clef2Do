// Turns a mono recording into note events (D-065): frame-wise pitch, voicing gate, median
// smoothing, then segmentation with hysteresis so vibrato and drift do not create false notes.
import { detectPitch, frequencyToMidi } from './pitch.ts';

export interface NoteEvent {
  /** Seconds from the start of the recording. */
  startSec: number;
  endSec: number;
  /** Whole MIDI note number (60 = middle C). */
  midi: number;
  /** Median pitch of the note in MIDI units, before rounding. Shows how far the singer was off. */
  exactMidi: number;
}

export interface AnalyseOptions {
  /** 0..1. Higher accepts quieter and less clean sound. Default 0.5. */
  sensitivity?: number;
}

export interface Analysis {
  events: NoteEvent[];
  /** Seconds analysed. */
  durationSec: number;
  /** True when the recording had no frame loud and clear enough to be a note. */
  silent: boolean;
}

export const DEFAULT_SENSITIVITY = 0.5;
/** Analysis rate: recordings are reduced to about this many samples per second. */
const TARGET_RATE = 12000;
const WINDOW_SEC = 0.064;
const HOP_SEC = 0.01;
const MEDIAN_FRAMES = 5;
/** Pauses in voicing up to this many frames do not end a note (consonants, small glitches). */
const MAX_GAP_FRAMES = 4;
/** A new note starts only when the pitch has stayed this far from the note for REPLACE_FRAMES. */
const SPLIT_SEMITONES = 0.75;
const REPLACE_FRAMES = 5;
/** Notes shorter than this are noise or glitches. */
const MIN_NOTE_SEC = 0.08;
/** Frames at the start of a note are ignored when taking its pitch (singers scoop into notes). */
const ONSET_SKIP_FRAMES = 2;
const ABSOLUTE_MIN_RMS = 0.004;
/** Window of the loudness envelope used to find the dip between two sung syllables of one pitch (D-077). */
const ENVELOPE_WINDOW_SEC = 0.024;
/** A dip splits a note when it is at most this fraction of the quieter of the two peaks around it (6 dB). */
const DIP_RATIO = 0.5;
/** Frames on each side of a dip searched for the louder peak, and the frames a split part needs at least (0.2 s). Loudness tremolo of up to about +/-30% (quiet/loud ratio 0.54) at 4 to 7 Hz stays one note; deeper tremolo, about +/-40% and more, crosses the 6 dB threshold and splits into one note per swing (D-077). */
const DIP_REACH_FRAMES = 25;
const MIN_PART_FRAMES = 20;

/** Averages groups of samples (a crude low-pass and decimation); the mic signal is far above 5 kHz of use. */
export function downsample(samples: Float32Array, sampleRate: number): { data: Float32Array; rate: number } {
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
  if (factor === 1) return { data: samples, rate: sampleRate };
  const length = Math.floor(samples.length / factor);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let k = 0; k < factor; k++) sum += samples[i * factor + k]!;
    data[i] = sum / factor;
  }
  return { data, rate: sampleRate / factor };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

interface Settings {
  /** Frame loudness must reach this fraction of the loudest frame. */
  relativeGate: number;
  /** YIN clarity a voiced frame must reach. */
  minClarity: number;
}

function settingsFor(sensitivity: number): Settings {
  const s = Math.min(1, Math.max(0, sensitivity));
  return { relativeGate: 0.3 - 0.26 * s, minClarity: 0.92 - 0.3 * s };
}

/** Frame-wise pitch track: MIDI value per frame, or null where the frame is silent or unpitched. */
export function pitchTrack(samples: Float32Array, sampleRate: number, sensitivity: number): {
  track: (number | null)[];
  /** Loudness (RMS over a short window centred on each frame), for finding repeated notes. */
  level: Float32Array;
  hop: number;
  window: number;
  rate: number;
} {
  const { data, rate } = downsample(samples, sampleRate);
  const window = Math.round(WINDOW_SEC * rate);
  const hop = Math.max(1, Math.round(HOP_SEC * rate));
  const frames = data.length >= window ? Math.floor((data.length - window) / hop) + 1 : 0;
  const rms = new Float32Array(frames);
  let peak = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < window; i++) sum += data[base + i]! * data[base + i]!;
    rms[f] = Math.sqrt(sum / window);
    if (rms[f]! > peak) peak = rms[f]!;
  }
  const level = new Float32Array(frames);
  const short = Math.max(2, Math.round(ENVELOPE_WINDOW_SEC * rate));
  for (let f = 0; f < frames; f++) {
    const from = Math.max(0, f * hop + ((window - short) >> 1));
    const to = Math.min(data.length, from + short);
    let sum = 0;
    for (let i = from; i < to; i++) sum += data[i]! * data[i]!;
    level[f] = Math.sqrt(sum / Math.max(1, to - from));
  }
  const settings = settingsFor(sensitivity);
  const gate = Math.max(ABSOLUTE_MIN_RMS, peak * settings.relativeGate);
  const raw: (number | null)[] = new Array<number | null>(frames).fill(null);
  for (let f = 0; f < frames; f++) {
    if (rms[f]! < gate) continue;
    const estimate = detectPitch(data.subarray(f * hop, f * hop + window), rate);
    if (estimate !== null && estimate.clarity >= settings.minClarity) raw[f] = frequencyToMidi(estimate.frequency);
  }
  // Median smoothing over voiced neighbours removes single-frame octave or harmonic slips.
  const half = MEDIAN_FRAMES >> 1;
  const track: (number | null)[] = raw.map((value, f) => {
    if (value === null) return null;
    const near: number[] = [];
    for (let k = Math.max(0, f - half); k <= Math.min(frames - 1, f + half); k++) {
      const v = raw[k];
      if (v !== null && v !== undefined && Math.abs(v - value) < 14) near.push(v);
    }
    return near.length >= 2 ? median(near) : null;
  });
  return { track, level, hop, window, rate };
}

/**
 * Frame indices inside [first, last] where the loudness dips well below both neighbouring peaks: the
 * boundary between two sung syllables on one pitch ("la la"), which pitch alone cannot see (D-077).
 */
export function findDips(level: ArrayLike<number>, first: number, last: number): number[] {
  const dips: number[] = [];
  let lastSplit = first;
  for (let i = first + MIN_PART_FRAMES; i <= last - MIN_PART_FRAMES; i++) {
    const here = level[i]!;
    if (i - lastSplit < MIN_PART_FRAMES) continue;
    let isMin = true;
    for (let k = Math.max(first, i - 2); k <= Math.min(last, i + 2); k++) if (level[k]! < here) isMin = false;
    if (!isMin) continue;
    let left = 0;
    for (let k = Math.max(lastSplit, i - DIP_REACH_FRAMES); k < i; k++) left = Math.max(left, level[k]!);
    let right = 0;
    for (let k = i + 1; k <= Math.min(last, i + DIP_REACH_FRAMES); k++) right = Math.max(right, level[k]!);
    if (here <= DIP_RATIO * Math.min(left, right)) {
      dips.push(i);
      lastSplit = i;
    }
  }
  return dips;
}

/**
 * Splits a pitch track into notes. Vibrato within about 0.75 semitone of the note's pitch never splits it.
 * With `level` (a loudness per frame), a clear loudness dip inside one pitch starts a new note of that pitch.
 */
export function segmentTrack(
  track: readonly (number | null)[],
  frameTime: (frame: number) => number,
  hopSec: number,
  level?: ArrayLike<number>,
): NoteEvent[] {
  const events: NoteEvent[] = [];
  let frames: { index: number; midi: number }[] = [];
  let lastVoiced = -1;
  let pending: { index: number; midi: number }[] = [];

  const close = (): void => {
    if (frames.length === 0) return;
    const whole = frames;
    const firstAll = whole[0]!.index;
    const lastAll = whole[whole.length - 1]!.index;
    const cuts = level === undefined ? [] : findDips(level, firstAll, lastAll);
    const bounds = [firstAll, ...cuts, lastAll + 1];
    for (let part = 0; part + 1 < bounds.length; part++) {
      const inPart = whole.filter((f) => f.index >= bounds[part]! && f.index < bounds[part + 1]!);
      if (inPart.length === 0) continue;
      const body = inPart.length > ONSET_SKIP_FRAMES + 3 ? inPart.slice(ONSET_SKIP_FRAMES) : inPart;
      const exact = median(body.map((f) => f.midi));
      const startSec = frameTime(part === 0 ? inPart[0]!.index : bounds[part]!);
      const endSec = frameTime(inPart[inPart.length - 1]!.index) + hopSec;
      if (endSec - startSec >= MIN_NOTE_SEC) events.push({ startSec, endSec, midi: Math.round(exact), exactMidi: exact });
    }
    frames = [];
    pending = [];
  };

  for (let f = 0; f < track.length; f++) {
    const midi = track[f];
    if (midi === null || midi === undefined) {
      if (frames.length > 0 && f - lastVoiced > MAX_GAP_FRAMES) close();
      continue;
    }
    lastVoiced = f;
    if (frames.length === 0) {
      frames.push({ index: f, midi });
      continue;
    }
    const centre = median(frames.map((x) => x.midi));
    if (Math.abs(midi - centre) <= SPLIT_SEMITONES) {
      // Frames held back as a possible new note were only drift or vibrato: keep them.
      frames.push(...pending, { index: f, midi });
      pending = [];
      continue;
    }
    pending.push({ index: f, midi });
    const anchor = pending[0]!.midi;
    if (pending.some((p) => Math.abs(p.midi - anchor) > 0.6)) {
      // The deviating frames disagree with each other: a slide or noise, not a new note yet.
      pending = [{ index: f, midi }];
      continue;
    }
    if (pending.length >= REPLACE_FRAMES) {
      const next = pending;
      closeBefore(next[0]!.index);
      frames = next;
      pending = [];
    }
  }
  close();
  return events;

  function closeBefore(index: number): void {
    // End the current note just before the first frame of the new one.
    frames = frames.filter((x) => x.index < index);
    close();
  }
}

/** Full analysis of a mono recording. */
export function analyse(samples: Float32Array, sampleRate: number, options: AnalyseOptions = {}): Analysis {
  const sensitivity = options.sensitivity ?? DEFAULT_SENSITIVITY;
  const { track, level, hop, window, rate } = pitchTrack(samples, sampleRate, sensitivity);
  const hopSec = hop / rate;
  const events = segmentTrack(track, (frame) => (frame * hop + window / 2) / rate - hopSec / 2, hopSec, level);
  return { events, durationSec: samples.length / sampleRate, silent: !track.some((v) => v !== null) };
}
