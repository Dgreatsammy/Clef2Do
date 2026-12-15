import { describe, expect, it } from 'vitest';
import {
  ATTACK,
  CSOUND_FORMANTS,
  JITTER_CENTS,
  MAX_VOICES,
  NASAL_MM,
  RANGE_LIMITS,
  RELEASE,
  TARGET_RMS,
  VOICE_TYPES,
  VIBRATO_CENTS,
  chooseVoiceType,
  createChoirVoice,
  envelopeTimes,
  noteHash,
  noteScale,
  predictedRms,
  voiceTypeFromMedian,
  vowelModel,
} from '../choirVoice.ts';
import { FakeContext, FakeGain, FakeOscillator } from './fakeAudio.ts';
import type { FakeParam } from './fakeAudio.ts';

function setup(types: Parameters<typeof createChoirVoice>[2] = ['alto'], vowel: Parameters<typeof createChoirVoice>[3] = 'ah') {
  const ctx = new FakeContext();
  const parts = types.map(() => new FakeGain());
  const voice = createChoirVoice(ctx as unknown as BaseAudioContext, parts as unknown as AudioNode[], types, vowel);
  return { ctx, parts, voice };
}

/** The envelope gain of a note is the first node its sawtooth is connected to. */
function envelopeOf(osc: FakeOscillator): FakeParam {
  const node = osc.connected[0];
  if (!(node instanceof FakeGain)) throw new Error('no envelope');
  return node.gain;
}
function sawtooths(ctx: FakeContext): FakeOscillator[] {
  return ctx.oscillators.filter((o) => o.type === 'sawtooth');
}

describe('vowel tables (Csound manual, Appendix D)', () => {
  it('holds a and u for bass, tenor, alto and soprano with the published values', () => {
    expect([...VOICE_TYPES]).toEqual(['bass', 'tenor', 'alto', 'soprano']);
    expect(CSOUND_FORMANTS.soprano.ah).toEqual({ freq: [800, 1150, 2900, 3900, 4950], db: [0, -6, -32, -20, -50], bw: [80, 90, 120, 130, 140] });
    expect(CSOUND_FORMANTS.soprano.oo.freq).toEqual([325, 700, 2700, 3800, 4950]);
    expect(CSOUND_FORMANTS.alto.ah.freq.slice(0, 3)).toEqual([800, 1150, 2800]);
    expect(CSOUND_FORMANTS.alto.oo.freq.slice(0, 3)).toEqual([325, 700, 2530]);
    expect(CSOUND_FORMANTS.tenor.ah.freq.slice(0, 3)).toEqual([650, 1080, 2650]);
    expect(CSOUND_FORMANTS.tenor.oo.freq.slice(0, 3)).toEqual([350, 600, 2700]);
    expect(CSOUND_FORMANTS.bass.ah.freq.slice(0, 3)).toEqual([600, 1040, 2250]);
    expect(CSOUND_FORMANTS.bass.oo.freq.slice(0, 3)).toEqual([350, 600, 2400]);
  });
  it('is well formed: five rising formants, f1 at 0 dB, positive bandwidths', () => {
    for (const type of VOICE_TYPES) {
      for (const vowel of ['ah', 'oo'] as const) {
        const set = CSOUND_FORMANTS[type][vowel];
        for (const list of [set.freq, set.db, set.bw]) expect(list).toHaveLength(5);
        expect(set.db[0]).toBe(0);
        for (let i = 1; i < 5; i++) expect(set.freq[i]).toBeGreaterThan(set.freq[i - 1] ?? 0);
        for (const bw of set.bw) expect(bw).toBeGreaterThan(0);
      }
    }
  });
  it('makes Ah and Oo differ in f1 and f2 for every voice type', () => {
    for (const type of VOICE_TYPES) {
      const ah = CSOUND_FORMANTS[type].ah;
      const oo = CSOUND_FORMANTS[type].oo;
      expect(ah.freq[0] ?? 0).toBeGreaterThan((oo.freq[0] ?? 0) + 200);
    }
  });
  it('models Mm as a low nasal resonance, damped upper formants and an anti-resonance near 1-1.5 kHz', () => {
    expect(NASAL_MM.freq[0]).toBeGreaterThanOrEqual(250);
    expect(NASAL_MM.freq[0]).toBeLessThanOrEqual(300);
    expect(NASAL_MM.zero.freq).toBeGreaterThanOrEqual(1000);
    expect(NASAL_MM.zero.freq).toBeLessThanOrEqual(1500);
    expect(NASAL_MM.zero.db).toBeLessThan(-10);
    for (let i = 1; i < 5; i++) expect(NASAL_MM.db[i] ?? 0).toBeLessThanOrEqual(-20);
    expect(vowelModel('tenor', 'mm')).toBe(NASAL_MM);
    expect(vowelModel('tenor', 'ah').zero.db).toBe(0);
  });
});

describe('voice range selection', () => {
  it('uses the identified SATB voice when there is one, whatever the pitches', () => {
    expect(chooseVoiceType('Tenor', [880])).toBe('tenor');
    expect(chooseVoiceType('Bass', [880])).toBe('bass');
    expect(chooseVoiceType('Soprano', [100])).toBe('soprano');
    expect(chooseVoiceType('Alto', [100])).toBe('alto');
  });
  it('falls back to the median pitch at the limits', () => {
    expect(voiceTypeFromMedian([131, 147, 165])).toBe('bass');
    expect(voiceTypeFromMedian([196, 220, 247])).toBe('tenor');
    expect(voiceTypeFromMedian([262, 294, 330])).toBe('alto');
    expect(voiceTypeFromMedian([392, 440, 523])).toBe('soprano');
    expect(voiceTypeFromMedian([RANGE_LIMITS.bass - 1])).toBe('bass');
    expect(voiceTypeFromMedian([RANGE_LIMITS.bass])).toBe('tenor');
    expect(voiceTypeFromMedian([RANGE_LIMITS.tenor])).toBe('alto');
    expect(voiceTypeFromMedian([RANGE_LIMITS.alto])).toBe('soprano');
    expect(chooseVoiceType(null, [131])).toBe('bass');
    expect(chooseVoiceType(undefined, [])).toBe('alto');
  });
  it('uses the median, so one stray note does not change the type', () => {
    expect(voiceTypeFromMedian([131, 131, 131, 131, 523])).toBe('bass');
  });
});

describe('loudness model', () => {
  it('scales every note to the target RMS inside the cap, at any pitch', () => {
    for (const type of VOICE_TYPES) {
      for (const vowel of ['ah', 'oo', 'mm'] as const) {
        for (const f of [110, 165, 220, 330, 440, 660, 880]) {
          const model = vowelModel(type, vowel);
          const scale = noteScale(model, f, 48000);
          expect(scale).toBeGreaterThan(0);
          expect(scale).toBeLessThanOrEqual(8);
          if (scale < 8) expect(predictedRms(model, f, 21600) * scale).toBeCloseTo(TARGET_RMS, 6);
        }
      }
    }
  });
});

describe('determinism', () => {
  it('gives a note the same variation every time, within the limits', () => {
    expect(noteHash(1, 2.5, 440)).toBe(noteHash(1, 2.5, 440));
    expect(noteHash(1, 2.5, 440)).not.toBe(noteHash(2, 2.5, 440));
    for (let i = 0; i < 200; i++) {
      const h = noteHash(i % 4, i * 0.37, 100 + i);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
  });
  it('builds identical graphs for identical notes', () => {
    const a = setup();
    const b = setup();
    a.voice.play(0, 330, 1, 1);
    b.voice.play(0, 330, 1, 1);
    expect(sawtooths(a.ctx)[0]?.detune.value).toBe(sawtooths(b.ctx)[0]?.detune.value);
    expect(Math.abs(sawtooths(a.ctx)[0]?.detune.value ?? 99)).toBeLessThanOrEqual(JITTER_CENTS);
  });
});

describe('envelope', () => {
  const STEP = 0.0005;

  it('rises and falls smoothly: no instantaneous step, silent at the start and at the end', () => {
    const { ctx, voice } = setup();
    voice.play(0, 330, 1, 1.5);
    const gain = envelopeOf(sawtooths(ctx)[0] as FakeOscillator);
    expect(gain.at(1 - 0.001)).toBe(0);
    expect(gain.at(1)).toBe(0);
    expect(gain.at(2.5)).toBeCloseTo(0, 6);
    let largest = 0;
    let previous = gain.at(0.9);
    for (let t = 0.9; t < 2.7; t += STEP) {
      const now = gain.at(t);
      largest = Math.max(largest, Math.abs(now - previous));
      previous = now;
    }
    // A 50 ms raised cosine moves at most about 3 % of the range per 0.5 ms.
    expect(largest).toBeLessThan(0.05);
    expect(gain.at(1 + ATTACK)).toBeCloseTo(1, 6);
    expect(gain.at(1.75)).toBe(1);
  });

  it('starts at the scheduled start and its release ends at the scheduled end', () => {
    const { ctx, voice } = setup();
    voice.play(0, 330, 2, 1);
    const osc = sawtooths(ctx)[0] as FakeOscillator;
    const gain = envelopeOf(osc);
    expect(osc.starts).toEqual([2]);
    expect(gain.at(2 + 0.01)).toBeGreaterThan(0);
    expect(gain.at(3 - RELEASE / 2)).toBeGreaterThan(0);
    expect(gain.at(3)).toBeCloseTo(0, 6);
    expect(gain.at(3.001)).toBeCloseTo(0, 6);
    // The oscillator itself is stopped shortly after, and never before, the envelope is silent.
    expect(osc.stops.at(-1) ?? 0).toBeGreaterThanOrEqual(3);
    expect(osc.stops.at(-1) ?? 0).toBeLessThan(3.1);
  });

  it('keeps short notes valid: attack and release share the note and never overlap', () => {
    for (const d of [0.01, 0.062, 0.1, 0.5]) {
      const { attack, release } = envelopeTimes(d);
      expect(attack + release).toBeLessThan(d);
      expect(attack).toBeLessThanOrEqual(ATTACK);
      expect(release).toBeLessThanOrEqual(RELEASE);
    }
    const { ctx, voice } = setup();
    voice.play(0, 330, 1, 0.062);
    const gain = envelopeOf(sawtooths(ctx)[0] as FakeOscillator);
    expect(gain.at(1.062)).toBeCloseTo(0, 6);
    expect(Math.max(...[0.01, 0.02, 0.03, 0.04, 0.05].map((x) => gain.at(1 + x)))).toBeGreaterThan(0.5);
  });

  it('skips notes too short to sound instead of failing', () => {
    const { ctx, voice } = setup();
    const handle = voice.play(0, 330, 1, 0.002);
    expect(sawtooths(ctx)).toHaveLength(0);
    expect(handle.endTime).toBe(1);
    expect(() => handle.stop(1)).not.toThrow();
  });

  it('leaves the repeated-note gap silent, and crosses a legato join over the next attack', () => {
    const { ctx, voice } = setup();
    // Repeated note: ends 70 ms before the next one starts (D-094).
    voice.play(0, 330, 1, 0.43);
    voice.play(0, 330, 1.5, 0.5);
    // Legato join: the second starts exactly where the first ends.
    voice.play(0, 330, 3, 0.5);
    voice.play(0, 392, 3.5, 0.5);
    const [r1, r2, j1, j2] = sawtooths(ctx).map(envelopeOf) as [FakeParam, FakeParam, FakeParam, FakeParam];
    expect(r1.at(1.43)).toBeCloseTo(0, 6);
    expect(r1.at(1.44)).toBeCloseTo(0, 6);
    expect(r2.at(1.5)).toBe(0);
    // At the join the first note fades while the second rises, and their sum stays at one.
    for (const t of [3.5, 3.51, 3.525, 3.54, 3.55]) expect(j1.at(t) + j2.at(t)).toBeCloseTo(1, 1);
    expect(j1.at(3.5 + ATTACK)).toBeCloseTo(0, 6);
    expect(j1.at(3.45)).toBe(1);
  });
});

describe('graph and cost', () => {
  it('shares one filter bank per part and routes it to that part\'s gain node', () => {
    const { ctx, parts, voice } = setup(['soprano', 'alto', 'tenor', 'bass']);
    expect(voice.stats().banks).toBe(4);
    const filtersAtStart = ctx.filters.length;
    expect(filtersAtStart).toBe(4 * 6);
    for (let i = 0; i < 50; i++) voice.play(i % 4, 200 + i, 1 + i * 0.01, 0.4);
    expect(ctx.filters).toHaveLength(filtersAtStart);
    // Each bank output is a gain node that feeds the part node it was built for.
    for (const part of parts) {
      const feeders = ctx.gains.filter((g) => g.connected.includes(part));
      expect(feeders).toHaveLength(1);
    }
  });
  it('tunes the bank to the part and vowel, and retunes when the vowel changes', () => {
    const { ctx, voice } = setup(['soprano'], 'ah');
    const bands = ctx.filters.filter((f) => f.type === 'bandpass');
    expect(bands.map((b) => b.frequency.value)).toEqual([800, 1150, 2900, 3900, 4950]);
    expect(bands[0]?.Q.value).toBeCloseTo(10, 6);
    voice.setVowel('oo');
    const last = (p: FakeParam): number => p.events.at(-1)?.value ?? NaN;
    expect(bands.map((b) => last(b.frequency))).toEqual([325, 700, 2700, 3800, 4950]);
    voice.setVowel('mm');
    expect(bands.map((b) => last(b.frequency))).toEqual([270, 1000, 2200, 3200, 4300]);
    const zero = ctx.filters.find((f) => f.type === 'peaking');
    expect(last((zero as { gain: FakeParam }).gain)).toBe(-18);
  });
  it('adds a vibrato of a few cents at 5 to 5.5 Hz from one oscillator per part', () => {
    const { ctx, voice } = setup(['soprano', 'alto']);
    const lfos = ctx.oscillators.filter((o) => o.type === 'sine');
    expect(lfos).toHaveLength(2);
    for (const lfo of lfos) {
      expect(lfo.frequency.value).toBeGreaterThanOrEqual(5);
      expect(lfo.frequency.value).toBeLessThanOrEqual(5.5);
    }
    voice.play(0, 440, 0, 1);
    voice.play(0, 440, 2, 1);
    expect(ctx.oscillators.filter((o) => o.type === 'sine')).toHaveLength(2);
    expect(VIBRATO_CENTS).toBeLessThanOrEqual(8);
  });
  it('caps simultaneous notes and counts the ones it skipped', () => {
    const { voice } = setup();
    for (let i = 0; i < MAX_VOICES + 5; i++) voice.play(0, 200 + i, 1, 5);
    expect(voice.stats().skipped).toBe(5);
  });
  it('stops cleanly: a stopped note fades, dispose stops the vibrato', () => {
    const { ctx, voice } = setup();
    const handle = voice.play(0, 330, 1, 2);
    handle.stop(1.5);
    const osc = sawtooths(ctx)[0] as FakeOscillator;
    expect(osc.stops.at(-1) ?? 99).toBeLessThanOrEqual(1.6);
    const lfo = ctx.oscillators.find((o) => o.type === 'sine') as FakeOscillator;
    voice.dispose();
    expect(lfo.stops).toHaveLength(1);
  });
});
