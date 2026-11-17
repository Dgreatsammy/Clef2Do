// @vitest-environment happy-dom
// Regression tests for the review of feat/shared-staff-voices at c9cc334 (D-042 hardening):
// attribute positions from the cursor, hidden notes and rests, the one-voice restriction
// (D-022), rejected two-voice structures, labels, lyrics notice and practice links.
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { splitVoices } from '../splitVoices.ts';
import type { TimedMeasure } from '../splitVoices.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { linkCopiedMessage, manualCopyMessage, practiceLinkPart, PART_OMITTED_NOTE } from '../../share/practiceLink.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';
import type { RawNote } from '../types.ts';
import type { Score } from '../../music/types.ts';

// divisions 4, 4/4: a quarter is 4 ticks and a measure 16.
const ATTRS = (divisions = 4, fifths = 0): string =>
  `<attributes><divisions>${divisions}</divisions><key><fifths>${fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>`;
const vn = (voice: string, step = 'C', octave = 4, duration = 16, extra = '', head = ''): string =>
  `<note${head}><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice>${extra}</note>`;
const vr = (voice: string, duration = 16, head = ''): string => `<note${head}><rest/><duration>${duration}</duration><voice>${voice}</voice></note>`;
const backup = (d: number): string => `<backup><duration>${d}</duration></backup>`;
const forward = (d: number, voice = ''): string => `<forward><duration>${d}</duration>${voice === '' ? '' : `<voice>${voice}</voice>`}</forward>`;
const key = (fifths: number): string => `<attributes><key><fifths>${fifths}</fifths></key></attributes>`;
const twoVoices = (top = 'E', bottom = 'C'): string => vn('1', top, 5) + backup(16) + vn('2', bottom, 5);

/** One part P1 named `name` whose measures are numbered 1, 2, ... */
function part(name: string, ...bodies: string[]): string {
  return scoreXml({ list: scorePartXml('P1', name), parts: partXml('P1', bodies.map((b, i) => measureXml(String(i + 1), b)).join('')) });
}
const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const keysOf = (s: Score): number[][] => s.parts.map((p) => p.measures.map((m) => m.activeKey.fifths));
function reject(xml: string): { code: unknown; message: string } {
  const e = caught(() => build(xml));
  return { code: (e as { code?: unknown }).code, message: e instanceof Error ? e.message : '' };
}

describe('attribute positions come from the cursor (bug 1, D-033 item 1)', () => {
  it('the probe that gave keys [0,0,2]: a key at tick 0 after <backup> applies from the start of its measure', () => {
    const s = build(part('Soprano Alto', ATTRS() + twoVoices(), vn('1', 'E', 5) + backup(16) + key(2) + vn('2', 'C', 5), twoVoices()));
    expect(keysOf(s)).toEqual([[0, 2, 2], [0, 2, 2]]);
  });

  it('...and its sol-fa uses the new key in that measure (Do = D, so E is Re)', () => {
    const s = build(part('Soprano Alto', ATTRS() + twoVoices(), vn('1', 'E', 5) + backup(16) + key(2) + vn('2', 'D', 5)));
    const solfa = solfaForScore(s);
    const firstEvent = (p: number) => solfa.parts[p]?.measures[1]?.beatCells[0]?.events[0];
    expect(firstEvent(0)).toMatchObject({ kind: 'degree', degree: 2, alteration: 0 });
    expect(firstEvent(1)).toMatchObject({ kind: 'degree', degree: 1, alteration: 0 });
  });

  it('a key written before the notes gives the same result (control)', () => {
    const s = build(part('Soprano Alto', ATTRS() + twoVoices(), key(2) + twoVoices(), twoVoices()));
    expect(keysOf(s)).toEqual([[0, 2, 2], [0, 2, 2]]);
  });

  it('a key genuinely later in the measure is rejected (D-043 item 2), not deferred', () => {
    // Written after voice 1's first half-note: tick 8, with voice 1's second note after it.
    const m2 = vn('1', 'E', 5, 8) + key(2) + vn('1', 'F', 5, 8) + backup(16) + vn('2', 'C', 5);
    expect(reject(part('Soprano Alto', ATTRS() + twoVoices(), m2, twoVoices()))).toEqual({
      code: 'UNSUPPORTED_NOTATION',
      message: 'A key change in the middle of part P1 (Soprano Alto), voice 1, measure 2 is not supported. Put the key change at the start of a measure.',
    });
  });

  it('a key at tick 8 reached by <forward> is rejected when the second voice has a note after it', () => {
    const m2 = vn('1', 'E', 5) + backup(16) + forward(8) + key(2) + backup(8) + vn('2', 'C', 5, 8) + vn('2', 'D', 5, 8);
    expect(reject(part('Soprano Alto', ATTRS() + twoVoices(), m2, twoVoices())).message).toBe(
      'A key change in the middle of part P1 (Soprano Alto), voice 2, measure 2 is not supported. Put the key change at the start of a measure.',
    );
  });

  it('a mid-measure key that restates the key in force is accepted on a shared staff', () => {
    const m2 = vn('1', 'E', 5, 8) + key(0) + vn('1', 'F', 5, 8) + backup(16) + vn('2', 'C', 5);
    expect(keysOf(build(part('Soprano Alto', ATTRS() + twoVoices(), m2)))).toEqual([[0, 0], [0, 0]]);
  });

  it('a time signature at tick 0 after <backup> is accepted and applies from the start (was rejected)', () => {
    const t34 = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    const m2 = vn('1', 'E', 5, 12) + backup(12) + t34 + vn('2', 'C', 5, 12);
    const s = build(part('Soprano Alto', ATTRS() + twoVoices(), m2));
    for (const p of s.parts) expect(p.measures[1]?.timeSignature).toEqual({ beats: 3, beatType: 4 });
  });

  it('a time signature after tick 0 is still rejected as a mid-measure meter change', () => {
    const t34 = '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>';
    const r = reject(part('Soprano Alto', ATTRS() + vn('1', 'E', 5, 8) + t34 + vn('1', 'E', 5, 8) + backup(16) + vn('2', 'C', 5)));
    expect(r.code).toBe('UNSUPPORTED_NOTATION');
    expect(r.message).toMatch(/Mid-measure meter changes are not supported/);
  });

  it('divisions at tick 0 after <backup> that restate the value in force are accepted', () => {
    const m1 = '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' + vn('1', 'E', 5) + backup(16) + '<attributes><divisions>4</divisions></attributes>' + vn('2', 'C', 5);
    expect(build(part('Soprano Alto', m1)).parts).toHaveLength(2);
    const later = ATTRS() + twoVoices();
    const m2 = vn('1', 'E', 5) + backup(16) + '<attributes><divisions>4</divisions></attributes>' + vn('2', 'C', 5);
    expect(build(part('Soprano Alto', later, m2)).parts.map((p) => p.measures[1]?.divisionsPerQuarter)).toEqual([4, 4]);
  });

  it('divisions at tick 0 after <backup> with a new value are rejected: the measure would mix units', () => {
    const m2 = vn('1', 'E', 5) + backup(16) + '<attributes><divisions>8</divisions></attributes>' + vn('2', 'C', 5, 32);
    const r = reject(part('Soprano Alto', ATTRS() + twoVoices(), m2));
    expect(r).toEqual({
      code: 'UNSUPPORTED_NOTATION',
      message: 'Divisions change in part P1 (Soprano Alto), measure 2 after notes were written, so the measure would mix units.',
    });
  });

  it('divisions after tick 0 are still rejected', () => {
    const r = reject(part('Soprano Alto', ATTRS() + vn('1', 'E', 5, 8) + '<attributes><divisions>8</divisions></attributes>' + vn('1', 'E', 5, 16) + backup(24) + vn('2', 'C', 5, 24)));
    expect(r.message).toBe('A divisions change after the first note in part P1 (Soprano Alto), measure 1 is not supported.');
  });

  it('a divisions change between measures: each measure uses its own units, including the <backup>', () => {
    const m2 = '<attributes><divisions>8</divisions></attributes>' + vn('1', 'E', 5, 32) + backup(32) + vn('2', 'C', 5, 16) + vn('2', 'D', 5, 16);
    const s = build(part('Soprano Alto', ATTRS(4) + twoVoices(), m2));
    expect(s.parts.map((p) => p.measures.map((m) => m.divisionsPerQuarter))).toEqual([[4, 8], [4, 8]]);
    const tl = buildTimeline(s);
    expect(tl.parts[1]?.notes.map((n) => [n.startBeat, n.lengthBeats])).toEqual([[0, 4], [4, 2], [6, 2]]);
  });

  it('one-voice parts keep their key positions exactly as before', () => {
    const one = ATTRS() + vn('1', 'C', 4, 8) + key(3) + vn('1', 'D', 4, 8);
    const raw = parseMusicXml(part('Soprano', one));
    expect(raw.parts[0]?.measures[0]?.keys.map((k) => k.eventIndex)).toEqual([0, 1]);
    // ...and a key after the last note still applies from the next measure.
    const end = ATTRS() + vn('1', 'C', 4, 8) + vn('1', 'D', 4, 8) + key(3);
    expect(keysOf(build(part('Soprano', end, vn('1', 'E', 4))))).toEqual([[0, 3]]);
  });
});

describe('hidden notes and rests (bug 2)', () => {
  it('a hidden rest while another voice sings is unresolved (D-044): marked, not played, not a rest', () => {
    const s = build(part('Soprano Alto', ATTRS() + vn('1', 'E', 5) + backup(16) + vr('2', 16, ' print-object="no"')));
    const events = s.parts[1]?.measures[0]?.beatCells.flatMap((c) => c.events) ?? [];
    expect(events.map((e) => [e.kind, e.durationTicks])).toEqual([['unresolved', 16]]);
    const view = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
    expect(view.measures[0]?.rows[1]?.cells.map((c) => c.kind)).toEqual(['unresolved', 'unresolved', 'unresolved', 'unresolved']);
    expect(view.summary.parts.map((p) => p.playbackIncomplete)).toEqual([false, true]);
    expect(buildTimeline(s).parts[1]?.notes).toEqual([]);
  });

  it('a hidden rest where the other voice rests is an implied rest: shown and played as a rest', () => {
    const s = build(part('Soprano Alto', ATTRS() + vr('1', 16) + backup(16) + vr('2', 16, ' print-object="no"')));
    const events = s.parts[1]?.measures[0]?.beatCells.flatMap((c) => c.events) ?? [];
    expect(events.map((e) => [e.kind, e.durationTicks, e.kind === 'rest' && e.implied === true])).toEqual([['rest', 16, true]]);
    const view = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
    expect(view.measures[0]?.rows[1]?.cells.map((c) => c.kind)).toEqual(['rest', 'rest', 'rest', 'rest']);
    expect(view.summary.parts.map((p) => p.playbackIncomplete)).toEqual([false, false]);
  });

  it('a hidden note in a split part is still rejected, not imported as an audible note', () => {
    const r = reject(part('Soprano Alto', ATTRS() + twoVoices(), vn('1', 'E', 5) + backup(16) + vn('2', 'C', 5, 16, '', ' print-object="no"')));
    expect(r).toEqual({ code: 'UNSUPPORTED_NOTATION', message: 'Part P1 (Soprano Alto), measure 2: a hidden note in voice 2. Hidden notes are not supported on a shared staff.' });
  });

  it('a hidden element in voice 1 is reported for voice 1', () => {
    expect(reject(part('Soprano Alto', ATTRS() + vn('1', 'E', 5, 16, '', ' print-object="no"') + backup(16) + vn('2', 'C', 5))).message).toMatch(/a hidden note in voice 1/);
  });

  it('print-object="yes" and an absent attribute are ordinary notes', () => {
    const s = build(part('Soprano Alto', ATTRS() + vn('1', 'E', 5, 16, '', ' print-object="yes"') + backup(16) + vn('2', 'C', 5)));
    expect(s.parts).toHaveLength(2);
  });

  it('documented limitation: in a one-voice part, hidden notes and rests are imported as before', () => {
    const s = build(part('Soprano', ATTRS() + vn('1', 'C', 4, 8, '', ' print-object="no"') + vr('1', 8, ' print-object="no"')));
    const events = s.parts[0]?.measures[0]?.beatCells.flatMap((c) => c.events).map((e) => e.kind);
    expect(events).toEqual(['note', 'rest']);
  });
});

describe('one-voice parts keep the D-022 restriction (review item 4)', () => {
  const quarters = vn('1', 'C', 4, 4) + vn('1', 'D', 4, 4) + vn('1', 'E', 4, 4) + vn('1', 'F', 4, 4);

  it('a <backup>/<forward> pair with no notes after it is rejected', () => {
    expect(reject(part('Soprano', ATTRS() + quarters + backup(16) + forward(16)))).toEqual({
      code: 'UNSUPPORTED_VOICE_STRUCTURE',
      message: 'A <backup> in part P1 (Soprano), measure 1 is not allowed because the part has only one voice.',
    });
  });

  it('a voice written out of order with <forward> and <backup> is rejected', () => {
    const body = forward(8) + vn('1', 'E', 4, 4) + vn('1', 'F', 4, 4) + backup(16) + vn('1', 'C', 4, 4) + vn('1', 'D', 4, 4);
    expect(reject(part('Soprano', ATTRS() + body)).message).toBe('A <forward> in part P1 (Soprano), measure 1 is not allowed because the part has only one voice.');
  });

  it('the message names the measure where the cursor first moves', () => {
    const r = reject(part('Soprano', ATTRS() + quarters, quarters, quarters + backup(4) + forward(4)));
    expect(r.message).toBe('A <backup> in part P1 (Soprano), measure 3 is not allowed because the part has only one voice.');
  });

  it('a one-voice part without cursor moves is unchanged', () => {
    expect(build(part('Soprano', ATTRS() + quarters)).parts.map((p) => [p.id, p.voice, p.split])).toEqual([['P1', 'Soprano', null]]);
  });

  it('cursor moves are allowed in a part that has two voices', () => {
    expect(build(part('Soprano Alto', ATTRS() + twoVoices())).parts).toHaveLength(2);
  });
});

// D-044 replaces the D-042 rejections below: time a voice does not write while another voice sings
// is unresolved (kept with its timing, marked, nothing played); no note or rest is invented and
// nothing is copied between voices.
describe('two-voice structures with unwritten time (D-044; previously rejected)', () => {
  const unwritten = (s: Score, p: number, m: number): number =>
    (s.parts[p]?.measures[m]?.beatCells ?? []).flatMap((c) => c.events).filter((e) => e.kind === 'unresolved').reduce((t, e) => t + e.durationTicks, 0);
  const notesIn = (s: Score, p: number, m: number): number =>
    (s.parts[p]?.measures[m]?.beatCells ?? []).flatMap((c) => c.events).filter((e) => e.kind === 'note').length;

  it('voice 2 absent for a whole measure: unresolved there, voice 1 notes are not copied', () => {
    const s = build(part('Soprano Alto', ATTRS() + twoVoices(), vn('1', 'G', 4)));
    expect([notesIn(s, 1, 1), unwritten(s, 1, 1)]).toEqual([0, 16]);
  });

  it('<forward> standing for an invisible rest at the end of a voice', () => {
    expect(unwritten(build(part('Soprano Alto', ATTRS() + vn('1', 'E', 5) + backup(16) + vn('2', 'C', 5, 8) + forward(8, '2'))), 1, 0)).toBe(8);
  });

  it('a voice entering late after a <forward>: its note keeps its onset', () => {
    const s = build(part('Soprano Alto', ATTRS() + vn('1', 'E', 5) + backup(16) + forward(8, '2') + vn('2', 'C', 5, 8)));
    expect(buildTimeline(s).parts[1]?.notes.map((x) => x.startBeat)).toEqual([2]);
  });

  it('divisi for only part of the piece: the measures without a second voice are unresolved for it', () => {
    const s = build(part('Soprano', ATTRS() + vn('1', 'E', 5), vn('1', 'E', 5), twoVoices()));
    expect([unwritten(s, 1, 0), unwritten(s, 1, 1), notesIn(s, 1, 2)]).toEqual([16, 16, 1]);
  });

  it('unequal lengths in a pickup measure: the shorter voice is completed with unresolved time', () => {
    const pickup = scoreXml({
      list: scorePartXml('P1', 'Soprano Alto'),
      parts: partXml('P1', measureXml('0', ATTRS() + vn('1', 'E', 5, 4) + backup(4) + vn('2', 'C', 5, 4) + vn('2', 'D', 5, 4), ' implicit="yes"')),
    });
    expect(unwritten(build(pickup), 0, 0)).toBe(4);
  });

  it('a third voice first written in a later measure is now a third part, unresolved before it appears', () => {
    const s = build(part('Choir', ATTRS() + twoVoices(), twoVoices(), vn('1', 'E', 5) + backup(16) + vn('3', 'C', 5)));
    expect(s.parts.map((p) => p.id)).toEqual(['P1~1', 'P1~2', 'P1~3']);
    expect([unwritten(s, 2, 0), unwritten(s, 2, 1), notesIn(s, 2, 2)]).toEqual([16, 16, 1]);
    // Voice 2 writes nothing in measure 3 either.
    expect(unwritten(s, 1, 2)).toBe(16);
  });

  it('splitVoices itself names the measure of a fifth voice (defence in depth)', () => {
    const note = (voice: string): RawNote => ({
      kind: 'note', pitch: { step: 'C', alter: 0, octave: 4 }, duration: 16, durationType: 'whole', dotCount: 0,
      tieStart: false, tieStop: false, isChord: false, voice, lyrics: [],
    });
    const m = (number: string, voices: string[]): TimedMeasure => ({
      measure: { number, implicit: false, divisions: 4, keys: [], times: [], events: [] },
      events: voices.map((v) => ({ event: note(v), start: 0, staff: 1, hidden: false })),
      keyTicks: [],
      timeTicks: [],
      firstMove: voices.length > 1 ? 'backup' : null,
      divisionsInForce: 4,
      extent: 16,
    });
    const source = { id: 'P1', name: 'Choir', abbreviation: '', index: 0, staves: 1, at: (n: string) => `part P1 (Choir), measure ${n}` };
    const e = caught(() => splitVoices(source, [m('1', ['1', '2']), m('2', ['1', '2', '3', '4']), m('7', ['1', '2', '4', '5'])]));
    expect(e).toMatchObject({ code: 'UNSUPPORTED_VOICE_STRUCTURE', message: 'A fifth voice ("5") was found in part P1 (Choir), measure 7. At most 4 voices per staff are supported.' });
  });

  it('every new message fits 200 characters with the longest part label', () => {
    const id = 'P'.repeat(30);
    const name = 'N'.repeat(30);
    const big = '9'.repeat(20);
    const bodies = [
      ATTRS() + vn('1', 'E', 5) + backup(16) + vn('2', 'C', 5, 16, '', ' print-object="no"'),
      ATTRS() + vn('1', 'E', 5) + backup(16) + forward(16),
      ATTRS() + vn('1', 'E', 5) + backup(16) + '<attributes><divisions>8</divisions></attributes>' + vn('2', 'C', 5, 32),
    ];
    for (const body of bodies) {
      const xml = scoreXml({ list: scorePartXml(id, name), parts: partXml(id, measureXml(big, body)) });
      const e = caught(() => build(xml));
      const text = e instanceof Error ? e.message : '';
      expect(text.length).toBeGreaterThan(0);
      expect(text.length).toBeLessThanOrEqual(200);
      expect(text).not.toContain('…');
    }
  });
});

describe('labels, lyrics notice and practice links (review items 5-7)', () => {
  const staff = (id: string): string => partXml(id, measureXml('1', ATTRS() + twoVoices()));
  const view = (s: Score) => buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);

  it('two shared staves with the same part name get distinct full labels', () => {
    const s = build(scoreXml({ list: scorePartXml('P1', 'Choir') + scorePartXml('P2', 'Choir'), parts: staff('P1') + staff('P2') }));
    const names = view(s).summary.parts.map((p) => p.name);
    expect(names).toEqual(['Choir (staff 1), voice 1', 'Choir (staff 1), voice 2', 'Choir (staff 2), voice 1', 'Choir (staff 2), voice 2']);
    expect(new Set(names).size).toBe(4);
  });

  it('lyrics on one voice only: the other voice gets none (not copied) and a notice explains it', () => {
    const lyr = '<lyric number="1"><syllabic>single</syllabic><text>Sing</text></lyric>';
    const s = build(part('Soprano Alto', ATTRS() + vn('1', 'E', 5, 16, lyr) + backup(16) + vn('2', 'C', 5)));
    const lyrics = s.parts.map((p) => p.measures[0]?.beatCells[0]?.events.map((e) => (e.kind === 'note' ? e.lyrics.map((l) => l.text) : [])));
    expect(lyrics).toEqual([[['Sing']], [[]]]);
    const notice = view(s).notices.find((n) => n.kind === 'sharedStaffLyrics');
    expect(notice?.text).toBe('On staff 1, this file attaches the lyrics to only one of the two voices, so the other voice is shown without words.');
  });

  it('no lyrics notice when both voices, or neither, have lyrics', () => {
    const lyr = '<lyric number="1"><syllabic>single</syllabic><text>Ah</text></lyric>';
    const both = build(part('Soprano Alto', ATTRS() + vn('1', 'E', 5, 16, lyr) + backup(16) + vn('2', 'C', 5, 16, lyr)));
    const neither = build(part('Soprano Alto', ATTRS() + twoVoices()));
    for (const s of [both, neither]) expect(view(s).notices.some((n) => n.kind === 'sharedStaffLyrics')).toBe(false);
  });

  it('a practice link never guesses a voice for a part without one, and says the choice was left out', () => {
    expect(practiceLinkPart(null)).toEqual({ part: null, omitted: false });
    expect(practiceLinkPart({ voice: 'Alto' })).toEqual({ part: 'Alto', omitted: false });
    expect(practiceLinkPart({ voice: null })).toEqual({ part: null, omitted: true });
    const split = build(part('Soprano Alto', ATTRS() + twoVoices())).parts[1] ?? null;
    expect(practiceLinkPart(split)).toEqual({ part: null, omitted: true });
  });

  it('copy messages warn only when the part choice is left out', () => {
    expect(linkCopiedMessage(false)).toBe('Link copied');
    expect(linkCopiedMessage(true)).toBe(`Link copied. ${PART_OMITTED_NOTE}`);
    expect(manualCopyMessage(false)).toBe('Could not copy automatically. Copy the link below.');
    expect(manualCopyMessage(true)).toContain(PART_OMITTED_NOTE);
  });
});
