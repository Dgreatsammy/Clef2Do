import { describe, expect, it } from 'vitest';
import { detectPitch, frequencyToMidi, midiToFrequency } from '../pitch.ts';
import { analyse } from '../segment.ts';
import { addNoise, melody, noise, note, SR, concat } from './signals.ts';
import type { Step } from './signals.ts';

const cents = (frequency: number, midi: number): number => (frequencyToMidi(frequency) - midi) * 100;

describe('detectPitch', () => {
  it.each([43, 48, 55, 60, 64, 69, 72, 79, 84])('finds MIDI %i within 5 cents for a vowel-like tone', (midi) => {
    const frame = note(midi, 0.2).subarray(2000, 2000 + 4096);
    const found = detectPitch(frame, SR);
    expect(found).not.toBeNull();
    expect(Math.abs(cents(found!.frequency, midi))).toBeLessThan(5);
    expect(found!.clarity).toBeGreaterThan(0.9);
  });

  it('reports a pure sine at the right pitch', () => {
    const frame = note(69, 0.2, { harmonics: [1] }).subarray(1000, 1000 + 4096);
    expect(Math.abs(detectPitch(frame, SR)!.frequency - 440)).toBeLessThan(1);
  });

  it.each([
    ['weak fundamental, strong 2nd and 3rd', [0.25, 1, 0.9, 0.3]],
    ['missing fundamental', [0, 1, 0.8, 0.6, 0.4]],
    ['strong 2nd harmonic', [0.6, 1, 0.2]],
  ])('does not jump an octave: %s', (_name, harmonics) => {
    for (const midi of [48, 57, 64]) {
      const frame = note(midi, 0.2, { harmonics }).subarray(2000, 2000 + 4096);
      const found = detectPitch(frame, SR);
      expect(found).not.toBeNull();
      // Even with no energy at the fundamental, the harmonics share its period, so YIN reports it.
      expect(Math.abs(cents(found!.frequency, midi))).toBeLessThan(10);
    }
  });

  it('returns null for silence', () => {
    expect(detectPitch(new Float32Array(4096), SR)).toBeNull();
  });

  it('gives low clarity or nothing for broadband noise', () => {
    const found = detectPitch(noise(0.2, 0.2).subarray(0, 4096), SR);
    expect(found === null || found.clarity < 0.8).toBe(true);
  });

  it('converts between frequency and MIDI', () => {
    expect(frequencyToMidi(440)).toBeCloseTo(69, 6);
    expect(midiToFrequency(60)).toBeCloseTo(261.626, 2);
  });
});

function pitches(steps: Step[], voice = {}, sensitivity = 0.5, extra?: (s: Float32Array) => Float32Array) {
  let signal = melody(steps, voice);
  if (extra) signal = extra(signal);
  return analyse(signal, SR, { sensitivity });
}

describe('analyse: single notes', () => {
  it.each([45, 52, 57, 60, 65, 69, 74, 79, 84])('one sung note at MIDI %i', (midi) => {
    const result = pitches([{ midi, seconds: 1 }]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.midi).toBe(midi);
    expect(result.events[0]!.startSec).toBeLessThan(0.08);
    expect(Math.abs(result.events[0]!.endSec - 1)).toBeLessThan(0.12);
  });

  it('keeps a slightly out-of-tune note on its nearest pitch (35 cents flat and sharp)', () => {
    for (const detune of [-35, 35]) {
      const result = analyse(note(62, 1, {}, detune), SR);
      expect(result.events.map((e) => e.midi)).toEqual([62]);
    }
  });
});

describe('analyse: melody', () => {
  const tune: Step[] = [
    { midi: 60, seconds: 0.5 }, { midi: 62, seconds: 0.5 }, { midi: 64, seconds: 0.5 }, { midi: 65, seconds: 0.5 },
    { midi: 67, seconds: 1 }, { midi: 64, seconds: 0.5 }, { midi: 60, seconds: 0.5 },
  ];
  it('finds every note of a legato tune (no gaps) with onsets and durations within 60 ms', () => {
    const result = pitches(tune);
    expect(result.events.map((e) => e.midi)).toEqual(tune.map((s) => s.midi));
    let at = 0;
    result.events.forEach((e, i) => {
      expect(Math.abs(e.startSec - at)).toBeLessThan(0.06);
      expect(Math.abs(e.endSec - e.startSec - tune[i]!.seconds)).toBeLessThan(0.08);
      at += tune[i]!.seconds;
    });
  });

  it('finds a melody sung an octave lower and an octave higher', () => {
    for (const shift of [-12, 12]) {
      const moved = tune.map((s) => ({ ...s, midi: s.midi! + shift }));
      expect(pitches(moved).events.map((e) => e.midi)).toEqual(moved.map((s) => s.midi));
    }
  });

  it('keeps repeated pitches apart when there is a short pause between them', () => {
    const steps: Step[] = [
      { midi: 60, seconds: 0.4 }, { midi: null, seconds: 0.15 }, { midi: 60, seconds: 0.4 }, { midi: null, seconds: 0.15 }, { midi: 60, seconds: 0.4 },
    ];
    expect(pitches(steps).events.map((e) => e.midi)).toEqual([60, 60, 60]);
  });

  it('works with a sine-like, a harmonic-rich and a weak-fundamental voice', () => {
    for (const harmonics of [[1], [1, 0.8, 0.7, 0.6, 0.5, 0.4], [0.3, 1, 0.8, 0.3]]) {
      expect(pitches(tune, { harmonics }).events.map((e) => e.midi)).toEqual(tune.map((s) => s.midi));
    }
  });
});

describe('analyse: silence, pauses and noise', () => {
  it('finds nothing in digital silence', () => {
    const result = analyse(new Float32Array(SR * 2), SR);
    expect(result.events).toEqual([]);
    expect(result.silent).toBe(true);
  });

  it('finds nothing in an empty or very short recording', () => {
    expect(analyse(new Float32Array(0), SR).events).toEqual([]);
    expect(analyse(new Float32Array(100), SR).silent).toBe(true);
  });

  it('finds no notes in room noise alone at default sensitivity', () => {
    for (const seed of [1, 2, 3]) expect(analyse(noise(3, 0.02, seed), SR).events).toEqual([]);
  });

  it('finds no notes in loud broadband noise at default sensitivity', () => {
    expect(analyse(noise(3, 0.15, 9), SR).events).toEqual([]);
  });

  it('records a rest as a gap between two notes', () => {
    const result = pitches([{ midi: 60, seconds: 0.5 }, { midi: null, seconds: 0.6 }, { midi: 64, seconds: 0.5 }]);
    expect(result.events.map((e) => e.midi)).toEqual([60, 64]);
    expect(result.events[1]!.startSec - result.events[0]!.endSec).toBeGreaterThan(0.45);
  });

  it('ignores leading and trailing silence', () => {
    const result = pitches([{ midi: null, seconds: 1 }, { midi: 67, seconds: 0.6 }, { midi: null, seconds: 1 }]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.startSec).toBeGreaterThan(0.95);
  });

  it('still finds the melody under background noise (SNR about 20 dB and 12 dB)', () => {
    const steps: Step[] = [{ midi: 60, seconds: 0.5 }, { midi: 64, seconds: 0.5 }, { midi: 67, seconds: 0.5 }];
    // signal RMS is about 0.2 for amp 0.4 vowel-like tone
    for (const rms of [0.02, 0.05]) {
      const result = pitches(steps, {}, 0.5, (s) => addNoise(s, rms, 5));
      expect(result.events.map((e) => e.midi)).toEqual([60, 64, 67]);
    }
  });

  it('ignores a click and keeps the melody', () => {
    const clicky = melody([{ midi: 60, seconds: 0.5 }, { midi: null, seconds: 0.3 }, { midi: 64, seconds: 0.5 }]);
    for (let i = 0; i < 40; i++) clicky[Math.round(0.65 * SR) + i] = (i % 2 === 0 ? 1 : -1) * 0.8;
    expect(analyse(clicky, SR).events.map((e) => e.midi)).toEqual([60, 64]);
  });
});

describe('analyse: vibrato and unstable pitch', () => {
  it.each([
    [30, 5],
    [50, 5.5],
    [50, 6.5],
  ])('vibrato of +/-%i cents at %f Hz gives one note, not several', (vibratoCents, vibratoHz) => {
    const result = analyse(note(64, 1.5, { vibratoCents, vibratoHz }), SR);
    expect(result.events.map((e) => e.midi)).toEqual([64]);
  });

  it('vibrato on every note of a melody keeps the right notes', () => {
    const steps: Step[] = [{ midi: 60, seconds: 0.7 }, { midi: 64, seconds: 0.7 }, { midi: 62, seconds: 0.7 }];
    const result = pitches(steps, { vibratoCents: 40, vibratoHz: 5.5 });
    expect(result.events.map((e) => e.midi)).toEqual([60, 64, 62]);
  });

  it('a slow drift of 40 cents over one note stays one note', () => {
    expect(analyse(note(65, 1.5, { driftCents: 40 }), SR).events).toHaveLength(1);
  });

  it('a pitch change of one semitone is a new note', () => {
    const result = analyse(concat([note(60, 0.6), note(61, 0.6)]), SR);
    expect(result.events.map((e) => e.midi)).toEqual([60, 61]);
  });
});

describe('analyse: sensitivity', () => {
  const quiet: Step[] = [{ midi: 60, seconds: 0.5 }, { midi: 64, seconds: 0.5 }];
  it('a higher sensitivity keeps a note that is much quieter than the rest', () => {
    const loud = note(60, 0.6, { amp: 0.5 });
    const faint = note(67, 0.6, { amp: 0.04 });
    const signal = concat([loud, note(null, 0.2), faint]);
    expect(analyse(signal, SR, { sensitivity: 0.1 }).events.map((e) => e.midi)).toEqual([60]);
    expect(analyse(signal, SR, { sensitivity: 0.9 }).events.map((e) => e.midi)).toEqual([60, 67]);
    expect(quiet.length).toBe(2);
  });
  it('clamps out-of-range sensitivity values', () => {
    const signal = note(60, 0.5);
    expect(analyse(signal, SR, { sensitivity: -3 }).events).toHaveLength(1);
    expect(analyse(signal, SR, { sensitivity: 7 }).events).toHaveLength(1);
  });
});

describe('analyse: other sample rates', () => {
  it('works from 16 kHz and 48 kHz input', () => {
    for (const rate of [16000, 48000]) {
      const n = Math.round(rate * 0.8);
      const data = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = i / rate;
        data[i] = 0.3 * Math.sin(2 * Math.PI * 220 * t) + 0.15 * Math.sin(2 * Math.PI * 440 * t);
      }
      expect(analyse(data, rate).events.map((e) => e.midi)).toEqual([57]);
    }
  });
});

/** Repeated syllables on one pitch: a loudness dip of `depth` for `dipMs` at every boundary, no silence (D-077). */
function syllables(midis: number[], depth: number, dipMs: number): Float32Array {
  const each = 0.4;
  const signal = concat(midis.map((m) => note(m, each)));
  const half = (dipMs / 1000) * SR * 0.5;
  for (let k = 1; k < midis.length; k++) {
    for (let i = Math.floor(k * each * SR - half); i < k * each * SR + half; i++) signal[i]! *= depth;
  }
  return signal;
}

describe('analyse: repeated notes without a pause (D-077)', () => {
  const sung = [60, 60, 60, 64, 64, 67, 67, 67, 67, 62, 62, 60];

  it('finds every syllable when the loudness dips between same-pitch notes', () => {
    for (const [depth, dipMs] of [[0.5, 20], [0.25, 40], [0, 80], [0, 20]] as const) {
      expect(analyse(syllables(sung, depth, dipMs), SR).events.map((e) => e.midi)).toEqual(sung);
    }
  });

  it('still finds them under noise', () => {
    expect(analyse(addNoise(syllables(sung, 0.1, 40), 0.01, 3), SR).events.map((e) => e.midi)).toEqual(sung);
  });

  it('puts the split near the dip', () => {
    const events = analyse(syllables([60, 60], 0.1, 40), SR).events;
    expect(events).toHaveLength(2);
    expect(Math.abs(events[0]!.endSec - 0.4)).toBeLessThan(0.06);
    expect(Math.abs(events[1]!.startSec - 0.4)).toBeLessThan(0.06);
  });

  /** A steady 2 s note whose loudness wavers by +/- `am` of itself at `hz` (vocal tremolo). */
  const tremolo = (am: number, hz: number): Float32Array =>
    concat([note(62, 2, { vibratoCents: 40 })]).map((v, i) => v * (1 + am * Math.sin((2 * Math.PI * hz * i) / SR)));

  it('keeps one note under vocal tremolo of up to +/-30% at 4 to 7 Hz (min/max 0.54 or higher)', () => {
    for (const hz of [4, 5.5, 7]) {
      for (const am of [0.1, 0.2, 0.3]) {
        expect(analyse(tremolo(am, hz), SR).events, `${am} at ${hz} Hz`).toHaveLength(1);
      }
    }
  });

  it('known limit: tremolo of +/-40% (min/max 0.43, below the 6 dB threshold) splits the note', () => {
    // Recorded limitation (D-077), pinned here so it is not hidden: deeper tremolo reads as repeated notes.
    for (const hz of [4, 5.5, 7]) {
      expect(analyse(tremolo(0.4, hz), SR).events.length, `0.4 at ${hz} Hz`).toBeGreaterThan(1);
    }
  });

  it('keeps a note that swells and fades as one note', () => {
    const swell = note(62, 1.5);
    for (let i = 0; i < swell.length; i++) swell[i]! *= 0.2 + 0.8 * Math.sin((Math.PI * i) / swell.length);
    expect(analyse(swell, SR).events).toHaveLength(1);
  });
});
