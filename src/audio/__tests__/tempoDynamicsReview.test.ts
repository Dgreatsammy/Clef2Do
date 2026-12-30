// @vitest-environment happy-dom
// D-111 review fixes: wedges that never stop, the control at its limits, balance between marked and unmarked parts, articulations
// per instrument, tied chains, tempo placement (repeat, ending, pickup, <forward>, <backup>) and the "Follow written dynamics" setting
// in the engine.
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { measureXml, noteXml, ATTRS, singlePart, scoreXml, scorePartXml, partXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildTimeline } from '../timeline.ts';
import { createTimeMap } from '../tempoMap.ts';
import { buildCurve, soundingDuration, START_LEVEL, STACCATO_FLOOR } from '../dynamics.ts';
import { createEngine } from '../engine.ts';
import type { DynamicMark } from '../../music/types.ts';
import type { InstrumentId, Timeline } from '../types.ts';
import { FakeContext, FakeGain } from './fakeAudio.ts';

const build = (xml: string) => buildScore(parseMusicXml(xml));
const q = (extra = ''): string => noteXml(extra);
const four = (extra = ''): string => q(extra) + q() + q() + q();
const sound = (t: string): string => `<sound tempo="${t}"/>`;
const dyn = (m: string): string => `<direction><direction-type><dynamics><${m}/></dynamics></direction-type></direction>`;
const wedge = (t: string): string => `<direction><direction-type><wedge type="${t}" number="1"/></direction-type></direction>`;
const slur = (t: string): string => `<notations><slur type="${t}" number="1"/></notations>`;
const stac = '<notations><articulations><staccato/></articulations></notations>';
const accent = '<notations><articulations><accent/></articulations></notations>';
const near = (a: number, b: number, e = 1e-9): void => expect(Math.abs(a - b)).toBeLessThan(e);
const level = (mark: string, at: number): { at: number; mark: DynamicMark } => ({ at, mark: { kind: 'level', mark, quarters: at } as DynamicMark });
const wedgeMark = (kind: 'crescendo' | 'diminuendo' | 'stop', at: number, number = 1): { at: number; mark: DynamicMark } => ({ at, mark: { kind: 'wedge', wedge: kind, number, quarters: at } as DynamicMark });

describe('M1: a wedge that never stops', () => {
  it('an unclosed crescendo, then f, then p: each mark steps as written', () => {
    const c = buildCurve([level('p', 0), wedgeMark('crescendo', 2), level('f', 6), level('p', 10)]);
    expect(c?.unbalanced).toBe(1);
    // before f the unclosed crescendo has no effect of its own; f and p step, with no glide in between
    for (const b of [2, 3, 5.99]) near(c?.levelAt(b) ?? 0, 0.5);
    for (const b of [6, 6.01, 8, 9.99]) near(c?.levelAt(b) ?? 0, 1);
    for (const b of [10, 10.01, 14]) near(c?.levelAt(b) ?? 0, 0.5);
  });

  it('a wedge that never stops is closed by the next wedge start, which then works normally', () => {
    const c = buildCurve([level('mf', 0), wedgeMark('crescendo', 1), wedgeMark('diminuendo', 5), wedgeMark('stop', 7), level('p', 8), level('f', 9)]);
    near(c?.levelAt(3) ?? 0, 0.8);
    near(c?.levelAt(5) ?? 0, 0.8);
    expect(c?.levelAt(6) ?? 1).toBeLessThan(0.8);
    near(c?.levelAt(8) ?? 0, 0.5);
    near(c?.levelAt(9) ?? 0, 1);
  });

  it('an unclosed wedge at the end of the part has no effect', () => {
    const c = buildCurve([level('mf', 0), wedgeMark('crescendo', 4)]);
    near(c?.levelAt(100) ?? 0, 0.8);
  });

  it('a wedge stopped in the next measure ramps across the barline, and a mark beside the stop is its target', () => {
    const t = buildTimeline(build(singlePart(
      measureXml('1', ATTRS + dyn('p') + q() + q() + wedge('crescendo') + q() + q()) +
      measureXml('2', q() + q() + wedge('stop') + dyn('f') + q() + q()) + measureXml('3', four()),
    )));
    const g = t.parts[0]?.notes.map((n) => n.gain ?? 0) ?? [];
    near(g[1] ?? 0, 0.5);
    expect(g[2] ?? 0).toBeGreaterThanOrEqual(0.5);
    expect(g[3] ?? 0).toBeGreaterThan(g[2] ?? 0);
    expect(g[5] ?? 0).toBeGreaterThan(g[3] ?? 0);
    expect(g[5] ?? 0).toBeLessThan(1);
    near(g[6] ?? 0, 1);
    near(g[8] ?? 0, 1);
    // the stop sits before its f at one position whatever the file order, so the wedge still heads for f
    const reversed = buildCurve([level('p', 0), wedgeMark('crescendo', 1), level('f', 4), wedgeMark('stop', 4)]);
    expect(reversed?.levelAt(3) ?? 0).toBeGreaterThan(0.5);
    near(reversed?.levelAt(4) ?? 0, 1);
  });
});

describe('L1: the tempo control and a multi-tempo map agree', () => {
  const secondsPerBeat = (bpm: number, beat: number, points: { beat: number; bpm: number }[]): number => createTimeMap(points, bpm).secondsPerBeatAt(beat);

  it('the first segment always runs at the control, also at its limits', () => {
    const points = [{ beat: 0, bpm: 300 }, { beat: 8, bpm: 150 }];
    near(secondsPerBeat(240, 0, points), 60 / 240);
    near(secondsPerBeat(240, 9, points), 60 / 120); // the ratio to the first tempo is kept
    near(secondsPerBeat(30, 0, [{ beat: 0, bpm: 20 }, { beat: 4, bpm: 40 }]), 60 / 30);
    near(secondsPerBeat(30, 5, [{ beat: 0, bpm: 20 }, { beat: 4, bpm: 40 }]), 60 / 60);
  });

  it('a one-point map and a two-point map with the same first tempo play the first segment alike', () => {
    for (const control of [30, 54, 120, 240]) {
      near(createTimeMap([{ beat: 0, bpm: 300 }], control).secondsPerBeatAt(0), createTimeMap([{ beat: 0, bpm: 300 }, { beat: 8, bpm: 150 }], control).secondsPerBeatAt(0));
    }
  });

  it('a first tempo of 53.5 opens at the control value, 54, as a single tempo does', () => {
    near(secondsPerBeat(54, 0, [{ beat: 0, bpm: 53.5 }, { beat: 4, bpm: 107 }]), 60 / 54);
    near(secondsPerBeat(54, 4, [{ beat: 0, bpm: 53.5 }, { beat: 4, bpm: 107 }]), 60 / (107 * (54 / 53.5)));
  });

  it('a later tempo is held to a sane range', () => {
    const m = createTimeMap([{ beat: 0, bpm: 60 }, { beat: 4, bpm: 6000 }], 60);
    near(m.secondsPerBeatAt(5), 60 / 480);
  });
});

describe('L2: accent signs alone', () => {
  it('a score with only an accent that can rise gets the setting, because the attack really is louder', () => {
    const t = buildTimeline(build(singlePart(measureXml('1', ATTRS + four(accent)))));
    expect(t.dynamics).toBe(true);
    expect(t.parts[0]?.notes[0]?.accent).toBeGreaterThan(1);
  });

  it('a part marked only forte, or an accent already at the cap, changes nothing and gets no setting', () => {
    expect(buildTimeline(build(singlePart(measureXml('1', ATTRS + dyn('f') + four())))).dynamics).toBeUndefined();
    expect(buildTimeline(build(singlePart(measureXml('1', ATTRS + dyn('ff') + four(accent))))).dynamics).toBe(true); // ff is louder than nominal
    expect(buildTimeline(build(singlePart(measureXml('1', ATTRS + four())))).dynamics).toBeUndefined();
  });
});

describe('L3: staccato on a tied chain follows its last piece, like the slur', () => {
  const chain = (first: string, last: string): Timeline => buildTimeline(build(singlePart(measureXml('1', ATTRS + q('<tie type="start"/>' + first) + q('<tie type="stop"/>' + last) + q() + q()))));
  it('a staccato last piece makes the joined note staccato', () => {
    const n = chain('', stac).parts[0]?.notes ?? [];
    expect(n[0]?.lengthBeats).toBe(2);
    expect(n[0]?.staccato).toBe(true);
  });
  it('a staccato first piece with a plain last piece does not', () => {
    expect(chain(stac, '').parts[0]?.notes[0]?.staccato).toBeUndefined();
  });
  it('a tied chain that is slurred and staccato on its last piece carries both', () => {
    const n = buildTimeline(build(singlePart(measureXml('1', ATTRS + q('<tie type="start"/>' + slur('start')) + q('<tie type="stop"/><notations><slur type="stop" number="1"/><articulations><staccato/></articulations></notations>') + q() + q())))).parts[0]?.notes ?? [];
    expect(n[0]?.lengthBeats).toBe(2);
    expect(n[0]?.staccato).toBe(true);
    expect(n[0]?.legato).toBeUndefined(); // the slur stops on the last piece: nothing slurred into the next note
  });
});

describe('M2: slurs and staccato shape Synth and Pipe Organ only', () => {
  const ids: InstrumentId[] = ['default', 'pipe-organ', 'choir-voice', 'recorded-choir-baseline'];
  it('staccato halves the sounding length and legato hands the gap back on Synth and Pipe Organ; Choir Voice and ACAPELLA are untouched', () => {
    const got = ids.map((id) => [soundingDuration({ duration: 1, staccato: true }, id), soundingDuration({ duration: 0.93, legato: true, gapCut: 0.07 }, id)]);
    expect(got[0]).toEqual([0.5, 1]);
    expect(got[1]).toEqual([0.5, 1]);
    expect(got[2]).toEqual([1, 0.93]);
    expect(got[3]).toEqual([1, 0.93]);
  });
  it('a short staccato note keeps its length when it is already under the floor', () => {
    expect(soundingDuration({ duration: STACCATO_FLOOR / 2, staccato: true }, 'default')).toBe(STACCATO_FLOOR / 2);
    expect(soundingDuration({ duration: 0.1, staccato: true }, 'default')).toBe(STACCATO_FLOOR);
  });
});

describe('balance between marked and unmarked parts', () => {
  const two = (a: string, b: string): string => scoreXml({
    list: scorePartXml('P1', 'Soprano') + scorePartXml('P2', 'Alto'),
    parts: partXml('P1', measureXml('1', ATTRS + a)) + partXml('P2', measureXml('1', ATTRS + b)),
  });
  it('before its first mark a marked part plays at the neutral level of an unmarked part, and marks stay in their part', () => {
    expect(START_LEVEL).toBe(1);
    const t = buildTimeline(build(two(q() + q() + dyn('p') + q() + q(), four())));
    const [s, a] = t.parts;
    expect(s?.notes.map((n) => n.gain)).toEqual([1, 1, 0.5, 0.5]);
    expect(a?.notes.every((n) => n.gain === undefined)).toBe(true); // an unmarked part keeps the nominal level and gets nothing from the other part
    expect(t.dynamics).toBe(true);
  });
  it('a part that opens with a wedge and no mark starts from the neutral level', () => {
    const c = buildCurve([wedgeMark('diminuendo', 0), wedgeMark('stop', 4)]);
    near(c?.levelAt(0) ?? 0, 1);
    expect(c?.levelAt(4) ?? 1).toBeLessThan(1);
  });
});

describe('tempo placement', () => {
  const tempos = (xml: string) => buildTimeline(build(xml)).tempoMap;
  it('a repeat repeats the tempo in force, at the beat where it lands each time', () => {
    const fwd = '<barline location="left"><repeat direction="forward"/></barline>';
    const back = '<barline location="right"><repeat direction="backward"/></barline>';
    const map = tempos(singlePart(measureXml('1', ATTRS + fwd + sound('60') + four()) + measureXml('2', sound('120') + four() + back) + measureXml('3', four())));
    expect(map).toEqual([{ beat: 0, bpm: 60 }, { beat: 4, bpm: 120 }, { beat: 8, bpm: 60 }, { beat: 12, bpm: 120 }]);
  });
  it('first and second endings: the tempo of an ending lands where that ending plays', () => {
    const end = (n: string, type: string, extra = ''): string => `<barline location="${type === 'start' ? 'left' : 'right'}"><ending number="${n}" type="${type}"/>${extra}</barline>`;
    const fwd = '<barline location="left"><repeat direction="forward"/></barline>';
    const map = tempos(singlePart(
      measureXml('1', ATTRS + fwd + sound('60') + four()) +
      measureXml('2', end('1', 'start') + sound('100') + four() + end('1', 'stop', '<repeat direction="backward"/>')) +
      measureXml('3', end('2', 'start') + four() + end('2', 'stop')),
    ));
    // order 1, 2, 1, 3: the first ending's tempo at beat 4; the repeat of bar 1 restores 60; bar 3 follows in the written tempo (100)
    expect(map?.slice(0, 3)).toEqual([{ beat: 0, bpm: 60 }, { beat: 4, bpm: 100 }, { beat: 8, bpm: 60 }]);
    expect(map?.[3]).toEqual({ beat: 12, bpm: 100 });
  });
  it('a pickup measure shifts the tempo of the next bar by the pickup length only', () => {
    const map = tempos(singlePart(measureXml('0', ATTRS + sound('60') + q(), ' implicit="yes"') + measureXml('1', sound('90') + four()) + measureXml('2', four())));
    expect(map).toEqual([{ beat: 0, bpm: 60 }, { beat: 1, bpm: 90 }]);
  });
  it('a pickup that carries its own tempo mark mid-bar lands at its position', () => {
    const map = tempos(singlePart(measureXml('0', ATTRS + q() + sound('80') + q(), ' implicit="yes"') + measureXml('1', four())));
    expect(map).toEqual([{ beat: 0, bpm: 80 }]); // a mark with nothing before it states the opening tempo
  });
  it('<forward> moves a direction on, <backup> moves it back', () => {
    const v = (n: number, step: string, dur = 4): string => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${dur}</duration><type>quarter</type><voice>${n}</voice></note>`;
    const whole2 = `<note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><type>whole</type><voice>2</voice></note>`;
    const fwd = tempos(singlePart(measureXml('1', ATTRS + sound('60') + v(1, 'C') + '<forward><duration>4</duration><voice>1</voice></forward>' + sound('120') + v(1, 'D') + v(1, 'E') + '<backup><duration>16</duration></backup>' + whole2)));
    expect(fwd).toEqual([{ beat: 0, bpm: 60 }, { beat: 2, bpm: 120 }]);
    const back = tempos(singlePart(measureXml('1', ATTRS + sound('60') + v(1, 'C') + v(1, 'D') + v(1, 'E') + v(1, 'F') + '<backup><duration>8</duration></backup>' + sound('120') + v(2, 'C') + v(2, 'D'))));
    expect(back).toEqual([{ beat: 0, bpm: 60 }, { beat: 2, bpm: 120 }]);
  });
  it('an offset that is placement only does not move the tempo; a sounding offset does', () => {
    const d = (attr: string): string => `<direction><direction-type><words>x</words></direction-type><offset${attr}>4</offset>${sound('120')}</direction>`;
    const base = (offsetEl: string): string => singlePart(measureXml('1', ATTRS + sound('60') + q() + q() + offsetEl + q() + q()));
    expect(tempos(base(d('')))?.[1]).toEqual({ beat: 2, bpm: 120 });
    expect(tempos(base(d(' sound="yes"')))?.[1]).toEqual({ beat: 3, bpm: 120 });
  });
});

describe('engine: the dynamics gain node, the setting and the sounding lengths', () => {
  const marked = (): Timeline => buildTimeline(build(singlePart(measureXml('1', ATTRS + dyn('p') + q() + q() + q() + q()) + measureXml('2', dyn('f') + four()))));
  const plain = (): Timeline => buildTimeline(build(singlePart(measureXml('1', ATTRS + four()) + measureXml('2', four()))));
  const setup = (): { fake: FakeContext; engine: ReturnType<typeof createEngine> } => {
    const fake = new FakeContext();
    return { fake, engine: createEngine(fake as unknown as AudioContext) };
  };
  const dynNode = (fake: FakeContext): FakeGain => fake.gains[2] as FakeGain;

  it('a score without dynamics has exactly the nodes it always had: master, then one gain per part, connected to the master', () => {
    const { fake, engine } = setup();
    engine.load(plain(), 1);
    expect(fake.gains).toHaveLength(2);
    expect(fake.gains[1]?.connected).toEqual([fake.gains[0]]);
    engine.dispose();
  });

  it('a score with dynamics adds one dynamics gain per part after the part gain', () => {
    const { fake, engine } = setup();
    engine.load(marked(), 1);
    expect(fake.gains).toHaveLength(3);
    expect(fake.gains[1]?.connected).toEqual([fake.gains[2]]);
    expect(fake.gains[2]?.connected).toEqual([fake.gains[0]]);
    engine.dispose();
  });

  it('playing writes the written level on the dynamics gain; with the setting off the gain is never automated', async () => {
    const on = setup();
    on.engine.load(marked(), 1);
    on.engine.setTempo(60);
    await on.engine.play();
    expect(dynNode(on.fake).gain.events.some((e) => e.kind === 'set' && Math.abs(e.value - 0.5) < 1e-9)).toBe(true);
    on.engine.stop();
    on.engine.dispose();

    const off = setup();
    off.engine.load(marked(), 1);
    off.engine.setFollowDynamics(false);
    off.engine.setTempo(60);
    await off.engine.play();
    expect(dynNode(off.fake).gain.events.filter((e) => e.kind === 'set' || e.kind === 'ramp')).toEqual([]);
    // the same notes sound as in the unmarked score
    const base = setup();
    base.engine.load(plain(), 1);
    base.engine.setTempo(60);
    await base.engine.play();
    expect(off.fake.oscillators.map((o) => [o.starts, o.stops, o.frequency.value])).toEqual(base.fake.oscillators.map((o) => [o.starts, o.stops, o.frequency.value]));
    off.engine.stop();
    off.engine.dispose();
    base.engine.stop();
    base.engine.dispose();
  });

  it('turning the setting on while playing sets the level now and for the notes already scheduled', async () => {
    const { fake, engine } = setup();
    engine.load(marked(), 1);
    engine.setFollowDynamics(false);
    engine.setTempo(60);
    await engine.play();
    const node = dynNode(fake);
    expect(node.gain.events.filter((e) => e.kind === 'set')).toEqual([]);
    fake.currentTime = 0.1; // the first note (p) has begun, 0.05 s in
    engine.setFollowDynamics(true);
    const targets = node.gain.events.filter((e) => e.kind === 'target');
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.some((e) => Math.abs(e.value - 0.5) < 1e-9 && Math.abs(e.time - 0.1) < 1e-9)).toBe(true);
    engine.stop();
    engine.dispose();
  });

  const lengthOf = async (timeline: Timeline, instrument: InstrumentId): Promise<number> => {
    const { fake, engine } = setup();
    engine.load(timeline, 1);
    engine.setInstrument(instrument);
    engine.setTempo(60);
    await engine.play();
    const stops = fake.oscillators.flatMap((o) => o.stops);
    const start = fake.oscillators[0]?.starts[0] ?? 0;
    engine.stop();
    engine.dispose();
    return Math.max(...stops) - start;
  };
  const staccato = (): Timeline => buildTimeline(build(singlePart(measureXml('1', ATTRS + q(stac) + q() + q() + q()))));
  const unmarked = (): Timeline => buildTimeline(build(singlePart(measureXml('1', ATTRS + four()))));
  const slurredRepeat = (): Timeline => buildTimeline(build(singlePart(measureXml('1', ATTRS + q(slur('start')) + q(slur('stop')) + q() + q()))));

  it.each(['default', 'pipe-organ'] as const)('%s: staccato sounds half of the written length (the release tail is the same)', async (id) => {
    const full = await lengthOf(unmarked(), id);
    const short = await lengthOf(staccato(), id);
    expect(full - short).toBeGreaterThan(0.45);
    expect(full - short).toBeLessThan(0.55);
  });

  it.each(['default', 'pipe-organ'] as const)('%s: a slurred repeated note gets the repeat gap back', async (id) => {
    const gapped = await lengthOf(unmarked(), id);
    const slurred = await lengthOf(slurredRepeat(), id);
    expect(slurred - gapped).toBeGreaterThan(0.06);
    expect(slurred - gapped).toBeLessThan(0.08);
  });
});
