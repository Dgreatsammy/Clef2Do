// @vitest-environment happy-dom
// D-044, final form: time a voice of a shared staff does not write is classified, never guessed.
//   - a rest written in the file stays a rest;
//   - an implied rest: every other voice that writes anything there writes a visible rest and none
//     sounds a note, so the staff is silent (shown and played as a rest, listed in a notice);
//   - unresolved: anything else (shown as ?, nothing played, the part's playback flagged incomplete).
// Also the measure length: the furthest cursor position, so a trailing <forward> counts (pickup fix).
import { describe, it, expect } from 'vitest';
import { asWritten } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { transposeScore } from '../../music/transpose.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';
import type { Score } from '../../music/types.ts';

const ATTRS = '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
const TYPES: Record<number, string> = { 2: 'eighth', 4: 'quarter', 8: 'half', 12: 'half', 16: 'whole' };
const dot = (d: number): string => (d === 12 ? '<dot/>' : '');
const n = (voice: string, step: string, d = 4, extra = ''): string =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${d}</duration><voice>${voice}</voice><type>${TYPES[d] ?? 'quarter'}</type>${dot(d)}${extra}</note>`;
const r = (voice: string, d = 4, head = ''): string =>
  `<note${head}><rest/><duration>${d}</duration><voice>${voice}</voice><type>${TYPES[d] ?? 'quarter'}</type>${dot(d)}</note>`;
const back = (d: number): string => `<backup><duration>${d}</duration></backup>`;
const fwd = (d: number, voice = ''): string =>
  `<forward><duration>${d}</duration>${voice === '' ? '' : `<voice>${voice}</voice>`}</forward>`;

/** One shared staff "Soprano Alto"; each entry is a measure body, `implicit` marks a pickup. */
function staff(measures: { body: string; implicit?: boolean }[]): string {
  const xml = measures
    .map((m, i) => measureXml(String(i + (measures[0]?.implicit === true ? 0 : 1)), (i === 0 ? ATTRS : '') + m.body, m.implicit === true ? ' implicit="yes"' : ''))
    .join('');
  return scoreXml({ list: scorePartXml('P1', 'Soprano Alto'), parts: partXml('P1', xml) });
}
const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const view = (s: Score): ReturnType<typeof buildScoreView> => buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);

/** Each event of part p, measure m, as [onset, kind, ticks]; 'implied' for an implied rest. */
function shape(s: Score, p: number, m = 0): [number, string, number][] {
  let at = 0;
  return (s.parts[p]?.measures[m]?.beatCells ?? [])
    .flatMap((c) => c.events)
    .map((e) => {
      const kind = e.kind === 'rest' && e.implied === true ? 'implied' : e.kind;
      const out: [number, string, number] = [at, kind, e.durationTicks];
      at += e.durationTicks;
      return out;
    });
}
const total = (s: Score, p: number, m = 0): number => shape(s, p, m).reduce((t, [, , d]) => t + d, 0);

describe('measure length from the furthest cursor position (trailing <forward> fix)', () => {
  it('normal measure: one voice ends early with a trailing <forward>; the other fills the measure', () => {
    const s = build(staff([{ body: n('1', 'E') + n('1', 'F') + n('1', 'G') + fwd(4) + back(16) + n('2', 'C', 16) }]));
    expect(shape(s, 0)).toEqual([[0, 'note', 4], [4, 'note', 4], [8, 'note', 4], [12, 'unresolved', 4]]);
    expect(shape(s, 1)).toEqual([[0, 'note', 16]]);
  });

  it('normal measure: every voice ends early and only the trailing <forward>s reach the barline', () => {
    // Before the fix the measure was cut to 8 ticks and rejected as too short for 4/4.
    const s = build(staff([{ body: n('1', 'E', 8) + fwd(8) + back(16) + n('2', 'C', 8) + fwd(8) }]));
    expect(shape(s, 0)).toEqual([[0, 'note', 8], [8, 'unresolved', 8]]);
    expect(shape(s, 1)).toEqual([[0, 'note', 8], [8, 'unresolved', 8]]);
    expect(buildTimeline(s).totalBeats).toBe(4);
  });

  it('pickup measure: a trailing <forward> keeps the pickup at its written length', () => {
    // Two-beat pickup: each voice writes one beat, then a <forward> of one beat. Before the fix the
    // pickup came out one beat long and every later note was played a beat early.
    const pickup = n('1', 'G') + fwd(4) + back(8) + n('2', 'E') + fwd(4);
    const full = n('1', 'C', 16) + back(16) + n('2', 'A', 16);
    const s = build(staff([{ body: pickup, implicit: true }, { body: full }]));
    expect(s.parts.map((p) => p.measures[0]?.isImplicit)).toEqual([true, true]);
    expect([total(s, 0), total(s, 1)]).toEqual([8, 8]);
    expect(shape(s, 0)).toEqual([[0, 'note', 4], [4, 'unresolved', 4]]);
    const t = buildTimeline(s);
    expect(t.measureStartBeats).toEqual([0, 2]);
    expect(t.parts.map((p) => p.notes.map((x) => x.startBeat))).toEqual([[0, 2], [0, 2]]);
  });

  it('D-090, was a rejection, now read as written: pickup measure: a trailing <forward> past the time signature is read as written, not cut', () => {
    const s = build(staff([{ body: n('1', 'G', 16) + fwd(4) + back(20) + n('2', 'E', 16), implicit: true }]));
    expect(asWritten(s).irregular).toEqual(['0:0', '1:0']);
    expect([total(s, 0), total(s, 1)]).toEqual([20, 20]);
  });

  it('D-090, was a rejection, now read as written: normal measure: a trailing <forward> past the barline makes a long bar for the staff, read as written', () => {
    const s = build(staff([{ body: n('1', 'C', 16) + fwd(4) + back(20) + n('2', 'A', 16) }]));
    expect(asWritten(s).irregular).toEqual(['0:1', '1:1']);
    expect([total(s, 0), total(s, 1)]).toEqual([20, 20]);
    expect(s.parts.map((p) => p.measures[0]?.irregular)).toEqual([{ writtenTicks: 20, expectedTicks: 16 }, { writtenTicks: 20, expectedTicks: 16 }]);
  });

  it('three voices with different ending positions are each completed to the barline', () => {
    const body = n('1', 'E', 8) + back(8) + n('2', 'C', 12) + back(12) + n('3', 'A') + fwd(12);
    const s = build(staff([{ body }]));
    expect(s.parts).toHaveLength(3);
    // voice 1 stops at 8, voice 2 sings to 12, voice 3's <forward> reaches 16, nobody writes 12-16
    expect(merged(s, 0)).toEqual([[0, 'note', 8], [8, 'unresolved', 8]]);
    expect(merged(s, 1)).toEqual([[0, 'note', 12], [12, 'unresolved', 4]]);
    expect(merged(s, 2)).toEqual([[0, 'note', 4], [4, 'unresolved', 12]]);
    expect([0, 1, 2].map((p) => total(s, p))).toEqual([16, 16, 16]);
  });

  it('the final cursor position differs from the last note end: a trailing <backup> does not shorten the measure', () => {
    const s = build(staff([{ body: n('1', 'C', 16) + back(16) + n('2', 'A', 8) + back(8) }]));
    expect([total(s, 0), total(s, 1)]).toEqual([16, 16]);
    expect(merged(s, 1)).toEqual([[0, 'note', 8], [8, 'unresolved', 8]]);
    const s2 = build(staff([{ body: n('1', 'C', 16) + back(16) + n('2', 'A') + fwd(4) + back(8) }]));
    expect(merged(s2, 1)).toEqual([[0, 'note', 4], [4, 'unresolved', 12]]);
  });

  it('the final cursor position is past the last note end: a <forward> in a later voice sets the length', () => {
    const s = build(staff([{ body: n('1', 'E', 8) + back(8) + n('2', 'C') + fwd(12) }]));
    expect(merged(s, 0)).toEqual([[0, 'note', 8], [8, 'unresolved', 8]]);
    expect(merged(s, 1)).toEqual([[0, 'note', 4], [4, 'unresolved', 12]]);
    expect([total(s, 0), total(s, 1)]).toEqual([16, 16]);
  });
});

/** shape() with touching events of the same non-note kind joined, so note-value splits don't matter. */
function merged(s: Score, p: number, m = 0): [number, string, number][] {
  const out: [number, string, number][] = [];
  for (const [at, kind, d] of shape(s, p, m)) {
    const last = out[out.length - 1];
    if (last !== undefined && kind !== 'note' && last[1] === kind && last[0] + last[2] === at) last[2] += d;
    else out.push([at, kind, d]);
  }
  return out;
}

describe('explicit rests, implied rests and unresolved time are kept apart (D-044)', () => {
  it('a rest written in the file stays an ordinary rest', () => {
    const s = build(staff([{ body: n('1', 'C', 16) + back(16) + r('2', 8) + n('2', 'A', 8) }]));
    expect(shape(s, 1)).toEqual([[0, 'rest', 8], [8, 'note', 8]]);
    expect(view(s).notices.map((x) => x.kind)).not.toContain('unresolvedVoiceTime');
    expect(view(s).summary.parts.map((p) => p.playbackIncomplete)).toEqual([false, false]);
  });

  it('where the other voice rests, unwritten time is an implied rest: shown as a rest, silent, noticed', () => {
    const s = build(staff([{ body: n('1', 'C', 8) + r('1', 8) + back(16) + n('2', 'A', 8) + fwd(8) }]));
    expect(shape(s, 1)).toEqual([[0, 'note', 8], [8, 'implied', 8]]);
    const v = view(s);
    expect(v.measures[0]?.rows[1]?.cells.map((c) => c.kind)).toEqual(['notes', 'held', 'rest', 'rest']);
    expect(v.summary.parts.map((p) => p.playbackIncomplete)).toEqual([false, false]);
    const notice = v.notices.find((x) => x.kind === 'impliedVoiceRest');
    expect(notice?.text).toBe(
      'Some voices write nothing where the other voices on their staff that write anything all rest (1b (staff 1, voice 2): measure 1). Those beats are shown and played as rests.',
    );
    expect(v.notices.map((x) => x.kind)).not.toContain('unresolvedVoiceTime');
  });

  it('where the other voice sings, unwritten time is unresolved: never a rest, marked ?, nothing played', () => {
    const s = build(staff([{ body: n('1', 'C', 16) + back(16) + n('2', 'A', 8) + fwd(8) }]));
    expect(shape(s, 1)).toEqual([[0, 'note', 8], [8, 'unresolved', 8]]);
    const v = view(s);
    const row = v.measures[0]?.rows[1];
    expect(row?.cells.map((c) => c.kind)).toEqual(['notes', 'held', 'unresolved', 'unresolved']);
    expect(v.summary.parts.map((p) => p.playbackIncomplete)).toEqual([false, true]);
    const notice = v.notices.find((x) => x.kind === 'unresolvedVoiceTime');
    expect(notice?.text).toBe(
      'Playback is incomplete. The file writes no notes for some voices in places where another voice sings or nothing is written (1b (staff 1, voice 2): measure 1). The voice may rest there or sing with another voice; the file does not say which. Those beats are marked ? and nothing is played for them. Check the printed score.',
    );
    expect(buildTimeline(s).parts[1]?.notes.map((x) => [x.startBeat, x.lengthBeats])).toEqual([[0, 2]]);
  });

  it('one unwritten span can be partly implied and partly unresolved, split where the other voice changes', () => {
    // voice 1: note, rest, half note; voice 2 writes only a hidden whole rest
    const s = build(staff([{ body: n('1', 'C') + r('1') + n('1', 'D', 8) + back(16) + r('2', 16, ' print-object="no"') }]));
    expect(shape(s, 1)).toEqual([[0, 'unresolved', 4], [4, 'implied', 4], [8, 'unresolved', 8]]);
    expect(view(s).measures[0]?.rows[1]?.cells.map((c) => c.kind)).toEqual(['unresolved', 'rest', 'unresolved', 'unresolved']);
  });

  it('where no voice writes anything, the time is unresolved, not silence', () => {
    const s = build(staff([{ body: n('1', 'C', 8) + fwd(8) + back(16) + n('2', 'A', 8) + fwd(8) }]));
    expect(merged(s, 0)).toEqual([[0, 'note', 8], [8, 'unresolved', 8]]);
  });

  it('a beat that holds a note and unresolved time shows both items', () => {
    const s = build(staff([{ body: n('1', 'C', 16) + back(16) + n('2', 'A', 2) + fwd(14) }]));
    const cell = view(s).measures[0]?.rows[1]?.cells[0];
    expect(cell?.kind).toBe('notes');
    expect(cell?.items.map((i) => [i.kind, i.ariaLabel === 'no note or visible rest written for this voice'])).toEqual([['note', false], ['unresolved', true]]);
  });

  it('sol-fa, transposition and playback treat unresolved time as its own kind', () => {
    const s = build(staff([{ body: n('1', 'C', 16) + back(16) + n('2', 'A', 8) + fwd(8) }]));
    const solfa = solfaForScore(s).parts[1]?.measures[0]?.beatCells.flatMap((c) => c.events);
    expect(solfa?.map((e) => e.kind)).toEqual(['degree', 'unresolved']);
    const moved = transposeScore(s, 3);
    expect(moved === null ? null : shape(moved, 1)).toEqual(shape(s, 1));
    // a tie into unresolved time does not carry over it
    const tied = build(staff([{ body: n('1', 'C', 16) + back(16) + n('2', 'A', 8, '<tie type="start"/>') + fwd(8) }, { body: n('1', 'C', 16) + back(16) + n('2', 'A', 16, '<tie type="stop"/>') }]));
    expect(buildTimeline(tied).parts[1]?.notes.map((x) => [x.startBeat, x.lengthBeats])).toEqual([[0, 2], [4, 4]]);
  });

  it('the shared whole-measure rest of D-043 item 4 is still copied as a written rest', () => {
    const two = n('1', 'C', 16) + back(16) + n('2', 'A', 16);
    const s = build(staff([{ body: two }, { body: r('1', 16) }]));
    expect(shape(s, 1, 1)).toEqual([[0, 'rest', 16]]);
    expect(s.parts.map((p) => p.split?.restFromOtherVoice)).toEqual([[], ['2']]);
  });
});

describe('display and edge cases of the classification (review follow-up)', () => {
  it('a beat held under a rest that starts mid-beat shows as a rest, not as a held note', () => {
    // voice 1: eighth note, dotted-quarter rest (into beat 2), half note; voice 2 enters on beat 3.
    const v1 = n('1', 'C', 2) + r('1', 6) + n('1', 'D', 8);
    const s = build(staff([{ body: v1 + back(16) + fwd(8) + n('2', 'A', 8) }]));
    // voice 2: unresolved under voice 1's eighth note, then an implied rest under voice 1's rest
    expect(shape(s, 1)).toEqual([[0, 'unresolved', 2], [2, 'implied', 6], [8, 'note', 8]]);
    const v = view(s);
    expect(v.measures[0]?.rows[1]?.cells.map((c) => c.kind)).toEqual(['notes', 'rest', 'notes', 'held']);
    // the same rule for an ordinary note followed by a written rest
    expect(v.measures[0]?.rows[0]?.cells.map((c) => c.kind)).toEqual(['notes', 'rest', 'notes', 'held']);
  });

  it('several unresolved pieces in one beat are shown as one marker', () => {
    // voice 2 writes one eighth, then nothing: its unwritten time in beat 1 is a single "?"
    const s = build(staff([{ body: n('1', 'C', 16) + back(16) + n('2', 'A', 2) + fwd(14) }]));
    const items = view(s).measures[0]?.rows[1]?.cells[0]?.items.map((i) => i.kind);
    expect(items).toEqual(['note', 'unresolved']);
    const s2 = build(staff([{ body: n('1', 'C', 16) + back(16) + fwd(3) + n('2', 'A', 1) + fwd(12) }]));
    // 3 ticks before the note are a dotted eighth (one value); after it, one marker per beat cell
    expect(view(s2).measures[0]?.rows[1]?.cells[0]?.items.map((i) => i.kind)).toEqual(['unresolved', 'note']);
  });

  it('inside a triplet, a span that cannot be cut into ordinary values stays unresolved as a whole', () => {
    // divisions 6: voice 1 writes a triplet (eighth, eighth rest, eighth: 2 ticks each), then a
    // quarter and a half. Voice 2 enters on beat 2. Cut at voice 1's boundaries, its first beat would
    // be pieces of 2 ticks (no ordinary value), so the whole beat is unresolved, never a rest.
    const attrs = '<attributes><divisions>6</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
    const tri = (body: string): string => body.replace('</note>', '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification></note>');
    const e = (voice: string, step: string | null, d: number, type: string): string =>
      step === null
        ? tri(`<note><rest/><duration>${d}</duration><voice>${voice}</voice><type>${type}</type></note>`)
        : `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${d}</duration><voice>${voice}</voice><type>${type}</type></note>`;
    const v1 = tri(e('1', 'C', 2, 'eighth')) + e('1', null, 2, 'eighth') + tri(e('1', 'D', 2, 'eighth')) + e('1', 'E', 6, 'quarter') + e('1', 'F', 12, 'half');
    const v2 = fwd(6) + e('2', 'A', 6, 'quarter') + e('2', 'B', 12, 'half');
    const xml = scoreXml({ list: scorePartXml('P1', 'Soprano Alto'), parts: partXml('P1', measureXml('1', attrs + v1 + back(24) + v2)) });
    const s = build(xml);
    expect(shape(s, 1)).toEqual([[0, 'unresolved', 6], [6, 'note', 6], [12, 'note', 12]]);
  });
});
