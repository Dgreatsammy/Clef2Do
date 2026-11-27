// @vitest-environment happy-dom
// Two to four voices on one staff (D-044), end to end. The main fixture reproduces the class of file
// behind a real failure: a MuseScore closed score ("Soprano & Alto" and "Tenor & Bass") whose treble staff
// gains a third voice for one measure, written with <backup> and a <forward> that names its voice and staff.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { asWritten, caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { runImportPipeline } from '../pipeline.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { transposeScore } from '../../music/transpose.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { buildZip, containerXml, enc } from './zipFixtures.ts';
import { ATTRS, measureXml, partXml, restXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';
import type { NoteEvent, Score } from '../../music/types.ts';

const dir = (import.meta as ImportMeta & { dirname: string }).dirname;

async function readText(path: string): Promise<string> {
  const spec = 'node:fs';
  const fs: unknown = await import(/* @vite-ignore */ spec);
  const read = (fs as { readFileSync?: (p: string, enc: string) => string }).readFileSync;
  if (typeof read !== 'function') throw new Error('node:fs.readFileSync is unavailable in the test environment');
  return read(path, 'utf8');
}

const HARK = await readText(`${dir}/fixtures/hark-style-closed-score.musicxml`);

const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const failure = (xml: string): { code: unknown; message: string } => {
  const e = caught(() => build(xml));
  return { code: (e as { code?: unknown }).code, message: e instanceof Error ? e.message : '' };
};
const events = (score: Score, part: number): (Score['parts'][number]['measures'][number]['beatCells'][number]['events'][number])[] =>
  (score.parts[part]?.measures ?? []).flatMap((m) => m.beatCells.flatMap((c) => c.events));
const notes = (score: Score, part: number): NoteEvent[] => events(score, part).filter((e): e is NoteEvent => e.kind === 'note');
const must = <T>(value: T | null | undefined, what: string): T => {
  if (value === null || value === undefined) throw new Error(`missing ${what}`);
  return value;
};
const viewOf = (score: Score): ReturnType<typeof buildScoreView> => buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);

/** Counts, from the XML text alone, the written (not print-object="no") <note> elements per part id and voice. */
function writtenNoteCounts(xml: string): Map<string, number> {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out = new Map<string, number>();
  for (const part of Array.from(doc.getElementsByTagName('part'))) {
    for (const note of Array.from(part.getElementsByTagName('note'))) {
      if (note.getAttribute('print-object') === 'no') continue;
      const voice = note.getElementsByTagName('voice')[0]?.textContent ?? '1';
      const key = `${part.getAttribute('id') ?? ''}~${voice}`;
      out.set(key, (out.get(key) ?? 0) + 1);
    }
  }
  return out;
}

const score = build(HARK);
const timeline = buildTimeline(score);
const view = viewOf(score);
const IDS = ['P1~1', 'P1~2', 'P1~3', 'P2~1', 'P2~2'];

describe('hark-style closed score (voice 3 appears in measure 23)', () => {
  it('imports through the pipeline as .musicxml and as .mxl, with the same result', async () => {
    const plain = await runImportPipeline(new File([HARK], 'hark-style.musicxml'));
    expect(plain.ok).toBe(true);
    const zip = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')) },
      { name: 'score.xml', data: enc(HARK) },
    ]);
    const packed = await runImportPipeline(new File([zip], 'hark-style.mxl'));
    expect(packed.ok).toBe(true);
    if (plain.ok && packed.ok) {
      expect(packed.value).toEqual(plain.value);
      expect(plain.value.parts.map((p) => p.id)).toEqual(IDS);
    }
  });

  it('has 24 measures numbered 1..24 and five parts with no SATB role; three voices keep 1a, 1b, 1c and the staff named "Tenor/Bass" shows T, B (D-085)', () => {
    expect(score.parts.map((p) => p.id)).toEqual(IDS);
    expect(score.parts.map((p) => p.voice)).toEqual([null, null, null, null, null]);
    expect(score.parts.map((p) => [p.split?.sourceId, p.split?.voice, p.split?.order])).toEqual([
      ['P1', '1', 1], ['P1', '2', 2], ['P1', '3', 3], ['P2', '1', 1], ['P2', '2', 2],
    ]);
    for (const p of score.parts) expect(p.measures.map((m) => m.number)).toEqual(Array.from({ length: 24 }, (_, i) => String(i + 1)));
    expect(view.summary.parts.map((p) => p.abbreviation)).toEqual(['1a', '1b', '1c', 'T', 'B']);
    expect(view.summary.key).toContain('G major');
  });

  it('loses no time: every measure of every split part adds up to the measure length', () => {
    for (const part of score.parts) {
      for (const m of part.measures) {
        const length = (m.timeSignature.beats * m.divisionsPerQuarter * 4) / m.timeSignature.beatType;
        const sum = m.beatCells.flatMap((c) => c.events).reduce((t, e) => t + e.durationTicks, 0);
        expect(sum, `${part.id} measure ${m.number}`).toBe(length);
      }
    }
  });

  it('drops and invents nothing: written events per voice equal the visible <note> elements in the XML', () => {
    const expected = writtenNoteCounts(HARK);
    expect([...expected.keys()].sort()).toEqual([...IDS].sort());
    score.parts.forEach((part, i) => {
      const written = events(score, i).filter((e) => e.kind !== 'unresolved' && !(e.kind === 'rest' && e.implied === true)).length;
      expect(written, part.id).toBe(expected.get(part.id));
    });
    // The fixture writes no rests except the hidden one, so every written event is a note.
    expect(notes(score, 0)).toHaveLength(expected.get('P1~1') ?? -1);
  });

  it('voice 3 sings only in measure 23, keeps its onset, and is unresolved (never a rest) everywhere else', () => {
    const v3 = must(timeline.parts[2], 'voice 3 timeline');
    expect(v3.notes.map((n) => [n.measureIndex, n.beatIndex, n.startBeat, n.lengthBeats])).toEqual([
      [22, 0, 88, 1],
      [22, 1, 89, 1],
    ]);
    const part = must(score.parts[2], 'voice 3');
    part.measures.forEach((m, i) => {
      const evs = m.beatCells.flatMap((c) => c.events);
      if (i === 22) {
        expect(evs.filter((e) => e.kind === 'note')).toHaveLength(2);
        // the <forward> covering the rest of the measure, while voices 1 and 2 sing, is unresolved
        expect(evs.filter((e) => e.kind === 'rest')).toEqual([]);
        expect(evs.filter((e) => e.kind === 'unresolved').reduce((t, e) => t + e.durationTicks, 0)).toBe(4);
      } else {
        expect(evs.every((e) => e.kind === 'unresolved'), `measure ${m.number}`).toBe(true);
      }
    });
    expect(view.measures[22]?.rows[2]?.cells.map((c) => c.kind)).toEqual(['notes', 'notes', 'unresolved', 'unresolved']);
    expect(view.measures[0]?.rows[2]?.cells.map((c) => c.kind)).toEqual(['unresolved', 'unresolved', 'unresolved', 'unresolved']);
    // the third row's playback is flagged as incomplete; the other rows are complete except voice 2 (hidden rest)
    expect(view.summary.parts.map((p) => p.playbackIncomplete)).toEqual([false, true, true, false, false]);
  });

  it('the hidden voice-2 rest in measure 5, under a sung voice-1 note, is unresolved: marked ? and not played', () => {
    const first = must(score.parts[1]?.measures[4]?.beatCells[0]?.events[0], 'first event');
    // divisions 2: the hidden rest's 4 ticks are a half note's length
    expect(first).toEqual({ kind: 'unresolved', durationTicks: 4, durationType: 'half', dotCount: 0 });
    expect(view.measures[4]?.rows[1]?.cells[0]?.kind).toBe('unresolved');
    const alto = must(timeline.parts[1], 'alto timeline').notes.filter((n) => n.measureIndex === 4);
    expect(alto.map((n) => n.beatIndex)).toEqual([2]);
    // the sung half note after the hidden rest is still a note
    expect(notes(score, 1).length).toBeGreaterThan(0);
  });

  it('lyrics stay on voice 1 of the treble staff only, with begin/middle/end syllables intact', () => {
    const sop = notes(score, 0);
    expect(sop.every((n) => n.lyrics.length === 1)).toBe(true);
    expect(sop[0]?.lyrics[0]).toEqual({ text: 'Voi', syllabic: 'begin', verse: 1 });
    expect(sop[1]?.lyrics[0]).toEqual({ text: 'ces', syllabic: 'end', verse: 1 });
    expect(new Set(sop.flatMap((n) => n.lyrics.map((l) => l.syllabic)))).toEqual(new Set(['single', 'begin', 'middle', 'end']));
    for (const i of [1, 2, 3, 4]) expect(notes(score, i).every((n) => n.lyrics.length === 0), IDS[i]).toBe(true);
  });

  it('the tie across the barline (voice 2, measures 8 to 9) is one sounding note of four beats', () => {
    const alto = notes(score, 1);
    expect(alto.filter((n) => n.tieStart)).toHaveLength(1);
    expect(alto.filter((n) => n.tieStop)).toHaveLength(1);
    const sounding = must(timeline.parts[1], 'alto timeline').notes;
    expect(sounding).toHaveLength(alto.length - 1);
    const tied = sounding.find((n) => n.measureIndex === 7 && n.beatIndex === 2);
    expect(tied?.startBeat).toBe(30);
    expect(tied?.lengthBeats).toBe(4);
    expect(sounding.some((n) => n.measureIndex === 8 && n.beatIndex === 0)).toBe(false);
  });

  it('C sharp in measure 6 has alter 1 and is the raised fourth degree (not a plain diatonic degree)', () => {
    const cells = must(score.parts[0]?.measures[5], 'measure 6').beatCells;
    const solfa = solfaForScore(score).parts[0]?.measures[5]?.beatCells ?? [];
    const found: unknown[] = [];
    cells.forEach((c, ci) =>
      c.events.forEach((e, ei) => {
        if (e.kind === 'note' && e.pitch.step === 'C') found.push([e.pitch, solfa[ci]?.events[ei]]);
      }),
    );
    expect(found).toEqual([[{ step: 'C', alter: 1, octave: 5 }, { kind: 'degree', degree: 4, alteration: 1, modeAssumed: false, register: 0 }]]); // C5 in G major: inside the tonic octave G4..F#5
    // F sharp, written with <alter>1</alter> in G major, is the plain seventh degree
    const all = score.parts.flatMap((_, i) => notes(score, i));
    const fs = all.filter((n) => n.pitch.step === 'F');
    expect(fs.length).toBeGreaterThan(0);
    expect(fs.every((n) => n.pitch.alter === 1)).toBe(true);
    const sevenths = solfaForScore(score).parts.flatMap((p) => p.measures.flatMap((m) => m.beatCells.flatMap((c) => c.events))).filter((e) => e.kind === 'degree' && e.degree === 7);
    expect(sevenths.length).toBeGreaterThan(0);
    expect(sevenths.every((e) => e.kind === 'degree' && e.alteration === 0)).toBe(true);
    // the view shows the raised note as a letter-less chromatic item rather than a diatonic syllable
    const items = view.measures[5]?.rows[0]?.cells.flatMap((c) => c.items) ?? [];
    expect(items.filter((i) => i.letterReason === 'chromatic').map((i) => i.text)).toEqual(['C♯']);
  });

  it('notices explain the shared staves and the incomplete playback, and say nothing about one-sided lyrics (D-061)', () => {
    const kinds = view.notices.map((n) => n.kind);
    expect(kinds).toContain('sharedStaff');
    expect(kinds).toContain('unresolvedVoiceTime');
    expect(view.notices.some((n) => /lyric/i.test(n.text))).toBe(false);
    expect(kinds).not.toContain('impliedVoiceRest');
    const unresolved = must(view.notices.find((n) => n.kind === 'unresolvedVoiceTime'), 'notice').text;
    expect(unresolved.startsWith('Playback is incomplete.')).toBe(true);
    expect(unresolved).toContain('1c (staff 1, voice 3): measures 1, 2');
    expect(unresolved).toContain('1b (staff 1, voice 2): measure 5');
    expect(unresolved).not.toContain('staff 2');
  });

  it('every voice has strictly increasing, non-overlapping notes in the playback timeline', () => {
    expect(timeline.parts).toHaveLength(5);
    for (const p of timeline.parts) {
      p.notes.forEach((n, i) => {
        expect(n.lengthBeats).toBeGreaterThan(0);
        const next = p.notes[i + 1];
        if (next !== undefined) {
          expect(next.startBeat, `${IDS[p.partIndex]} note ${i}`).toBeGreaterThan(n.startBeat);
          expect(n.startBeat + n.lengthBeats).toBeLessThanOrEqual(next.startBeat);
        }
      });
    }
    expect(timeline.totalBeats).toBe(96);
  });

  for (const shift of [2, -6]) {
    it(`transposing by ${shift > 0 ? '+' : ''}${shift} keeps provenance and note counts and moves every pitch by the same ratio`, () => {
      const moved = must(transposeScore(score, shift), 'transposed score');
      expect(moved.parts.map((p) => p.split)).toEqual(score.parts.map((p) => p.split));
      expect(moved.parts.map((p) => p.id)).toEqual(IDS);
      const after = buildTimeline(moved);
      const ratio = Math.pow(2, shift / 12);
      score.parts.forEach((p, i) => {
        expect(notes(moved, i), p.id).toHaveLength(notes(score, i).length);
        expect(events(moved, i).map((e) => e.kind), p.id).toEqual(events(score, i).map((e) => e.kind));
        const before = must(timeline.parts[i], 'timeline').notes;
        const now = must(after.parts[i], 'timeline').notes;
        expect(now).toHaveLength(before.length);
        before.forEach((n, k) => {
          const m = must(now[k], 'note');
          expect(m.startBeat).toBe(n.startBeat);
          expect(m.lengthBeats).toBe(n.lengthBeats);
          expect(m.frequency / n.frequency).toBeCloseTo(ratio, 9);
        });
      });
    });
  }
});

// ---- inline structures -------------------------------------------------------------------------

const vn = (voice: string, step = 'C', octave = 4, duration = 16, type = 'whole', extra = ''): string =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${extra}</note>`;
const backup = (d: number): string => `<backup><duration>${d}</duration></backup>`;
const oneStaff = (name: string, body: string): string =>
  scoreXml({ list: scorePartXml('P1', name), parts: partXml('P1', measureXml('1', ATTRS + body)) });

describe('four voices and the limits of D-044', () => {
  it('four voices that each write a whole note become four parts 1a to 1d', () => {
    const body = ['1', '2', '3', '4'].map((v, i) => vn(v, 'EGCF'.charAt(i), 4 + (i < 2 ? 1 : 0))).join(backup(16));
    const s = build(oneStaff('Choir', body));
    expect(s.parts.map((p) => p.id)).toEqual(['P1~1', 'P1~2', 'P1~3', 'P1~4']);
    expect(s.parts.map((p) => p.voice)).toEqual([null, null, null, null]);
    expect(s.parts.map((p) => notes(s, s.parts.indexOf(p)).map((n) => n.pitch.step))).toEqual([['E'], ['G'], ['C'], ['F']]);
    expect(viewOf(s).summary.parts.map((p) => p.abbreviation)).toEqual(['1a', '1b', '1c', '1d']);
  });

  it('unwritten time that no ordinary note value can fill is rejected, not guessed', () => {
    // divisions 3: one tick is a triplet eighth, which no plain or dotted rest value matches.
    const attrs = '<attributes><divisions>3</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
    const body = vn('1', 'C', 5, 12) + backup(12) + '<forward><duration>1</duration><voice>2</voice></forward>' + vn('2', 'A', 4, 11, 'half');
    const r = failure(scoreXml({ list: scorePartXml('P1', 'Choir'), parts: partXml('P1', measureXml('1', attrs + body)) }));
    expect(r.code).toBe('UNSUPPORTED_VOICE_STRUCTURE');
    expect(r.message).toContain('leaves 1 tick unwritten that cannot be shown as ordinary note values');
  });

  it('a fifth voice is rejected with the exact message', () => {
    const body = ['1', '2', '3', '4', '5'].map((v) => vn(v)).join(backup(16));
    expect(failure(oneStaff('Choir', body))).toEqual({
      code: 'UNSUPPORTED_VOICE_STRUCTURE',
      message: 'A fifth voice ("5") was found in part P1 (Choir), measure 1. At most 4 voices per staff are supported.',
    });
  });

  it('an overlap inside voice 3 is rejected', () => {
    const body = vn('1') + backup(16) + vn('2') + backup(16) + vn('3') + backup(8) + vn('3', 'D', 4, 8, 'half');
    expect(failure(oneStaff('Soprano Alto', body))).toEqual({
      code: 'UNSUPPORTED_VOICE_STRUCTURE',
      message: 'Voice 3 in part P1 (Soprano Alto), measure 1 has notes or rests that overlap in time, so its timing cannot be rebuilt.',
    });
  });

  it('a hidden NOTE in voice 3 is rejected, while a hidden REST under sung voices is unresolved time', () => {
    const hiddenNote = '<note print-object="no"><pitch><step>D</step><octave>4</octave></pitch><duration>16</duration><voice>3</voice><type>whole</type></note>';
    expect(failure(oneStaff('Soprano Alto', vn('1') + backup(16) + vn('2') + backup(16) + hiddenNote)).code).toBe('UNSUPPORTED_NOTATION');
    const hiddenRest = restXml('<voice>3</voice>', 16, 'whole').replace('<note>', '<note print-object="no">');
    const s = build(oneStaff('Soprano Alto', vn('1') + backup(16) + vn('2') + backup(16) + hiddenRest));
    expect(events(s, 2)).toEqual([{ kind: 'unresolved', durationTicks: 16, durationType: 'whole', dotCount: 0 }]);
  });

  it('a chord in voice 3 stays on that voice (D-048); a chord tone in another voice is rejected with UNSUPPORTED_CHORD', () => {
    const chord = (voice: string): string =>
      `<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>${voice}</voice><type>whole</type></note>`;
    const s = build(oneStaff('Soprano Alto', vn('1') + backup(16) + vn('2') + backup(16) + vn('3', 'C', 4) + chord('3')));
    expect(s.parts).toHaveLength(3);
    const note = events(s, 2)[0];
    expect(note).toMatchObject({ kind: 'note', chordTones: [{ pitch: { step: 'E', octave: 4 } }] });
    expect(failure(oneStaff('Soprano Alto', vn('1') + backup(16) + vn('2') + backup(16) + vn('3', 'C', 4) + chord('2'))).code).toBe('UNSUPPORTED_CHORD');
  });

  it('D-090, was a rejection, now read as written: an overfull voice 3 makes the staff bar longer, read as written for every voice of the staff', () => {
    const body = vn('1') + backup(16) + vn('2') + backup(16) + vn('3', 'C', 4, 12, 'half') + vn('3', 'D', 4, 8, 'half');
    const s = build(oneStaff('Soprano Alto', body));
    // Every voice of the staff is completed to its longest voice, so the bar length belongs to the staff.
    expect(s.parts.map((p) => p.measures[0]?.irregular?.writtenTicks)).toEqual([20, 20, 20]);
    expect(asWritten(s).irregular).toEqual(['0:1', '1:1', '2:1']);
  });
});

// ---- property: random 3 or 4 voices with gaps, in random document order -------------------------------

const MEASURE = 16; // divisions 4, 4/4
const LENGTHS = [1, 2, 3, 4, 6, 8, 12, 16];
const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

interface Seg {
  /** 'hidden': a rest with print-object="no", which counts as unwritten time (D-044) */
  kind: 'note' | 'rest' | 'gap' | 'hidden';
  len: number;
  step: (typeof STEPS)[number];
  octave: number;
}
interface Placed extends Seg {
  start: number;
}

const segArb: fc.Arbitrary<Seg> = fc.record({
  kind: fc.constantFrom<Seg['kind']>('note', 'note', 'rest', 'gap', 'hidden'),
  len: fc.constantFrom(...LENGTHS),
  step: fc.constantFrom(...STEPS),
  octave: fc.integer({ min: 2, max: 5 }),
});

type Span = [number, number, 'implied' | 'unresolved'];

/** Joins touching [start, end) spans of the same kind, so a span split into several note values compares as one. */
function merge(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [s, e, k] of spans) {
    const last = out[out.length - 1];
    if (last !== undefined && last[1] === s && last[2] === k) last[1] = e;
    else out.push([s, e, k]);
  }
  return out;
}

const end = (ps: Placed[]): number => ps.reduce((m, p) => Math.max(m, p.start + p.len), 0);

/**
 * Places segments one after another from tick 0, dropping any that would pass the end of the measure.
 * With `fill`, voice 1 runs to the barline; without it, every voice may end early and the measure is
 * completed only by a trailing <forward> (the measure length then comes from the cursor, D-044 item 4).
 */
function place(segs: Seg[], first: boolean, fill: boolean): Placed[] {
  const mustStartWithNote = first;
  const out: Placed[] = [];
  let pos = 0;
  segs.forEach((s, i) => {
    const seg: Seg = i === 0 && mustStartWithNote ? { ...s, kind: 'note' } : s;
    if (pos + seg.len > MEASURE) return;
    out.push({ ...seg, start: pos });
    pos += seg.len;
  });
  // Every voice writes at least one note or rest, otherwise it would not exist in the file.
  if (!out.some((p) => p.kind !== 'gap')) out.push({ kind: 'note', len: 1, step: 'C', octave: 4, start: 0 });
  if (first && fill) {
    while (out[out.length - 1]?.kind === 'gap') out.pop();
    // Voice 1 runs to the end of the measure, which fixes the measure length at 16 ticks for everyone.
    for (let left = MEASURE - end(out); left > 0; left = MEASURE - end(out)) {
      const len = [...LENGTHS].reverse().find((l) => l <= left) ?? 1;
      out.push({ kind: 'note', len, step: 'G', octave: 4, start: end(out) });
    }
  }
  return out;
}

const caseArb = fc.record({
  voices: fc.array(fc.array(segArb, { minLength: 1, maxLength: 9 }), { minLength: 3, maxLength: 4 }),
  order: fc.array(fc.nat(1000), { minLength: 40, maxLength: 40 }),
  fill: fc.boolean(),
});

function eventXml(e: Placed, voice: string): string {
  const rest = e.kind === 'rest' || e.kind === 'hidden';
  const what = rest ? '<rest/>' : `<pitch><step>${e.step}</step><octave>${e.octave}</octave></pitch>`;
  const head = e.kind === 'hidden' ? '<note print-object="no">' : '<note>';
  return `${head}${what}<duration>${e.len}</duration><voice>${voice}</voice><staff>1</staff></note>`;
}

describe('three or four voices with gaps in any document order (property)', () => {
  it('every voice fills the measure, and its written events come back in time order', () => {
    fc.assert(
      fc.property(caseArb, ({ voices, order, fill }) => {
        const placed = voices.map((segs, i) => place(segs, i === 0, fill));
        // Runs of consecutive written events (a gap ends a run); each run is placed with backup/forward.
        const runs: { start: number; voice: string; evs: Placed[] }[] = [];
        placed.forEach((pv, i) => {
          let run: Placed[] = [];
          const flush = (): void => {
            const first = run[0];
            if (first !== undefined) runs.push({ start: first.start, voice: String(i + 1), evs: run });
            run = [];
          };
          for (const p of pv) {
            if (p.kind === 'gap') flush();
            else run.push(p);
          }
          flush();
        });
        const shuffled = runs.map((r, i) => ({ r, key: order[i % order.length] ?? i })).sort((a, b) => a.key - b.key).map((x) => x.r);
        let cursor = 0;
        let body = '';
        for (const run of shuffled) {
          if (run.start < cursor) body += backup(cursor - run.start);
          if (run.start > cursor) body += `<forward><duration>${run.start - cursor}</duration></forward>`;
          for (const e of run.evs) body += eventXml(e, run.voice);
          const last = run.evs[run.evs.length - 1];
          cursor = last === undefined ? cursor : last.start + last.len;
        }
        // A trailing <forward> to the barline: when no voice reaches it, only this sets the length.
        if (cursor < MEASURE) body += `<forward><duration>${MEASURE - cursor}</duration></forward>`;
        const xml = oneStaff('Choir', body);
        const s = build(xml);

        expect(s.parts.map((p) => p.id)).toEqual(voices.map((_, i) => `P1~${i + 1}`));
        s.parts.forEach((part, i) => {
          const m = must(part.measures[0], 'measure');
          expect(part.measures).toHaveLength(1);
          const flat = m.beatCells.flatMap((c) => c.events);
          // total ticks of the voice equal the measure length (unwritten time is kept, not dropped)
          expect(flat.reduce((t, e) => t + e.durationTicks, 0)).toBe(MEASURE);
          // Written events keep their onsets, and the unwritten time is classified exactly.
          const got: string[] = [];
          const gotUnwritten: Span[] = [];
          let onset = 0;
          for (const e of flat) {
            if (e.kind === 'unresolved') gotUnwritten.push([onset, onset + e.durationTicks, 'unresolved']);
            else if (e.kind === 'rest' && e.implied === true) gotUnwritten.push([onset, onset + e.durationTicks, 'implied']);
            else got.push(e.kind === 'note' ? `${onset}:n${e.pitch.step}${e.pitch.octave}:${e.durationTicks}` : `${onset}:r:${e.durationTicks}`);
            onset += e.durationTicks;
          }
          // Hidden rests are not written time: they are classified like gaps.
          const written = (placed[i] ?? []).filter((p) => p.kind === 'note' || p.kind === 'rest');
          const want = written.map((p) => (p.kind === 'note' ? `${p.start}:n${p.step}${p.octave}:${p.len}` : `${p.start}:r:${p.len}`));
          expect(got).toEqual(want);
          // Reference, tick by tick: a tick this voice does not write is an implied rest only when some
          // other voice writes a rest there and none writes a note; otherwise it is unresolved.
          const others = placed.filter((_, j) => j !== i).flat().filter((p) => p.kind === 'note' || p.kind === 'rest');
          const at = (list: Placed[], t: number): Placed[] => list.filter((p) => p.start <= t && t < p.start + p.len);
          const wantUnwritten: Span[] = [];
          for (let t = 0; t < MEASURE; t++) {
            if (at(written, t).length > 0) continue;
            const here = at(others, t);
            const kind = !here.some((p) => p.kind === 'note') && here.some((p) => p.kind === 'rest') ? 'implied' : 'unresolved';
            wantUnwritten.push([t, t + 1, kind]);
          }
          expect(merge(gotUnwritten)).toEqual(merge(wantUnwritten));
        });
      }),
      { numRuns: 200 },
    );
  });
});
