// @vitest-environment happy-dom
// D4: cross-staff notation in a keyboard (grand-staff) part, end to end. A voice that moves between the two staves is ONE
// voice; a chord whose tones are written on both staves is ONE chord. Pitch, duration, tie, lyric and the staff each
// note is written on survive, and the consumers (sol-fa, staff, playback, SATB mapping) read the result without error.
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { layoutScore } from '../../staff/layoutScore.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { ATTRS, measureXml, partXml, restXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';
import type { NoteEvent, Score, ScoreEvent } from '../../music/types.ts';

/** divisions 4: a quarter is 4 ticks, a 4/4 measure 16. */
const note = (staff: number, voice: string, step: string, octave: number, duration = 4, type = 'quarter', extra = '', chord = false): string =>
  `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration>${extra}<voice>${voice}</voice><type>${type}</type><staff>${staff}</staff></note>`;
const rest = (staff: number, voice: string, duration = 16, type = 'whole'): string =>
  restXml(`<voice>${voice}</voice><staff>${staff}</staff>`, duration, type);
const backup = (d: number): string => `<backup><duration>${d}</duration></backup>`;
const forward = (d: number, extra = ''): string => `<forward><duration>${d}</duration>${extra}</forward>`;
const STAVES2 = '<attributes><staves>2</staves></attributes>';

function piano(bodies: string[], name = 'Piano'): string {
  const measures = bodies.map((b, i) => measureXml(String(i + 1), (i === 0 ? ATTRS + STAVES2 : '') + b)).join('');
  return scoreXml({ list: scorePartXml('P1', name), parts: partXml('P1', measures) });
}
const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const events = (s: Score, part: number): ScoreEvent[] => (s.parts[part]?.measures ?? []).flatMap((m) => m.beatCells.flatMap((c) => c.events));
const notes = (s: Score, part: number): NoteEvent[] => events(s, part).filter((e): e is NoteEvent => e.kind === 'note');
const name = (e: NoteEvent): string => `${e.pitch.step}${e.pitch.octave}`;
const shape = (s: Score, part: number): string[] => events(s, part).map((e) => `${e.kind}:${e.durationTicks}`);
const failure = (xml: string): { code: unknown; message: string } => {
  const e = caught(() => build(xml));
  return { code: (e as { code?: unknown }).code, message: e instanceof Error ? e.message : '' };
};

describe('a voice that moves between the staves', () => {
  // Right-hand melody C5 D5 on staff 1, then E3 F3 written on staff 2 (the left hand takes over), voice 1 throughout.
  const moving = note(1, '1', 'C', 5) + note(1, '1', 'D', 5) + note(2, '1', 'E', 3) + note(2, '1', 'F', 3);

  it('stays one voice in one part, in time order, with the staff of each note', () => {
    const s = build(piano([moving]));
    expect(s.parts).toHaveLength(1);
    expect(notes(s, 0).map(name)).toEqual(['C5', 'D5', 'E3', 'F3']);
    expect(shape(s, 0)).toEqual(['note:4', 'note:4', 'note:4', 'note:4']);
    expect(notes(s, 0).map((e) => e.writtenStaff)).toEqual([undefined, undefined, 2, 2]);
  });

  it('is split into the same parts when the other voices of the grand staff are present, and keeps the staves of those', () => {
    // Staff 1 voice 2 (alto) and staff 2 voice 5 (bass) sound throughout; voice 1 crosses to staff 2 for beats 3-4.
    const body = moving + backup(16) + note(1, '2', 'A', 4, 16, 'whole') + backup(16) + note(2, '5', 'C', 2, 16, 'whole');
    const s = build(piano([body]));
    expect(s.parts.map((p) => [p.split?.staff, p.split?.voice])).toEqual([[1, '1'], [1, '2'], [2, '5']]);
    expect(notes(s, 0).map(name)).toEqual(['C5', 'D5', 'E3', 'F3']);
    expect(notes(s, 0).map((e) => e.writtenStaff)).toEqual([undefined, undefined, 2, 2]);
    expect(notes(s, 1).map(name)).toEqual(['A4']);
    expect(notes(s, 2).map(name)).toEqual(['C2']);
    expect(notes(s, 1)[0]?.writtenStaff).toBeUndefined();
    expect(notes(s, 2)[0]?.writtenStaff).toBeUndefined();
    // No voice is invented or lost: every written note is somewhere, once.
    expect(s.parts.reduce((n, p) => n + notes(s, s.parts.indexOf(p)).length, 0)).toBe(6);
  });

  it('puts the voice on the staff where most of its notes are, the lower staff on a tie', () => {
    const mostlyLower = note(1, '1', 'C', 5) + note(2, '1', 'E', 3) + note(2, '1', 'F', 3) + note(2, '1', 'G', 3);
    expect(build(piano([mostlyLower, mostlyLower])).parts[0]?.measures[0]?.beatCells[0]?.events[0]).toMatchObject({ writtenStaff: 1 });
    const tie = build(piano([moving]));
    expect(notes(tie, 0).filter((e) => e.writtenStaff === undefined)).toHaveLength(2);
  });

  it('keeps ties across the change of staff, and playback holds them as one note', () => {
    const body =
      note(1, '1', 'C', 4, 8, 'half', '<tie type="start"/>') + note(2, '1', 'C', 4, 8, 'half', '<tie type="stop"/>');
    const s = build(piano([body]));
    expect(notes(s, 0).map((e) => [e.tieStart, e.tieStop, e.writtenStaff])).toEqual([[true, false, undefined], [false, true, 2]]);
    const tl = buildTimeline(s);
    expect(tl.parts[0]?.notes).toHaveLength(1);
    expect(tl.parts[0]?.notes[0]?.lengthBeats).toBe(4);
  });

  it('keeps lyrics and rests, with the staff of a rest on the other staff', () => {
    const lyric = '<lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>';
    const body = note(1, '1', 'C', 5, 4, 'quarter', lyric) + note(2, '1', 'E', 3, 4, 'quarter', lyric) + rest(2, '1', 8, 'half');
    const s = build(piano([body]));
    expect(notes(s, 0).map((e) => e.lyrics.map((l) => l.text))).toEqual([['la'], ['la']]);
    const evs = events(s, 0);
    expect(evs.map((e) => e.kind)).toEqual(['note', 'note', 'rest']);
    expect((evs[2] as { writtenStaff?: number }).writtenStaff).toBe(2);
  });

  it('a <forward> that names the staff leaves the gap unresolved, never a rest', () => {
    const body =
      note(1, '1', 'C', 5, 8, 'half') + forward(4, '<voice>1</voice><staff>2</staff>') + note(2, '1', 'E', 3, 4, 'quarter') +
      backup(16) + note(2, '5', 'C', 2, 16, 'whole');
    const s = build(piano([body]));
    expect(shape(s, 0)).toEqual(['note:8', 'unresolved:4', 'note:4']);
    expect(notes(s, 0).map((e) => e.writtenStaff)).toEqual([undefined, 2]);
  });

  it('a <forward> in a part whose only voice crosses the staves is rejected with part and measure (one voice needs no cursor move)', () => {
    const body = note(1, '1', 'C', 5, 8, 'half') + forward(4, '<voice>1</voice><staff>2</staff>') + note(2, '1', 'E', 3, 4, 'quarter');
    const f = failure(piano([body]));
    expect(f.code).toBe('UNSUPPORTED_VOICE_STRUCTURE');
    expect(f.message).toContain('part P1 (Piano), measure 1');
    expect(f.message).toContain('only one voice');
  });

  it('a <backup> across the staves is followed: staff 2 starts again from the start of the bar', () => {
    const body = note(1, '1', 'C', 5, 8, 'half') + note(1, '1', 'D', 5, 8, 'half') + backup(16) + note(2, '5', 'C', 3, 16, 'whole');
    const s = build(piano([body]));
    expect(s.parts.map((p) => p.split?.voice)).toEqual(['1', '5']);
    expect(shape(s, 1)).toEqual(['note:16']);
  });

  it('moves in some measures only, and a whole measure on the other staff is still the same voice', () => {
    const m1 = note(1, '1', 'C', 5, 16, 'whole');
    const m2 = note(2, '1', 'C', 3, 16, 'whole');
    const m3 = note(1, '1', 'D', 5, 16, 'whole');
    const s = build(piano([m1, m2, m3]));
    expect(s.parts).toHaveLength(1);
    expect(s.parts[0]?.measures.map((m) => m.beatCells.flatMap((c) => c.events).length)).toEqual([1, 1, 1]);
    expect(notes(s, 0).map((e) => e.writtenStaff)).toEqual([undefined, 2, undefined]);
  });

  it('two voices that share an id and sound together are still two voices (unchanged, D-049)', () => {
    const s = build(piano([note(1, '1', 'C', 5, 16, 'whole') + backup(16) + note(2, '1', 'C', 3, 16, 'whole')]));
    expect(s.parts.map((p) => [p.split?.staff, p.split?.voice])).toEqual([[1, '1'], [2, '1']]);
    expect(notes(s, 1)[0]?.writtenStaff).toBeUndefined();
  });

  it('a voice that overlaps itself on one staff is still rejected, naming voice, staff and measure', () => {
    const m1 = note(1, '1', 'C', 5, 8, 'half') + backup(4) + note(1, '1', 'D', 5, 8, 'half') + backup(12) + note(2, '5', 'C', 2, 16, 'whole');
    const m2 = note(2, '1', 'E', 3, 16, 'whole');
    const f = failure(piano([m1, m2]));
    expect(f.code).toBe('UNSUPPORTED_VOICE_STRUCTURE');
    expect(f.message).toContain('Voice 1 (staff 1) in part P1 (Piano), measure 1');
    expect(f.message).toContain('overlap');
  });
});

describe('a chord written across the staves', () => {
  const tone = (staff: number, step: string, octave: number, extra = ''): string => note(staff, '1', step, octave, 16, 'whole', extra, true);

  it('is one chord of one voice; the tone on the other staff keeps its staff', () => {
    const s = build(piano([note(1, '1', 'C', 5, 16, 'whole') + tone(2, 'E', 3) + tone(1, 'G', 5)]));
    expect(s.parts).toHaveLength(1);
    const chord = notes(s, 0)[0] as NoteEvent;
    expect(notes(s, 0)).toHaveLength(1);
    expect(name(chord)).toBe('C5');
    expect(chord.chordTones?.map((t) => [`${t.pitch.step}${t.pitch.octave}`, t.writtenStaff])).toEqual([['E3', 2], ['G5', undefined]]);
    expect(chord.durationTicks).toBe(16);
  });

  it('written low-note-first (staff 2 first) and the voice also on staff 1 elsewhere: one voice, chord intact', () => {
    const m1 = note(2, '1', 'C', 3, 8, 'half') + tone(1, 'E', 4).replace('<duration>16', '<duration>8').replace('whole', 'half') + note(1, '1', 'G', 4, 8, 'half');
    const s = build(piano([m1]));
    expect(s.parts).toHaveLength(1);
    expect(notes(s, 0).map(name)).toEqual(['C3', 'G4']);
    const first = notes(s, 0)[0] as NoteEvent;
    expect(first.chordTones?.map((t) => t.pitch.step + String(t.pitch.octave))).toEqual(['E4']);
    // The first tone is on staff 2 and the voice's other note on staff 1: the voice has one note on each staff, so its home is staff 1 (tie, lower staff wins).
    expect([first.writtenStaff, first.chordTones?.[0]?.writtenStaff, notes(s, 0)[1]?.writtenStaff]).toEqual([2, undefined, undefined]);
  });

  it('keeps the tie flags of a tone on the other staff', () => {
    const m1 = note(1, '1', 'C', 5, 16, 'whole') + tone(2, 'E', 3, '<tie type="start"/>');
    const m2 = note(1, '1', 'C', 5, 16, 'whole') + tone(2, 'E', 3, '<tie type="stop"/>');
    const s = build(piano([m1, m2]));
    expect(notes(s, 0).map((e) => e.chordTones?.map((t) => [t.tieStart, t.tieStop]))).toEqual([[[true, false]], [[false, true]]]);
  });

  it('plays every tone of the chord', () => {
    const s = build(piano([note(1, '1', 'C', 5, 16, 'whole') + tone(2, 'E', 3)]));
    const tl = buildTimeline(s);
    expect(tl.parts[0]?.notes).toHaveLength(2);
    expect(tl.parts[0]?.notes.map((n) => n.lengthBeats)).toEqual([4, 4]);
  });

  it('is still rejected when the tone has another voice, another length, a lyric, or no note before it', () => {
    const other = note(2, '2', 'E', 3, 16, 'whole', '', true);
    expect(failure(piano([note(1, '1', 'C', 5, 16, 'whole') + other])).code).toBe('UNSUPPORTED_CHORD');
    const shorter = note(2, '1', 'E', 3, 8, 'half', '', true);
    expect(failure(piano([note(1, '1', 'C', 5, 16, 'whole') + shorter])).message).toContain('lasts 8 ticks but the note before it lasts 16');
    const lyric = '<lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>';
    expect(failure(piano([note(1, '1', 'C', 5, 16, 'whole') + tone(2, 'E', 3, lyric)])).message).toContain('carries a lyric');
    expect(failure(piano([tone(2, 'E', 3)])).message).toContain('does not follow a pitched note');
  });

  it('a staff outside the part is still rejected with part, measure and the staff', () => {
    const f = failure(piano([note(1, '1', 'C', 5, 16, 'whole') + tone(3, 'E', 3)]));
    expect(f.code).toBe('UNSUPPORTED_NOTATION');
    expect(f.message).toContain('part P1 (Piano), measure 1');
    expect(f.message).toContain('staff "3"');
  });
});

describe('what the rest of the app does with a cross-staff score', () => {
  const body =
    note(1, '1', 'C', 5) + note(1, '1', 'D', 5) + note(2, '1', 'E', 3) + note(2, '1', 'F', 3) + backup(16) +
    note(2, '5', 'C', 2, 16, 'whole', '', false);
  const chorded = note(1, '1', 'C', 5, 16, 'whole') + note(2, '1', 'E', 3, 16, 'whole', '', true);
  const score = build(piano([body, chorded]));

  it('shows every note in sol-fa, in order, with the chord joined by a slash', () => {
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    expect(view.measures).toHaveLength(2);
    const row = view.measures[0]?.rows[0];
    expect(row?.cells.flatMap((c) => c.items).filter((i) => i.kind === 'note')).toHaveLength(4);
    const chord = view.measures[1]?.rows[0]?.cells.flatMap((c) => c.items).find((i) => i.kind === 'note');
    expect(chord?.text).toContain('/');
  });

  it('lays out the staff view with the keyboard brace and every head', () => {
    const layout = layoutScore(score, { width: 100 });
    expect(layout.staves.length).toBe(2);
    expect(layout.group).toBe('brace');
    expect(layout.systems.length).toBeGreaterThan(0);
  });

  it('plays the voice in order across the change of staff, at the right pitch', () => {
    const tl = buildTimeline(score);
    const first = tl.parts[0]?.notes.slice(0, 4) ?? [];
    expect(first.map((n) => n.startBeat)).toEqual([0, 1, 2, 3]);
    expect(first.map((n) => Math.round(n.frequency))).toEqual([523, 587, 165, 175]);
  });

  it('identifies no choir role for a keyboard part, so SATB mapping is unchanged', () => {
    expect(score.parts.map((p) => p.voice)).toEqual([null, null]);
  });

  it('a one-voice part that only crosses staves is an ordinary part with the staff of each note kept', () => {
    const s = build(piano([note(1, '1', 'C', 5, 8, 'half') + note(2, '1', 'E', 3, 8, 'half')], 'Soprano'));
    expect(s.parts).toHaveLength(1);
    expect(s.parts[0]?.split).toBeNull();
    expect(s.parts[0]?.voice).toBe('Soprano');
    expect(notes(s, 0).map((e) => e.writtenStaff)).toEqual([undefined, 2]);
  });
});

describe('hand-written fixture files', () => {
  const dir = (import.meta as ImportMeta & { dirname: string }).dirname;
  const read = (name: string): string => readFileSync(`${dir}/fixtures/${name}`, 'utf8');

  it('cross-staff-melody.musicxml: one voice crossing, a tie across the staves, and a left-hand voice', () => {
    const s = build(read('cross-staff-melody.musicxml'));
    expect(s.parts.map((p) => [p.split?.staff, p.split?.voice])).toEqual([[1, '1'], [2, '5']]);
    expect(notes(s, 0).map((e) => `${name(e)}${e.writtenStaff === undefined ? '' : `@${e.writtenStaff}`}`)).toEqual(['E5', 'D5', 'G3@2', 'G3@2']);
    // <tied> and <tie> on the same note are one tie, and the playback merges it into one 2-beat note.
    expect(notes(s, 0).map((e) => [e.tieStart, e.tieStop])).toEqual([[false, false], [false, false], [true, false], [false, true]]);
    expect(buildTimeline(s).parts[0]?.notes.map((n) => n.lengthBeats)).toEqual([1, 1, 2]);
    expect(s.parts[0]?.measures[0]?.clef).toMatchObject({ sign: 'G' });
    expect(s.parts[1]?.measures[0]?.clef).toMatchObject({ sign: 'F' });
  });

  it('cross-staff-chord.musicxml: one chord in one voice, tones on both staves, with its lyric', () => {
    const s = build(read('cross-staff-chord.musicxml'));
    expect(s.parts).toHaveLength(1);
    const chord = notes(s, 0)[0] as NoteEvent;
    expect(name(chord)).toBe('G2');
    expect(chord.chordTones?.map((t) => [`${t.pitch.step}${t.pitch.octave}`, t.writtenStaff])).toEqual([['D3', undefined], ['B4', 1], ['G5', 1]]);
    expect(chord.lyrics.map((l) => l.text)).toEqual(['Gloria']);
    expect(chord.durationTicks).toBe(8);
    expect(s.parts[0]?.measures[0]?.irregular).toBeUndefined();
    expect(buildTimeline(s).parts[0]?.notes).toHaveLength(4);
  });
});
