// @vitest-environment happy-dom
// Octave-aware sol-fa (D-058) through the real pipeline: MusicXML -> parseMusicXml -> buildScore -> solfaForScore ->
// buildScoreView -> both notation styles -> playback timeline. Expected strings are written BY HAND from the rule:
// the unmarked register is the tonic octave that begins on the tonic letter in scientific octave 4; ' = octave up, , = octave down.
// The fixtures are CONSTRUCTED for these tests. They are not any hymn's arrangement.
import { afterEach, describe, expect, it } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import { compactSolfaForPitch, solfaForPitch } from '../../music/solfa/convert.ts';
import { registerMarks } from '../../music/solfa/register.ts';
import { transposeScore } from '../../music/transpose.ts';
import type { KeySignature, Pitch, Score } from '../../music/types.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { compactBeatTokens, compactColumnWidths, compactRowText, parseCompactNotation } from '../compactNotation.ts';
import type { ScoreView } from '../scoreViewModel.ts';
import { mountScoreView, viewOf } from './compactFixtures.ts';
import { compareDisplayAndPlayback } from './registerAgreement.ts';
import { ACCIDENTAL, MAJOR_DO, MINOR_DO, SYL, midiOfDisplayed, oracleTone } from './registerOracle.ts';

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

/** C major, four 4/4 measures of crotchets. Soprano reaches d', the bass reaches s,, and d,,; the tenor is written in a treble-8vb clef. */
const SATB: PartSpec[] = [
  { name: 'Soprano', measures: [q('E4', 'F4', 'G4', 'A4'), q('B4', 'C5', 'D5', 'C5'), q('B4', 'A4', 'G4', 'F4'), q('E4', 'D4', 'C4', 'G3')] },
  { name: 'Alto', measures: [q('C4', 'D4', 'E4', 'F4'), q('G4', 'A4', 'B4', 'A4'), q('G4', 'F4', 'E4', 'D4'), q('C4', 'B3', 'A3', 'G3')] },
  { name: 'Tenor', measures: [q('G3', 'A3', 'B3', 'C4'), q('D4', 'E4', 'D4', 'C4'), q('B3', 'C4', 'D4', 'E4'), q('C4', 'D4', 'E4', 'G3')] },
  { name: 'Bass', measures: [q('C3', 'D3', 'E3', 'F3'), q('G3', 'A3', 'G3', 'E3'), q('G2', 'A2', 'B2', 'C3'), q('G2', 'C3', 'G2', 'C2')] },
];
// Hand-computed: Do = C4. Soprano m4 ends on G3 = s,; bass m3 starts on G2 = s,, ; bass m4 ends on C2 = d,,, .
const SATB_COMPACT = [
  ['m:f:s:l:', "t:d':r':d':", "t:l:s:f:", 'm:r:d:s,:'],
  ['d:r:m:f:', 's:l:t:l:', 's:f:m:r:', 'd:t,:l,:s,:'],
  ['s,:l,:t,:d:', 'r:m:r:d:', 't,:d:r:m:', 'd:r:m:s,:'],
  ['d,:r,:m,:f,:', 's,:l,:s,:m,:', 's,,:l,,:t,,:d,:', 's,,:d,:s,,:d,,:'],
];
const SATB_STANDARD = [
  ['Mi Fa Sol La', "Ti Do' Re' Do'", 'Ti La Sol Fa', 'Mi Re Do Sol,'],
  ['Do Re Mi Fa', 'Sol La Ti La', 'Sol Fa Mi Re', 'Do Ti, La, Sol,'],
  ['Sol, La, Ti, Do', 'Re Mi Re Do', 'Ti, Do Re Mi', 'Do Re Mi Sol,'],
  ['Do, Re, Mi, Fa,', 'Sol, La, Sol, Mi,', 'Sol,, La,, Ti,, Do,', 'Sol,, Do, Sol,, Do,,'],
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
    // A token with two marks is wider than the same syllable without them.
    const widthsOf = (note: string): number[] => compactColumnWidths([viewOf(scoreOf([{ name: 'Soprano', measures: [q(note, note, note, note)] }])).measures[0]?.rows[0]?.cells ?? []]);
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
      expect(labels.some((t) => t.startsWith('Do, upper octave'))).toBe(true);
      expect(labels.some((t) => t.startsWith('Sol, two octaves down'))).toBe(true);
      expect(labels.some((t) => t.startsWith('Do, three octaves down') || t.startsWith('Do, two octaves down'))).toBe(true);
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

describe('key shifts (transposeScore): degrees are kept, the register follows the new tonic octave', () => {
  const score = scoreOf(SATB);

  it('C to B-flat (-2): Do = Bb4, so the soprano line that sat in the tonic octave now sits partly below it', () => {
    const moved = transposeScore(score, -2);
    if (moved === null) throw new Error('shift not available');
    const view = viewOf(moved);
    // Hand-computed, see the derivation in the D-058 notes: notes are the C-major ones moved down a tone; Do = Bb4.
    expect(rowsOf(view)).toEqual([
      ['m,:f,:s,:l,:', 't,:d:r:d:', 't,:l,:s,:f,:', 'm,:r,:d,:s,,:'],
      ['d,:r,:m,:f,:', 's,:l,:t,:l,:', 's,:f,:m,:r,:', 'd,:t,,:l,,:s,,:'],
      ['s,,:l,,:t,,:d,:', 'r,:m,:r,:d,:', 't,,:d,:r,:m,:', 'd,:r,:m,:s,,:'],
      ['d,,:r,,:m,,:f,,:', 's,,:l,,:s,,:m,,:', 's,,,:l,,,:t,,,:d,,:', 's,,,:d,,:s,,,:d,,,:'],
    ]);
    // Same tones, one tone lower, so the playback is the original minus 2 semitones, and display still equals playback.
    expect(compareDisplayAndPlayback(moved, view).mismatches).toEqual([]);
    const before = buildTimeline(score).parts[0]?.notes.map((n) => n.frequency) ?? [];
    const after = buildTimeline(moved).parts[0]?.notes.map((n) => n.frequency) ?? [];
    after.forEach((f, i) => expect(f / (before[i] ?? 1)).toBeCloseTo(Math.pow(2, -2 / 12), 9));
  });

  it('every available shift keeps display and playback in agreement, and degrees equal the original', () => {
    const degrees = (v: ScoreView): string[][] => rowsOf(v).map((r) => r.map((t) => t.replace(/[',]/g, '')));
    const original = degrees(viewOf(score));
    for (let shift = -6; shift <= 6; shift++) {
      const moved = transposeScore(score, shift);
      if (moved === null) continue;
      const view = viewOf(moved);
      expect(degrees(view), `shift ${shift}`).toEqual(original);
      expect(compareDisplayAndPlayback(moved, view).mismatches, `shift ${shift}`).toEqual([]);
    }
  });

  it('crossing the B/C reference boundary moves the marks (documented consequence of the fixed reference)', () => {
    const one = scoreOf([{ name: 'Soprano', measures: [q('C4', 'D4', 'E4', 'C4')] }]);
    const marksAfter = (shift: number): string => {
      const moved = transposeScore(one, shift);
      if (moved === null) throw new Error('shift');
      return rowsOf(viewOf(moved))[0]?.[0] ?? '';
    };
    expect(marksAfter(0)).toBe('d:r:m:d:');
    expect(marksAfter(1)).toBe('d:r:m:d:'); // D-flat major: Db4 Eb4 F4 Db4, Do = Db4
    expect(marksAfter(2)).toBe('d:r:m:d:'); // D major: D4 E4 F#4 D4, Do = D4
    expect(marksAfter(5)).toBe('d:r:m:d:'); // F major: F4 G4 A4 F4, Do = F4
    // Moving down puts the tonic letter's octave 4 above the melody: G3 A3 B3 G3 is below G4, and so on.
    expect(marksAfter(-1)).toBe('d,:r,:m,:d,:'); // B major: B3 C#4 D#4 B3, Do = B4
    expect(marksAfter(-2)).toBe('d,:r,:m,:d,:'); // B-flat major: Bb3 C4 D4 Bb3, Do = Bb4
    expect(marksAfter(-5)).toBe('d,:r,:m,:d,:'); // G major: G3 A3 B3 G3, Do = G4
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
  it('G4 is Sol in C major and Do in G major; D4 is Re then Sol, (below G4)', () => {
    const score = scoreOf([
      { name: 'Soprano', measures: [q('G4', 'D4', 'G4', 'D5'), { key: { fifths: 1, mode: 'major' }, notes: ['G4:2', 'D4:2', 'G4:2', 'D5:2'] }] },
    ]);
    const view = viewOf(score);
    expect(rowsOf(view)).toEqual([["s:r:s:r':", 'd:s,:d:s:']]);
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

  it('B-flat clarinet without <diatonic>, written in D major: it sounds in C major, Do = C4', () => {
    const score = scoreOf([{ name: 'Clarinet in Bb', transpose: { chromatic: -2 }, measures: [q('D4', 'D5', 'F#4', 'F#5')] }], 2);
    const view = viewOf(score);
    // Written key D major (Do = D4): degrees d d m m. It sounds in C major (Do = C4): C4 C5 E4 E5, so d d' m m'.
    expect(rowsOf(view)).toEqual([["d:d':m:m':"]]);
    expect(compareDisplayAndPlayback(score, view).mismatches).toEqual([]);
  });

  it('tenor written an octave up (octave-change -1): written G4 sounds G3 = s,; written C5 sounds C4 = d', () => {
    const score = scoreOf([{ name: 'Tenor', clefOctaveChange: -1, transpose: { diatonic: 0, chromatic: 0, octaveChange: -1 }, measures: [q('G4', 'A4', 'B4', 'C5')] }]);
    const view = viewOf(score);
    expect(rowsOf(view)).toEqual([['s,:l,:t,:d:']]);
    expect(compareDisplayAndPlayback(score, view).mismatches).toEqual([]);
  });
});

// ---- 5. samples: hand-checked first chords, and display == playback for original and transposed -------------------

describe('bundled samples', () => {
  it('alleluia first chord (G major, Do = G4): B4 m, G4 d, D4 s, , G3 d,', async () => {
    const loaded = await loadSampleScore('alleluia');
    if (!loaded.ok) throw new Error(loaded.error.message);
    const view = viewOf(loaded.value);
    const firstBeat = view.measures[0]?.rows.map((r) => compactBeatTokens(r.cells[0]!).map((t) => t.letter).join(''));
    expect(firstBeat).toEqual(['m', 'd', 's,', 'd,']);
  });
  it('evening-song first chord (F major, Do = F4): A4 m, F4 d, C4 s, , F3 d,', async () => {
    const loaded = await loadSampleScore('evening-song');
    if (!loaded.ok) throw new Error(loaded.error.message);
    const view = viewOf(loaded.value);
    const firstBeat = view.measures[0]?.rows.map((r) => compactBeatTokens(r.cells[0]!).map((t) => t.letter).join(''));
    expect(firstBeat).toEqual(['m', 'd', 's,', 'd,']);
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
  it('compact: text, register and sounding pitch for 15 major + 15 minor keys x 7 letters x 5 alterations x octaves 1..7', () => {
    let checked = 0;
    for (const mode of ['major', 'minor'] as const) {
      for (let fifths = -7; fifths <= 7; fifths++) {
        const key: KeySignature = { fifths, mode };
        for (const step of ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const) {
          for (const alter of [-2, -1, 0, 1, 2]) {
            for (let octave = 1; octave <= 7; octave++) {
              const pitch: Pitch = { step, alter, octave };
              const got = compactSolfaForPitch(pitch, key);
              const want = oracleTone(step, alter, octave, fifths, mode);
              if (got.kind === 'microtonal') throw new Error('integer alter cannot be microtonal');
              expect(got.register, `${mode} ${fifths} ${step}${alter}/${octave}`).toBe(want.register);
              const text = got.kind === 'syllable' ? got.syllable : `${step}${ACCIDENTAL[alter]}`;
              expect(text + registerMarks(got.register), `${mode} ${fifths} ${step}${alter}/${octave}`).toBe(want.text);
              if (got.kind === 'syllable') {
                // The displayed syllable and marks stand for exactly the pitch that was written.
                expect(midiOfDisplayed(got.syllable, got.register, fifths, mode), `${mode} ${fifths} ${step}${alter}/${octave}`).toBe(want.soundingMidi);
              }
              checked += 1;
            }
          }
        }
      }
    }
    expect(checked).toBe(2 * 15 * 7 * 5 * 7);
  });

  it('standard engine: the major keys agree with the oracle; minor keys show letters with their own register', () => {
    for (let fifths = -7; fifths <= 7; fifths++) {
      for (const step of ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const) {
        for (let octave = 1; octave <= 7; octave++) {
          for (const alter of [-1, 0, 1]) {
            const major = solfaForPitch({ step, alter, octave }, { fifths, mode: 'major' });
            if (major.kind === 'degree') expect(major.register).toBe(oracleTone(step, alter, octave, fifths, 'major').register);
            const minor = solfaForPitch({ step, alter, octave }, { fifths, mode: 'minor' });
            expect(minor).toMatchObject({ kind: 'unsupported', reason: 'minor-key', register: oracleTone(step, alter, octave, fifths, 'minor').standardRegister });
          }
        }
      }
    }
  });

  it('the oracle itself: its tonic tables are the 15 major and 15 minor keys and every syllable is one of the 15', () => {
    expect(Object.keys(MAJOR_DO)).toHaveLength(15);
    expect(Object.keys(MINOR_DO)).toHaveLength(15);
    expect(SYL).toEqual(['d', 'r', 'm', 'f', 's', 'l', 't']);
  });
});
