// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import type { Score } from '../../music/types.ts';
import { boundaryKind, lineEndKind, lineStartKind } from '../barlines.ts';
import { eventsAtBeat, groupStaves, layoutForPixels, layoutScore, spacePixels } from '../layoutScore.ts';
import type { PlacedNote } from '../layoutPart.ts';

const ATTRS = '<attributes><divisions>2</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
const note = (step: string, ticks: number, type: string, extra = '', octave = 4): string =>
  `<note><pitch><step>${step}</step>${extra.includes('alter') ? '<alter>1</alter>' : ''}<octave>${octave}</octave></pitch><duration>${ticks}</duration><type>${type}</type>${extra.replace('alter', '')}</note>`;

function score(measures: string[], attrs = ATTRS): Score {
  const body = measures.map((m, i) => measureXml(String(i + 1), (i === 0 ? attrs : '') + m)).join('');
  return buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', body) })));
}

const bar4 = note('C', 2, 'quarter') + note('D', 2, 'quarter') + note('E', 2, 'quarter') + note('F', 2, 'quarter');

describe('layoutScore', () => {
  it('beams eighths inside a beat and not across beats or rests', () => {
    const s = score([note('C', 1, 'eighth') + note('D', 1, 'eighth') + note('E', 1, 'eighth') + `<note><rest/><duration>1</duration><type>eighth</type></note>` + note('G', 4, 'half')]);
    const l = layoutScore(s, { width: 100 });
    const stave = l.systems[0]!.measures[0]!.staves[0]!;
    expect(stave.beams).toHaveLength(1);
    expect(stave.beams[0]!.segments).toHaveLength(1);
    const notes = stave.events.filter((e): e is PlacedNote => e.kind === 'note');
    expect(notes.filter((n) => n.beamed)).toHaveLength(2);
    expect(notes[2]!.flags).toBe(1);
    expect(stave.events.map((e) => e.kind)).toEqual(['note', 'note', 'note', 'rest', 'note']);
  });
  it('prints accidentals against the key and earlier notes in the bar', () => {
    const s = score([note('F', 2, 'quarter', 'alter') + note('F', 2, 'quarter', 'alter') + note('F', 2, 'quarter') + note('F', 2, 'quarter')]);
    const l = layoutScore(s, { width: 100 });
    const heads = l.systems[0]!.measures[0]!.staves[0]!.events.map((e) => (e as PlacedNote).heads[0]!.accidental?.kind ?? null);
    expect(heads).toEqual(['sharp', null, 'natural', null]);
  });
  it('draws ledger lines for middle C and a clef, key and time at the system start', () => {
    const s = score([bar4]);
    const l = layoutScore(s, { width: 100 });
    const m = l.systems[0]!.measures[0]!;
    const first = m.staves[0]!.events[0] as PlacedNote;
    expect(first.heads[0]!.position).toBe(-2);
    expect(first.heads[0]!.ledgers).toHaveLength(1);
    expect(m.staves[0]!.prefix.clef?.clef.glyph).toBe('G');
    expect(m.staves[0]!.prefix.time).toMatchObject({ beats: 4, beatType: 4 });
  });
  it('wraps measures into systems by width and keeps measure indices', () => {
    const s = score(Array.from({ length: 8 }, () => bar4));
    const wide = layoutScore(s, { width: 400 });
    const narrow = layoutScore(s, { width: 45 });
    expect(wide.systems.length).toBeLessThan(narrow.systems.length);
    expect(narrow.systems.flatMap((x) => x.measures.map((m) => m.index))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const sys of narrow.systems) expect(sys.measures[0]!.staves[0]!.prefix.clef).not.toBeNull();
    expect(narrow.systems.every((x, i) => i === 0 || x.y > narrow.systems[i - 1]!.y)).toBe(true);
  });
  it('shows a whole-measure rest centred and the final barline', () => {
    const s = score([`<note><rest measure="yes"/><duration>8</duration></note>`]);
    const l = layoutScore(s, { width: 100 });
    const m = l.systems[0]!.measures[0]!;
    const rest = m.staves[0]!.events[0]!;
    expect(rest.kind === 'rest' && rest.measureRest).toBe(true);
    expect(m.endBar).toBe('final');
    expect(Math.abs(rest.x - (m.contentX + m.right) / 2)).toBeLessThan(2);
  });
  it('ties a note to the next note of the same pitch', () => {
    const s = score([note('C', 8, 'whole', '<tie type="start"/>'), note('C', 8, 'whole', '<tie type="stop"/>')]);
    const l = layoutScore(s, { width: 100 });
    expect(l.systems.flatMap((x) => x.staves.flatMap((st) => st.ties)).length).toBe(1);
    const narrow = layoutScore(s, { width: 25 });
    expect(narrow.systems.flatMap((x) => x.staves.flatMap((st) => st.ties.map((t) => t.open))).sort()).toEqual(['end', 'start']);
  });
  it('finds the notes for a playback position', () => {
    const l = layoutScore(score([bar4]), { width: 100 });
    expect(eventsAtBeat(l, 0, 2)).toHaveLength(1);
    expect(eventsAtBeat(l, 1, 0)).toHaveLength(0);
  });
  it('lays out Alleluia as four staves with a bracket, one per SATB part', async () => {
    const r = await loadSampleScore('alleluia');
    if (!r.ok) throw new Error(r.error.message);
    const l = layoutScore(r.value, { width: 100 });
    expect(l.staves).toHaveLength(4);
    expect(l.group).toBe('bracket');
    expect(l.staves.map((s) => s.label)).toEqual(['S', 'A', 'T', 'B']);
    expect(layoutScore(r.value, { width: 100, partIndices: [0] }).group).toBe('none');
  });
  it('groups voices of a shared staff into one staff', async () => {
    const r = await loadSampleScore('alleluia');
    if (!r.ok) throw new Error(r.error.message);
    expect(groupStaves(r.value, [1, 2])).toHaveLength(2);
  });
});

describe('barline joining', () => {
  it('merges a closing repeat and an opening repeat, and splits them at a line break', () => {
    expect(boundaryKind('repeat-end', 'repeat-start')).toBe('repeat-both');
    expect(boundaryKind(undefined, 'repeat-start')).toBe('repeat-start');
    expect(boundaryKind('double', undefined)).toBe('double');
    expect(boundaryKind(undefined, undefined)).toBe('single');
    expect(lineEndKind('repeat-both')).toBe('repeat-end');
    expect(lineStartKind('repeat-both')).toBe('repeat-start');
    expect(lineStartKind('single')).toBeNull();
  });
  it('reads repeats and endings from the score', () => {
    const s = score([
      bar4,
      bar4,
    ].map((m, i) => (i === 0 ? '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>' + m : m + '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>')));
    const l = layoutScore(s, { width: 200 });
    const ms = l.systems.flatMap((x) => x.measures);
    expect(l.systems[0]!.startBar).toBe('repeat-start');
    expect(ms[1]!.endBar).toBe('repeat-end');
  });
  it('draws the staff smaller when one dense bar is wider than a phone line (FEAT-005)', () => {
    const run = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C'].map((step, k) => note(step, 1, '16th', k % 2 === 0 ? 'alter' : '', 4)).join('');
    const s = score([run + note('G', 8, 'half')], ATTRS.replace('<divisions>2</divisions>', '<divisions>4</divisions>'));
    const pixels = 340;
    const plain = layoutScore(s, { width: pixels / spacePixels(pixels) });
    expect(plain.width).toBeGreaterThan(pixels / spacePixels(pixels));
    const fitted = layoutForPixels(s, pixels);
    expect(fitted.sp).toBeLessThan(spacePixels(pixels));
    expect(fitted.sp).toBeGreaterThanOrEqual(5.5);
    expect(fitted.layout.width).toBeLessThanOrEqual(pixels / fitted.sp + 1e-6);
  });
  it('keeps the usual staff size when every bar fits', () => {
    const s = score([bar4]);
    expect(layoutForPixels(s, 600).sp).toBe(spacePixels(600));
  });
});
