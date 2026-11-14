import { describe, it, expect } from 'vitest';
import type { BeatCell, KeySignature, Measure, NoteEvent, Part, Pitch, RestEvent, Score } from '../../music/types.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { buildScoreView, keySummaryText } from '../scoreViewModel.ts';
import type { ScoreView } from '../scoreViewModel.ts';
import { majorTonic } from '../../music/solfa/majorKey.ts';

const p = (step: Pitch['step'], alter = 0): Pitch => ({ step, alter, octave: 4 });
const note = (pitch: Pitch, extra: Partial<NoteEvent> = {}): NoteEvent => ({
  kind: 'note',
  pitch,
  durationTicks: 1,
  durationType: 'quarter',
  dotCount: 0,
  tieStart: false,
  tieStop: false,
  lyrics: [],
  ...extra,
});
const rest: RestEvent = { kind: 'rest', durationTicks: 1, durationType: 'quarter', dotCount: 0 };
const cell = (beatIndex: number, events: (NoteEvent | RestEvent)[], extra: Partial<BeatCell> = {}): BeatCell => ({
  beatIndex,
  events,
  isContinuation: false,
  originBeatIndex: null,
  isTieContinuation: false,
  isRest: events.length > 0 && events.every((e) => e.kind === 'rest'),
  ...extra,
});
const held = (beatIndex: number, origin: number): BeatCell =>
  cell(beatIndex, [], { isContinuation: true, originBeatIndex: origin });
const measure = (number: string, cells: BeatCell[], key: KeySignature, beats = 4): Measure => ({
  number,
  isImplicit: false,
  divisionsPerQuarter: 1,
  activeKey: key,
  timeSignature: { beats, beatType: 4 },
  beatCells: cells,
});
const major = (fifths: number): KeySignature => ({ fifths, mode: 'major' });
const part = (id: string, voice: Part['voice'], measures: Measure[], name = id): Part => ({ id, name, voice, measures });
const view = (score: Score): ScoreView => buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);

describe('summary', () => {
  const m = measure('1', [cell(0, [note(p('G'))])], major(1));
  const v = view({ title: 'Hymn', parts: [part('P1', 'Soprano', [m]), part('P2', null, [m], 'Descant')] });

  it('reports title, counts, time, key and parts', () => {
    expect(v.summary.title).toBe('Hymn');
    expect(v.summary.measureCount).toBe(1);
    expect(v.summary.timeSignature).toBe('4/4');
    expect(v.summary.key).toBe('G major · Do = G');
    expect(v.summary.parts).toEqual([
      { id: 'P1', name: 'Soprano', abbreviation: 'S' },
      { id: 'P2', name: 'Descant', abbreviation: 'Descant' },
    ]);
  });

  it('falls back to "Untitled score"', () => {
    expect(view({ title: null, parts: [part('P1', 'Bass', [m])] }).summary.title).toBe('Untitled score');
  });

  it('has a tonic text for every key that agrees with the engine', () => {
    for (let f = -7; f <= 7; f++) {
      const t = majorTonic(f);
      const expected = `${t.letter}${t.alter === 1 ? '♯' : t.alter === -1 ? '♭' : ''}`;
      expect(keySummaryText(major(f))).toBe(`${expected} major · Do = ${expected}`);
    }
  });

  it('shows a minor key without Do =', () => {
    expect(keySummaryText({ fifths: 1, mode: 'minor' })).toBe('E minor');
    expect(keySummaryText({ fifths: -3, mode: 'minor' })).toBe('C minor');
  });
});

describe('notices', () => {
  it('adds a modeAssumed notice for unknown mode', () => {
    const m = measure('1', [cell(0, [note(p('C'))])], { fifths: 0, mode: 'unknown' });
    const v = view({ title: null, parts: [part('P1', 'Soprano', [m])] });
    expect(v.notices.map((n) => n.kind)).toEqual(['modeAssumed']);
    expect(v.notices[0]?.text).toContain('major has been assumed');
    expect(v.summary.key).toBe('C major · Do = C');
  });

  it('adds a minor notice and shows letter names in minor measures', () => {
    const m = measure('1', [cell(0, [note(p('E'))])], { fifths: 1, mode: 'minor' });
    const v = view({ title: null, parts: [part('P1', 'Soprano', [m])] });
    expect(v.notices.map((n) => n.kind)).toEqual(['minor']);
    expect(v.notices[0]?.text).toContain('measures 1');
    expect(v.measures[0]?.rows[0]?.cells[0]?.items[0]).toMatchObject({ text: 'E', letter: true });
  });

  it('lists key changes in plain language', () => {
    const ms = [
      measure('1', [cell(0, [note(p('G'))])], major(1)),
      measure('2', [cell(0, [note(p('G'))])], major(1)),
      measure('5', [cell(0, [note(p('D'))])], major(2)),
    ];
    const v = view({ title: null, parts: [part('P1', 'Soprano', ms)] });
    const changes = v.notices.filter((n) => n.kind === 'keyChange');
    expect(changes).toHaveLength(1);
    expect(changes[0]?.text).toBe('Key changes to D major at measure 5.');
  });

  it('notices chromatic letter names and extra verses', () => {
    const lyrics = [
      { text: 'Al', syllabic: 'begin' as const, verse: 1 },
      { text: 'Two', syllabic: 'single' as const, verse: 2 },
    ];
    const m = measure('1', [cell(0, [note(p('F', 1), { lyrics })])], major(0));
    const v = view({ title: null, parts: [part('P1', 'Soprano', [m])] });
    expect(v.notices.map((n) => n.kind)).toEqual(['chromatic', 'verses']);
    expect(v.measures[0]?.rows[0]?.cells[0]?.items[0]?.lyric).toBe('Al-');
  });

  it('has no notices for a plain major score', () => {
    const m = measure('1', [cell(0, [note(p('C'))])], major(0));
    expect(view({ title: null, parts: [part('P1', 'Soprano', [m])] }).notices).toEqual([]);
  });
});

describe('grid', () => {
  const cells = [
    cell(0, [note(p('D'), { lyrics: [{ text: 'a', syllabic: 'single', verse: 1 }] })]),
    held(1, 0),
    cell(2, [note(p('G'), { tieStop: true }), note(p('A'))], { isTieContinuation: true }),
    cell(3, [rest]),
  ];
  const v = view({
    title: null,
    parts: [
      part('P1', 'Soprano', [measure('7', cells, major(1))]),
      part('P2', 'Alto', [measure('7', cells, major(1))]),
    ],
  });
  const row = v.measures[0]?.rows[0];

  it('numbers the measure verbatim and gives an accessible name', () => {
    expect(v.measures[0]?.number).toBe('7');
    expect(v.measures[0]?.ariaLabel).toBe('Measure 7');
    expect(v.measures[0]?.rows.map((r) => r.label)).toEqual(['S', 'A']);
  });

  it('shows syllables with Sol for degree 5 and the lyric under it', () => {
    expect(row?.cells[0]?.kind).toBe('notes');
    expect(row?.cells[0]?.items[0]).toMatchObject({ text: 'Sol', lyric: 'a', tied: false, letter: false });
  });

  it('shows continuation as held with no text', () => {
    expect(row?.cells[1]).toMatchObject({ kind: 'held', items: [], ariaLabel: 'Beat 2: held' });
  });

  it('keeps several events in order and marks a tie', () => {
    const items = row?.cells[2]?.items;
    expect(items?.map((i) => i.text)).toEqual(['Do', 'Re']);
    expect(items?.[0]?.tied).toBe(true);
    expect(items?.[0]?.ariaLabel).toContain('tied');
  });

  it('shows a rest as a rest cell without text', () => {
    expect(row?.cells[3]).toMatchObject({ kind: 'rest', ariaLabel: 'Beat 4: rest' });
    expect(row?.cells[3]?.items[0]?.text).toBe('');
  });

  it('treats the continuation of a rest as a rest, not a held note', () => {
    const m = measure('1', [cell(0, [rest]), held(1, 0), cell(2, [note(p('C'))]), cell(3, [])], major(0));
    const c = view({ title: null, parts: [part('P1', 'Soprano', [m])] }).measures[0]?.rows[0]?.cells;
    expect(c?.map((x) => x.kind)).toEqual(['rest', 'rest', 'notes', 'empty']);
  });

  it('is serialisable', () => {
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });

  it('never outputs "So" as a syllable', () => {
    expect(JSON.stringify(v)).not.toMatch(/"So"/);
  });
});
