import { describe, it, expect } from 'vitest';
import type { BeatCell, KeySignature, Measure, NoteEvent, Part, Pitch, RestEvent, Score } from '../../music/types.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { buildScoreView, keyName, keySummaryText, listMeasures, shiftLabel } from '../scoreViewModel.ts';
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
const part = (id: string, voice: Part['voice'], measures: Measure[], name = id): Part => ({ id, name, voice, split: null, measures });
const view = (score: Score): ScoreView => buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);

describe('summary', () => {
  const m = measure('1', [cell(0, [note(p('G'))])], major(1));
  const v = view({ title: 'Hymn', repeatMeasures: [], parts: [part('P1', 'Soprano', [m]), part('P2', null, [m], 'Descant')] });

  it('reports title, counts, time, key and parts', () => {
    expect(v.summary.title).toBe('Hymn');
    expect(v.summary.measureCount).toBe(1);
    expect(v.summary.timeSignature).toBe('4/4');
    expect(v.summary.key).toBe('G major · Do = G');
    expect(v.summary.parts).toEqual([
      { id: 'P1', name: 'Soprano', abbreviation: 'S', controlName: 'Soprano', playbackIncomplete: false },
      { id: 'P2', name: 'Descant', abbreviation: 'Descant', controlName: 'Descant', playbackIncomplete: false },
    ]);
  });

  it('falls back to "Untitled score"', () => {
    expect(view({ title: null, repeatMeasures: [], parts: [part('P1', 'Bass', [m])] }).summary.title).toBe('Untitled score');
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
    const v = view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [m])] });
    expect(v.notices.map((n) => n.kind)).toEqual(['modeAssumed']);
    expect(v.notices[0]?.text).toContain('does not state a mode');
    expect(v.notices[0]?.level).toBe('info');
    // Requirement change (D-060): a missing mode is not shown as major.
    expect(v.summary.key).toBe('No sharps or flats · mode not specified · Do = C');
  });

  it('adds a minor notice and shows letter names in minor measures', () => {
    const m = measure('1', [cell(0, [note(p('E'))])], { fifths: 1, mode: 'minor' });
    const v = view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [m])] });
    expect(v.notices.map((n) => n.kind)).toEqual(['minor']);
    expect(v.notices[0]?.text).toContain('measure 1.');
    expect(v.measures[0]?.rows[0]?.cells[0]?.items[0]).toMatchObject({ text: 'E', letter: true });
  });

  it('lists key changes in plain language', () => {
    const ms = [
      measure('1', [cell(0, [note(p('G'))])], major(1)),
      measure('2', [cell(0, [note(p('G'))])], major(1)),
      measure('5', [cell(0, [note(p('D'))])], major(2)),
    ];
    const v = view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', ms)] });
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
    const v = view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [m])] });
    expect(v.notices.map((n) => n.kind)).toEqual(['chromatic', 'verses']);
    expect(v.measures[0]?.rows[0]?.cells[0]?.items[0]?.lyric).toBe('Al-');
  });

  it('separates microtonal notes from chromatic ones', () => {
    const m = measure('1', [cell(0, [note(p('C', 0.5))])], major(0));
    const v = view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [m])] });
    expect(v.notices.map((n) => n.kind)).toEqual(['microtonal']);
    expect(v.notices[0]?.text).toBe('Notes with microtones are shown as letter names.');
    expect(v.measures[0]?.rows[0]?.cells[0]?.items[0]?.letterReason).toBe('microtonal');
  });

  it('has no notices for a plain major score', () => {
    const m = measure('1', [cell(0, [note(p('C'))])], major(0));
    expect(view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [m])] }).notices).toEqual([]);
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
    repeatMeasures: [],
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
    expect(row?.cells[0]?.items[0]).toMatchObject({ text: 'Sol,', lyric: 'a', tied: false, letter: false, registers: [-1] }); // D4 in G major is below the tonic G4 (D-058)
  });

  it('shows continuation as held with no text', () => {
    expect(row?.cells[1]).toMatchObject({ kind: 'held', items: [], separator: '' });
  });

  it('keeps several events in order and marks a tie only where playback holds the note on', () => {
    const items = row?.cells[2]?.items;
    expect(items?.map((i) => i.text)).toEqual(['Do', 'Re']);
    // This G ends a tie, but the note before it is a D without a tie start: playback sounds the G
    // again (music/ties.ts), so it is not shown as tied.
    expect(items?.[0]?.tied).toBe(false);
    expect(items?.[0]?.ariaLabel).not.toContain('tied');
    const joined = measure('1', [cell(0, [note(p('G'), { tieStart: true })]), cell(1, [note(p('G'), { tieStop: true })])], major(1));
    const tiedItem = view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [joined])] }).measures[0]?.rows[0]?.cells[1]?.items[0];
    expect(tiedItem?.tied).toBe(true);
    expect(tiedItem?.ariaLabel).toContain('tied from the previous note');
  });

  it('shows a rest as a rest cell without text', () => {
    expect(row?.cells[3]).toMatchObject({ kind: 'rest' });
    expect(row?.cells[3]?.items[0]?.text).toBe('');
  });

  it('treats the continuation of a rest as a rest, not a held note', () => {
    const m = measure('1', [cell(0, [rest]), held(1, 0), cell(2, [note(p('C'))]), cell(3, [])], major(0));
    const c = view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [m])] }).measures[0]?.rows[0]?.cells;
    expect(c?.map((x) => x.kind)).toEqual(['rest', 'rest', 'notes', 'empty']);
  });

  it('is serialisable', () => {
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });

  it('never outputs "So" as a syllable', () => {
    expect(JSON.stringify(v)).not.toMatch(/"So"/);
  });
});

describe('wording', () => {
  it('uses singular and plural for measure lists', () => {
    expect(listMeasures(['1'])).toBe('measure 1');
    expect(listMeasures(['1', '2'])).toBe('measures 1, 2');
    expect(listMeasures(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])).toBe(
      'measures 1, 2, 3, 4, 5, 6, 7, 8 and 2 more',
    );
  });

  it('names an unusual key grammatically', () => {
    expect(keyName({ fifths: 8, mode: 'major' })).toBe('8 sharps (unusual key)');
    expect(keyName({ fifths: -9, mode: 'major' })).toBe('9 flats (unusual key)');
  });

  it('says the written pitch of an enharmonic note and speaks chromatic notes in words', () => {
    const m = measure('1', [cell(0, [note(p('E', 1))]), cell(1, [note(p('F', 1))])], major(0));
    const items = view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [m])] }).measures[0]?.rows[0]?.cells;
    expect(items?.[0]?.items[0]?.ariaLabel).toBe('Fa, written as E sharp');
    expect(items?.[1]?.items[0]?.ariaLabel).toBe('F sharp, chromatic note: sol-fa not decided');
    expect(items?.[1]?.items[0]?.text).toBe('F♯');
  });
});

describe('conventions drive the view (Req 5.7)', () => {
  // Every convention currently has exactly one value, so a behaviour test with a second value
  // is impossible. The readers in scoreViewModel.ts and formatNote.ts are exhaustive switches
  // with declared return types: a new value is a compile error until handled. These tests pin
  // what the current values produce.
  const longNote = [
    cell(0, [note(p('D'), { tieStart: true, lyrics: [{ text: 'a', syllabic: 'single', verse: 1 }] })]),
    held(1, 0),
    cell(2, [note(p('D'), { tieStop: true }), note(p('E'))]),
    cell(3, [rest]),
  ];
  const m = measure('1', longNote, major(0));
  const cells = view({ title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [m])] }).measures[0]?.rows[0]?.cells;

  it('shows the held cell, rest cell, tie label, separator and register marks the conventions name', () => {
    expect(DEFAULT_CONVENTIONS.melisma.value).toBe('held-cell');
    expect(cells?.[1]?.kind).toBe('held');
    expect(DEFAULT_CONVENTIONS.restDisplay.value).toBe('empty-cell');
    expect(cells?.[3]?.kind).toBe('rest');
    expect(DEFAULT_CONVENTIONS.tieDisplay.value).toBe('syllable-with-tied-label');
    expect(cells?.[2]?.items[0]?.tied).toBe(true);
    expect(DEFAULT_CONVENTIONS.subBeatSeparator.value).toBe('none');
    expect(cells?.[2]?.separator).toBe('');
    expect(DEFAULT_CONVENTIONS.octave.value).toBe('curwen-marks');
    expect(cells?.[0]?.items[0]?.registers).toEqual([0]); // D4 in C major: the tonic octave, so unmarked
  });

  it('shows verse 1 only and says so when other verses exist', () => {
    expect(DEFAULT_CONVENTIONS.verses.value).toBe('verse-1-only');
    const lyrics = [
      { text: 'One', syllabic: 'single' as const, verse: 1 },
      { text: 'Two', syllabic: 'single' as const, verse: 2 },
    ];
    const v = view({
      title: null,
      repeatMeasures: [],
      parts: [part('P1', 'Soprano', [measure('1', [cell(0, [note(p('C'), { lyrics })])], major(0))])],
    });
    expect(v.measures[0]?.rows[0]?.cells[0]?.items[0]?.lyric).toBe('One');
    expect(v.notices.map((n) => n.kind)).toEqual(['verses']);
  });

  it('writes key changes as a plain-language notice', () => {
    expect(DEFAULT_CONVENTIONS.keyChange.value).toBe('plain-language-notice');
  });

  it('has no ariaLabel on cells, only on the items that BeatCell renders', () => {
    expect(JSON.stringify(cells)).not.toContain('Beat 1');
    expect(cells?.[0]?.items[0]?.ariaLabel).toBe('Re, lyric a');
  });
});

describe('transposed summary', () => {
  const aMajor = measure('1', [cell(0, [note(p('A'))])], major(3));
  const score: Score = { title: 'Hymn', repeatMeasures: [], parts: [part('P1', 'Soprano', [aMajor])] };
  const build = (from?: { semitones: number; original: KeySignature }): ScoreView =>
    buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS, from);

  it('names the original key when transposed', () => {
    expect(build({ semitones: 2, original: major(1) }).summary.key).toBe('A major · Do = A (from G major)');
  });

  it('shows the plain key for shift 0 or no transposition', () => {
    expect(build().summary.key).toBe('A major · Do = A');
    expect(build({ semitones: 0, original: major(3) }).summary.key).toBe('A major · Do = A');
  });

  it('names a minor original without Do', () => {
    const minor = measure('1', [cell(0, [note(p('B'))])], { fifths: 2, mode: 'minor' });
    const s: Score = { title: null, repeatMeasures: [], parts: [part('P1', 'Soprano', [minor])] };
    const v = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS, {
      semitones: 2,
      original: { fifths: 0, mode: 'minor' },
    });
    expect(v.summary.key).toBe('B minor (from A minor)');
  });

  it('labels shifts with the resulting key', () => {
    expect(shiftLabel(2, major(3))).toBe('+2: A major');
    expect(shiftLabel(-6, major(-5))).toBe('−6: D♭ major');
    expect(shiftLabel(0, major(1))).toBe('0: G major');
  });
});
