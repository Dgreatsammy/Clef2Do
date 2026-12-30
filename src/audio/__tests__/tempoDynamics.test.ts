// @vitest-environment happy-dom
// D-111: the tempo map, the gain curve, slur legato and the "no markings, nothing changes" guarantees.
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { measureXml, noteXml, ATTRS, singlePart } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildTimeline } from '../timeline.ts';
import { createScheduler } from '../scheduler.ts';
import { createTimeMap, defaultTempoOf } from '../tempoMap.ts';
import { buildCurve, clampGain, GAIN_CAP, writeNoteDynamics } from '../dynamics.ts';
import { planPass } from '../recordedChoir/plan.ts';
import type { Score } from '../../music/types.ts';
import type { ScheduledNote, Timeline } from '../types.ts';

const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const q = (extra = ''): string => noteXml(extra);
const four = (extra = ''): string => q(extra) + q() + q() + q();
const sound = (t: string): string => `<sound tempo="${t}"/>`;
const dyn = (m: string): string => `<direction><direction-type><dynamics><${m}/></dynamics></direction-type></direction>`;
const wedge = (t: string): string => `<direction><direction-type><wedge type="${t}" number="1"/></direction-type></direction>`;
const slur = (t: string): string => `<notations><slur type="${t}" number="1"/></notations>`;
const near = (a: number, b: number, e = 1e-9): void => expect(Math.abs(a - b)).toBeLessThan(e);

/** 8 measures of 4/4; 60 at the start, 120 from measure 3, a dotted quarter = 40 (= 60 quarters) from measure 6. */
const changing = (): Score =>
  build(singlePart(
    measureXml('1', ATTRS + sound('60') + four()) + measureXml('2', four()) + measureXml('3', sound('120') + four()) + measureXml('4', four()) +
    measureXml('5', four()) + measureXml('6', `<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>40</per-minute></metronome></direction-type></direction>` + four()) +
    measureXml('7', four()) + measureXml('8', four()),
  ));

function run(timeline: Timeline, tempo: number, seconds: number, setup?: (s: ReturnType<typeof createScheduler>) => void, fromBeat = 0): { notes: ScheduledNote[]; start: number } {
  let time = 100;
  const notes: ScheduledNote[] = [];
  const timers: { at: number; fn: () => void }[] = [];
  const s = createScheduler({
    timeline, clock: { now: () => time }, sink: { schedule: (n) => void notes.push(n), cancelAll: () => undefined },
    setTimer: (fn, ms) => { timers.push({ at: time + ms / 1000, fn }); return timers.length; }, clearTimer: () => undefined, tempo,
  });
  setup?.(s);
  s.play(fromBeat);
  const end = time + seconds;
  while (time < end) {
    timers.sort((a, b) => a.at - b.at);
    const next = timers.shift();
    if (next === undefined) break;
    time = Math.max(time, next.at);
    next.fn();
  }
  return { notes, start: 100 + 0.05 };
}

describe('the tempo map', () => {
  it('is built from the markings, in displayed beats per minute', () => {
    const t = buildTimeline(changing());
    expect(t.tempoMap).toEqual([{ beat: 0, bpm: 60 }, { beat: 8, bpm: 120 }, { beat: 20, bpm: 60 }]);
    expect(defaultTempoOf(t.tempoMap)).toBe(60);
  });

  it('converts beats to seconds piecewise, with no drift over a long score', () => {
    const map = createTimeMap([{ beat: 0, bpm: 60 }, { beat: 8, bpm: 120 }, { beat: 20, bpm: 60 }], 60);
    near(map.seconds(0, 8), 8);
    near(map.seconds(8, 20), 6);
    near(map.seconds(0, 28), 8 + 6 + 8);
    near(map.beatAfter(0, 22), 28);
    for (const b of [0, 3.3, 8, 11.7, 20, 27.9]) near(map.beatAfter(0, map.seconds(0, b)), b, 1e-9);
    // a long score: 2,000 beats alternating between two tempos stays exact
    const points = Array.from({ length: 200 }, (_, i) => ({ beat: i * 10, bpm: i % 2 === 0 ? 80 : 100 }));
    const long = createTimeMap(points, 80);
    near(long.seconds(0, 2000), 1000 * (60 / 80) + 1000 * (60 / 100), 1e-6);
  });

  it('the tempo control scales the map: the first tempo runs at the control, the rest keep their ratio', () => {
    const map = createTimeMap([{ beat: 0, bpm: 60 }, { beat: 4, bpm: 120 }], 120);
    near(map.seconds(0, 4), 2);
    near(map.seconds(4, 8), 1);
  });

  it('a score without a tempo has the old constant arithmetic and the 80 BPM default', () => {
    const plain = build(singlePart(measureXml('1', ATTRS + four()) + measureXml('2', four())));
    const t = buildTimeline(plain);
    expect(t.tempoMap).toBeUndefined();
    expect(t.dynamics).toBeUndefined();
    expect(defaultTempoOf(t.tempoMap)).toBe(80);
    expect(createTimeMap(undefined, 90).seconds(0, 3)).toBe(3 * (60 / 90));
    expect(t.parts[0]?.notes.every((n) => n.gain === undefined && n.legato === undefined && n.staccato === undefined)).toBe(true);
  });

  it('the scheduler follows the map: every note starts where the map says (no drift), tempo control included', () => {
    const t = buildTimeline(changing());
    for (const bpm of [60, 90]) {
      const { notes, start } = run(t, bpm, 40);
      const map = createTimeMap(t.tempoMap, bpm);
      expect(notes.length).toBe(32);
      for (const n of notes) {
        const note = t.parts[0]?.notes[n.noteIndex as number];
        near(n.startTime - start, map.seconds(0, note?.startBeat ?? 0), 1e-6);
      }
    }
  });

  it('a loop and a seek across a tempo change use the map', () => {
    const t = buildTimeline(changing());
    const looped = run(t, 60, 14, (s) => s.setLoop({ startMeasure: 1, endMeasure: 2 }));
    // measure 2 (4 s at 60) then measure 3 (2 s at 120), then it wraps to measure 2
    const starts = looped.notes.map((n) => +(n.startTime - looped.start).toFixed(6));
    expect(starts.slice(0, 8)).toEqual([0, 1, 2, 3, 4, 4.5, 5, 5.5]);
    expect(starts[8]).toBeCloseTo(6, 6);
    // seek into the fast part
    const time = 100;
    const notes: ScheduledNote[] = [];
    const s = createScheduler({ timeline: t, clock: { now: () => time }, sink: { schedule: (n) => void notes.push(n), cancelAll: () => undefined }, setTimer: () => 1, clearTimer: () => undefined, tempo: 60 });
    s.play(9);
    near(notes[0]?.duration ?? 0, 0.5 - 0.07, 1e-9); // beat 9 is in the 120 section: half a second a beat
    // a seek before the change, played on: the first notes last a second, those after the change half a second
    const from = run(t, 60, 6, undefined, 6);
    const dur = from.notes.map((n) => +(n.startTime - from.start).toFixed(6));
    expect(dur.slice(0, 5)).toEqual([0, 1, 2, 2.5, 3]);
  });

  it('ACAPELLA plans durations from the same map', () => {
    const t = buildTimeline(changing());
    const pass = planPass(t, 60, null, undefined);
    const notes = pass.parts[0] ?? [];
    near(notes[8]?.start ?? 0, 8);
    near(notes[9]?.start ?? 0, 8.5);
    near(pass.seconds, 26);
    const plain = buildTimeline(build(singlePart(measureXml('1', ATTRS + four()))));
    near(planPass(plain, 72, null, undefined).seconds, 4 * (60 / 72), 1e-12);
  });
});

describe('written dynamics', () => {
  const marked = (): Timeline =>
    buildTimeline(build(singlePart(
      measureXml('1', ATTRS + dyn('p') + q() + q() + wedge('crescendo') + q() + q()) +
      measureXml('2', wedge('stop') + dyn('f') + four()) + measureXml('3', dyn('sfz') + four()),
    )));

  it('gives each note a gain from the curve and flags the score', () => {
    const t = marked();
    expect(t.dynamics).toBe(true);
    const g = t.parts[0]?.notes.map((n) => n.gain) ?? [];
    expect(g[0]).toBe(0.5);
    expect(g[1]).toBe(0.5);
    near(g[2] ?? 0, 0.5);
    expect(g[3] ?? 0).toBeGreaterThan(0.6);
    expect(g[3] ?? 0).toBeLessThan(1);
    expect(g[4]).toBe(1);
    expect(t.parts[0]?.notes[8]?.accent).toBeGreaterThan(1);
    // the same pitches and beats as an unmarked score
    const plain = buildTimeline(build(singlePart(measureXml('1', four() === '' ? '' : ATTRS + four()) + measureXml('2', four()) + measureXml('3', four()))));
    expect(t.parts[0]?.notes.map((n) => [n.startBeat, n.lengthBeats, n.frequency])).toEqual(plain.parts[0]?.notes.map((n) => [n.startBeat, n.lengthBeats, n.frequency]));
  });

  it('the curve stays inside the cap whatever is written', () => {
    const curve = buildCurve([
      { at: 0, mark: { kind: 'level', mark: 'fff', quarters: 0 } }, { at: 1, mark: { kind: 'wedge', wedge: 'crescendo', number: 1, quarters: 1 } },
      { at: 3, mark: { kind: 'wedge', wedge: 'stop', number: 1, quarters: 3 } }, { at: 4, mark: { kind: 'level', mark: 'sfz', quarters: 4 } },
      { at: 5, mark: { kind: 'percent', value: 900, quarters: 5 } },
    ]);
    for (let b = 0; b < 8; b += 0.25) expect(curve?.levelAt(b) ?? 0).toBeLessThanOrEqual(GAIN_CAP);
    expect(curve?.accentAt(4)).toBeLessThanOrEqual(GAIN_CAP);
    expect(clampGain(5)).toBe(GAIN_CAP);
  });

  it('an unbalanced wedge is dropped without throwing', () => {
    const c = buildCurve([{ at: 0, mark: { kind: 'wedge', wedge: 'stop', number: 3, quarters: 0 } }, { at: 1, mark: { kind: 'wedge', wedge: 'crescendo', number: 1, quarters: 1 } }]);
    expect(c?.unbalanced).toBe(2);
  });

  it('writes a note into the gain automation with an accent that falls back', () => {
    const calls: string[] = [];
    writeNoteDynamics({ setValueAtTime: (v, t) => calls.push(`set ${v.toFixed(2)} ${t}`), linearRampToValueAtTime: (v, t) => calls.push(`ramp ${v.toFixed(2)} ${t}`) }, { gain: 0.8, accent: 1.1 }, 1, 2);
    expect(calls).toEqual(['set 1.10 1', 'ramp 0.80 1.25']);
  });

  it('a part gets only the dynamics written for it', () => {
    const t = buildTimeline(build(singlePart(measureXml('1', ATTRS + four()))));
    expect(t.parts.every((p) => p.notes.every((n) => n.gain === undefined))).toBe(true);
  });
});

describe('slurs and articulations in playback', () => {
  it('marks notes slurred into the next, not a rest-separated or last note, and keeps every duration', () => {
    const s = build(singlePart(measureXml('1', ATTRS + q(slur('start')) + q() + q(slur('stop')) + q()) + measureXml('2', q(slur('start')) + `<note><rest/><duration>4</duration><type>quarter</type></note>` + q(slur('stop')) + q())));
    const t = buildTimeline(s);
    const n = t.parts[0]?.notes ?? [];
    expect(n.map((x) => x.legato === true)).toEqual([true, true, false, false, false, false, false, false].slice(0, n.length));
    expect(n.every((x) => x.lengthBeats === 1)).toBe(true);
  });

  it('legato hands the repeat gap back; written duration is unchanged', () => {
    const s = build(singlePart(measureXml('1', ATTRS + q(slur('start')) + q(slur('stop')) + q() + q())));
    const { notes } = run(buildTimeline(s), 60, 5);
    const first = notes[0] as ScheduledNote;
    expect(first.legato).toBe(true);
    expect(first.gapCut).toBeGreaterThan(0);
    near(first.duration + (first.gapCut ?? 0), 1);
  });

  it('a slur does not make a tie: slurred repeated notes still sound twice', () => {
    const s = build(singlePart(measureXml('1', ATTRS + q(slur('start')) + q(slur('stop')) + q() + q())));
    expect(buildTimeline(s).parts[0]?.notes).toHaveLength(4);
  });

  it('staccato shortens only the sounding flag, never the written length', () => {
    const s = build(singlePart(measureXml('1', ATTRS + q('<notations><articulations><staccato/></articulations></notations>') + q() + q() + q())));
    const n = buildTimeline(s).parts[0]?.notes ?? [];
    expect(n[0]?.staccato).toBe(true);
    expect(n[0]?.lengthBeats).toBe(1);
  });

  it('a tied and slurred note is one sounding note, slurred on its last piece', () => {
    const s = build(singlePart(measureXml('1', ATTRS + q('<tie type="start"/>' + slur('start')) + q('<tie type="stop"/>') + q(slur('stop')) + q())));
    const n = buildTimeline(s).parts[0]?.notes ?? [];
    expect(n).toHaveLength(3);
    expect(n[0]?.lengthBeats).toBe(2);
    expect(n[0]?.legato).toBe(true);
  });
});
