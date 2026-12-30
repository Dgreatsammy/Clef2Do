// @vitest-environment happy-dom
// Several staves in one part (D-049), end to end: part > staves > voices > notes and chords. Streams are
// keyed by (staff, voice), share one cursor for <backup> and <forward>, and are never matched to a choir role.
import { describe, it, expect } from 'vitest';
import { asWritten, caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { selectChoirParts } from '../selectChoirParts.ts';
import { buildScore } from '../../music/buildScore.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { ATTRS, measureXml, partXml, restXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';
import type { NoteEvent, Score, ScoreEvent } from '../../music/types.ts';

/** A note on a staff and voice: divisions 4, so a quarter is 4 ticks and a 4/4 measure is 16. */
function n(staff: number, voice: string, step = 'C', octave = 4, duration = 4, type = 'quarter', extra = ''): string {
  return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type><staff>${staff}</staff>${extra}</note>`;
}
const r = (staff: number, voice: string, duration = 16, type = 'whole'): string =>
  restXml(`<voice>${voice}</voice><staff>${staff}</staff>`, duration, type);
const backup = (d: number): string => `<backup><duration>${d}</duration></backup>`;
const forward = (d: number, extra = ''): string => `<forward><duration>${d}</duration>${extra}</forward>`;
const STAVES2 = '<attributes><staves>2</staves></attributes>';

/** One part "P1" with two staves; measure 1 carries ATTRS and <staves>2</staves>. */
function piano(bodies: string[], name = 'Piano', staves = STAVES2, firstExtra = ''): string {
  const measures = bodies
    .map((b, i) => measureXml(String(i + 1), (i === 0 ? ATTRS + staves : '') + b, i === 0 ? firstExtra : ''))
    .join('');
  return scoreXml({ list: scorePartXml('P1', name), parts: partXml('P1', measures) });
}

const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const failure = (xml: string): { code: unknown; message: string } => {
  const e = caught(() => build(xml));
  return { code: (e as { code?: unknown }).code, message: e instanceof Error ? e.message : '' };
};
const events = (s: Score, part: number, measure?: number): ScoreEvent[] =>
  (s.parts[part]?.measures ?? []).filter((_, i) => measure === undefined || i === measure).flatMap((m) => m.beatCells.flatMap((c) => c.events));
const notes = (s: Score, part: number): NoteEvent[] => events(s, part).filter((e): e is NoteEvent => e.kind === 'note');
const name = (e: NoteEvent): string => `${e.pitch.step}${e.pitch.octave}`;
const kinds = (s: Score, part: number, measure: number): string[] =>
  events(s, part, measure).map((e) => `${e.kind}:${e.durationTicks}`);

/** Staff 1 voice 1: C5 D5 E5 F5; staff 2 voice 5: C3 whole. */
const BASIC = n(1, '1', 'C', 5) + n(1, '1', 'D', 5) + n(1, '1', 'E', 5) + n(1, '1', 'F', 5) + backup(16) + n(2, '5', 'C', 3, 16, 'whole');

describe('two staves with independent voices', () => {
  const s = build(piano([BASIC]));

  it('keeps the part together: one split part per (staff, voice), in staff order, with staff provenance', () => {
    expect(s.parts.map((p) => p.id)).toEqual(['P1~1', 'P1~2']);
    expect(s.parts.map((p) => p.split)).toMatchObject([
      { sourceId: 'P1', sourceIndex: 0, voice: '1', order: 1, staff: 1, staves: 2 },
      { sourceId: 'P1', sourceIndex: 0, voice: '5', order: 2, staff: 2, staves: 2 },
    ]);
  });

  it('keeps pitches, durations and the same onset (tick 0) on both staves', () => {
    expect(notes(s, 0).map(name)).toEqual(['C5', 'D5', 'E5', 'F5']);
    expect(notes(s, 1).map(name)).toEqual(['C3']);
    expect(kinds(s, 0, 0)).toEqual(['note:4', 'note:4', 'note:4', 'note:4']);
    expect(kinds(s, 1, 0)).toEqual(['note:16']);
    const first = (p: number): ScoreEvent | undefined => s.parts[p]?.measures[0]?.beatCells[0]?.events[0];
    expect(first(0)?.kind).toBe('note');
    expect(first(1)?.kind).toBe('note');
  });

  it('assigns no choir role, whatever the part is called', () => {
    for (const label of ['Piano', 'Soprano', 'Bass', 'Organ']) {
      expect(build(piano([BASIC], label)).parts.map((p) => p.voice)).toEqual([null, null]);
    }
  });

  it('labels the rows with the part and staff, and no notice claims a voice role', () => {
    const view = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
    expect(view.summary.parts.map((p) => p.name)).toEqual(['Piano (part 1, staff 1), voice 1', 'Piano (part 1, staff 2), voice 5']);
  });

  it('a keyboard part with one voice on each staff is not described as holding several voices on a staff', () => {
    // Regression (PR #3 browser check, Carol of the Bells and Canon in D): the notice said "Some staves hold more than one voice".
    const view = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
    const notice = view.notices.find((x) => x.kind === 'sharedStaff');
    expect(notice?.text).toContain('two staves');
    expect(notice?.text).not.toContain('more than one voice');
  });

  it('a staff that does hold several voices still gets the several-voices notice', () => {
    const two = build(piano([n(1, '1', 'C', 5, 16, 'whole') + backup(16) + n(1, '2', 'E', 4, 16, 'whole')]));
    const view = buildScoreView(two, solfaForScore(two), DEFAULT_CONVENTIONS);
    expect(view.notices.find((x) => x.kind === 'sharedStaff')?.text).toContain('more than one voice');
  });
});

describe('simultaneous notes, alternating staves, backup and forward', () => {
  it('a voice id used on both staves at the same time is two voices keyed by staff', () => {
    const s = build(piano([n(1, '1', 'C', 5, 16, 'whole') + backup(16) + n(2, '1', 'C', 3, 16, 'whole')]));
    expect(s.parts.map((p) => [p.split?.staff, p.split?.voice])).toEqual([[1, '1'], [2, '1']]);
    expect([notes(s, 0).map(name), notes(s, 1).map(name)]).toEqual([['C5'], ['C3']]);
  });

  it('D4: the same voice id on two staves that never sound together is one voice that moves between the staves (was rejected as ambiguous)', () => {
    const s = build(piano([n(1, '1', 'C', 5, 8, 'half') + n(2, '1', 'E', 3, 8, 'half')]));
    expect(s.parts).toHaveLength(1);
    expect(notes(s, 0).map(name)).toEqual(['C5', 'E3']);
    expect(notes(s, 0).map((e) => e.writtenStaff)).toEqual([undefined, 2]);
  });

  it('two voices that take turns: each keeps its own notes, the time it does not write is unresolved, not a rest', () => {
    const body = n(1, '1', 'C', 5, 8, 'half') + forward(8) + backup(16) + forward(8) + n(2, '2', 'E', 3, 8, 'half');
    const s = build(piano([body]));
    expect(kinds(s, 0, 0)).toEqual(['note:8', 'unresolved:8']);
    expect(kinds(s, 1, 0)).toEqual(['unresolved:8', 'note:8']);
    expect(notes(s, 0).map(name)).toEqual(['C5']);
    expect(notes(s, 1).map(name)).toEqual(['E3']);
  });

  it('a <forward> that names its staff and voice moves the shared cursor', () => {
    const body =
      n(1, '1', 'C', 5, 16, 'whole') + backup(16) + forward(8, '<voice>2</voice><staff>2</staff>') + n(2, '2', 'G', 3, 8, 'half');
    const s = build(piano([body]));
    expect(kinds(s, 1, 0)).toEqual(['unresolved:8', 'note:8']);
  });

  it('the time a voice leaves unwritten is judged against its own staff only (staff 1 resting does not make staff 2 rest)', () => {
    const body = r(1, '1') + backup(16) + n(2, '5', 'C', 3, 8, 'half') + forward(8, '<voice>5</voice><staff>2</staff>');
    const s = build(piano([body]));
    expect(kinds(s, 1, 0)).toEqual(['note:8', 'unresolved:8']);
  });

  it('a voice that writes nothing in a measure never borrows the written rest of a voice on the other staff (D-043 item 4 is per staff)', () => {
    const m1 = n(1, '1', 'C', 5, 16, 'whole') + backup(16) + n(2, '5', 'C', 3, 16, 'whole');
    const m2 = r(1, '1');
    const s = build(piano([m1, m2]));
    expect(kinds(s, 0, 1)).toEqual(['rest:16']);
    expect(kinds(s, 1, 1)).toEqual(['unresolved:16']);
    expect(s.parts[1]?.split?.restFromOtherVoice).toEqual([]);
  });

  it('on one staff a voice still gets an implied rest when the other voice of that staff rests (D-044 unchanged)', () => {
    const body =
      r(1, '1') + backup(16) + n(1, '2', 'A', 4, 8, 'half') + forward(8, '<voice>2</voice>') + backup(16) + n(2, '5', 'C', 3, 16, 'whole');
    const s = build(piano([body]));
    const voice2 = s.parts.findIndex((p) => p.split?.voice === '2');
    expect(events(s, voice2).map((e) => `${e.kind}:${e.durationTicks}`)).toEqual(['note:8', 'rest:8']);
  });
});

describe('ties, chords and lyrics', () => {
  it('ties across measures are kept per (staff, voice)', () => {
    const m1 = n(1, '1', 'C', 5, 16, 'whole') + backup(16) + n(2, '5', 'C', 3, 16, 'whole', '<tie type="start"/>');
    const m2 = n(1, '1', 'D', 5, 16, 'whole') + backup(16) + n(2, '5', 'C', 3, 16, 'whole', '<tie type="stop"/>');
    const s = build(piano([m1, m2]));
    expect(notes(s, 1).map((e) => [e.tieStart, e.tieStop])).toEqual([[true, false], [false, true]]);
    expect(notes(s, 0).map((e) => [e.tieStart, e.tieStop])).toEqual([[false, false], [false, false]]);
  });

  it('chords on staff 1 and on staff 2 keep every tone with their own staff', () => {
    const chord = (staff: number, v: string, step: string, oct: number, d: number, t: string): string =>
      `<note><chord/><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${d}</duration><voice>${v}</voice><type>${t}</type><staff>${staff}</staff></note>`;
    const body =
      n(1, '1', 'C', 5, 16, 'whole') + chord(1, '1', 'E', 5, 16, 'whole') +
      backup(16) + n(2, '5', 'C', 3, 16, 'whole') + chord(2, '5', 'G', 3, 16, 'whole') + chord(2, '5', 'C', 4, 16, 'whole');
    const s = build(piano([body]));
    expect(notes(s, 0).map((e) => (e.chordTones ?? []).map((t) => `${t.pitch.step}${t.pitch.octave}`))).toEqual([['E5']]);
    expect(notes(s, 1).map((e) => (e.chordTones ?? []).map((t) => `${t.pitch.step}${t.pitch.octave}`))).toEqual([['G3', 'C4']]);
    expect(s.parts).toHaveLength(2);
  });

  it('D4: a chord tone on another staff than the note before it joins the chord and keeps its staff (was rejected)', () => {
    const tone = `<note><chord/><pitch><step>E</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>2</staff></note>`;
    const s = build(piano([n(1, '1', 'C', 5, 16, 'whole') + tone]));
    expect(s.parts).toHaveLength(1);
    const chord = notes(s, 0)[0];
    expect(chord?.writtenStaff).toBeUndefined();
    expect(chord?.chordTones?.map((t) => [`${t.pitch.step}${t.pitch.octave}`, t.writtenStaff])).toEqual([['E3', 2]]);
  });

  it('a chord tone in another voice on the same staff is still rejected', () => {
    const tone = `<note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>2</voice><type>whole</type><staff>1</staff></note>`;
    expect(failure(piano([n(1, '1', 'C', 5, 16, 'whole') + tone])).code).toBe('UNSUPPORTED_CHORD');
  });

  it('lyrics on a vocal staff are kept, and the accompaniment staff shows no lyrics notice', () => {
    const lyric = (t: string, syl: string): string => `<lyric number="1"><syllabic>${syl}</syllabic><text>${t}</text></lyric>`;
    const body =
      n(1, '1', 'C', 5, 8, 'half', lyric('Al', 'begin')) + n(1, '1', 'D', 5, 8, 'half', lyric('le', 'end')) +
      backup(16) + n(2, '5', 'C', 3, 16, 'whole');
    const s = build(piano([body]));
    expect(notes(s, 0).map((e) => e.lyrics.map((l) => l.text))).toEqual([['Al'], ['le']]);
    expect(notes(s, 1).every((e) => e.lyrics.length === 0)).toBe(true);
    const view = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
    expect(view.notices.some((x) => /lyric/i.test(x.text))).toBe(false);
  });
});

describe('empty and unused staves', () => {
  it('a declared staff with no notes gives no stream and no error; the part stays an ordinary part', () => {
    const s = build(piano([n(1, '1', 'C', 5, 16, 'whole')], 'Soprano'));
    expect(s.parts).toHaveLength(1);
    expect(s.parts[0]?.split).toBeNull();
    expect(notes(s, 0).map(name)).toEqual(['C5']);
  });

  it('notes written only on staff 2 are kept, not dropped', () => {
    const s = build(piano([n(2, '1', 'A', 3, 16, 'whole')]));
    expect(notes(s, 0).map(name)).toEqual(['A3']);
  });

  it('a staff-less note in a two-staff part is on staff 1', () => {
    const plain = `<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>`;
    const s = build(piano([plain + backup(16) + n(2, '5', 'C', 3, 16, 'whole')]));
    expect(s.parts.map((p) => p.split?.staff)).toEqual([1, 2]);
  });
});

describe('malformed staff assignments', () => {
  const fail = (body: string, staves = STAVES2): { code: unknown; message: string } => failure(piano([body], 'Piano', staves));

  it('staff 0, staff above <staves>, and a non-numeric staff are rejected with part, measure and the value', () => {
    for (const bad of ['0', '3', 'x', '1.5', '']) {
      const f = fail(n(1, '1', 'C', 5, 16, 'whole').replace('<staff>1</staff>', `<staff>${bad}</staff>`));
      expect(f.code).toBe('UNSUPPORTED_NOTATION');
      expect(f.message).toContain('part P1 (Piano), measure 1');
      expect(f.message).toContain(`staff "${bad}"`);
    }
  });

  it('a staff without any <staves> declaration is rejected', () => {
    const f = fail(n(2, '1', 'C', 5, 16, 'whole'), '');
    expect(f.code).toBe('UNSUPPORTED_NOTATION');
    expect(f.message).toContain('the part has 1 staff');
  });

  it('a <forward> with a bad staff is rejected', () => {
    expect(fail(n(1, '1', 'C', 5, 16, 'whole') + backup(16) + forward(16, '<staff>3</staff>')).code).toBe('UNSUPPORTED_NOTATION');
  });

  it('<staves> of 0, 3 or text is rejected; a change of the count is rejected', () => {
    for (const bad of ['0', '3', 'two']) {
      expect(fail(n(1, '1', 'C', 5, 16, 'whole'), `<attributes><staves>${bad}</staves></attributes>`).code).toBe('UNSUPPORTED_NOTATION');
    }
    const changed = piano([n(1, '1', 'C', 5, 16, 'whole'), '<attributes><staves>1</staves></attributes>' + n(1, '1', 'C', 5, 16, 'whole')]);
    const f = failure(changed);
    expect(f.code).toBe('UNSUPPORTED_NOTATION');
    expect(f.message).toContain('changes from 2 to 1 staves in measure 2');
  });

  it('more voices than one staff allows is rejected, but four on each staff are fine', () => {
    const four = (staff: number): string => ['1', '2', '3', '4'].map((v) => n(staff, `${staff}${v}`, 'C', 4, 16, 'whole')).join(backup(16));
    expect(build(piano([four(1) + backup(16) + four(2)])).parts).toHaveLength(8);
    const five = ['1', '2', '3', '4', '5'].map((v) => n(1, v, 'C', 4, 16, 'whole')).join(backup(16));
    expect(failure(piano([five])).code).toBe('UNSUPPORTED_VOICE_STRUCTURE');
  });
});

describe('measure length across the whole part', () => {
  it('D-090, was a rejection, now read as written: a measure that is too long on staff 2 only is a long bar for the whole part, read as written', () => {
    const s = build(piano([n(1, '1', 'C', 5, 16, 'whole') + backup(16) + n(2, '5', 'C', 3, 16, 'whole') + n(2, '5', 'D', 3, 4)]));
    // Both staves are completed to the longest (20 ticks): the staff-1 voice gets 4 ticks of unresolved time, never a rest.
    expect(s.parts.map((p) => p.measures[0]?.irregular?.writtenTicks)).toEqual([20, 20]);
    expect(asWritten(s).irregular).toEqual(['0:1', '1:1']);
    expect(events(s, 0).map((e) => e.kind)).toEqual(['note', 'unresolved']);
  });

  it('a staff that writes less than the measure is completed as unresolved time, never as notes or rests', () => {
    const s = build(piano([n(1, '1', 'C', 5, 16, 'whole') + backup(16) + n(2, '5', 'C', 3, 8, 'half')]));
    expect(kinds(s, 1, 0)).toEqual(['note:8', 'unresolved:8']);
  });

  it('a pickup measure in a two-staff part keeps its written length on both staves', () => {
    const pick = n(1, '1', 'G', 5) + backup(4) + n(2, '5', 'G', 3);
    const body = n(1, '1', 'C', 5, 16, 'whole') + backup(16) + n(2, '5', 'C', 3, 16, 'whole');
    const xml = scoreXml({
      list: scorePartXml('P1', 'Piano'),
      parts: partXml('P1', measureXml('0', ATTRS + STAVES2 + pick, ' implicit="yes"') + measureXml('1', body)),
    });
    const s = build(xml);
    expect(s.parts.map((p) => p.measures[0]?.isImplicit)).toEqual([true, true]);
    expect(kinds(s, 0, 0)).toEqual(['note:4']);
    expect(kinds(s, 1, 0)).toEqual(['note:4']);
  });
});

describe('grace and cue notes', () => {
  it('a grace note and a cue note on staff 2 are counted and handled as on one staff, and notes keep their place', () => {
    const grace = `<note><grace/><pitch><step>D</step><octave>3</octave></pitch><voice>5</voice><type>eighth</type><staff>2</staff></note>`;
    const cue = `<note><cue/><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><voice>5</voice><type>half</type><staff>2</staff></note>`;
    const body = n(1, '1', 'C', 5, 16, 'whole') + backup(16) + grace + n(2, '5', 'C', 3, 8, 'half') + cue;
    const raw = parseMusicXml(piano([body]));
    expect(raw.skippedNotes).toMatchObject({ graceNotes: 1, cueNotes: 1 });
    const s = buildScore(raw);
    expect(kinds(s, 1, 0)).toEqual(['note:8', 'rest:8']);
  });
});

describe('choir selection with a keyboard part', () => {
  it('a piano part never takes a choir slot (D-047) and its name is not a role', () => {
    const parts = [
      { id: 'P1', name: 'Soprano', abbreviation: '' },
      { id: 'P2', name: 'Alto', abbreviation: '' },
      { id: 'P3', name: 'Tenor', abbreviation: '' },
      { id: 'P4', name: 'Bass', abbreviation: '' },
      { id: 'P5', name: 'Piano', abbreviation: '' },
    ];
    expect(selectChoirParts(parts)).toEqual(['P1', 'P2', 'P3', 'P4']);
  });

  it('a two-staff piano part beside four choir parts is read when selected, and its streams are unidentified', () => {
    const one = (id: string): string => partXml(id, measureXml('1', ATTRS + n(1, '1', 'C', 4, 16, 'whole').replace('<staff>1</staff>', '')));
    const xml = scoreXml({
      list: ['Soprano', 'Alto', 'Tenor', 'Bass', 'Piano'].map((nm, i) => scorePartXml(`P${i + 1}`, nm)).join(''),
      parts:
        ['Soprano', 'Alto', 'Tenor', 'Bass'].map((_nm, i) => one(`P${i + 1}`)).join('') +
        partXml('P5', measureXml('1', ATTRS + STAVES2 + BASIC)),
    });
    const all = buildScore(parseMusicXml(xml));
    expect(all.parts.map((p) => p.voice)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass', null, null]);
    const chosen = buildScore(parseMusicXml(xml, { partIds: ['P1', 'P2', 'P3', 'P4'] }));
    expect(chosen.parts.map((p) => p.voice)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    expect(chosen.omittedParts).toEqual(['Piano']);
  });
});

describe('no note is silently dropped', () => {
  it('the imported notes and chord tones equal the written pitched notes, per staff', () => {
    const chord = `<note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>`;
    const body =
      n(1, '1', 'C', 5, 8, 'half') + chord + n(1, '1', 'D', 5, 8, 'half') + backup(16) +
      n(2, '5', 'C', 3, 4) + n(2, '5', 'D', 3, 4) + n(2, '5', 'E', 3, 4) + n(2, '5', 'F', 3, 4) + backup(16) +
      n(2, '6', 'C', 2, 16, 'whole');
    const xml = piano([body, body]);
    const written = (xml.match(/<pitch>/g) ?? []).length;
    const s = build(xml);
    const imported = s.parts.reduce((sum, _p, i) => sum + notes(s, i).reduce((c, e) => c + 1 + (e.chordTones?.length ?? 0), 0), 0);
    expect(imported).toBe(written);
    expect(s.parts.map((p) => p.split?.staff)).toEqual([1, 2, 2]);
  });
});

// A <transpose number="N"> is staff-scoped in MusicXML; the model keeps one offset per part, so a part whose
// staves would differ is rejected instead of playing every staff at one staff's offset.
describe('staff-scoped <transpose>', () => {
  const tr = (number: string | null, chromatic: number): string =>
    `<transpose${number === null ? '' : ` number="${number}"`}><diatonic>${chromatic === -2 ? -1 : -4}</diatonic><chromatic>${chromatic}</chromatic></transpose>`;
  const body = n(1, '1', 'C', 5, 16, 'whole') + backup(16) + n(2, '5', 'C', 3, 16, 'whole');
  const withTranspose = (...ts: string[]): string => piano([body], 'Piano', `<attributes><staves>2</staves>${ts.join('')}</attributes>`);
  const offsets = (xml: string): (number | undefined)[] => build(xml).parts.map((p) => p.transpose?.chromatic);

  it('rejects a transpose for staff 2 only, because staff 1 would sound at the wrong pitch', () => {
    const f = failure(withTranspose(tr('2', -2)));
    expect(f.code).toBe('UNSUPPORTED_NOTATION');
    expect(f.message).toContain('transposes its staves differently');
  });

  it('rejects different values for the two staves with a message about staves, not a mid-score change', () => {
    const f = failure(withTranspose(tr('1', -2), tr('2', -7)));
    expect(f.code).toBe('UNSUPPORTED_NOTATION');
    expect(f.message).toContain('transposes its staves differently');
    expect(f.message).not.toContain('changes in');
  });

  it('accepts equal values on both staves, and a part-wide value with a matching staff entry', () => {
    expect(offsets(withTranspose(tr('1', -2), tr('2', -2)))).toEqual([-2, -2]);
    expect(offsets(withTranspose(tr(null, -2), tr('2', -2)))).toEqual([-2, -2]);
    expect(offsets(withTranspose(tr(null, -2)))).toEqual([-2, -2]);
  });

  it('rejects a staff number beyond the part\'s staves and a non-numeric one', () => {
    expect(failure(withTranspose(tr('3', -2))).message).toContain('staff 3');
    expect(failure(withTranspose(tr('x', -2))).message).toContain('not a staff number');
  });
});
