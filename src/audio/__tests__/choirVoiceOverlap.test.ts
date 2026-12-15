// Curve overlap safety. FakeParam throws a NotSupportedError, as a browser does, when automation falls inside a
// value curve or two curves overlap, so every call below doubles as a "no exception" check.
import { describe, expect, it } from 'vitest';
import { ATTACK, JOIN_TOLERANCE, RELEASE, createChoirVoice } from '../choirVoice.ts';
import { FakeContext, FakeGain, FakeParam, NotSupportedError } from './fakeAudio.ts';
import type { FakeOscillator } from './fakeAudio.ts';

function setup() {
  const ctx = new FakeContext();
  const parts = [new FakeGain()];
  const voice = createChoirVoice(ctx as unknown as BaseAudioContext, parts as unknown as AudioNode[], ['alto'], 'ah');
  return { ctx, voice };
}
const envelopeOf = (osc: FakeOscillator): FakeParam => (osc.connected[0] as FakeGain).gain;
const sawtooths = (ctx: FakeContext): FakeOscillator[] => ctx.oscillators.filter((o) => o.type === 'sawtooth');

describe('the fake enforces the Web Audio curve rules', () => {
  const curve = new Float32Array([0, 1]);
  it('rejects an event strictly inside a curve, a curve over an event, and overlapping curves', () => {
    const p = new FakeParam();
    p.setValueCurveAtTime(curve, 1, 1);
    expect(() => p.setValueAtTime(0, 1.5)).toThrow(NotSupportedError);
    expect(() => p.setValueAtTime(0, 1)).toThrow(NotSupportedError);
    expect(() => p.setValueCurveAtTime(curve, 0.5, 1)).toThrow(NotSupportedError);
    expect(() => p.setValueCurveAtTime(curve, 1.5, 1)).toThrow(NotSupportedError);
    const q = new FakeParam();
    q.setValueAtTime(0, 1.5);
    expect(() => q.setValueCurveAtTime(curve, 1, 1)).toThrow(NotSupportedError);
  });
  it('accepts events at the curve start and end and back-to-back curves', () => {
    const p = new FakeParam();
    p.setValueAtTime(0, 1);
    p.setValueCurveAtTime(curve, 1, 1);
    p.setValueAtTime(1, 2);
    p.setValueCurveAtTime(curve, 2, 1);
  });
  it('cancelScheduledValues removes events at or after the time, and a curve still running at that time', () => {
    const p = new FakeParam();
    p.setValueAtTime(0, 1);
    p.setValueCurveAtTime(curve, 2, 1);
    p.setValueAtTime(1, 4);
    p.cancelScheduledValues(2);
    expect(p.events.map((e) => e.time)).toEqual([1]);
    const q = new FakeParam();
    q.setValueCurveAtTime(curve, 2, 1);
    q.cancelScheduledValues(2.5);
    expect(q.events).toHaveLength(0);
    q.setValueCurveAtTime(curve, 2.2, 1);
  });
});

describe('Choir Voice envelopes never overlap', () => {
  it('legato crossover: the previous note fades over the next attack, the summed level stays constant', () => {
    const { ctx, voice } = setup();
    voice.play(0, 300, 1, 0.5);
    voice.play(0, 330, 1.5, 0.5);
    const [a, b] = sawtooths(ctx).map(envelopeOf);
    for (let t = 1.5; t <= 1.5 + ATTACK; t += ATTACK / 10) expect((a?.at(t) ?? 0) + (b?.at(t) ?? 0)).toBeCloseTo(1, 1);
    expect(a?.at(1.5 - RELEASE)).toBe(1);
  });

  it('a join within the tolerance on either side is a crossover, with no exception', () => {
    const { ctx, voice } = setup();
    voice.play(0, 300, 1, 0.5);
    voice.play(0, 330, 1.5 + JOIN_TOLERANCE * 0.75, 0.5);
    voice.play(0, 300, 2.0, 0.5);
    const [first] = sawtooths(ctx).map(envelopeOf);
    expect(first?.at(1.5 - 0.01)).toBe(1);
  });

  it('a chain of legato notes, then a rest, then repeated notes', () => {
    const { ctx, voice } = setup();
    let t = 1;
    for (let i = 0; i < 8; i++) {
      voice.play(0, 200 + i * 20, t, 0.25);
      t += 0.25;
    }
    t += 0.5;
    for (let i = 0; i < 4; i++) {
      voice.play(0, 300, t, 0.25);
      t += 0.25 + 0.01;
    }
    expect(sawtooths(ctx)).toHaveLength(12);
  });

  it('repeated notes with a gap (D-094) are not joined: each releases to silence at its own end', () => {
    const { ctx, voice } = setup();
    voice.play(0, 300, 1, 0.4);
    voice.play(0, 300, 1.45, 0.4);
    const [a, b] = sawtooths(ctx).map(envelopeOf);
    expect(a?.at(1.4)).toBeCloseTo(0, 5);
    expect(a?.at(1.44)).toBeCloseTo(0, 5);
    expect(b?.at(1.45)).toBe(0);
    expect(b?.at(1.45 + ATTACK)).toBe(1);
  });

  it('a note stopped mid-attack: the envelope is untouched and a later note neither joins it nor throws', () => {
    const { ctx, voice } = setup();
    const note = voice.play(0, 300, 1, 1);
    const [first] = sawtooths(ctx).map(envelopeOf);
    const before = first?.events.length ?? 0;
    ctx.currentTime = 1.02;
    note.stop(1.02);
    voice.play(0, 330, 2, 0.5);
    expect(first?.events.length).toBe(before);
    expect(first?.at(2 - RELEASE / 2)).toBeLessThan(1);
    expect(first?.at(2)).toBeCloseTo(0, 5);
  });

  it('a stop during the crossover, of either note or both, then the next note', () => {
    const { ctx, voice } = setup();
    const a = voice.play(0, 300, 1, 0.5);
    const b = voice.play(0, 330, 1.5, 0.5);
    ctx.currentTime = 1.52;
    a.stop(1.52);
    b.stop(1.52);
    expect(() => voice.play(0, 360, 2, 0.5)).not.toThrow();
    expect(() => voice.play(0, 360, 2.5, 0.5)).not.toThrow();
    // The note that was stopped before the next one began is not touched by it.
    const second = envelopeOf(sawtooths(ctx)[1] as FakeOscillator);
    expect(second.at(2 - 0.001)).toBeLessThan(1);
  });

  it('a stop between two notes that would join leaves the earlier one released at its own end', () => {
    const { ctx, voice } = setup();
    const a = voice.play(0, 300, 1, 0.5);
    ctx.currentTime = 1.2;
    a.stop(1.2);
    voice.play(0, 330, 1.5, 0.5);
    const first = envelopeOf(sawtooths(ctx)[0] as FakeOscillator);
    expect(first.at(1.5)).toBeCloseTo(0, 5);
  });

  it('the shortest allowed notes (6 ms) alone, chained, and joined within the tolerance', () => {
    const { ctx, voice } = setup();
    let t = 1;
    for (let i = 0; i < 10; i++) {
      voice.play(0, 300, t, 0.006);
      t += 0.006;
    }
    voice.play(0, 300, t + 0.1, 0.006);
    voice.play(0, 300, t + 0.1 + 0.006 - JOIN_TOLERANCE * 0.75, 0.006);
    voice.play(0, 300, t + 0.1 + 0.012 + JOIN_TOLERANCE * 0.75, 0.006);
    voice.play(0, 300, t + 0.3, 0.0059);
    expect(sawtooths(ctx)).toHaveLength(13);
  });

  it('notes just above the length where attack and release stop being shortened', () => {
    const { voice } = setup();
    let t = 1;
    for (const d of [0.006, 0.0061, 0.1, 0.1111, 0.1112, 0.2, 0.5]) {
      voice.play(0, 300, t, d);
      t += d;
    }
  });
});
