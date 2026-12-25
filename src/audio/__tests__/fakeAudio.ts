// A recording fake of the Web Audio graph for event-level tests (no sound is made). It keeps the scheduled
// automation of every parameter so a test can evaluate the gain curve a real browser would render.

export interface ParamEvent {
  kind: 'set' | 'ramp' | 'curve' | 'target';
  time: number;
  value: number;
  duration?: number;
  curve?: Float32Array;
}

/** What a browser throws for an automation event that overlaps a value curve (DOMException NotSupportedError). */
export class NotSupportedError extends Error {
  override name = 'NotSupportedError';
}

const curveEnd = (e: ParamEvent): number => e.time + (e.duration ?? 0);

/**
 * Follows the Web Audio rules for value curves (AudioParam, setValueCurveAtTime), so a test fails where a real
 * browser would throw:
 * - a curve over [T, T+D) may not contain any other event strictly inside it (T < time < T+D), whatever the order;
 * - an event added after the curve with a time in [T, T+D) is rejected too (Chromium rejects one exactly at T);
 * - two curves may not overlap. An event exactly at T+D, or a second curve starting at T+D, is allowed.
 * An event at exactly T that is added before the curve is accepted (Chromium does too), which is the order the
 * choir envelope uses: setValueAtTime(0, T) then setValueCurveAtTime(.., T, D).
 *
 * cancelScheduledValues(t) follows the spec: it removes every event whose time is >= t, and also an active
 * automation that began before t (a curve with T < t < T+D), restoring the earlier value at once. Chrome
 * implements the first part; a probe in headless Chromium also accepted a new curve after cancelling in the
 * middle of an old one, so it drops that curve as well. This matters only for a curve in progress at t, which
 * the choir code never cancels (its release always starts after its attack has ended).
 */
export class FakeParam {
  value = 0;
  events: ParamEvent[] = [];
  private insert(event: ParamEvent): void {
    const end = event.kind === 'curve' ? curveEnd(event) : event.time;
    for (const other of this.events) {
      if (other.kind === 'curve') {
        // Existing curve over [T, T+D): a later event or curve may not start inside it (T <= time < T+D, as in the
        // spec and in Chromium), nor may a new curve reach into it from before.
        if (event.time >= other.time && event.time < curveEnd(other)) {
          throw new NotSupportedError(`event at ${event.time} is inside the value curve ${other.time}..${curveEnd(other)}`);
        }
        if (event.kind === 'curve' && other.time > event.time && other.time < end) {
          throw new NotSupportedError(`value curve ${event.time}..${end} overlaps the curve at ${other.time}`);
        }
      }
      if (event.kind === 'curve' && other.time > event.time && other.time < end) {
        throw new NotSupportedError(`value curve ${event.time}..${end} contains the event at ${other.time}`);
      }
    }
    this.events.push(event);
  }
  setValueAtTime(value: number, time: number): this {
    this.insert({ kind: 'set', time, value });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number): this {
    this.insert({ kind: 'ramp', time, value });
    return this;
  }
  setValueCurveAtTime(curve: Float32Array, time: number, duration: number): this {
    if (!(duration > 0) || curve.length < 2) throw new NotSupportedError('a value curve needs a positive duration and 2+ points');
    this.insert({ kind: 'curve', time, value: 0, duration, curve });
    return this;
  }
  setTargetAtTime(value: number, time: number): this {
    this.insert({ kind: 'target', time, value });
    return this;
  }
  cancelScheduledValues(time: number): this {
    this.events = this.events.filter((e) => e.time < time && !(e.kind === 'curve' && curveEnd(e) > time));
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

export class FakeBuffer {
  readonly length: number;
  readonly sampleRate: number;
  readonly data: Float32Array;
  constructor(length: number, sampleRate: number) {
    this.length = length;
    this.sampleRate = sampleRate;
    this.data = new Float32Array(length);
  }
  get duration(): number {
    return this.length / this.sampleRate;
  }
  getChannelData(): Float32Array {
    return this.data;
  }
}

export class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  playbackRate = new FakeParam();
  starts: { when: number; offset: number | undefined }[] = [];
  stops: number[] = [];
  onended: (() => void) | null = null;
  start(when = 0, offset?: number): void {
    this.starts.push({ when, offset });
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
  bufferSources: FakeBufferSource[] = [];
  createBuffer(_channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(length, sampleRate);
  }
  createBufferSource(): FakeBufferSource {
    const node = new FakeBufferSource();
    this.bufferSources.push(node);
    return node;
  }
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
