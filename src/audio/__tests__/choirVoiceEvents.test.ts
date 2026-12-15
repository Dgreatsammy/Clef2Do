// @vitest-environment happy-dom
// Event level: the real engine and scheduler drive a recording fake of the audio graph. The notes Choir Voice
// starts must be the score's notes, exactly as for Synth (pitch, onset, length within 1 ms), with chords
// simultaneous, ties not retriggered and rests silent.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runImportPipeline, loadSampleScore } from '../../import/pipeline.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import type { Score } from '../../music/types.ts';
import { createEngine } from '../engine.ts';
import { partGains } from '../mix.ts';
import { buildTimeline } from '../timeline.ts';
import type { InstrumentId, PartMixState, PartVoice, PlaybackEngine, Timeline } from '../types.ts';
import { ATTACK } from '../choirVoice.ts';
import { FakeContext, FakeFilter, FakeGain } from './fakeAudio.ts';

interface NodeFs {
  readFileSync: (p: string) => Uint8Array & { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;

async function library(file: string): Promise<Score> {
  const bytes = fs.readFileSync(`public/library/${file}`);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const result = await runImportPipeline(new File([buffer], file));
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
async function sample(name: string): Promise<Score> {
  const result = await loadSampleScore(name);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

interface Heard {
  partIndex: number;
  frequency: number;
  start: number;
  /** When the written note ends, as far as the envelope is concerned (the last release curve ends here). */
  end: number;
}

interface Run {
  ctx: FakeContext;
  engine: PlaybackEngine;
  timeline: Timeline;
  partNodes: FakeGain[];
}

/** Plays a whole score at 120 bpm on fake timers and reads back every note the instrument started. */
async function run(score: Score, instrument: InstrumentId, mix?: { states: PartMixState[]; myPart: number | null }): Promise<Run> {
  const ctx = new FakeContext();
  const engine = createEngine(ctx as unknown as AudioContext);
  const timeline = buildTimeline(score);
  const voices: PartVoice[] = score.parts.map((p) => p.voice);
  engine.load(timeline, score.parts.length, voices);
  engine.setTempo(120);
  if (mix !== undefined) engine.setMix(mix.states, mix.myPart);
  engine.setInstrument(instrument);
  let ended = false;
  engine.onEnd(() => {
    ended = true;
  });
  await engine.play();
  for (let i = 0; i < 20000 && !ended; i++) {
    ctx.currentTime += 0.025;
    vi.advanceTimersByTime(25);
  }
  expect(ended).toBe(true);
  // gains[0] is the master gain; the part nodes follow in order.
  const partNodes = ctx.gains.slice(1, 1 + score.parts.length);
  return { ctx, engine, timeline, partNodes };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** The partIndex of each note started, recovered from the order of the bank inputs the note feeds. */
function choirNotes(r: Run): Heard[] {
  const { ctx } = r;
  // Banks are created in part order, 6 nodes of interest each; find the input gain of each bank by what it feeds.
  const bankInputs: FakeGain[] = ctx.gains.filter((g) => g.connected.some((c) => c instanceof FakeFilter && c.type === 'peaking'));
  const notes: Heard[] = [];
  for (const osc of ctx.oscillators.filter((o) => o.type === 'sawtooth')) {
    const envelope = osc.connected[0] as FakeGain;
    const killer = envelope.connected[0] as FakeGain;
    const input = killer.connected[0] as FakeGain;
    const events = envelope.gain.events;
    const releases = events.filter((e) => e.kind === 'curve' && e.curve !== undefined && (e.curve[0] ?? 0) > 0.5);
    const last = releases.at(-1);
    notes.push({
      partIndex: bankInputs.indexOf(input),
      frequency: osc.frequency.value,
      start: osc.starts[0] ?? NaN,
      end: last === undefined ? NaN : last.time + (last.duration ?? 0),
    });
  }
  return notes;
}

function synthNotes(r: Run): Heard[] {
  const ctx = r.ctx;
  return ctx.oscillators
    .filter((o) => o.type === 'triangle')
    .map((osc) => {
      const killer = (osc.connected[0] as FakeGain).connected[0] as FakeGain;
      return {
        partIndex: r.partNodes.indexOf(killer.connected[0] as FakeGain),
        frequency: osc.frequency.value,
        start: osc.starts[0] ?? NaN,
        // The Synth fades out over 10 ms past the written end; the oscillator stops 20 ms after that.
        end: (osc.stops.at(-1) ?? NaN) - 0.02 - 0.01,
      };
    });
}

const byPartAndStart = (a: Heard, b: Heard): number => a.partIndex - b.partIndex || a.start - b.start || a.frequency - b.frequency;

const SCORES: [string, () => Promise<Score>][] = [
  ['Lift Every Voice and Sing (library)', () => library('lift-every-voice-and-sing-7606a3f0.mxl')],
  ...SAMPLE_CATALOGUE.map((s): [string, () => Promise<Score>] => [`sample ${s.name}`, () => sample(s.name)]),
];

describe('Choir Voice plays the score exactly as Synth does', () => {
  for (const [title, load] of SCORES) {
    it(`${title}: same notes, onsets and lengths (within 1 ms), ties merged, rests silent`, async () => {
      const score = await load();
      const choir = await run(score, 'choir-voice');
      const synth = await run(score, 'default');
      const a = choirNotes(choir).sort(byPartAndStart);
      const b = synthNotes(synth).sort(byPartAndStart);
      expect(a.length).toBe(b.length);
      expect(a.length).toBe(choir.timeline.parts.reduce((n, p) => n + p.notes.length, 0));
      expect(a.every((n) => n.partIndex >= 0)).toBe(true);
      const attack = ATTACK;
      a.forEach((note, i) => {
        const other = b[i] as Heard;
        expect(note.partIndex).toBe(other.partIndex);
        expect(note.frequency).toBeCloseTo(other.frequency, 6);
        expect(Math.abs(note.start - other.start)).toBeLessThan(0.001);
        // The note ends where Synth's does; at a legato join (the next note of the part starts there) it
        // fades over that note's attack, so it may run on by at most one attack.
        const over = note.end - other.end;
        expect(over).toBeGreaterThan(-0.001);
        expect(over).toBeLessThanOrEqual(attack + 0.001);
      });
      // Rests and repeated-note gaps are silent: where Synth's notes leave a gap, the choir note has ended
      // before the next one starts (only an exactly adjacent note may be crossed over).
      let gaps = 0;
      let joins = 0;
      for (let i = 1; i < a.length; i++) {
        const prev = a[i - 1] as Heard;
        const next = a[i] as Heard;
        if (prev.partIndex !== next.partIndex || next.start - prev.start < 1e-6) continue;
        const written = (b[i] as Heard).start - (b[i - 1] as Heard).end;
        if (written > 0.002) {
          gaps += 1;
          expect(next.start - prev.end).toBeGreaterThan(-0.001);
        } else {
          joins += 1;
        }
      }
      expect(gaps + joins).toBeGreaterThan(0);
      for (const [index, part] of choir.timeline.parts.entries()) expect(a.filter((n) => n.partIndex === index).length).toBe(part.notes.length);
      // No two notes of one part start on the same pitch at the same time (ties are not retriggered).
      for (let i = 1; i < a.length; i++) {
        const x = a[i - 1] as Heard;
        const y = a[i] as Heard;
        if (x.partIndex === y.partIndex && Math.abs(x.frequency - y.frequency) < 1e-6) expect(y.start).toBeGreaterThan(x.start + 0.001);
      }
    });
  }

  it('starts the notes of a chord at the same moment', async () => {
    const score = await sample('alleluia');
    const r = await run(score, 'choir-voice');
    const notes = choirNotes(r).sort((x, y) => x.start - y.start);
    const first = notes.slice(0, 4);
    expect(new Set(first.map((n) => n.partIndex)).size).toBe(4);
    for (const n of first) expect(Math.abs(n.start - (first[0] as Heard).start)).toBeLessThan(0.0005);
  });

  it('does not play a part-range voice of the wrong type: every part gets a bank', async () => {
    const score = await sample('evening-song');
    const r = await run(score, 'choir-voice');
    expect(r.ctx.filters.filter((f) => f.type === 'peaking')).toHaveLength(score.parts.length);
  });
});

describe('mix', () => {
  it('Solo and My Part act on the part gain nodes that every voice feeds', async () => {
    const score = await sample('alleluia');
    const n = score.parts.length;
    const solo: PartMixState[] = score.parts.map((_, i) => ({ soloed: i === 1 }));
    const soloRun = await run(score, 'choir-voice', { states: solo, myPart: null });
    expect(soloRun.partNodes.map((g) => g.gain.value)).toEqual(partGains(solo, null));
    expect(soloRun.partNodes.map((g) => g.gain.value)).toEqual(score.parts.map((_, i) => (i === 1 ? 1 : 0)));

    const none: PartMixState[] = score.parts.map(() => ({ soloed: false }));
    const mine = await run(score, 'choir-voice', { states: none, myPart: 2 });
    expect(mine.partNodes.map((g) => g.gain.value)).toEqual(score.parts.map((_, i) => (i === 2 ? 1 : 0.25)));
    expect(n).toBe(4);

    // Every bank feeds one part node, so those gains reach the sound; none feeds the master directly.
    for (const part of mine.partNodes) expect(mine.ctx.gains.filter((g) => g.connected.includes(part)).length).toBe(1);
  });

  it('changes the mix of a running engine through the same nodes', async () => {
    const ctx = new FakeContext();
    const engine = createEngine(ctx as unknown as AudioContext);
    const score = await sample('alleluia');
    engine.load(buildTimeline(score), score.parts.length);
    engine.setInstrument('choir-voice');
    engine.setMix(score.parts.map(() => ({ soloed: false })), null);
    await engine.play();
    engine.setMix(score.parts.map((_, i) => ({ soloed: i === 0 })), null);
    const nodes = ctx.gains.slice(1, 5);
    const targets = nodes.map((g) => g.gain.events.at(-1)?.value);
    expect(targets).toEqual([1, 0, 0, 0]);
  });
});

describe('instrument switching', () => {
  it('keeps Synth and Pipe Organ free of the choir code: no filters, no sawtooth', async () => {
    const score = await sample('alleluia');
    for (const instrument of ['default', 'pipe-organ'] as const) {
      const r = await run(score, instrument);
      expect(r.ctx.filters).toHaveLength(0);
      expect(r.ctx.oscillators.some((o) => o.type === 'sawtooth')).toBe(false);
      expect(r.ctx.oscillators.some((o) => o.type === (instrument === 'default' ? 'triangle' : 'sine'))).toBe(true);
    }
  });

  it('switches to Choir Voice for notes scheduled afterwards and back, as the other instruments do', async () => {
    const ctx = new FakeContext();
    const engine = createEngine(ctx as unknown as AudioContext);
    const score = await sample('evening-song');
    engine.load(buildTimeline(score), score.parts.length, score.parts.map((p) => p.voice));
    engine.setTempo(120);
    await engine.play();
    const step = (seconds: number): void => {
      for (let i = 0; i < seconds / 0.025; i++) {
        ctx.currentTime += 0.025;
        vi.advanceTimersByTime(25);
      }
    };
    step(1);
    const before = ctx.oscillators.length;
    expect(ctx.oscillators.every((o) => o.type === 'triangle')).toBe(true);
    engine.setInstrument('choir-voice');
    await vi.dynamicImportSettled();
    step(1);
    expect(ctx.oscillators.slice(before).some((o) => o.type === 'sawtooth')).toBe(true);
    // Notes already sounding were not touched.
    expect(ctx.oscillators.slice(0, before).every((o) => o.type === 'triangle')).toBe(true);
    const mid = ctx.oscillators.length;
    engine.setInstrument('default');
    step(1);
    const later = ctx.oscillators.slice(mid).filter((o) => o.type !== 'sine');
    expect(later.some((o) => o.type === 'triangle')).toBe(true);
    engine.dispose();
  });

  it('cancels every Choir Voice note on stop', async () => {
    const ctx = new FakeContext();
    const engine = createEngine(ctx as unknown as AudioContext);
    const score = await sample('alleluia');
    engine.load(buildTimeline(score), score.parts.length);
    engine.setInstrument('choir-voice');
    await engine.play();
    for (let i = 0; i < 20; i++) {
      ctx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
    const sounding = ctx.oscillators.filter((o) => o.type === 'sawtooth');
    expect(sounding.length).toBeGreaterThan(0);
    engine.stop();
    for (const osc of sounding) expect(osc.stops.at(-1) ?? 0).toBeLessThanOrEqual(ctx.currentTime + 0.1 + 1e-9);
  });
});
