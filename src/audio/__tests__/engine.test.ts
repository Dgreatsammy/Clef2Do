import { describe, it, expect } from 'vitest';
import { createEngine } from '../engine.ts';
import type { BeatPosition, Timeline } from '../types.ts';

/** A minimal fake Web Audio graph: records what the engine builds and schedules. */
class FakeParam {
  value = 0;
  targets: { target: number; time: number }[] = [];
  setValueAtTime(): void {}
  linearRampToValueAtTime(): void {}
  setTargetAtTime(target: number, time: number): void {
    this.targets.push({ target, time });
  }
}

class FakeNode {
  connected: FakeNode[] = [];
  connect(node: FakeNode): FakeNode {
    this.connected.push(node);
    return node;
  }
  disconnect(): void {}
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
  destination = new FakeNode();
  gains: FakeGain[] = [];
  oscillators: FakeOscillator[] = [];
  closeCalls = 0;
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
    this.closeCalls += 1;
    return Promise.resolve();
  }
}

/** Two parts, two beats each: part 0 plays 200 then 300 Hz, part 1 plays 100 then 150 Hz. */
function timeline(): Timeline {
  return {
    parts: [
      {
        partIndex: 0,
        notes: [
          { startBeat: 0, lengthBeats: 1, frequency: 200, measureIndex: 0, beatIndex: 0 },
          { startBeat: 1, lengthBeats: 1, frequency: 300, measureIndex: 0, beatIndex: 1 },
        ],
      },
      {
        partIndex: 1,
        notes: [
          { startBeat: 0, lengthBeats: 1, frequency: 100, measureIndex: 0, beatIndex: 0 },
          { startBeat: 1, lengthBeats: 1, frequency: 150, measureIndex: 0, beatIndex: 1 },
        ],
      },
    ],
    measureStartBeats: [0],
    totalBeats: 2,
    beatStarts: [
      { measureIndex: 0, beatIndex: 0, startBeat: 0 },
      { measureIndex: 0, beatIndex: 1, startBeat: 1 },
    ],
  };
}

function setup(): { fake: FakeContext; engine: ReturnType<typeof createEngine> } {
  const fake = new FakeContext();
  const engine = createEngine(fake as unknown as AudioContext);
  return { fake, engine };
}

const open = { soloed: false };
const soloed = { soloed: true };

describe('engine with a fake AudioContext', () => {
  it('uses the context it is given: a master gain at 0.8 connected to the destination', () => {
    const { fake, engine } = setup();
    expect(fake.gains).toHaveLength(1);
    expect(fake.gains[0]?.gain.value).toBe(0.8);
    expect(fake.gains[0]?.connected).toEqual([fake.destination]);
    engine.dispose();
  });

  it('load builds one gain node per part, connected to the master gain', () => {
    const { fake, engine } = setup();
    engine.load(timeline(), 2);
    expect(fake.gains).toHaveLength(3);
    const master = fake.gains[0];
    expect(fake.gains[1]?.connected).toEqual([master]);
    expect(fake.gains[2]?.connected).toEqual([master]);
    engine.dispose();
  });

  it('play schedules oscillators for the first notes of each part through the sink', async () => {
    const { fake, engine } = setup();
    const beats: (BeatPosition | null)[] = [];
    engine.onBeat((p) => beats.push(p));
    engine.load(timeline(), 2);
    engine.setTempo(120);
    await engine.play();
    // 0.25 s lookahead at 120 bpm (0.5 s per beat): only the notes on beat 0, starting after the 50 ms delay.
    expect(fake.oscillators.map((o) => o.frequency.value).sort((a, b) => a - b)).toEqual([100, 200]);
    for (const oscillator of fake.oscillators) {
      expect(oscillator.started).toEqual([0.05]);
      expect(oscillator.type).toBe('triangle');
    }
    expect(beats).toEqual([{ measureIndex: 0, beatIndex: 0 }]);
    engine.stop();
    engine.dispose();
  });

  it('setMix sets the gains directly the first time and ramps later changes', () => {
    const { fake, engine } = setup();
    engine.load(timeline(), 2);
    engine.setMix([open, soloed], null); // only the second part is soloed
    const [, first, second] = fake.gains;
    expect(first?.gain.value).toBe(0);
    expect(second?.gain.value).toBe(1);
    expect(first?.gain.targets).toHaveLength(0); // no ramp for the initial values

    engine.setMix([open, open], 1); // "my part" is the second part: the other drops to 0.25
    expect(first?.gain.targets).toEqual([{ target: 0.25, time: 0 }]);
    expect(second?.gain.targets).toEqual([{ target: 1, time: 0 }]);
    engine.dispose();
  });

  it('stop fades and stops every sounding note and silences the timer', async () => {
    const { fake, engine } = setup();
    engine.load(timeline(), 2);
    engine.setTempo(120);
    await engine.play();
    expect(fake.oscillators).toHaveLength(2);
    for (const oscillator of fake.oscillators) expect(oscillator.stopped).toHaveLength(1);
    fake.currentTime = 0.1;
    engine.stop();
    for (const oscillator of fake.oscillators) {
      expect(oscillator.stopped).toHaveLength(2); // the planned end plus the early stop
      expect(oscillator.stopped[1]).toBeLessThanOrEqual(0.2 + 1e-9);
    }
    // Each note's own stop gain was driven to 0 from the current time.
    const faded = fake.gains.filter((g) => g.gain.targets.some((t) => t.target === 0 && t.time === 0.1));
    expect(faded).toHaveLength(2);
    // Nothing more is scheduled after stop.
    const count = fake.oscillators.length;
    fake.currentTime = 5;
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    expect(fake.oscillators).toHaveLength(count);
    engine.dispose();
  });

  it('dispose closes the context once and ignores later calls', async () => {
    const { fake, engine } = setup();
    engine.load(timeline(), 2);
    await engine.play();
    engine.dispose();
    expect(fake.closeCalls).toBe(1);
    engine.dispose();
    expect(fake.closeCalls).toBe(1);
    await engine.play(); // does nothing after dispose
    expect(fake.oscillators).toHaveLength(2);
  });
});
