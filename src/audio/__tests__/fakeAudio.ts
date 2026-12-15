// A recording fake of the Web Audio graph for event-level tests (no sound is made). It keeps the scheduled
// automation of every parameter so a test can evaluate the gain curve a real browser would render.

export interface ParamEvent {
  kind: 'set' | 'ramp' | 'curve' | 'target';
  time: number;
  value: number;
  duration?: number;
  curve?: Float32Array;
}

export class FakeParam {
  value = 0;
  events: ParamEvent[] = [];
  setValueAtTime(value: number, time: number): this {
    this.events.push({ kind: 'set', time, value });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number): this {
    this.events.push({ kind: 'ramp', time, value });
    return this;
  }
  setValueCurveAtTime(curve: Float32Array, time: number, duration: number): this {
    this.events.push({ kind: 'curve', time, value: 0, duration, curve });
    return this;
  }
  setTargetAtTime(value: number, time: number): this {
    this.events.push({ kind: 'target', time, value });
    return this;
  }
  cancelScheduledValues(time: number): this {
    this.events = this.events.filter((e) => e.time < time);
    return this;
  }
  /** Gain at `t` for automation made of set and curve events (what the choir envelope uses). */
  at(t: number): number {
    let value = this.value;
    for (const e of [...this.events].sort((a, b) => a.time - b.time)) {
      if (e.time > t) break;
      if (e.kind === 'set') value = e.value;
      if (e.kind === 'curve' && e.curve !== undefined && e.duration !== undefined) {
        const x = Math.min(1, (t - e.time) / e.duration) * (e.curve.length - 1);
        const i = Math.min(e.curve.length - 2, Math.floor(x));
        const a = e.curve[i] ?? 0;
        const b = e.curve[i + 1] ?? a;
        value = a + (b - a) * (x - i);
      }
    }
    return value;
  }
}

export class FakeNode {
  connected: (FakeNode | FakeParam)[] = [];
  disconnected = 0;
  connect<T extends FakeNode | FakeParam>(target: T): T {
    this.connected.push(target);
    return target;
  }
  disconnect(): void {
    this.disconnected += 1;
  }
}

export class FakeGain extends FakeNode {
  gain = new FakeParam();
}

export class FakeFilter extends FakeNode {
  type = 'lowpass';
  frequency = new FakeParam();
  Q = new FakeParam();
  gain = new FakeParam();
}

export class FakeOscillator extends FakeNode {
  type = 'sine';
  frequency = new FakeParam();
  detune = new FakeParam();
  starts: number[] = [];
  stops: number[] = [];
  onended: (() => void) | null = null;
  start(time = 0): void {
    this.starts.push(time);
  }
  stop(time = 0): void {
    this.stops.push(time);
  }
}

export class FakeContext {
  currentTime = 0;
  sampleRate = 48000;
  state = 'running';
  destination = new FakeNode();
  gains: FakeGain[] = [];
  filters: FakeFilter[] = [];
  oscillators: FakeOscillator[] = [];
  createGain(): FakeGain {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }
  createBiquadFilter(): FakeFilter {
    const node = new FakeFilter();
    this.filters.push(node);
    return node;
  }
  createOscillator(): FakeOscillator {
    const node = new FakeOscillator();
    this.oscillators.push(node);
    return node;
  }
  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}
