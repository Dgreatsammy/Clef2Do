// @vitest-environment happy-dom
// Octave-aware sol-fa (D-058, part-relative reference, Option B) through the real pipeline: MusicXML -> parseMusicXml ->
// buildScore -> solfaForScore -> buildScoreView -> both notation styles -> playback timeline. Expected strings are written
// BY HAND from the rule: each part's unmarked Do is the tonic NEAREST the median sounding pitch of that part (a tie, exactly
// 6 semitones above the lower tonic, picks the lower tonic; owner's clarification 2026-11-19); ' = octave up, , = octave down.
// The fixtures are CONSTRUCTED for these tests. They are not any hymn's arrangement.
import { afterEach, describe, expect, it } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import { compactSolfaForPitch, solfaForPitch } from '../../music/solfa/convert.ts';
import { partReferenceMedian, registerMarks, splitRegisterMarks } from '../../music/solfa/register.ts';
import { transposeScore } from '../../music/transpose.ts';
import type { KeySignature, Pitch, Score } from '../../music/types.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { compactBeatTokens, compactColumnWidths, compactRowText, parseCompactNotation } from '../compactNotation.ts';
import type { ScoreView } from '../scoreViewModel.ts';
import { mountScoreView, viewOf } from './compactFixtures.ts';
import { compareDisplayAndPlayback } from './registerAgreement.ts';
import { ACCIDENTAL, MAJOR_DO, MAJOR_OFFSETS, MINOR_DO, NATURAL, SYL, midiOfDisplayed, oracleTone } from './registerOracle.ts';

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
});

// ---- a tiny MusicXML writer for these fixtures --------------------------------------------------------------------

const ALTER: Record<string, number> = { '': 0, '#': 1, b: -1, x: 2, bb: -2 };

/** `C4:2` one note, `C4:2+E4:2` a chord, `_:2` a rest. Divisions are 2 per crotchet. */
function noteXml(text: string, chord: boolean): string {
  if (text.startsWith('_:')) return `<note><rest/><duration>${text.slice(2)}</duration><voice>1</voice><type>quarter</type></note>`;
  const m = /^([A-G])(bb|b|#|x)?(\d):(\d+)$/.exec(text);
  if (m === null) throw new Error(`bad fixture note ${text}`);
  const alter = ALTER[m[2] ?? ''] ?? 0;
  return `<note>${chord ? '<chord/>' : ''}<pitch><step>${m[1]}</step>${alter === 0 ? '' : `<alter>${alter}</alter>`}<octave>${m[3]}</octave></pitch><duration>${m[4]}</duration><voice>1</voice><type>quarter</type></note>`;
}

interface MeasureSpec {
  /** Notes of the measure, e.g. ['C4:2', 'C4:2+E4:2']. */
  notes: string[];
  /** A key signature written at the start of this measure. */
  key?: { fifths: number; mode?: 'major' | 'minor' };
  /** An octave-shift direction written before the notes of this measure. */
  shift?: 'down' | 'up' | 'stop';
}
interface PartSpec {
  name: string;
  measures: MeasureSpec[];
  /** A treble clef with `<clef-octave-change>` (-1 = the tenor's treble-8vb clef). */
  clefOctaveChange?: number;
  transpose?: { diatonic?: number; chromatic: number; octaveChange?: number };
}

function xmlOf(parts: PartSpec[], fifths = 0, mode: 'major' | 'minor' | null = 'major'): string {
  const list = parts.map((p, i) => scorePartXml(`P${i + 1}`, p.name)).join('');
  const body = parts
    .map((spec, i) => {
      const measures = spec.measures
        .map((m, k) => {
          const key = m.key ?? (k === 0 ? { fifths, ...(mode === null ? {} : { mode }) } : undefined);
          const first = k === 0;
          const attrs =
            (first ? '<divisions>2</divisions>' : '') +
            (key === undefined ? '' : `<key><fifths>${key.fifths}</fifths>${key.mode === undefined ? '' : `<mode>${key.mode}</mode>`}</key>`) +
            (first ? '<time><beats>4</beats><beat-type>4</beat-type></time>' : '') +
            (first && spec.clefOctaveChange !== undefined ? `<clef><sign>G</sign><line>2</line><clef-octave-change>${spec.clefOctaveChange}</clef-octave-change></clef>` : '') +
            (first && spec.transpose !== undefined
              ? `<transpose>${spec.transpose.diatonic === undefined ? '' : `<diatonic>${spec.transpose.diatonic}</diatonic>`}<chromatic>${spec.transpose.chromatic}</chromatic>${spec.transpose.octaveChange === undefined ? '' : `<octave-change>${spec.transpose.octaveChange}</octave-change>`}</transpose>`
              : '');
          const direction = m.shift === undefined ? '' : `<direction placement="above"><direction-type><octave-shift type="${m.shift}"${m.shift === 'stop' ? '' : ' size="8"'}/></direction-type></direction>`;
          const notes = m.notes.map((n) => n.split('+').map((t, c) => noteXml(t, c > 0)).join('')).join('');
          return measureXml(String(k + 1), (attrs === '' ? '' : `<attributes>${attrs}</attributes>`) + direction + notes);
        })
        .join('');
      return partXml(`P${i + 1}`, measures);
    })
    .join('');
  return scoreXml({ list, parts: body });
}

const scoreOf = (parts: PartSpec[], fifths = 0, mode: 'major' | 'minor' | null = 'major'): Score => buildScore(parseMusicXml(xmlOf(parts, fifths, mode)));
const rowsOf = (view: ScoreView): string[][] => {
  const count = view.measures[0]?.rows.length ?? 0;
  return Array.from({ length: count }, (_, r) => view.measures.map((m) => compactRowText(m.rows[r]?.cells ?? [])));
};
const standardRows = (view: ScoreView): string[][] => {
  const count = view.measures[0]?.rows.length ?? 0;
  return Array.from({ length: count }, (_, r) =>
    view.measures.map((m) => (m.rows[r]?.cells ?? []).flatMap((c) => c.items.map((i) => i.text)).join(' ')),
  );
};
const q = (...notes: string[]): MeasureSpec => ({ notes: notes.map((n) => `${n}:2`) });

// ---- 1. constructed SATB hymn-style fixture ------------------------------------------------------------------------

/** C major, four 4/4 measures of crotchets. Medians (sounding MIDI): soprano 67 (Do = C5, 5 away; C4 is 7 away), alto 64 (C4), tenor 60 (C4), bass 48 (C3). */
const SATB: PartSpec[] = [
  { name: 'Soprano', measures: [q('E4', 'F4', 'G4', 'A4'), q('B4', 'C5', 'D5', 'C5'), q('B4', 'A4', 'G4', 'F4'), q('E4', 'D4', 'C4', 'G3')] },
  { name: 'Alto', measures: [q('C4', 'D4', 'E4', 'F4'), q('G4', 'A4', 'B4', 'A4'), q('G4', 'F4', 'E4', 'D4'), q('C4', 'B3', 'A3', 'G3')] },
  { name: 'Tenor', measures: [q('G3', 'A3', 'B3', 'C4'), q('D4', 'E4', 'D4', 'C4'), q('B3', 'C4', 'D4', 'E4'), q('C4', 'D4', 'E4', 'G3')] },
  { name: 'Bass', measures: [q('C3', 'D3', 'E3', 'F3'), q('G3', 'A3', 'G3', 'E3'), q('G2', 'A2', 'B2', 'C3'), q('G2', 'C3', 'G2', 'C2')] },
];
// Hand-computed. Soprano: 16 notes, sorted 55 60 62 64 64 65 65 67 | 67 69 69 71 71 72 72 74, median 67: C4 is 7 away and C5 is 5
// away, so Do = C5 (the containing-octave rule gave C4). Alto: ... 64 | 64 ... median 64, C4 (4 away) wins. Tenor: 8th and 9th are
// both 60, Do = C4. Bass: sorted 36 43 43 43 45 47 48 48 | 48 50 52 52 53 55 55 57, median 48 = C3 exactly, so C3 is unmarked,
// G2 = s, and C2 = d, .
const SATB_COMPACT = [
  ['m,:f,:s,:l,:', 't,:d:r:d:', 't,:l,:s,:f,:', 'm,:r,:d,:s,,:'],
  ['d:r:m:f:', 's:l:t:l:', 's:f:m:r:', 'd:t,:l,:s,:'],
  ['s,:l,:t,:d:', 'r:m:r:d:', 't,:d:r:m:', 'd:r:m:s,:'],
  ['d:r:m:f:', 's:l:s:m:', 's,:l,:t,:d:', 's,:d:s,:d,:'],
];
const SATB_STANDARD = [
  ['Mi, Fa, Sol, La,', 'Ti, Do Re Do', 'Ti, La, Sol, Fa,', 'Mi, Re, Do, Sol,,'],
  ['Do Re Mi Fa', 'Sol La Ti La', 'Sol Fa Mi Re', 'Do Ti, La, Sol,'],
  ['Sol, La, Ti, Do', 'Re Mi Re Do', 'Ti, Do Re Mi', 'Do Re Mi Sol,'],
  ['Do Re Mi Fa', 'Sol La Sol Mi', 'Sol, La, Ti, Do', 'Sol, Do Sol, Do,'],
];

describe('constructed SATB fixture (C major): every voice carries its own register', () => {
  const score = scoreOf(SATB);
  const view = viewOf(score);

  it('compact text per voice and measure equals the hand-computed marks', () => {
    expect(rowsOf(view)).toEqual(SATB_COMPACT);
  });

  it('standard text per voice and measure equals the hand-computed marks', () => {
    expect(standardRows(view)).toEqual(SATB_STANDARD);
  });

  it('four separate rows in every measure, labelled S A T B, never merged', () => {
    for (const measure of view.measures) {
      expect(measure.rows.map((r) => r.label)).toEqual(['S', 'A', 'T', 'B']);
      expect(measure.rows.map((r) => r.partId)).toEqual(['P1', 'P2', 'P3', 'P4']);
      for (const row of measure.rows) expect(compactRowText(row.cells)).not.toContain('/');
    }
  });

  it('beats stay aligned: the same beat grid, shared column widths that fit every token with its marks', () => {
    for (const measure of view.measures) {
      const beats = measure.rows.map((r) => r.cells.map((c) => c.beatIndex).join(','));
      expect(new Set(beats).size).toBe(1);
      const widths = compactColumnWidths(measure.rows.map((r) => r.cells));
      measure.rows.forEach((r) => r.cells.forEach((cell, k) => expect(widths[k]).toBeGreaterThanOrEqual(compactColumnWidths([[cell]])[0] ?? 0)));
    }
    // A token with two marks is wider than the same syllable without them (the median of the line is C4, so C2 is d,,).
    const widthsOf = (first: string): number[] => compactColumnWidths([viewOf(scoreOf([{ name: 'Soprano', measures: [q(first, 'C4', 'C4', 'C4')] }])).measures[0]?.rows[0]?.cells ?? []]);
    expect(widthsOf('C2')[0] ?? 0).toBeGreaterThan(widthsOf('C4')[0] ?? 0);
  });

  it('in the DOM both styles draw the marks as characters in a suffix span, and the labels say the octave', () => {
    for (const style of ['standard', 'compact'] as const) {
      const mounted = mountScoreView(view, style);
      unmount = mounted.unmount;
      const marks = [...mounted.container.querySelectorAll('.note__reg')].map((e) => e.textContent);
      // 8 + 4 + ... : count of marked tones in the fixture, from the hand strings above.
      const expected = SATB_COMPACT.flat().join('').match(/[',]+/g) ?? [];
      // The DOM lists measure by measure, the hand strings voice by voice: compare as sorted lists.
      expect([...marks].sort()).toEqual([...expected].sort());
      const labels = [...mounted.container.querySelectorAll('.sr-only')].map((e) => e.textContent ?? '');
      // No voice sits above its Do now (soprano Do = C5), so there is no upper octave; lower and double-lower ones are spoken.
      expect(labels.some((t) => t.startsWith('Sol, lower octave'))).toBe(true);
      expect(labels.some((t) => t.startsWith('Do, lower octave'))).toBe(true);
      expect(labels.some((t) => t.startsWith('Sol, two octaves down'))).toBe(true);
      expect(labels.some((t) => t.includes('upper octave'))).toBe(false);
      mounted.unmount();
      unmount = null;
    }
  });

  it('display and playback agree for every tone of every voice', () => {
    const { agreement, mismatches } = compareDisplayAndPlayback(score, view);
    expect(mismatches).toEqual([]);
    expect(agreement.checkedSyllables).toBe(64);
    // The first soprano note is E4 = MIDI 64, the last bass note is C2 = MIDI 36.
    const timeline = buildTimeline(score);
    const midi = (f: number): number => Math.round(69 + 12 * Math.log2(f / 440));
    expect(midi(timeline.parts[0]?.notes[0]?.frequency ?? 0)).toBe(64);
    expect(midi(timeline.parts[3]?.notes.at(-1)?.frequency ?? 0)).toBe(36);
  });
});

describe('octave clef and octave-shift lines are display-only (MusicXML: <pitch> is the true pitch)', () => {
  const baseline = rowsOf(viewOf(scoreOf(SATB)));

  it('a tenor part with a treble-8vb clef reads exactly as the same pitches without the clef', () => {
    const withClef = SATB.map((p) => (p.name === 'Tenor' ? { ...p, clefOctaveChange: -1 } : p));
    const xml = xmlOf(withClef);
    expect(xml).toContain('<clef-octave-change>-1</clef-octave-change>');
    const score = buildScore(parseMusicXml(xml));
    expect(rowsOf(viewOf(score))).toEqual(baseline);
    // The pitch data is untouched: the first tenor note is still G3, and plays as G3.
    const first = score.parts[2]?.measures[0]?.beatCells[0]?.events[0];
    expect(first).toMatchObject({ kind: 'note', pitch: { step: 'G', octave: 3 } });
    expect(compareDisplayAndPlayback(score, viewOf(score)).mismatches).toEqual([]);
  });

  it('an 8va (octave-shift down) line changes nothing: the written <octave> already is the sounding octave', () => {
    const shifted = SATB.map((p) =>
      p.name === 'Soprano' ? { ...p, measures: p.measures.map((m, i) => (i === 1 ? { ...m, shift: 'down' as const } : i === 2 ? { ...m, shift: 'stop' as const } : m)) } : p,
    );
    const xml = xmlOf(shifted);
    expect(xml).toContain('<octave-shift type="down" size="8"/>');
    const score = buildScore(parseMusicXml(xml));
    expect(rowsOf(viewOf(score))).toEqual(baseline);
    expect(compareDisplayAndPlayback(score, viewOf(score)).mismatches).toEqual([]);
  });
});

// ---- 2. transposed keys: the marks follow the transposed pitches and the new tonic -------------------------------

describe('key shifts (transposeScore): the reference moves with the key, so the marks do not change (rule 8)', () => {
  const score = scoreOf(SATB);

  it('C to B-flat (-2): every voice and its median move down a tone, so the text is exactly the original', () => {
    const moved = transposeScore(score, -2);
    if (moved === null) throw new Error('shift not available');
    const view = viewOf(moved);
    // Medians 65, 62, 58, 46 against Do = Bb4/Bb3/Bb3/Bb2 (46 is exactly on Do, and belongs to the octave starting there).
    expect(rowsOf(view)).toEqual(SATB_COMPACT);
    expect(standardRows(view)).toEqual(SATB_STANDARD);
    // Same tones, one tone lower, so the playback is the original minus 2 semitones, and display still equals playback.
    expect(compareDisplayAndPlayback(moved, view).mismatches).toEqual([]);
    const before = buildTimeline(score).parts[0]?.notes.map((n) => n.frequency) ?? [];
    const after = buildTimeline(moved).parts[0]?.notes.map((n) => n.frequency) ?? [];
    after.forEach((f, i) => expect(f / (before[i] ?? 1)).toBeCloseTo(Math.pow(2, -2 / 12), 9));
  });

  it('every available shift keeps display and playback in agreement, and gives the original compact and standard text', () => {
    let shifts = 0;
    for (let shift = -6; shift <= 6; shift++) {
      const moved = transposeScore(score, shift);
      if (moved === null) continue;
      shifts += 1;
      const view = viewOf(moved);
      expect(rowsOf(view), `shift ${shift}`).toEqual(SATB_COMPACT);
      expect(standardRows(view), `shift ${shift}`).toEqual(SATB_STANDARD);
      expect(compareDisplayAndPlayback(moved, view).mismatches, `shift ${shift}`).toEqual([]);
    }
    expect(shifts).toBeGreaterThanOrEqual(7);
  });

  it('a melody crossing the B/C boundary under a shift keeps its marks (the fixed-reference rule changed them)', () => {
    const one = scoreOf([{ name: 'Soprano', measures: [q('C4', 'D4', 'E4', 'C4')] }]);
    for (let shift = -6; shift <= 6; shift++) {
      const moved = transposeScore(one, shift);
      if (moved === null) continue;
      // Shifts -1, -2 and -5 (B, B-flat, G major) and +1, +2, +5 all read d:r:m:d: now.
      expect(rowsOf(viewOf(moved))[0]?.[0], `shift ${shift}`).toBe('d:r:m:d:');
    }
  });
});

// ---- 3. chords, rests, ties and mid-score key changes -------------------------------------------------------------

describe('chords carry one mark per tone', () => {
  const score = scoreOf([{ name: 'Soprano', measures: [{ notes: ['C4:2+E4:2+C5:2', 'G3:2+B3:2', 'C4:4'] }] }]);
  const view = viewOf(score);
  it('compact and standard text, tone by tone', () => {
    expect(rowsOf(view)).toEqual([["d/m/d':s,/t,:d:-"]]);
    expect(standardRows(view)).toEqual([["Do/Mi/Do' Sol,/Ti, Do"]]);
    const item = view.measures[0]?.rows[0]?.cells[0]?.items[0];
    expect(item?.registers).toEqual([0, 0, 1]);
    expect(item?.ariaLabel).toBe('chord of Do; Mi; Do, upper octave');
    expect(item?.compactAriaLabel).toBe('chord of Do; Mi; Do, upper octave');
  });
  it('playback sounds each tone at the displayed pitch', () => {
    expect(compareDisplayAndPlayback(score, view).mismatches).toEqual([]);
    expect(compareDisplayAndPlayback(score, view).agreement.checkedSyllables).toBe(6);
  });
});

describe('key changes use the key in force at each note', () => {
  it('G4 is Sol, in C major (Do = C5, median 67) and Do in G major (Do = G4); D4 is Re, then Sol, (below G4)', () => {
    const score = scoreOf([
      { name: 'Soprano', measures: [q('G4', 'D4', 'G4', 'D5'), { key: { fifths: 1, mode: 'major' }, notes: ['G4:2', 'D4:2', 'G4:2', 'D5:2'] }] },
    ]);
    const view = viewOf(score);
    // Notes G4 D4 G4 D5 twice: median 67. C major: C4 is 7 away, C5 is 5 away, so Do = C5. G major: Do = G4 itself.
    expect(rowsOf(view)).toEqual([['s,:r,:s,:r:', 'd:s,:d:s:']]);
    expect(compareDisplayAndPlayback(score, view).mismatches).toEqual([]);
  });
});

// ---- 4. transposing parts (D-050): degree in the written frame, register in the sounding frame ------------------------

describe('transposing parts read the register from the SOUNDING pitch', () => {
  it('horn in F: written C5 sounds F4 in F = d (unmarked), written C4 sounds F3 = d,', () => {
    const score = scoreOf([{ name: 'Horn in F', transpose: { diatonic: -4, chromatic: -7 }, measures: [q('C5', 'E5', 'G5', 'C6'), q('C4', 'G4', 'C5', 'B4')] }]);
    const view = viewOf(score);
    // Degrees come from the written C major; registers from the sounding F major: F4 A4 C5 F5 / F3 C4 F4 E4 (E4 is below F4).
    expect(rowsOf(view)).toEqual([["d:m:s:d':", 'd,:s,:d:t,:']]);
    expect(compareDisplayAndPlayback(score, view).mismatches).toEqual([]);
    const firstHz = buildTimeline(score).parts[0]?.notes[0]?.frequency ?? 0;
    expect(Math.round(69 + 12 * Math.log2(firstHz / 440))).toBe(65); // F4
  });

  it('B-flat clarinet without <diatonic>, written in D major: it sounds in C major; sounding C4 E4 C5 E5 has median 68, Do = C5', () => {
    const score = scoreOf([{ name: 'Clarinet in Bb', transpose: { chromatic: -2 }, measures: [q('D4', 'D5', 'F#4', 'F#5')] }], 2);
    const view = viewOf(score);
    // Written key D major: degrees d d m m. It sounds in C major: C4 C5 E4 E5 = 60 72 64 76, median 68 (C4 8 away, C5 4 away),
    // so Do = C5 and the notes read d, d m, m.
    expect(rowsOf(view)).toEqual([['d,:d:m,:m:']]);
    expect(compareDisplayAndPlayback(score, view).mismatches).toEqual([]);
  });

  it('tenor written an octave up (octave-change -1): written G4 A4 B4 C5 sound G3 A3 B3 C4, median 58, so Do = C4 (2 away; C3 is 10 away)', () => {
    const score = scoreOf([{ name: 'Tenor', clefOctaveChange: -1, transpose: { diatonic: 0, chromatic: 0, octaveChange: -1 }, measures: [q('G4', 'A4', 'B4', 'C5')] }]);
    const view = viewOf(score);
    expect(rowsOf(view)).toEqual([['s,:l,:t,:d:']]);
    expect(compareDisplayAndPlayback(score, view).mismatches).toEqual([]);
  });
});

// ---- 5. samples: hand-checked first chords, and display == playback for original and transposed -------------------

describe('bundled samples', () => {
  // Medians (sounding MIDI) of the four voices, hand-checked against the notes, with the nearest tonic (distance below L / above U):
  // Alleluia S 71 (G4: 4 / G5: 8 -> G4), A 67 (G4: 0 -> G4), T 62 (G3: 7 / G4: 5 -> G4), B 50 (G2: 7 / G3: 5 -> G3).
  it('alleluia first chord (G major): S B4 m (Do G4), A G4 d (Do G4), T D4 s, (Do G4), B G3 d (Do G3)', async () => {
    const loaded = await loadSampleScore('alleluia');
    if (!loaded.ok) throw new Error(loaded.error.message);
    const view = viewOf(loaded.value);
    const firstBeat = view.measures[0]?.rows.map((r) => compactBeatTokens(r.cells[0]!).map((t) => t.letter).join(''));
    expect(firstBeat).toEqual(['m', 'd', 's,', 'd']);
    expect(loaded.value.parts.map((p) => partReferenceMedian(p))).toEqual([71, 67, 62, 50]);
  });
  // Evening Song medians: S 72 (F4: 7 / F5: 5 -> F5), A 67 (F4: 2 -> F4), T 64 (F3: 11 / F4: 1 -> F4), B 48 (F2: 7 / F3: 5 -> F3).
  it('evening-song first chord (F major): S A4 m, (Do F5), A F4 d (Do F4), T C4 s, (Do F4), B F3 d (Do F3)', async () => {
    const loaded = await loadSampleScore('evening-song');
    if (!loaded.ok) throw new Error(loaded.error.message);
    const view = viewOf(loaded.value);
    const firstBeat = view.measures[0]?.rows.map((r) => compactBeatTokens(r.cells[0]!).map((t) => t.letter).join(''));
    expect(firstBeat).toEqual(['m,', 'd', 's,', 'd']);
    expect(loaded.value.parts.map((p) => partReferenceMedian(p))).toEqual([72, 67, 64, 48]);
  });
  // Owner's clarification 2026-11-19, worked by hand. Alleluia bass: G major, median D3 = 50, lower tonic G2 = 43 (7 away),
  // upper tonic G3 = 55 (5 away), so Do = G3. Its first measure G3 G3 C3 G3 reads d d f, d (the containing-octave rule gave d' d' f d').
  it('alleluia bass: median D3 is nearer G3 than G2, so G3 is the unmarked d; C3 below it is f,', async () => {
    const loaded = await loadSampleScore('alleluia');
    if (!loaded.ok) throw new Error(loaded.error.message);
    const view = viewOf(loaded.value);
    expect(partReferenceMedian(loaded.value.parts[3]!)).toBe(50);
    expect(rowsOf(view)[3]?.[0]).toBe('d:d:f,:d:');
    expect(standardRows(view)[3]?.[0]).toBe('Do Do Fa, Do');
    // playback unchanged: the first bass note still sounds G3 = 55.
    const midi = (f: number): number => Math.round(69 + 12 * Math.log2(f / 440));
    expect(midi(buildTimeline(loaded.value).parts[3]?.notes[0]?.frequency ?? 0)).toBe(55);
    // Notes above G3 take apostrophes: every bass mark in the piece is a comma or an apostrophe relative to G3.
    expect(compareDisplayAndPlayback(loaded.value, view).mismatches).toEqual([]);
  });
  it('every voice of both samples: first measure under the nearest-tonic rule (hand-worked from the pitches)', async () => {
    const want: Record<string, string[]> = {
      // Alleluia (G major): medians 71 (G4 4 / G5 8), 67 (G4 0), 62 (G3 7 / G4 5), 50 (G2 7 / G3 5).
      alleluia: ['m:m:f:m:', 'd:d:d:d:', 's,:s,:l,:s,:', 'd:d:f,:d:'],
      // Evening Song (F major): medians 72 (F4 7 / F5 5), 67 (F4 2), 64 (F3 11 / F4 1), 48 (F2 7 / F3 5).
      'evening-song': ['m,:m,:f,:', 'd:d:d:', 's,:s,:l,:', 'd:d:f,:'],
    };
    for (const [name, rows] of Object.entries(want)) {
      const loaded = await loadSampleScore(name);
      if (!loaded.ok) throw new Error(loaded.error.message);
      expect(rowsOf(viewOf(loaded.value)).map((r) => r[0]), name).toEqual(rows);
    }
  });
  for (const entry of SAMPLE_CATALOGUE) {
    it(`${entry.name}: display equals playback for every tone, original and every key shift`, async () => {
      const loaded = await loadSampleScore(entry.name);
      if (!loaded.ok) throw new Error(loaded.error.message);
      const score = loaded.value;
      const base = compareDisplayAndPlayback(score, viewOf(score));
      expect(base.mismatches).toEqual([]);
      expect(base.agreement.checkedSyllables).toBe(base.agreement.sounded);
      expect(base.agreement.sounded).toBeGreaterThan(40);
      let shifts = 0;
      for (let shift = -6; shift <= 6; shift++) {
        const moved = transposeScore(score, shift);
        if (moved === null) continue;
        shifts += 1;
        const result = compareDisplayAndPlayback(moved, viewOf(moved));
        expect(result.mismatches, `${entry.name} shift ${shift}`).toEqual([]);
        expect(result.agreement.sounded).toBe(base.agreement.sounded);
        // Rule 8: the reference moves with the key, so the compact and standard text are exactly the original's.
        expect(rowsOf(viewOf(moved)), `${entry.name} shift ${shift}: compact`).toEqual(rowsOf(viewOf(score)));
        expect(standardRows(viewOf(moved)), `${entry.name} shift ${shift}: standard`).toEqual(standardRows(viewOf(score)));
      }
      expect(shifts).toBeGreaterThanOrEqual(7);
    });
    it(`${entry.name}: the compact line of every row reads back through the parser with the same syllables and registers`, async () => {
      const loaded = await loadSampleScore(entry.name);
      if (!loaded.ok) throw new Error(loaded.error.message);
      const view = viewOf(loaded.value);
      for (const measure of view.measures) {
        for (const row of measure.rows) {
          const parsed = parseCompactNotation(compactRowText(row.cells));
          if (!parsed.ok) throw new Error(`${entry.name}: ${parsed.reason} at ${parsed.at}`);
          const items = row.cells.flatMap((c) => c.items).filter((i) => i.kind === 'note');
          const events = parsed.events.filter((e) => !e.rest);
          expect(events.map((e) => e.register)).toEqual(items.map((i) => i.registers[0]));
        }
      }
    });
  }
});

// ---- 6. the parser -----------------------------------------------------------------------------------------------

describe('parseCompactNotation: register marks', () => {
  it("accepts a run of one kind after a syllable, before the duration: d': s,:- moh,,. t'':", () => {
    const parsed = parseCompactNotation("d':s,:-moh,,.t'':");
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.events.map((e) => [e.letter, e.register, e.crotchets.num / e.crotchets.den])).toEqual([['d', 1, 1], ['s', -1, 2], ['moh', -2, 0.5], ['t', 2, 1]]);
  });
  it('a note without marks has register 0, and a rest has none', () => {
    const parsed = parseCompactNotation('d:_:');
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.events.map((e) => e.register)).toEqual([0, 0]);
  });
  it.each([
    ["d',:", 2, 'mixed marks'],
    ["d,':", 2, 'mixed marks the other way'],
    ["',d:", 0, 'a mark with no note'],
    ["d:'", 2, 'a mark after a duration'],
    ["d:-,", 3, 'a mark after a long duration'],
    ["_':", 1, 'a mark on a rest'],
    [",", 0, 'a lone comma'],
    ["d'(5)x", 5, 'unknown character after a bracket duration'],
  ])('%s fails at index %i (%s)', (text, at) => {
    expect(parseCompactNotation(text)).toMatchObject({ ok: false, at });
  });
  it("a mark never swallows a duration: d': is one crotchet d', d,. is a quaver d,", () => {
    const a = parseCompactNotation("d':");
    const b = parseCompactNotation('d,.');
    if (!a.ok || !b.ok) throw new Error('parse');
    expect([a.events[0]?.register, a.events[0]?.crotchets]).toEqual([1, { num: 1, den: 1 }]);
    expect([b.events[0]?.register, b.events[0]?.crotchets]).toEqual([-1, { num: 1, den: 2 }]);
  });
  it('round trip: every syllable at registers -3..+3 formats and parses back', () => {
    for (const syllable of ['d', 'r', 'm', 'f', 's', 'l', 't', 'de', 'ri', 'fi', 'se', 'le', 'moh', 'loh', 'toh']) {
      for (let register = -3; register <= 3; register++) {
        const token = `${syllable}${registerMarks(register)}:-`;
        const parsed = parseCompactNotation(token);
        if (!parsed.ok) throw new Error(`${token}: ${parsed.reason}`);
        expect(parsed.events).toHaveLength(1);
        expect([parsed.events[0]?.letter, parsed.events[0]?.register]).toEqual([syllable, register]);
      }
    }
  });
});

// ---- 7. exhaustive: engine == independent oracle for every key, letter, accidental and octave ----------------------------

describe('engine against the independent oracle (all keys, letters, alterations, octaves)', () => {
  /**
   * Medians that put the reference Do in different octaves: a .5 median, one exactly on a C, and a run around the
   * midpoint 6 semitones above C4 (65.5 below it, 66 on it, 66.5 above it) so that, across the 30 tonics, medians on
   * both sides of the midpoint, on it and at .5 are all compared with the oracle.
   */
  const MEDIANS = [41, 52.5, 60, 65, 65.5, 66, 66.5, 67, 69.5, 72, 78];

  it('compact: text, register and sounding pitch for 15 major + 15 minor keys x 7 letters x 5 alterations x octaves 1..7 x 5 medians', () => {
    let checked = 0;
    for (const median of MEDIANS) {
      for (const mode of ['major', 'minor'] as const) {
        for (let fifths = -7; fifths <= 7; fifths++) {
          const key: KeySignature = { fifths, mode };
          for (const step of ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const) {
            for (const alter of [-2, -1, 0, 1, 2]) {
              for (let octave = 1; octave <= 7; octave++) {
                const pitch: Pitch = { step, alter, octave };
                const got = compactSolfaForPitch(pitch, key, { referenceMedian: median });
                const want = oracleTone(step, alter, octave, fifths, mode, median);
                const where = `median ${median} ${mode} ${fifths} ${step}${alter}/${octave}`;
                if (got.kind === 'microtonal') throw new Error('integer alter cannot be microtonal');
                expect(got.register, where).toBe(want.register);
                const text = got.kind === 'syllable' ? got.syllable : `${step}${ACCIDENTAL[alter]}`;
                expect(text + registerMarks(got.register), where).toBe(want.text);
                if (got.kind === 'syllable') {
                  // The displayed syllable and marks stand for exactly the pitch that was written.
                  expect(midiOfDisplayed(got.syllable, got.register, fifths, mode, median), where).toBe(want.soundingMidi);
                }
                checked += 1;
              }
            }
          }
        }
      }
    }
    expect(checked).toBe(MEDIANS.length * 2 * 15 * 7 * 5 * 7);
  });

  it('standard engine: the major keys agree with the oracle; minor keys show letters with their own register', () => {
    for (const median of MEDIANS) {
      for (let fifths = -7; fifths <= 7; fifths++) {
        for (const step of ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const) {
          for (let octave = 1; octave <= 7; octave++) {
            for (const alter of [-1, 0, 1]) {
              const major = solfaForPitch({ step, alter, octave }, { fifths, mode: 'major' }, { referenceMedian: median });
              if (major.kind === 'degree') expect(major.register).toBe(oracleTone(step, alter, octave, fifths, 'major', median).register);
              const minor = solfaForPitch({ step, alter, octave }, { fifths, mode: 'minor' }, { referenceMedian: median });
              expect(minor).toMatchObject({ kind: 'unsupported', reason: 'minor-key', register: oracleTone(step, alter, octave, fifths, 'minor', median).standardRegister });
            }
          }
        }
      }
    }
  });

  it('around the midpoint of every tonic: 6 semitones above the lower tonic picks the lower one, 5.5 the lower one, 6.5 the upper one', () => {
    let checked = 0;
    for (const mode of ['major', 'minor'] as const) {
      for (let fifths = -7; fifths <= 7; fifths++) {
        const key: KeySignature = { fifths, mode };
        const [letter, alter] = (mode === 'minor' ? MINOR_DO : MAJOR_DO)[fifths] ?? ['C', 0];
        for (const octave of [2, 3, 4]) {
          const lowerDo = 12 * (octave + 1) + (NATURAL['CDEFGAB'.indexOf(letter)] ?? 0) + alter;
          for (const above of [0, 1, 5, 5.5, 6, 6.5, 7, 11, 11.5]) {
            const median = lowerDo + above;
            const lowerWins = above <= 6; // exactly 6 is the tie: the lower tonic
            const at = (o: number): Pitch => ({ step: letter as Pitch['step'], alter, octave: o });
            const where = `${mode} ${fifths} lower Do ${lowerDo} + ${above}`;
            expect(solfaForPitch(at(octave), key, { referenceMedian: median }), where).toMatchObject({ register: lowerWins ? 0 : -1 });
            expect(solfaForPitch(at(octave + 1), key, { referenceMedian: median }), where).toMatchObject({ register: lowerWins ? 1 : 0 });
            expect(oracleTone(letter, alter, octave, fifths, mode, median).register, where).toBe(lowerWins ? 0 : -1);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBe(2 * 15 * 3 * 9);
  });

  it('the oracle itself: its tonic tables are the 15 major and 15 minor keys and every syllable is one of the 15', () => {
    expect(Object.keys(MAJOR_DO)).toHaveLength(15);
    expect(Object.keys(MINOR_DO)).toHaveLength(15);
    expect(SYL).toEqual(['d', 'r', 'm', 'f', 's', 'l', 't']);
  });
});

// ---- 8. part-relative reference (D-058, Option B): tessituras, keys, crossings, short passages, chords --------------------

/** Standard-style register of every tone of the view, and the compact-style register read back from the compact tokens. */
function registersBothStyles(view: ScoreView): { standard: number[]; compact: number[] } {
  const standard: number[] = [];
  const compact: number[] = [];
  for (const measure of view.measures) {
    for (const row of measure.rows) {
      for (const cell of row.cells) {
        for (const item of cell.items.filter((i) => i.kind === 'note')) {
          standard.push(...item.registers);
          for (const token of item.compact.split('/')) {
            const { marks } = splitRegisterMarks(token);
            compact.push(marks === '' ? 0 : marks.startsWith("'") ? marks.length : -marks.length);
          }
        }
      }
    }
  }
  return { standard, compact };
}

describe('SATB voices with different tessituras: each voice has its own reference', () => {
  // C major, two measures. Hand-computed medians (sounding MIDI) and the nearest Do (the alto's 66 is exactly 6 above C4 and 6 below C5: the tie goes to C4):
  //  soprano 72 (C5, exactly on Do)  G4 A4 B4 C5 D5 E5 D5 C5  sorted 67 69 71 72 72 74 74 76 -> (72+72)/2, Do = C5
  //  alto 66                         E4 F4 G4 A4 G4 F4 E4 G4  sorted 64 64 65 65 67 67 67 69 -> (65+67)/2 = 66, Do = C4
  //  tenor 60 (C4), treble-8vb       G3 A3 C4 D4 E4 D4 C4 G3  sorted 55 55 57 60 60 62 62 64 -> (60+60)/2, Do = C4
  //  bass 48 (C3)                    C3 D3 E3 G2 A2 B2 C3 C3  sorted 43 45 47 48 48 48 50 52 -> (48+48)/2, Do = C3
  const TESSITURAS: PartSpec[] = [
    { name: 'Soprano', measures: [q('G4', 'A4', 'B4', 'C5'), q('D5', 'E5', 'D5', 'C5')] },
    { name: 'Alto', measures: [q('E4', 'F4', 'G4', 'A4'), q('G4', 'F4', 'E4', 'G4')] },
    { name: 'Tenor', measures: [q('G3', 'A3', 'C4', 'D4'), q('E4', 'D4', 'C4', 'G3')] },
    { name: 'Bass', measures: [q('C3', 'D3', 'E3', 'G2'), q('A2', 'B2', 'C3', 'C3')] },
  ];
  const EXPECTED = [
    ['s,:l,:t,:d:', 'r:m:r:d:'],
    ['m:f:s:l:', 's:f:m:s:'],
    ['s,:l,:d:r:', 'm:r:d:s,:'],
    ['d:r:m:s,:', 'l,:t,:d:d:'],
  ];
  it('medians are those worked out by hand', () => {
    expect(scoreOf(TESSITURAS).parts.map((p) => partReferenceMedian(p))).toEqual([72, 66, 60, 48]);
  });
  it('each voice reads against its own Do, in both styles', () => {
    const view = viewOf(scoreOf(TESSITURAS));
    expect(rowsOf(view)).toEqual(EXPECTED);
    const names = (row: string[]): string[] => row;
    expect(standardRows(view).map(names)).toEqual([
      ['Sol, La, Ti, Do', 'Re Mi Re Do'],
      ['Mi Fa Sol La', 'Sol Fa Mi Sol'],
      ['Sol, La, Do Re', 'Mi Re Do Sol,'],
      ['Do Re Mi Sol,', 'La, Ti, Do Do'],
    ]);
  });
  it('a treble-8vb clef on the tenor changes nothing (the <pitch> is the sounding pitch)', () => {
    const withClef = TESSITURAS.map((p) => (p.name === 'Tenor' ? { ...p, clefOctaveChange: -1 } : p));
    const score = buildScore(parseMusicXml(xmlOf(withClef)));
    expect(rowsOf(viewOf(score))).toEqual(EXPECTED);
    expect(compareDisplayAndPlayback(score, viewOf(score)).mismatches).toEqual([]);
  });
  it('rule 7: replacing the bass with a very different line leaves the other three voices unchanged, and the reverse', () => {
    const alien: PartSpec = { name: 'Bass', measures: [q('C6', 'D6', 'E6', 'G5'), q('A5', 'B5', 'C6', 'C6')] };
    const changed = rowsOf(viewOf(scoreOf([...TESSITURAS.slice(0, 3), alien])));
    expect(changed.slice(0, 3)).toEqual(EXPECTED.slice(0, 3));
    expect(changed[3]).toEqual(EXPECTED[3]); // the same shape, four octaves up: its own median moved with it
    const loud: PartSpec = { name: 'Soprano', measures: [q('C2', 'D2', 'E2', 'G1'), q('A1', 'B1', 'C2', 'C2')] };
    expect(rowsOf(viewOf(scoreOf([loud, ...TESSITURAS.slice(1)]))).slice(1)).toEqual(EXPECTED.slice(1));
  });
  it('simultaneous rows stay aligned and the display equals playback', () => {
    const score = scoreOf(TESSITURAS);
    const view = viewOf(score);
    for (const measure of view.measures) {
      expect(new Set(measure.rows.map((r) => r.cells.map((c) => c.beatIndex).join(','))).size).toBe(1);
    }
    const { agreement, mismatches } = compareDisplayAndPlayback(score, view);
    expect(mismatches).toEqual([]);
    expect(agreement.checkedSyllables).toBe(32);
  });
  it('the same register is shown in the standard and the compact style, tone by tone', () => {
    const { standard, compact } = registersBothStyles(viewOf(scoreOf(TESSITURAS)));
    expect(compact).toEqual(standard);
    expect(standard).toHaveLength(32);
  });
});

describe('the same phrase in every key reads the same (rule 8)', () => {
  // (degree, octave offset from the tonic octave). Semitones from the tonic: 0 2 4 7 4 2 0 -5 -1 0 4 7 12 11 0 0.
  // 16 attacks sorted: -5 -1 0 0 0 0 2 2 4 4 4 7 7 11 12 ... the 8th and 9th are 2 and 4, median 3 above the tonic, so Do = the tonic.
  const PHRASE: [number, number][] = [[1, 0], [2, 0], [3, 0], [5, 0], [3, 0], [2, 0], [1, 0], [5, -1], [7, -1], [1, 0], [3, 0], [5, 0], [1, 1], [7, 0], [1, 0], [1, 0]];
  const COMPACT = ['d:r:m:s:', 'm:r:d:s,:', 't,:d:m:s:', "d':t:d:d:"];
  const STANDARD = ['Do Re Mi Sol', 'Mi Re Do Sol,', 'Ti, Do Mi Sol', "Do' Ti Do Do"];

  /** The phrase spelled in the major key with `fifths`, the tonic written in `tonicOctave`. */
  function spelled(fifths: number, tonicOctave: number): string[] {
    const [letter, tonicAlter] = MAJOR_DO[fifths] ?? ['C', 0];
    const tonicIndex = 'CDEFGAB'.indexOf(letter);
    const tonicClass = (NATURAL[tonicIndex] ?? 0) + tonicAlter;
    return PHRASE.map(([degree, offset]) => {
      const total = tonicIndex + degree - 1;
      const index = total % 7;
      let alter = (((tonicClass + (MAJOR_OFFSETS[degree - 1] ?? 0) - (NATURAL[index] ?? 0)) % 12) + 12) % 12;
      if (alter > 6) alter -= 12;
      return `${'CDEFGAB'[index]}${alter === 1 ? '#' : alter === -1 ? 'b' : alter === 0 ? '' : '??'}${tonicOctave + offset + Math.floor(total / 7)}`;
    });
  }
  const phraseScore = (fifths: number, tonicOctave: number): Score => {
    const notes = spelled(fifths, tonicOctave);
    const measures = [0, 4, 8, 12].map((i) => q(...notes.slice(i, i + 4)));
    return scoreOf([{ name: 'Soprano', measures }], fifths);
  };

  it('the 15 major keys, tonic written in octave 3, 4 and 5: identical compact and standard text, display = playback', () => {
    let checked = 0;
    for (let fifths = -7; fifths <= 7; fifths++) {
      for (const octave of [3, 4, 5]) {
        const score = phraseScore(fifths, octave);
        const view = viewOf(score);
        expect(rowsOf(view)[0], `fifths ${fifths} octave ${octave}`).toEqual(COMPACT);
        expect(standardRows(view)[0], `fifths ${fifths} octave ${octave}`).toEqual(STANDARD);
        expect(compareDisplayAndPlayback(score, view).mismatches, `fifths ${fifths} octave ${octave}`).toEqual([]);
        checked += 1;
      }
    }
    expect(checked).toBe(45);
  });

  it('the transpose feature: every available shift of the phrase, in every starting key, keeps the text', () => {
    let shifted = 0;
    for (const fifths of [-7, -3, 0, 2, 5, 7]) {
      const original = phraseScore(fifths, 4);
      for (let shift = -6; shift <= 6; shift++) {
        const moved = transposeScore(original, shift);
        if (moved === null) continue;
        const view = viewOf(moved);
        expect(rowsOf(view)[0], `from ${fifths} shift ${shift}`).toEqual(COMPACT);
        expect(standardRows(view)[0], `from ${fifths} shift ${shift}`).toEqual(STANDARD);
        shifted += 1;
      }
    }
    expect(shifted).toBeGreaterThan(40);
  });

  it('a minor-key phrase read Do-based in the compact style keeps its marks when the key moves', () => {
    // A minor: A4 C5 E5 A5 E5 C5 A4 E4 | ... median in the A4 octave; every minor key, tonic in octave 4.
    const marksIn = (fifths: number): string[] => {
      const [letter, alter] = MINOR_DO[fifths] ?? ['A', 0];
      const tonicIndex = 'CDEFGAB'.indexOf(letter);
      const tonicClass = (NATURAL[tonicIndex] ?? 0) + alter;
      const steps: [number, number][] = [[0, 0], [2, 3], [4, 7], [0, 12], [4, 7], [2, 3], [0, 0], [4, -5]];
      const notes = steps.map(([degreeStep, semitones]) => {
        const total = tonicIndex + degreeStep;
        const index = total % 7;
        let a = (((tonicClass + semitones - (NATURAL[index] ?? 0)) % 12) + 12) % 12;
        if (a > 6) a -= 12;
        const octave = 4 + Math.floor(total / 7) + (semitones < 0 ? -1 : semitones >= 12 ? 1 : 0);
        return `${'CDEFGAB'[index]}${a === 1 ? '#' : a === -1 ? 'b' : ''}${octave}`;
      });
      return rowsOf(viewOf(scoreOf([{ name: 'Soprano', measures: [q(...notes.slice(0, 4)), q(...notes.slice(4))] }], fifths, 'minor')))[0] ?? [];
    };
    const reference = marksIn(0);
    expect(reference).toEqual(["d:moh:s:d':", "s:moh:d:s,:"]);
    for (let fifths = -7; fifths <= 7; fifths++) expect(marksIn(fifths), `minor ${fifths}`).toEqual(reference);
  });
});

describe('melodies crossing octave boundaries, short passages and equal medians (through the view)', () => {
  const compactOf = (...measures: MeasureSpec[]): string[] => rowsOf(viewOf(scoreOf([{ name: 'Soprano', measures }])))[0] ?? [];
  /** A measure of the given crotchet notes, completed with rests; the rests are dropped again from the compact text. */
  const shortOf = (...notes: string[]): string[] =>
    compactOf({ notes: [...notes.map((x) => `${x}:2`), ...Array<string>(4 - notes.length).fill('_:2')] }).map((t) => t.replace(/_:/g, ''));

  it('an arpeggio rising through three octaves: double marks at the extremes, one per octave between', () => {
    // 36 48 60 60 60 72 72 84, median 60, Do = C4.
    expect(compactOf(q('C2', 'C3', 'C4', 'C4'), q('C4', 'C5', 'C5', 'C6'))).toEqual(['d,,:d,:d:d:', "d:d':d':d'':"]);
  });
  it('a melody that wanders across the reference Do mid-phrase marks only the notes that left the octave', () => {
    // E4 F4 G4 A4 | B4 C5 B4 A4 | G4 F4 E4 D4 | C4 B3 C4 D4: sorted 59 60 60 62 62 64 64 65 | 65 67 67 69 69 71 71 72,
    // the middle two are both 65 -> median 65, Do = C4. Only B3 is below it and only C5 is above it.
    expect(compactOf(q('E4', 'F4', 'G4', 'A4'), q('B4', 'C5', 'B4', 'A4'), q('G4', 'F4', 'E4', 'D4'), q('C4', 'B3', 'C4', 'D4'))).toEqual([
      'm:f:s:l:', "t:d':t:l:", 's:f:m:r:', 'd:t,:d:r:',
    ]);
  });
  it('short passages: one note, two notes an octave apart, two notes whose mean is on a Do, a .5 median just below a Do', () => {
    expect(shortOf('G6')).toEqual(['s,:']); // 7 above C6, 5 below C7: the nearer Do is C7
    expect(shortOf('C2')).toEqual(['d:']);
    expect(shortOf('C4', 'C5')).toEqual(["d:d':"]);
    expect(shortOf('A3', 'D#4')).toEqual(['l,:ri:']);
    expect(shortOf('B3', 'C4')).toEqual(['t,:d:']); // median 59.5 is 0.5 below C4
  });
  it('equal-median candidates are resolved by the mean, not by the order of appearance', () => {
    // 48 and 72 with nothing between: mean 60 = C4. Either order gives the same marks per note.
    expect(shortOf('C3', 'C5')).toEqual(['d,:d\':']);
    expect(shortOf('C5', 'C3')).toEqual(["d':d,:"]);
    // Four notes, two middle values 60 and 64: median 62, Do = C4.
    expect(compactOf(q('C3', 'C4', 'E4', 'C6'))).toEqual(["d,:d:m:d'':"]);
    expect(compactOf(q('C6', 'E4', 'C4', 'C3'))).toEqual(["d'':m:d:d,:"]);
  });
  it('a part with only rests builds a view with rests and no marks', () => {
    const score = scoreOf([{ name: 'Soprano', measures: [{ notes: ['C5:2', '_:2', '_:2', '_:2'] }] }, { name: 'Alto', measures: [{ notes: ['_:2', '_:2', '_:2', '_:2'] }] }]);
    const view = viewOf(score);
    expect(rowsOf(view)[1]).toEqual(['_:_:_:_:']);
    expect(rowsOf(view)[0]).toEqual(['d:_:_:_:']);
  });
});

describe('chords and simultaneous SATB notes use every tone of their own part', () => {
  it('every chord tone is one attack of the median: C3 G3 C4 / E4 G4 C5 twice -> median 62, Do = C4', () => {
    const score = scoreOf([{ name: 'Soprano', measures: [{ notes: ['C3:2+G3:2+C4:2', 'E4:2+G4:2+C5:2', 'C3:2+G3:2+C4:2', 'E4:2+G4:2+C5:2'] }] }]);
    expect(partReferenceMedian(score.parts[0]!)).toBe(62);
    const view = viewOf(score);
    expect(rowsOf(view)).toEqual([["d,/s,/d:m/s/d':d,/s,/d:m/s/d':"]]);
    expect(registersBothStyles(view).standard).toEqual([-1, -1, 0, 0, 0, 1, -1, -1, 0, 0, 0, 1]);
    expect(registersBothStyles(view).compact).toEqual(registersBothStyles(view).standard);
    expect(compareDisplayAndPlayback(score, view).mismatches).toEqual([]);
  });
  it('a chord in one voice does not move the median of the voice sounding with it', () => {
    const alone = scoreOf([{ name: 'Alto', measures: [q('E4', 'F4', 'G4', 'A4')] }]);
    const withChords = scoreOf([
      { name: 'Soprano', measures: [{ notes: ['C3:2+C6:2', 'C3:2+C6:2', 'C3:2+C6:2', 'C3:2+C6:2'] }] },
      { name: 'Alto', measures: [q('E4', 'F4', 'G4', 'A4')] },
    ]);
    expect(rowsOf(viewOf(withChords))[1]).toEqual(rowsOf(viewOf(alone))[0]);
  });
});

describe('displayed notes equal playback pitch under the part-relative reference', () => {
  it('SATB fixture, tessituras, original and every key shift (tone by tone, transposition included)', () => {
    for (const base of [scoreOf(SATB)]) {
      for (let shift = -6; shift <= 6; shift++) {
        const moved = shift === 0 ? base : transposeScore(base, shift);
        if (moved === null) continue;
        const { agreement, mismatches } = compareDisplayAndPlayback(moved, viewOf(moved));
        expect(mismatches, `shift ${shift}`).toEqual([]);
        expect(agreement.checkedSyllables).toBe(64);
      }
    }
  });
  it("playback's own transposition option moves the sound, not the displayed register", () => {
    const score = scoreOf(SATB);
    const { mismatches } = compareDisplayAndPlayback(score, viewOf(score), 3);
    expect(mismatches).toEqual([]);
  });
});
