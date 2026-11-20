import { describe, it, expect } from 'vitest';
import { ORGAN_ATTACK, ORGAN_PARTIALS, ORGAN_PEAK, ORGAN_RELEASE, playOrganNote } from '../organ.ts';
import { createEngine } from '../engine.ts';
import { playNote } from '../synthesiser.ts';
import type { Timeline } from '../types.ts';

class FakeParam {
  value = 0;
  events: { kind: string; value: number; time: number }[] = [];
  setValueAtTime(value: number, time: number): void {
    this.events.push({ kind: 'set', value, time });
  }
  linearRampToValueAtTime(value: number, time: number): void {
    this.events.push({ kind: 'ramp', value, time });
  }
  setTargetAtTime(value: number, time: number): void {
    this.events.push({ kind: 'target', value, time });
  }
}

class FakeNode {
  connected: FakeNode[] = [];
  disconnected = 0;
  connect(node: FakeNode): FakeNode {
    this.connected.push(node);
    return node;
  }
  disconnect(): void {
    this.disconnected += 1;
  }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeOscillator extends FakeNode {
  type = 'sine';
  frequency = new FakeParam();
  started: number[] = [];
  stopped: number[] = [];
  onended: (() => void) | null = null;
  start(time: number): void {
    this.started.push(time);
  }
  stop(time: number): void {
    this.stopped.push(time);
  }
}

class FakeContext {
  currentTime = 0;
  state = 'running';
  sampleRate = 48000;
  destination = new FakeNode();
  gains: FakeGain[] = [];
  oscillators: FakeOscillator[] = [];
  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  createOscillator(): FakeOscillator {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

const asCtx = (c: FakeContext): AudioContext => c as unknown as AudioContext;
const asNode = (n: FakeNode): AudioNode => n as unknown as AudioNode;

describe('playOrganNote (D-068)', () => {
  it('builds one sine oscillator per partial at harmonic ratios of the note', () => {
    const ctx = new FakeContext();
    playOrganNote(asCtx(ctx), asNode(ctx.destination), 220, 1, 1);
    expect(ctx.oscillators).toHaveLength(ORGAN_PARTIALS.length);
    expect(ctx.oscillators.map((o) => o.frequency.value)).toEqual([220, 440, 660, 880]);
    for (const o of ctx.oscillators) {
      expect(o.type).toBe('sine');
      expect(o.started).toEqual([1]);
    }
  });

  it('normalises partial gains to sum to 1 and orders them falling', () => {
    const ctx = new FakeContext();
    playOrganNote(asCtx(ctx), asNode(ctx.destination), 220, 0, 1);
    // gains[0] envelope, gains[1] killer, then one per partial.
    const levels = ctx.gains.slice(2).map((g) => g.gain.value);
    expect(levels).toHaveLength(ORGAN_PARTIALS.length);
    expect(levels.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect([...levels].sort((a, b) => b - a)).toEqual(levels);
  });

  it('wires oscillators -> partial gains -> envelope -> killer -> destination', () => {
    const ctx = new FakeContext();
    playOrganNote(asCtx(ctx), asNode(ctx.destination), 220, 0, 1);
    const [envelope, killer, ...levels] = ctx.gains as [FakeGain, FakeGain, ...FakeGain[]];
    ctx.oscillators.forEach((o, i) => {
      expect(o.connected).toEqual([levels[i]]);
      expect(levels[i]?.connected).toEqual([envelope]);
    });
    expect(envelope.connected).toEqual([killer]);
    expect(killer.connected).toEqual([ctx.destination]);
  });

  it('has a 50 ms attack, a 200 ms release, and a peak well under 1', () => {
    const ctx = new FakeContext();
    const handle = playOrganNote(asCtx(ctx), asNode(ctx.destination), 220, 2, 1);
    const events = ctx.gains[0]?.gain.events ?? [];
    expect(events).toEqual([
      { kind: 'set', value: 0, time: 2 },
      { kind: 'ramp', value: ORGAN_PEAK, time: 2 + ORGAN_ATTACK },
      { kind: 'set', value: ORGAN_PEAK, time: 3 - ORGAN_RELEASE },
      { kind: 'ramp', value: 0, time: 3 },
    ]);
    expect(ORGAN_ATTACK).toBe(0.05);
    expect(ORGAN_RELEASE).toBe(0.2);
    expect(ORGAN_PEAK).toBeLessThanOrEqual(0.25);
    expect(handle.endTime).toBeCloseTo(3.02, 10);
    for (const o of ctx.oscillators) expect(o.stopped).toEqual([handle.endTime]);
  });

  it('keeps the envelope monotonic for a note shorter than attack plus release', () => {
    const ctx = new FakeContext();
    playOrganNote(asCtx(ctx), asNode(ctx.destination), 220, 0, 0.1);
    const times = (ctx.gains[0]?.gain.events ?? []).map((e) => e.time);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('four simultaneous voices cannot exceed 0.8 x 0.8 of full scale', () => {
    // Worst case: every voice at its peak with every partial in phase, through the 0.8 master gain.
    const perVoice = ORGAN_PEAK * ORGAN_PARTIALS.reduce((s, p) => s + p.gain / ORGAN_PARTIALS.reduce((t, q) => t + q.gain, 0), 0);
    expect(perVoice * 4 * 0.8).toBeLessThan(0.7);
  });

  it('leaves out partials above the Nyquist margin', () => {
    const ctx = new FakeContext();
    playOrganNote(asCtx(ctx), asNode(ctx.destination), 6000, 0, 1);
    // Limit is 0.45 x 48000 = 21600 Hz: 6000, 12000 and 18000 stay, 24000 is dropped.
    expect(ctx.oscillators.map((o) => o.frequency.value)).toEqual([6000, 12000, 18000]);
  });

  it('stop fades through the killer gain and shortens every oscillator, safely twice', () => {
    const ctx = new FakeContext();
    const handle = playOrganNote(asCtx(ctx), asNode(ctx.destination), 220, 0, 5);
    handle.stop(1);
    handle.stop(1);
    const killer = ctx.gains[1];
    expect(killer?.gain.events[0]).toMatchObject({ kind: 'target', value: 0, time: 1 });
    for (const o of ctx.oscillators) expect(o.stopped[1]).toBeCloseTo(1.1, 10);
    // A throwing stop (already stopped) is tolerated.
    for (const o of ctx.oscillators) {
      o.stop = (): void => {
        throw new Error('InvalidStateError');
      };
    }
    expect(() => handle.stop(2)).not.toThrow();
  });

  it('disconnects every node once the last oscillator has ended', () => {
    const ctx = new FakeContext();
    playOrganNote(asCtx(ctx), asNode(ctx.destination), 220, 0, 1);
    const [first, ...rest] = ctx.oscillators as [FakeOscillator, ...FakeOscillator[]];
    first.onended?.();
    expect(ctx.gains[0]?.disconnected).toBe(0);
    for (const o of rest) o.onended?.();
    for (const o of ctx.oscillators) expect(o.disconnected).toBe(1);
    for (const g of ctx.gains) expect(g.disconnected).toBe(1);
  });
});

describe('default synthesiser is unchanged', () => {
  it('still builds a single triangle oscillator with a 10 ms attack, 60 ms release and 0.25 peak', () => {
    const ctx = new FakeContext();
    const handle = playNote(asCtx(ctx), asNode(ctx.destination), 440, 0, 1);
    expect(ctx.oscillators).toHaveLength(1);
    expect(ctx.oscillators[0]?.type).toBe('triangle');
    expect(ctx.gains).toHaveLength(2);
    expect(ctx.gains[0]?.gain.events).toEqual([
      { kind: 'set', value: 0, time: 0 },
      { kind: 'ramp', value: 0.25, time: 0.01 },
      { kind: 'set', value: 0.25, time: 0.94 },
      { kind: 'ramp', value: 0, time: 1 },
    ]);
    expect(handle.endTime).toBeCloseTo(1.02, 10);
  });
});

function timeline(): Timeline {
  const note = (startBeat: number, frequency: number, beatIndex: number) => ({ startBeat, lengthBeats: 1, frequency, measureIndex: 0, beatIndex });
  return {
    parts: [0, 1, 2, 3].map((p) => ({ partIndex: p, notes: [note(0, 200 + p * 50, 0), note(1, 300 + p * 50, 1)] })),
    measureStartBeats: [0],
    totalBeats: 2,
    beatStarts: [
      { measureIndex: 0, beatIndex: 0, startBeat: 0 },
      { measureIndex: 0, beatIndex: 1, startBeat: 1 },
    ],
  };
}

describe('engine instrument selection (D-068)', () => {
  it('uses the triangle voice by default, one oscillator per SATB note', async () => {
    const ctx = new FakeContext();
    const engine = createEngine(asCtx(ctx));
    engine.load(timeline(), 4);
    engine.setTempo(120);
    await engine.play();
    expect(ctx.oscillators).toHaveLength(4);
    expect(ctx.oscillators.every((o) => o.type === 'triangle')).toBe(true);
    engine.dispose();
  });

  it('uses the organ voice for four simultaneous SATB notes', async () => {
    const ctx = new FakeContext();
    const engine = createEngine(asCtx(ctx));
    engine.setInstrument('pipe-organ');
    engine.load(timeline(), 4);
    engine.setTempo(120);
    await engine.play();
    expect(ctx.oscillators).toHaveLength(4 * ORGAN_PARTIALS.length);
    expect(ctx.oscillators.every((o) => o.type === 'sine')).toBe(true);
    expect(ctx.oscillators.map((o) => o.frequency.value).filter((f) => f === 200 || f === 250 || f === 300 || f === 350)).toHaveLength(4);
    engine.dispose();
  });

  it('switching mid-playback applies to new notes only and stops nothing', async () => {
    const ctx = new FakeContext();
    const engine = createEngine(asCtx(ctx));
    engine.load(timeline(), 4);
    engine.setTempo(120);
    await engine.play();
    const before = ctx.oscillators.slice();
    expect(before.every((o) => o.type === 'triangle')).toBe(true);
    const stoppedBefore = before.map((o) => o.stopped.length);
    engine.setInstrument('pipe-organ');
    // Already-sounding notes are neither stopped nor changed.
    expect(before.map((o) => o.stopped.length)).toEqual(stoppedBefore);
    expect(before.every((o) => o.type === 'triangle')).toBe(true);
    expect(() => engine.pause()).not.toThrow();
    expect(() => engine.stop()).not.toThrow();
    // Switching back and forth while stopped does not throw either.
    engine.setInstrument('default');
    engine.setInstrument('pipe-organ');
    engine.dispose();
  });
});
