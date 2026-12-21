// @vitest-environment happy-dom
// Recorded Choir (Baseline): the port of the approved renderer (docs/audio/tools/recorded/ceiling.py), its bank, and its plan.
// The reference values come from running ceiling.py itself (docs/audio/data/recorded-baseline/reference-choices.json).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { runImportPipeline } from '../../import/pipeline.ts';
import type { Score } from '../../music/types.ts';
import { PyRandom } from '../recordedChoir/pyRandom.ts';
import { limitDenominator, rateShift, resamplePoly } from '../recordedChoir/resamplePoly.ts';
import { decodeBank, riceDecode, type RecordedBank } from '../recordedChoir/bank.ts';
import { emptyStat, buildVoice, MAX_SHIFT, npMean, pyRound, SINGERS, voiceSeed, type PartName, type VoiceNote } from '../recordedChoir/baseline.ts';
import { passStart, planPass } from '../recordedChoir/plan.ts';
import { pitchName, rangeReport } from '../recordedChoir/range.ts';
import { createScheduler } from '../scheduler.ts';
import { buildTimeline } from '../timeline.ts';
import type { ScheduledNote, Timeline } from '../types.ts';
import fixture from './resamplePolyFixture.json';

const root = process.cwd();
const BANK_FILE = join(root, 'public/audio/recorded-choir/recorded-choir-baseline.bin');
const toArrayBuffer = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

interface RefVoice {
  singer: string;
  segments: [string, string][];
  shifts: number[];
  transitions: number;
  notes: number;
}
const reference = JSON.parse(readFileSync(join(root, 'docs/audio/data/recorded-baseline/reference-choices.json'), 'utf8')) as Record<string, Record<string, RefVoice>>;
interface PassageNote {
  partIndex: number;
  frequency: number;
  startTime: number;
  duration: number;
}
const passages = JSON.parse(readFileSync(join(root, 'docs/audio/data/phrase-choir/passages.json'), 'utf8')) as Record<string, { notes: PassageNote[] }>;

let bank: RecordedBank;
beforeAll(async () => {
  bank = await decodeBank(toArrayBuffer(readFileSync(BANK_FILE)));
}, 30000);

describe('Python-compatible random numbers (CPython random.Random)', () => {
  it('reproduces getrandbits, choice, uniform and random for the seeds the baseline uses', () => {
    const a = new PyRandom(7);
    expect([a.nextUint32(), a.nextUint32(), a.nextUint32()]).toEqual([1390851128, 4071050724, 647892279]);
    const b = new PyRandom(7);
    expect(b.choice([0, 1, 2, 3, 4, 5])).toBe(2);
    expect(b.choice([0])).toBe(0);
    expect(b.uniform(-0.012, 0.012)).toBe(-0.0025242360858438364);
    const c = new PyRandom(3017);
    for (let i = 0; i < 1500; i++) c.random();
    expect(c.random()).toBe(0.6232649064045215);
    const d = new PyRandom(17);
    expect([d.choice([0, 1, 2, 3, 4, 5]), d.choice([0]), d.uniform(-0.012, 0.012)]).toEqual([4, 0, 0.007360578650848298]);
  });
});

describe('resampling (scipy.signal.resample_poly and Fraction.limit_denominator)', () => {
  const x = Float64Array.from(fixture.x as number[]);
  it.each([
    [126, 139],
    [291, 227],
    [160, 441],
    [2, 1],
  ])('matches scipy for %i/%i to 1e-8', (up, down) => {
    const y = resamplePoly(x, up, down);
    const expected = (fixture as unknown as Record<string, number[]>)[`${up}_${down}`] as number[];
    expect(y.length).toBe(expected.length);
    let worst = 0;
    expected.forEach((v, i) => (worst = Math.max(worst, Math.abs((y[i] ?? 0) - v))));
    expect(worst).toBeLessThan(1e-8);
  });
  it('approximates a pitch ratio with a denominator of at most 400 exactly as Python does', () => {
    expect(limitDenominator(2 ** (1.7 / 12), 400)).toEqual([139, 126]);
    expect(limitDenominator(2 ** (-4.3 / 12), 400)).toEqual([227, 291]);
    expect(limitDenominator(1, 400)).toEqual([1, 1]);
  });
  it('changes pitch by resampling: a note shifted up by 12 semitones is half as long', () => {
    const tone = Float64Array.from({ length: 4000 }, (_, i) => Math.sin((2 * Math.PI * 200 * i) / 44100));
    expect(rateShift(tone, 12).length).toBe(2000);
    expect(rateShift(tone, -12).length).toBe(8000);
  });
  it('rounds and averages like Python and numpy', () => {
    expect([pyRound(0.5), pyRound(1.5), pyRound(2.5), pyRound(-0.5), pyRound(2.4), pyRound(2.6)]).toEqual([0, 2, 2, 0, 2, 3]);
    expect(npMean([1, 2, 3, 4])).toBe(2.5);
  });
});

/** Test-only encoder, the same layout as docs/audio/tools/recorded-baseline/build_bank.py. */
function riceEncode(y: Int16Array, block: number): Uint8Array {
  const bits: number[] = [];
  const put = (value: number, n: number): void => {
    for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  const e = Array.from(y, (v, i) => v - 2 * (y[i - 1] ?? 0) + (y[i - 2] ?? 0));
  const u = e.map((v) => (v >= 0 ? 2 * v : -2 * v - 1));
  for (let i = 0; i < u.length; i += block) {
    const blk = u.slice(i, i + block);
    let k = 0;
    let best = Infinity;
    for (let kk = 0; kk < 20; kk++) {
      const cost = blk.reduce((s, v) => s + Math.floor(v / 2 ** kk), 0) + blk.length * (kk + 1);
      if (cost < best) {
        best = cost;
        k = kk;
      }
    }
    put(k, 5);
    for (const v of blk) {
      const q = Math.floor(v / 2 ** k);
      for (let j = 0; j < q; j++) bits.push(0);
      bits.push(1);
      put(v % 2 ** k, k);
    }
  }
  while (bits.length % 8) bits.push(0);
  return Uint8Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(8 * i, 8 * i + 8).reduce((a, b) => a * 2 + b, 0));
}

describe('the bank file', () => {
  it('decodes what the encoder wrote, sample for sample, including large steps', () => {
    const y = Int16Array.from({ length: 5000 }, (_, i) => Math.round(9000 * Math.sin(i / 9) + (i % 997 === 0 ? 20000 : 0)));
    expect(Array.from(riceDecode(riceEncode(y, 1024), y.length, 1024))).toEqual(Array.from(y));
  });

  it('holds eight singers, two or more scale and arpeggio files each, at 22.05 kHz', () => {
    expect(bank.info.rate).toBe(22050);
    for (const pair of Object.values(SINGERS)) {
      for (const id of pair) expect(bank.singer(id).byFile.size).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps the 44.1 kHz time base: a slice is the length asked for, and is silent beyond the recorded span', () => {
    const file = [...bank.singer('f3').byFile.keys()][0] as string;
    expect(bank.slice(file, 40000, 52000)).toHaveLength(12000);
    expect(bank.slice(file, 0, 100).every((v) => v === 0)).toBe(true);
    expect(bank.slice(file, 50000, 49000)).toHaveLength(0);
  });

  it('states the source and licence of the recordings in its header', () => {
    expect(bank.info.license).toContain('CC BY 4.0');
    expect(bank.info.source).toContain('VocalSet');
    expect(bank.info.changes).toContain('resampled');
  });

  it('rejects damaged files instead of playing noise', async () => {
    const file = readFileSync(BANK_FILE);
    await expect(decodeBank(new ArrayBuffer(4))).rejects.toThrow();
    await expect(decodeBank(toArrayBuffer(file.subarray(0, 4000)))).rejects.toThrow();
    const bad = Buffer.from(file);
    bad.write('XXXX', 0);
    await expect(decodeBank(toArrayBuffer(bad))).rejects.toThrow();
    const cut = file.subarray(0, Math.floor(file.length / 2));
    await expect(decodeBank(toArrayBuffer(cut))).rejects.toThrow();
  });
});

function notesOf(passage: string, partIndex: number): VoiceNote[] {
  return (passages[passage]?.notes ?? [])
    .filter((n) => n.partIndex === partIndex)
    .sort((a, b) => a.startTime - b.startTime)
    .map((n) => ({ midi: pyRound(69 + 12 * Math.log2(n.frequency / 440)), start: n.startTime, duration: n.duration }));
}

function chooseAll(passage: string, part: PartName, partIndex: number, singer: number): { segments: [string, string][]; shifts: number[]; stat: ReturnType<typeof emptyStat> } {
  const notes = notesOf(passage, partIndex);
  const stat = emptyStat(notes.length);
  for (const step of buildVoice(bank.singer(SINGERS[part][singer] as string), notes, voiceSeed(partIndex, singer), stat)) void step;
  return { segments: stat.segments, shifts: stat.shifts, stat };
}

describe('the port makes the approved baseline\'s choices (ceiling.py reference)', () => {
  it.each([
    ['lowalto', 'alto', 1, 0],
    ['lowalto', 'alto', 1, 1],
    ['lift', 'soprano', 0, 0],
    ['lift', 'soprano', 0, 1],
    ['lift', 'alto', 1, 0],
    ['lift', 'alto', 1, 1],
    ['lift', 'tenor', 2, 0],
    ['lift', 'tenor', 2, 1],
    ['lift', 'bass', 3, 0],
    ['lift', 'bass', 3, 1],
  ] as const)('%s %s (part %i), singer %i: same recordings, same runs, same pitch shifts', (passage, part, partIndex, singer) => {
    const ref = (reference[passage] as Record<string, RefVoice>)[`${part}__${singer}`] as RefVoice;
    const got = chooseAll(passage, part, partIndex, singer);
    expect(got.segments).toEqual(ref.segments);
    expect(got.shifts).toHaveLength(ref.shifts.length);
    got.shifts.forEach((s, i) => expect(Math.abs(s - (ref.shifts[i] as number))).toBeLessThan(1e-6));
    expect(got.stat.transitions).toBe(ref.transitions);
  });

  it('keeps the baseline\'s known behaviour: isolated notes ignore the shift limit, so the low alto is shifted heavily, not silenced', () => {
    for (const singer of [0, 1]) {
      const got = chooseAll('lowalto', 'alto', 1, singer);
      const beyond = got.shifts.filter((s) => s > MAX_SHIFT + 1e-6).length;
      expect(got.shifts).toHaveLength(23);
      expect(beyond).toBe(22);
      expect(Math.max(...got.shifts)).toBeGreaterThan(6.8);
      expect(got.stat.transitions).toBe(0);
      expect(got.stat.segments.every((s) => s[1] === 'isolated')).toBe(true);
    }
  });
});

describe('the pass plan equals what the scheduler hands to the sink', () => {
  let timeline: Timeline;
  beforeAll(async () => {
    const bytes = readFileSync(join(root, 'public/library/lift-every-voice-and-sing-7606a3f0.mxl'));
    const result = await runImportPipeline(new File([new Uint8Array(bytes)], 'lift.mxl'));
    if (!result.ok) throw new Error(result.error.message);
    const score: Score = result.value;
    timeline = buildTimeline(score);
  }, 30000);

  function runScheduler(bpm: number, loop: { startMeasure: number; endMeasure: number } | null, fromBeat: number | undefined, seconds: number): ScheduledNote[] {
    let now = 0;
    const timers: { at: number; run: () => void }[] = [];
    const out: ScheduledNote[] = [];
    const scheduler = createScheduler({
      timeline,
      clock: { now: () => now },
      sink: { schedule: (n) => out.push(n), cancelAll: () => undefined },
      setTimer: (run, ms) => {
        timers.push({ at: now + ms / 1000, run });
        return timers.length;
      },
      clearTimer: () => undefined,
      tempo: bpm,
    });
    scheduler.setLoop(loop);
    scheduler.play(fromBeat);
    while (now < seconds) {
      now += 0.025;
      const due = timers.splice(0).filter((t) => {
        if (t.at <= now) return true;
        timers.push(t);
        return false;
      });
      for (const t of due) t.run();
    }
    return out;
  }

  it.each([[72], [120]])('whole score at %i BPM: every note, in order, with the same start, length and index', (bpm) => {
    const plan = planPass(timeline, bpm, null, undefined);
    const origin = 0.05; // the scheduler's start delay
    const scheduled = runScheduler(bpm, null, undefined, 1000);
    for (let part = 0; part < timeline.parts.length; part++) {
      const got = scheduled.filter((n) => n.partIndex === part);
      const want = plan.parts[part] ?? [];
      expect(got.length).toBe(want.length);
      got.forEach((n, i) => {
        const p = want[i];
        expect(n.noteIndex).toBe(p?.index);
        expect(n.startTime - origin).toBeCloseTo(p?.start ?? NaN, 6);
        expect(n.duration).toBeCloseTo(p?.duration ?? NaN, 6);
        expect(n.skipped ?? 0).toBeCloseTo(0, 9);
      });
    }
  });

  it('a seek into the score and a loop region: same notes, notes under way are cut at the start', () => {
    const loop = { startMeasure: 2, endMeasure: 4 };
    const seek = timeline.measureStartBeats[3] as number;
    const plan = planPass(timeline, 96, loop, seek + 0.5);
    expect(plan.fromBeat).toBeCloseTo(seek + 0.5, 9);
    expect(plan.regionStart).toBe(timeline.measureStartBeats[2]);
    const scheduled = runScheduler(96, loop, seek + 0.5, (plan.seconds * 0.9));
    for (let part = 0; part < timeline.parts.length; part++) {
      const got = scheduled.filter((n) => n.partIndex === part);
      const want = plan.parts[part] ?? [];
      expect(got.length).toBeGreaterThan(0);
      got.forEach((n, i) => {
        const p = want[i];
        expect(n.noteIndex).toBe(p?.index);
        expect(n.duration + (n.skipped ?? 0)).toBeGreaterThan(0);
        expect(n.startTime - 0.05).toBeCloseTo(p?.start ?? NaN, 6);
      });
    }
  });

  it('starts at the region start when asked for a beat outside it', () => {
    const loop = { startMeasure: 2, endMeasure: 3 };
    const s = passStart(timeline, loop, 0);
    expect(s.from).toBe(s.start);
  });
});

describe('the out-of-range notice (information only: the sound is unchanged)', () => {
  const timelineOf = async (file: string): Promise<{ timeline: Timeline; score: Score }> => {
    const result = await runImportPipeline(new File([new Uint8Array(readFileSync(join(root, file)))], file.split('/').pop() as string));
    if (!result.ok) throw new Error(result.error.message);
    return { timeline: buildTimeline(result.value), score: result.value };
  };

  it('Lift Every Voice and Sing: only the bass reaches below the recorded range (the A-flat 2 notes)', async () => {
    const { timeline, score } = await timelineOf('public/library/lift-every-voice-and-sing-7606a3f0.mxl');
    const report = rangeReport(timeline, score.parts.map((p) => p.voice), bank.info.singerMidis);
    expect(report.map((r) => r.voiceType)).toEqual(['soprano', 'alto', 'tenor', 'bass']);
    const bass = report[3]!;
    expect(bass.beyond).toBeGreaterThan(0);
    expect(bass.lowest).toBe(44);
    expect(pitchName(bass.lowest!)).toBe('A♭2');
    for (const r of report) expect(r.beyond).toBeLessThan(r.notes);
  });

  it('the low-alto probe: 22 of its 23 notes are out of range, which is the 44 of 46 singer notes the baseline shifts beyond 1.5', async () => {
    const { timeline, score } = await timelineOf('docs/audio/data/recorded-baseline/low-alto-probe.musicxml');
    const report = rangeReport(timeline, score.parts.map((p) => p.voice), bank.info.singerMidis);
    const alto = report.find((r) => r.voiceType === 'alto' && r.notes > 0)!;
    expect(alto.notes).toBe(23);
    expect(alto.beyond).toBe(22);
    expect(alto.maxDistance).toBeGreaterThan(6.5);
  });

  it('agrees with the shifts the port actually applies: every isolated note shifted beyond 1.5 semitones is counted', () => {
    const notes = notesOf('lowalto', 1);
    for (const singer of [0, 1]) {
      const got = chooseAll('lowalto', 'alto', 1, singer);
      const recorded = bank.info.singerMidis[SINGERS.alto[singer]]!;
      got.shifts.forEach((shift, i) => {
        const nearest = Math.min(...recorded.map((m) => Math.abs((notes[i] as VoiceNote).midi - m)));
        // The baseline picks among recorded notes within 0.3 semitones of the nearest one.
        expect(shift).toBeGreaterThanOrEqual(nearest - 1e-9);
        expect(shift).toBeLessThanOrEqual(nearest + 0.3 + 1e-9);
      });
    }
  });
});
