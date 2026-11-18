// @vitest-environment happy-dom
// Compact notation (D-053 as corrected): a duration symbol belongs to the note before it, the line of a
// measure is the concatenation of one token per event, and the measure boundaries come from the score.
import { describe, it, expect } from 'vitest';
import { loadSampleScore, runImportPipeline } from '../../import/pipeline.ts';
import { decompressMxl } from '../../import/decompressMxl.ts';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { splitRegisterMarks } from '../../music/solfa/register.ts';
import { transposeScore } from '../../music/transpose.ts';
import type { Score } from '../../music/types.ts';
import {
  compactBeatTokens,
  compactColumnWidths,
  compactRowText,
  countUnsupportedDurations,
  durationSpoken,
  durationSymbols,
  parseCompactNotation,
  unsupportedNotice,
  UNSUPPORTED_RULE_TEXT,
} from '../compactNotation.ts';
import type { CompactToken, Crotchets } from '../compactNotation.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { buildScoreView } from '../scoreViewModel.ts';
import type { ScoreView, ViewCell } from '../scoreViewModel.ts';

// ---- fixtures: real MusicXML through the real importer ------------------------------------------------

const STEP: Record<string, string> = { d: 'C', r: 'D', m: 'E', f: 'F', s: 'G', l: 'A', t: 'B' };
const NAME: Record<string, string> = { d: 'Do', r: 'Re', m: 'Mi', f: 'Fa', s: 'Sol', l: 'La', t: 'Ti' };

/** [code, ticks, extra XML placed after <duration>]. Code: d r m f s l t, '_' rest, 'F#' sharp F, 's+m' chord. */
type Ev = [string, number, string?];

function noteXmlOf(code: string, ticks: number, extra: string): string {
  if (code === '_') return `<note><rest/><duration>${ticks}</duration><type>quarter</type></note>`;
  const [main, tone] = code.split('+');
  const pitch = (c: string): string => {
    const sharp = c.endsWith('#');
    const letter = sharp ? c.slice(0, -1) : c;
    const step = STEP[letter] ?? letter;
    return `<pitch><step>${step}</step>${sharp ? '<alter>1</alter>' : ''}<octave>4</octave></pitch>`;
  };
  const first = `<note>${pitch(main ?? '')}<duration>${ticks}</duration>${extra}<type>quarter</type></note>`;
  const second = tone === undefined ? '' : `<note><chord/>${pitch(tone)}<duration>${ticks}</duration><type>quarter</type></note>`;
  return first + second;
}

function scoreOf(measures: Ev[][], time: [number, number] = [4, 4], divisions = 2): Score {
  const attrs = `<attributes><divisions>${divisions}</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>${time[0]}</beats><beat-type>${time[1]}</beat-type></time></attributes>`;
  const body = measures
    .map((events, i) => measureXml(String(i + 1), (i === 0 ? attrs : '') + events.map(([c, t, x]) => noteXmlOf(c, t, x ?? '')).join('')))
    .join('');
  return buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', body) })));
}
const viewOf = (score: Score): ScoreView => buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
const rowsOf = (view: ScoreView, part = 0): ViewCell[][] => view.measures.map((m) => m.rows[part]?.cells ?? []);
const textsOf = (view: ScoreView, part = 0): string[] => rowsOf(view, part).map(compactRowText);
const tokensOf = (view: ScoreView, part = 0): CompactToken[] => rowsOf(view, part).flat().flatMap(compactBeatTokens);
const value = (c: Crotchets): number => c.num / c.den;

// ---- 1. the supplied string -------------------------------------------------------------------------------

const SUPPLIED = 's:.f.m.f.s.m.f:.m.r.m.f.r.m:.r.d.r.m.d.r:.d.t.d.r.t.d:.t.l.t.d.l.t:.l.s:s:l:d:d:t:d:-d:-';
const PER_MEASURE = ['s:.f.m.f.s.m.', 'f:.m.r.m.f.r.', 'm:.r.d.r.m.d.', 'r:.d.t.d.r.t.', 'd:.t.l.t.d.l.', 't:.l.s:s:', 'l:d:d:t:', 'd:-d:-'];
// letter, ticks (divisions 2: quaver 1, crotchet 2, dotted crotchet 3, minim 4)
const FIXTURE: Ev[][] = [
  [['s', 3], ['f', 1], ['m', 1], ['f', 1], ['s', 1], ['m', 1]],
  [['f', 3], ['m', 1], ['r', 1], ['m', 1], ['f', 1], ['r', 1]],
  [['m', 3], ['r', 1], ['d', 1], ['r', 1], ['m', 1], ['d', 1]],
  [['r', 3], ['d', 1], ['t', 1], ['d', 1], ['r', 1], ['t', 1]],
  [['d', 3], ['t', 1], ['l', 1], ['t', 1], ['d', 1], ['l', 1]],
  [['t', 3], ['l', 1], ['s', 2], ['s', 2]],
  [['l', 2], ['d', 2], ['d', 2], ['t', 2]],
  [['d', 4], ['d', 4]],
];

describe('the supplied string: eight measures of 4/4', () => {
  const view = viewOf(scoreOf(FIXTURE));

  it('is reproduced exactly, measure by measure, through the real path', () => {
    expect(view.measures.length).toBe(8);
    expect(textsOf(view)).toEqual(PER_MEASURE);
    expect(textsOf(view).join('')).toBe(SUPPLIED);
    expect(PER_MEASURE.join('')).toBe(SUPPLIED);
  });

  it('the measure structure comes from the score, not from the punctuation', () => {
    const parsed = parseCompactNotation(SUPPLIED);
    if (!parsed.ok) throw new Error(parsed.reason);
    const expected = FIXTURE.flat().map(([letter, ticks]) => ({ letter, crotchets: ticks / 2 }));
    expect(parsed.events.map((e) => ({ letter: e.letter, crotchets: value(e.crotchets) }))).toEqual(expected);
    expect(parsed.events.some((e) => e.rest)).toBe(false);
    // The fixture's groups each add up to exactly 4 crotchets; "-d" is not a boundary (m8 is "d:-" then "d:-").
    let at = 0;
    for (const group of FIXTURE) {
      const sum = parsed.events.slice(at, at + group.length).reduce((total, e) => total + value(e.crotchets), 0);
      expect(sum).toBe(4);
      at += group.length;
    }
    expect(at).toBe(parsed.events.length);
    expect(parsed.events.reduce((total, e) => total + value(e.crotchets), 0)).toBe(32);
    // The same events come out of the view, in order.
    expect(
      tokensOf(view).map((t) => ({ letter: t.letter, crotchets: value(t.crotchets) })),
    ).toEqual(expected);
  });
});

// ---- 2. the four duration patterns --------------------------------------------------------------------------

describe('the four duration symbols attach to the preceding note', () => {
  it('durationSymbols', () => {
    expect(durationSymbols({ num: 1, den: 2 })).toEqual({ text: '.', supported: true });
    expect(durationSymbols({ num: 1, den: 1 })).toEqual({ text: ':', supported: true });
    expect(durationSymbols({ num: 3, den: 2 })).toEqual({ text: ':.', supported: true });
    expect(durationSymbols({ num: 2, den: 1 })).toEqual({ text: ':-', supported: true });
    expect(durationSymbols({ num: 2, den: 4 })).toEqual({ text: '.', supported: true });
  });

  // [time signature, divisions, ticks of each note]: every pattern in every time signature, and with other divisions.
  const SIGNATURES: [string, [number, number], number][] = [
    ['4/4', [4, 4], 2],
    ['6/8', [6, 8], 2],
    ['3/4', [3, 4], 2],
    ['2/2', [2, 2], 2],
    ['3/4 with divisions 4', [3, 4], 4],
  ];
  for (const [name, time, div] of SIGNATURES) {
    const bar = (time[0] * div * 4) / time[1];
    // A measure filled with one duration; a remainder (always a crotchet or nothing) completes it.
    const fill = (unit: number): number[] => {
      const whole = Math.floor(bar / unit);
      const left = bar - whole * unit;
      return [...(Array(whole).fill(unit) as number[]), ...(left > 0 ? [left] : [])];
    };
    const cases: [string, number[], string][] = [
      ['crotchet', fill(div), ''],
      ['quaver', fill(div / 2), ''],
      ['dotted crotchet', fill(1.5 * div), ''],
      ['minim', fill(2 * div), ''],
    ];
    it(`${name}: Sol with each duration`, () => {
      for (const [label, ticks] of cases) {
        const parts = ticks.filter((t) => t > 0);
        const view = viewOf(scoreOf([parts.map((t): Ev => ['s', t])], time, div));
        const tokens = tokensOf(view);
        // A part of only G4s has median G4 = 67: C4 is 7 away and C5 is 5 away, so Do = C5 and every Sol is s, (one octave below).
        expect(tokens.map((t) => t.letter)).toEqual(parts.map(() => 's,'));
        expect(tokens.every((t) => t.supported), label).toBe(true);
        const text = textsOf(view)[0] ?? '';
        const parsed = parseCompactNotation(text);
        if (!parsed.ok) throw new Error(`${label}: ${parsed.reason}`);
        expect(parsed.events.map((e) => value(e.crotchets))).toEqual(parts.map((t) => t / div));
        expect(tokens.map((t) => value(t.crotchets))).toEqual(parts.map((t) => t / div));
        const symbol: Record<number, string> = { 0.5: '.', 1: ':', 1.5: ':.', 2: ':-' };
        expect(text).toBe(parts.map((t) => `s,${symbol[t / div] ?? '(?)'}`).join(''));
      }
    });
  }

  it('s: s. s:. s:- exactly', () => {
    const view = viewOf(scoreOf([[['s', 2], ['s', 1], ['s', 1], ['s', 3], ['s', 1]], [['s', 4], ['s', 4]]]));
    expect(textsOf(view)).toEqual(['s,:s,.s,.s,:.s,.', 's,:-s,:-']);
  });
});

// ---- 3. duration symbols between consecutive notes -----------------------------------------------------------

describe('symbols between consecutive notes', () => {
  const view = viewOf(scoreOf([[['s', 1], ['f', 2], ['m', 3], ['d', 2]], [['r', 4], ['d', 1], ['m', 3]]]));
  const expected: [string, number][] = [['s', 0.5], ['f', 1], ['m', 1.5], ['d', 1], ['r', 2], ['d', 0.5], ['m', 1.5]];

  it('writes each note with its own duration, no separators', () => {
    expect(textsOf(view)).toEqual(['s.f:m:.d:', 'r:-d.m:.']);
    expect(textsOf(view).join('')).toBe('s.f:m:.d:r:-d.m:.');
  });

  it('reads back to the same (letter, duration) list', () => {
    const parsed = parseCompactNotation(textsOf(view).join(''));
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.events.map((e) => [e.letter, value(e.crotchets)])).toEqual(expected);
  });

  it('two adjacent different durations stay separate tokens: a symbol is never shared', () => {
    const tokens = tokensOf(view);
    expect(tokens.map((t) => [t.letter, t.duration])).toEqual([['s', '.'], ['f', ':'], ['m', ':.'], ['d', ':'], ['r', ':-'], ['d', '.'], ['m', ':.']]);
  });
});

// ---- the parser never skips or guesses ---------------------------------------------------------------------------

describe('parseCompactNotation rejects what it cannot read', () => {
  it.each([
    ['.f:', 0, 'leading dot'],
    [':s', 0, 'duration with no note'],
    ['s:.:f:', 3, 'second duration group'],
    ['s:f', 3, 'note without duration'],
    ['s', 1, 'note at the end without duration'],
    ['s:x:', 2, 'unknown character'],
    ['s..', 2, 'dot after a duration'],
    ['s(1)', 1, 'bracket for a defined duration'],
    ['s(2/4)', 1, 'unreduced bracket'],
    ['s(0)', 1, 'zero bracket'],
    ['s(', 1, 'open bracket'],
  ])('%s fails at %i (%s)', (text, at) => {
    const parsed = parseCompactNotation(text);
    expect(parsed).toMatchObject({ ok: false, at });
  });

  it('reads rests and bracket fallbacks, and the empty string', () => {
    expect(parseCompactNotation('')).toEqual({ ok: true, events: [] });
    const parsed = parseCompactNotation('_(5)s(5/2)_:-');
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.events.map((e) => [e.letter, e.rest, value(e.crotchets)])).toEqual([['_', true, 5], ['s', false, 2.5], ['_', true, 2]]);
  });
});

// ---- 4. unsupported durations --------------------------------------------------------------------------------------

describe('durations the rules do not define', () => {
  it('5, 5/2, 1/4 and a triplet 1/3 show the exact length in brackets, and nothing is dropped', () => {
    const cases: [string, ReturnType<typeof scoreOf>, string, number][] = [
      ['5', scoreOf([[['s', 10]]], [5, 4]), 's,(5)', 1], // lone G4: median 67, Do = C5
      ['6', scoreOf([[['s', 12]]], [6, 4]), 's,(6)', 1],
      ['5/2', scoreOf([[['s', 5], ['f', 3]]]), 's(5/2)f:.', 1], // G4 F4: median 66 = tie, Do = C4
      ['1/4', scoreOf([[['s', 1], ['f', 3], ['m', 4], ['r', 8]]], [4, 4], 4), 's(1/4)f(3/4)m:r:-', 2],
      ['1/3', scoreOf([[['d', 1], ['r', 1], ['m', 1], ['s', 9]]], [4, 4], 3), 'd(1/3)r(1/3)m(1/3)s:-:', 3],
    ];
    for (const [label, score, text, count] of cases) {
      const view = viewOf(score);
      expect(textsOf(view)[0], label).toBe(text);
      const tokens = tokensOf(view);
      expect(tokens.filter((t) => !t.supported).length, label).toBe(count);
      expect(tokens.every((t) => t.letter.length > 0)).toBe(true);
      expect(countUnsupportedDurations(view), label).toBe(count);
      expect(tokens.length, label).toBe(score.parts[0]?.measures[0]?.beatCells.flatMap((c) => c.events).length);
      // Fallbacks read back exactly.
      const parsed = parseCompactNotation(text);
      if (!parsed.ok) throw new Error(parsed.reason);
      expect(parsed.events.map((e) => value(e.crotchets))).toEqual(tokens.map((t) => value(t.crotchets)));
    }
  });

  it('a measure whose notes are all supported counts zero', () => {
    expect(countUnsupportedDurations(viewOf(scoreOf(FIXTURE)))).toBe(0);
  });

  it('counts across every part, and the wording is a plain notice', () => {
    expect(unsupportedNotice(2)).toBe(
      '2 notes or rests have a duration the compact notation does not define (shown as (5) = 5 crotchets). Switch to Standard notation to see them as beats.',
    );
    expect(durationSpoken({ num: 5, den: 1 })).toBe(
      'duration of 5 crotchets; the compact notation rules define only 1/2, 1, 1 1/2, 2, 3 and 4 crotchets',
    );
    expect(durationSpoken({ num: 3, den: 1 })).toBe('3 crotchets');
    expect(durationSpoken({ num: 4, den: 1 })).toBe('4 crotchets');
    expect(durationSpoken({ num: 3, den: 2 })).toBe('1 and a half crotchets');
  });
});

// ---- 5. rests, held, unresolved, chords, ties, letter names ----------------------------------------------------------

describe('rests and other tokens', () => {
  it('a whole-bar prelude rest is _:-:-; other rests carry their own duration', () => {
    expect(textsOf(viewOf(scoreOf([[['_', 8]], [['s', 8]]])))[0]).toBe('_:-:-');
    const view = viewOf(scoreOf([[['_', 2], ['_', 1], ['_', 1], ['_', 3], ['_', 1]], [['_', 4], ['s', 4]]]));
    expect(textsOf(view)).toEqual(['_:_._._:._.', '_:-s,:-']); // the lone G4 reads s, (median 67, Do = C5)
    expect(tokensOf(view).every((t) => t.kind === 'rest' || t.letter === 's,')).toBe(true);
  });

  it('a rest between notes', () => {
    expect(textsOf(viewOf(scoreOf([[['s', 2], ['_', 2], ['m', 2], ['d', 2]]])))[0]).toBe('s:_:m:d:');
  });

  it('a rest that begins in an earlier beat draws no second token', () => {
    const view = viewOf(scoreOf([[['_', 8]]]));
    const cells = rowsOf(view)[0] ?? [];
    expect(cells.map((c) => c.kind)).toEqual(['rest', 'rest', 'rest', 'rest']);
    expect(cells.map((c) => compactBeatTokens(c).length)).toEqual([1, 0, 0, 0]);
  });

  it('an implied rest (D-044) is a rest token', () => {
    const TYPES: Record<number, string> = { 4: 'quarter', 8: 'half', 16: 'whole' };
    const n = (step: string, d: number, tie: string, voice: string): string =>
      `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${d}</duration>${tie}<voice>${voice}</voice><type>${TYPES[d] ?? 'quarter'}</type></note>`;
    const r = (d: number, voice: string): string => `<note><rest/><duration>${d}</duration><voice>${voice}</voice><type>${TYPES[d] ?? 'quarter'}</type></note>`;
    const attrs = '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
    const m1 = n('E', 8, '', '1') + r(8, '1') + '<backup><duration>16</duration></backup>' + n('C', 8, '<tie type="start"/>', '2') + '<forward><duration>8</duration></forward>';
    const m2 = n('E', 16, '', '1') + '<backup><duration>16</duration></backup>' + n('C', 16, '<tie type="stop"/>', '2');
    const body = measureXml('1', attrs + m1) + measureXml('2', m2);
    const score = buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano Alto'), parts: partXml('P1', body) })));
    const events = score.parts[1]?.measures[0]?.beatCells.flatMap((c) => c.events) ?? [];
    expect(events.map((e) => (e.kind === 'rest' ? `rest${e.implied === true ? '*' : ''}` : e.kind))).toEqual(['note', 'rest*']);
    const view = viewOf(score);
    expect(textsOf(view, 1)[0]).toBe('d:-_:-');
    expect(tokensOf(view, 1).map((t) => t.kind)).toEqual(['note', 'rest', 'note']);
  });

  it('unresolved time keeps ? and carries no duration symbol', () => {
    const body =
      measureXml(
        '1',
        '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' +
          '<note><pitch><step>E</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>' +
          '<backup><duration>16</duration></backup>' +
          '<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type></note>' +
          '<forward><duration>8</duration></forward>',
      );
    const score = buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano Alto'), parts: partXml('P1', body) })));
    const view = viewOf(score);
    const unresolved = tokensOf(view, 1).filter((t) => t.kind === 'unresolved');
    expect(unresolved.length).toBeGreaterThan(0);
    expect(unresolved.every((t) => t.letter === '?' && t.duration === '')).toBe(true);
    expect(textsOf(view, 1)[0]).toMatch(/^d:-\?+$/);
  });

  it('a held cell has no token; the long note carries the whole duration', () => {
    const cells = rowsOf(viewOf(scoreOf([[['s', 8]]])))[0] ?? [];
    expect(cells.map((c) => c.kind)).toEqual(['notes', 'held', 'held', 'held']);
    expect(cells.map((c) => compactBeatTokens(c).length)).toEqual([1, 0, 0, 0]);
    expect(compactRowText(cells)).toBe('s,:-:-'); // lone G4: Do = C5
  });

  it('a chord joins its tones with a slash, then one duration', () => {
    expect(textsOf(viewOf(scoreOf([[['s+m', 2], ['d+m', 2], ['f', 4]]])))[0]).toBe('s/m:d/m:f:-');
  });

  it('a tie-stop note is its own token with its own duration and keeps the tied label', () => {
    const view = viewOf(scoreOf([[['s', 2, '<tie type="start"/>'], ['s', 4, '<tie type="stop"/>'], ['f', 2]]]));
    expect(textsOf(view)[0]).toBe('s:s:-f:');
    const items = rowsOf(view)[0]?.flatMap((c) => c.items) ?? [];
    expect(items.map((i) => i.tied)).toEqual([false, true, false]);
  });

  // EDITED (D-054): a chromatic note used to be shown as its letter name (F♯); the compact style now shows the approved syllable.
  it('a chromatic note shows its approved syllable (F♯ in C major = fi), then its duration', () => {
    expect(textsOf(viewOf(scoreOf([[['F#', 2], ['s', 2], ['F#', 4]]])))[0]).toBe('fi:s:fi:-');
  });
});

// ---- 6. comparison with the original score ------------------------------------------------------------------------------

interface AuditStats {
  rows: number;
  tokens: number;
  skippedUnresolved: number;
}

/**
 * Walks every part and measure of the Score and the compact tokens of the same view, and checks
 * lengths, beat positions, letters, durations and counts against the Score's own events.
 */
function audit(score: Score, view: ScoreView, label: string): AuditStats {
  const stats: AuditStats = { rows: 0, tokens: 0, skippedUnresolved: 0 };
  const before = JSON.stringify(view);
  score.parts.forEach((part) => {
    part.measures.forEach((measure, m) => {
      const row = view.measures[m]?.rows.find((r) => r.partId === part.id);
      if (row === undefined) throw new Error(`${label}: no row for ${part.id} measure ${m + 1}`);
      stats.rows += 1;
      const where = `${label} ${part.id} m${measure.number}`;
      const div = measure.divisionsPerQuarter;
      const events = measure.beatCells.flatMap((c) => c.events).filter((e) => e.kind !== 'unresolved');
      const hasUnresolved = measure.beatCells.some((c) => c.events.some((e) => e.kind === 'unresolved'));
      const barCrotchets = (measure.timeSignature.beats * 4) / measure.timeSignature.beatType;
      const beatCount = measure.beatCells.length;
      const beatLength = barCrotchets / beatCount;

      // Tokens in time order with the cell they are drawn in.
      let at = 0;
      const placed: { token: CompactToken; cell: number; start: number }[] = [];
      for (const cell of row.cells) {
        for (const token of compactBeatTokens(cell)) {
          placed.push({ token, cell: cell.beatIndex, start: at });
          if (token.kind !== 'unresolved') at += value(token.crotchets);
        }
      }
      const real = placed.filter((x) => x.token.kind === 'note' || x.token.kind === 'rest');
      stats.tokens += real.length;

      // (d) one token per note or rest event, (c) same kind and same duration as the event.
      expect(real.length, `${where}: token count`).toBe(events.length);
      real.forEach(({ token, cell, start }, i) => {
        const event = events[i];
        if (event === undefined) return;
        expect(token.kind, where).toBe(event.kind);
        expect(value(token.crotchets), `${where}: duration`).toBeCloseTo(event.durationTicks / div, 9);
        expect(token.supported).toBe(durationSymbols(token.crotchets).supported);
        // (b) the token is drawn in the beat cell where its event starts.
        if (!hasUnresolved) {
          expect(start + 1e-9, `${where}: token ${i} starts in its cell`).toBeGreaterThanOrEqual(cell * beatLength);
          expect(start, `${where}: token ${i} starts before the next cell`).toBeLessThan((cell + 1) * beatLength + 1e-9);
        }
      });

      // (a) the row adds up to the measure (or, in a pickup, to what the events add up to).
      const total = real.reduce((sum, x) => sum + value(x.token.crotchets), 0);
      const eventTotal = events.reduce((sum, e) => sum + e.durationTicks / div, 0);
      expect(total, `${where}: sum of tokens`).toBeCloseTo(eventTotal, 9);
      if (hasUnresolved) stats.skippedUnresolved += 1;
      else if (!measure.isImplicit) expect(total, `${where}: measure length`).toBeCloseTo(barCrotchets, 9);

      // (c) letters match the standard text of the same item, one for one.
      row.cells.flatMap((c) => c.items).filter((i) => i.kind === 'note').forEach((item) => {
        // EDITED (D-054): a standard letter name (chromatic or minor-key note) is now an approved compact syllable, or
        // stays a letter name when it has none. A standard solfa name still maps one for one. Pitch-level checks are in compactChromatic.test.ts.
        const std = item.text.split('/');
        const compact = item.compact.split('/');
        expect(compact.length).toBe(std.length);
        std.forEach((stdTone, k) => {
          // EDITED (D-058): both styles carry the same register marks; the names are compared without them.
          const { base: s, marks: stdMarks } = splitRegisterMarks(stdTone);
          const { base: c, marks: compactMarks } = splitRegisterMarks(compact[k] ?? '');
          expect(compactMarks, `${where}: register marks agree between the styles`).toBe(stdMarks);
          const short = Object.keys(NAME).find((key) => NAME[key] === s);
          if (short !== undefined) expect(c).toBe(short);
          else expect(c === s || /^(d|r|m|f|s|l|t|de|ri|fi|se|le|moh|loh|toh)$/.test(c)).toBe(true);
        });
      });
    });
  });
  // (e) one view serves both styles: reading the compact tokens changes nothing in it.
  expect(JSON.stringify(view)).toBe(before);
  return stats;
}

describe('compact tokens agree with the original score', () => {
  for (const entry of SAMPLE_CATALOGUE) {
    it(`${entry.name}: original and transposed`, async () => {
      const loaded = await loadSampleScore(entry.name);
      if (!loaded.ok) throw new Error(loaded.error.message);
      const view = viewOf(loaded.value);
      const stats = audit(loaded.value, view, entry.name);
      expect(stats.tokens).toBeGreaterThan(0);
      const moved = transposeScore(loaded.value, 2);
      if (moved !== null) {
        const movedView = viewOf(moved);
        audit(moved, movedView, `${entry.name} +2`);
        // Transposing changes pitches only: durations and counts are the same.
        expect(tokensOf(movedView).map((t) => [t.kind, t.duration])).toEqual(tokensOf(view).map((t) => [t.kind, t.duration]));
      }
    });
  }

  it('both styles read one view object', () => {
    const view = viewOf(scoreOf(FIXTURE));
    const cells = view.measures[0]?.rows[0]?.cells;
    expect(compactRowText(cells ?? [])).toBe(PER_MEASURE[0]);
    expect(view.measures[0]?.rows[0]?.cells).toBe(cells);
    expect(cells?.map((c) => c.items.map((i) => i.text).join(' '))).toEqual(['Sol', 'Fa', 'Mi Fa', 'Sol Mi']);
  });
});

// Real files: skipped when the corpus is absent. Paths can be overridden by environment variable.
interface NodeFs {
  existsSync: (p: string) => boolean;
  readFileSync: (p: string) => Uint8Array & { buffer: ArrayBuffer; byteOffset: number; byteLength: number; toString: (enc: string) => string };
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const env = import.meta.env as Record<string, string | undefined>;
const CORPUS = env.SOLFA_COMPACT_CORPUS_DIR ?? '/nonexistent-corpus';
const REAL: [string, string][] = [
  ['B001', env.SOLFA_COMPACT_B001 ?? `${CORPUS}/bach/B001.musicxml`],
  ['B097', env.SOLFA_COMPACT_B097 ?? `${CORPUS}/bach/B097.musicxml`],
  ['Carol of the Bells', env.SOLFA_COMPACT_CAROL ?? `${CORPUS}/mt/Carol_of_the_Bells.mxl`],
  ['Das Blümchen Wunderhold (OpenScore Lieder)', env.SOLFA_COMPACT_LIEDER ?? `${CORPUS}/lieder/111f58d114a8.mxl`],
];

const extendedSeen: Record<string, number> = {};

describe('compact tokens agree with real files', () => {
  for (const [name, path] of REAL) {
    it.skipIf(!fs.existsSync(path))(`${name}`, { timeout: 120_000 }, async () => {
      const bytes = fs.readFileSync(path);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      if (path.endsWith('.mxl')) expect((await decompressMxl(buffer)).length).toBeGreaterThan(0);
      const result = await runImportPipeline(new File([buffer], path.slice(path.lastIndexOf('/') + 1)));
      if (!result.ok) throw new Error(`${name}: ${result.error.message}`);
      const view = viewOf(result.value);
      const stats = audit(result.value, view, name);
      expect(stats.tokens).toBeGreaterThan(0);
      // 3 and 4 crotchets are defined now: never the bracket fallback, and drawn as :-: and :-:-.
      const longs = tokensOf(view, 0).concat(...view.measures[0]?.rows.slice(1).map((_, k) => tokensOf(view, k + 1)) ?? []);
      for (const t of longs) {
        if (t.kind === 'unresolved') continue;
        const v = value(t.crotchets);
        if (v === 3 || v === 4) {
          expect(t.supported).toBe(true);
          expect(t.duration).toBe(v === 3 ? ':-:' : ':-:-');
          extendedSeen[name] = (extendedSeen[name] ?? 0) + 1;
        }
      }
      const moved = transposeScore(result.value, 2);
      if (moved !== null) audit(moved, viewOf(moved), `${name} +2`);
    });
  }

  it.skipIf(!REAL.some(([, path]) => fs.existsSync(path)))('the real files exercise :-: or :-:- at least once', () => {
    expect(Object.values(extendedSeen).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
});

describe('compactColumnWidths', () => {
  it('gives every part the same width per beat, wide enough for the widest beat', () => {
    const score = scoreOf([[['s', 3], ['f', 1], ['m', 1], ['f', 1], ['s', 1], ['m', 1]]]);
    const wide = viewOf(score).measures[0]?.rows[0]?.cells ?? [];
    const narrow = viewOf(scoreOf([[['d', 4], ['m', 4]]])).measures[0]?.rows[0]?.cells ?? [];
    const widths = compactColumnWidths([wide, narrow]);
    expect(widths.length).toBe(4);
    expect(widths[2] ?? 0).toBeGreaterThan(widths[1] ?? 99);
    // Never narrower than the same beat alone.
    expect(widths[0]).toBeGreaterThanOrEqual(compactColumnWidths([wide])[0] ?? 0);
  });
});

// ---- extended durations: ':-:' (3 crotchets) and ':-:-' (4 crotchets), approved by the owner (D-053) --------

const six: [string, Crotchets][] = [
  ['.', { num: 1, den: 2 }],
  [':', { num: 1, den: 1 }],
  [':.', { num: 3, den: 2 }],
  [':-', { num: 2, den: 1 }],
  [':-:', { num: 3, den: 1 }],
  [':-:-', { num: 4, den: 1 }],
];
const pairs = (text: string): [string, number][] => {
  const parsed = parseCompactNotation(text);
  if (!parsed.ok) throw new Error(`${parsed.at}: ${parsed.reason}`);
  return parsed.events.map((e) => [e.letter, value(e.crotchets)]);
};

describe('extended durations: formatting', () => {
  it('durationSymbols gives the exact texts, supported, for the six patterns only', () => {
    for (const [text, c] of six) expect(durationSymbols(c)).toEqual({ text, supported: true });
    expect(durationSymbols({ num: 6, den: 2 })).toEqual({ text: ':-:', supported: true });
    expect(durationSymbols({ num: 8, den: 2 })).toEqual({ text: ':-:-', supported: true });
    expect(durationSymbols({ num: 5, den: 1 })).toEqual({ text: '(5)', supported: false });
    expect(durationSymbols({ num: 5, den: 2 })).toEqual({ text: '(5/2)', supported: false });
    expect(durationSymbols({ num: 6, den: 1 })).toEqual({ text: '(6)', supported: false });
    expect(durationSymbols({ num: 7, den: 2 })).toEqual({ text: '(7/2)', supported: false });
    expect(durationSymbols({ num: 1, den: 4 })).toEqual({ text: '(1/4)', supported: false });
    expect(durationSymbols({ num: 1, den: 3 })).toEqual({ text: '(1/3)', supported: false });
  });

  for (const div of [1, 2, 4]) {
    it(`divisions ${div}: 3 and 4 crotchets in 4/4, 3/4, 2/2 and 6/8 are absolute crotchets`, () => {
      const cases: [string, [number, number], number, string][] = [
        ['4/4', [4, 4], 3, 's:-:r:'],
        // A lone G4 (no other note in the part) has median 67, so Do = C5 and it reads s, ; G4 with D4 has median 64.5, Do = C4.
        ['4/4', [4, 4], 4, 's,:-:-'],
        ['3/4', [3, 4], 3, 's,:-:'],
        ['2/2', [2, 2], 4, 's,:-:-'],
        ['2/2', [2, 2], 3, 's:-:r:'],
        ['6/8', [6, 8], 3, 's,:-:'],
      ];
      for (const [name, time, crotchets, text] of cases) {
        const bar = (time[0] * 4) / time[1];
        const events: Ev[] = [['s', crotchets * div]];
        if (bar > crotchets) events.push(['r', (bar - crotchets) * div]);
        const view = viewOf(scoreOf([events], time, div));
        expect(textsOf(view)[0], `${name} ${crotchets}`).toBe(text);
        expect(tokensOf(view)[0]?.supported).toBe(true);
        expect(countUnsupportedDurations(view)).toBe(0);
      }
    });
  }

  it('rests, chords and ties keep their own marks and take the new durations', () => {
    const view = viewOf(
      scoreOf([
        [['_', 6], ['s', 2]],
        [['_', 8]],
        [['s+m', 6], ['d', 2]],
        [['s', 6, '<tie type="start"/>'], ['s', 2, '<tie type="stop"/>']],
        [['s', 8, '<tie type="start"/>']],
        [['s', 8, '<tie type="stop"/>']],
      ]),
    );
    // One part, six measures. Attacks (tie continuations excluded): G4 | G4 E4 C4 | G4 | G4: sorted 60 64 67 67 67 67, median 67,
    // so Do = C5 (C4 is 7 away, C5 is 5 away): G4 = s, E4 = m, C4 = d, .
    expect(textsOf(view)).toEqual(['_:-:s,:', '_:-:-', 's,/m,:-:d,:', 's,:-:s,:', 's,:-:-', 's,:-:-']);
    const items = rowsOf(view).flat().flatMap((c) => c.items);
    expect(items.filter((i) => i.tied).length).toBe(2);
    expect(countUnsupportedDurations(view)).toBe(0);
    expect(durationSpoken({ num: 3, den: 1 })).toBe('3 crotchets');
  });
});

describe('extended durations: parsing', () => {
  it('reads each new pattern alone, and rests', () => {
    expect(pairs('s:-:')).toEqual([['s', 3]]);
    expect(pairs('s:-:-')).toEqual([['s', 4]]);
    expect(pairs('d:-:-')).toEqual([['d', 4]]);
    expect(pairs('_:-:')).toEqual([['_', 3]]);
    expect(pairs('_:-:-')).toEqual([['_', 4]]);
    const rest = parseCompactNotation('_:-:-');
    expect(rest.ok && rest.events[0]?.rest).toBe(true);
  });

  it('matches longest first: the group is never split into shorter patterns', () => {
    expect(pairs('s:-:-d:')).toEqual([['s', 4], ['d', 1]]);
    expect(pairs('s:-:d:')).toEqual([['s', 3], ['d', 1]]);
    expect(pairs('s:-d:')).toEqual([['s', 2], ['d', 1]]);
    expect(pairs('s:-:-s:-:')).toEqual([['s', 4], ['s', 3]]);
    expect(pairs('s:-:_:-:-')).toEqual([['s', 3], ['_', 4]]);
    expect(pairs('s:.d:-:')).toEqual([['s', 1.5], ['d', 3]]);
  });

  it('every pattern round-trips format -> parse with the same crotchets', () => {
    for (const [text, c] of six) {
      expect(durationSymbols(c).text).toBe(text);
      expect(pairs(`m${text}`)).toEqual([['m', value(c)]]);
      expect(pairs(`m${text}r${text}`)).toEqual([['m', value(c)], ['r', value(c)]]);
    }
  });

  it('never guesses or skips: a leftover symbol is an error at its own index', () => {
    // ':-:' then '.' has no note before the dot.
    expect(parseCompactNotation('s:-:.')).toMatchObject({ ok: false, at: 4 });
    // ':-:-' then ':' has no note before the colon.
    expect(parseCompactNotation('s:-:-:')).toMatchObject({ ok: false, at: 5 });
    // ':-:-' then ':-' : the second group starts at index 5.
    expect(parseCompactNotation('s:-:-:-')).toMatchObject({ ok: false, at: 5 });
    expect(parseCompactNotation('s:-:-.')).toMatchObject({ ok: false, at: 5 });
    expect(parseCompactNotation('s:-::')).toMatchObject({ ok: false, at: 4 });
    expect(parseCompactNotation(':-:')).toMatchObject({ ok: false, at: 0 });
    expect(parseCompactNotation(':-:-')).toMatchObject({ ok: false, at: 0 });
    expect(parseCompactNotation('d:s:-:x')).toMatchObject({ ok: false, at: 6 });
    // Brackets for the now-supported 3 and 4 are refused; 5 and 5/2 are still accepted as brackets.
    expect(parseCompactNotation('s(3)')).toMatchObject({ ok: false, at: 1 });
    expect(parseCompactNotation('s(4)')).toMatchObject({ ok: false, at: 1 });
    expect(pairs('s(5)d(5/2)')).toEqual([['s', 5], ['d', 2.5]]);
  });
});

describe('extended durations: sequences from real events through the real path', () => {
  // 4/4, divisions 2: every measure adds up to exactly 8 ticks = 4 crotchets.
  const MEASURES: Ev[][] = [
    [['m', 6], ['r', 2]], //                 m:-:r:
    [['d', 8]], //                           d:-:-
    [['s', 1], ['f', 1], ['m', 6]], //       s.f.m:-:
    [['l', 2], ['t', 6]], //                 l:t:-:
    [['s', 6], ['_', 2]], //                 s:-:_:
    [['_', 8]], //                           _:-:-
  ];
  const TEXTS = ['m:-:r:', 'd:-:-', 's.f.m:-:', 'l:t:-:', 's:-:_:', '_:-:-'];
  const view = viewOf(scoreOf(MEASURES));

  it('has the exact text per measure and concatenated, with no boundary glyph', () => {
    expect(textsOf(view)).toEqual(TEXTS);
    const joined = textsOf(view).join('');
    expect(joined).toBe('m:-:r:d:-:-s.f.m:-:l:t:-:s:-:_:_:-:-');
    expect(joined).toContain('m:-:r:d:-:-');
    expect(/[^drmfslt_:.-]/.test(joined)).toBe(false);
    expect(countUnsupportedDurations(view)).toBe(0);
  });

  it('reads back the same events, and each measure alone sums to 4 crotchets', () => {
    const all = parseCompactNotation(textsOf(view).join(''));
    if (!all.ok) throw new Error(all.reason);
    expect(all.events.map((e) => [e.letter, value(e.crotchets)])).toEqual(
      tokensOf(view).map((t) => [t.kind === 'rest' ? '_' : t.letter, value(t.crotchets)]),
    );
    const perMeasure = TEXTS.map((t) => pairs(t).reduce((sum, [, v]) => sum + v, 0));
    expect(perMeasure).toEqual([4, 4, 4, 4, 4, 4]);
    expect(all.events.reduce((sum, e) => sum + value(e.crotchets), 0)).toBe(24);
  });

  it('the split into measures is the score\'s: the symbols alone do not mark where a measure ends', () => {
    // Re-bar the same events into 3/4 + 3/4 ... : "m:-:" fills a 3/4 bar by itself, "r:" starts the next.
    const rebarred = viewOf(scoreOf([[['m', 6]], [['r', 2], ['d', 4]], [['s', 6]], [['l', 6]]], [3, 4], 2));
    expect(textsOf(rebarred)).toEqual(['m:-:', 'r:d:-', 's:-:', 'l:-:']);
    // Same letters and symbols as one run give the same events: the text carries no boundary.
    expect(pairs(textsOf(rebarred).join(''))).toEqual([['m', 3], ['r', 1], ['d', 2], ['s', 3], ['l', 3]]);
    expect(rebarred.measures.length).toBe(4);
    expect(view.measures.length).toBe(6);
  });
});

describe('unsupported durations still use the bracket fallback', () => {
  it('5, 6, 5/2, 7/2, 1/4 and 1/3 are shown exactly, counted and never dropped', () => {
    const cases: [string, Score, string, number][] = [
      ['5', scoreOf([[['s', 10]]], [5, 4]), 's,(5)', 1],
      ['6', scoreOf([[['s', 12]]], [6, 4]), 's,(6)', 1],
      ['5/2', scoreOf([[['s', 5], ['f', 3]]]), 's(5/2)f:.', 1],
      ['7/2', scoreOf([[['s', 7], ['f', 1]]]), 's(7/2)f.', 1],
      ['1/4', scoreOf([[['s', 1], ['f', 3], ['m', 4], ['r', 8]]], [4, 4], 4), 's(1/4)f(3/4)m:r:-', 2],
      ['1/3', scoreOf([[['d', 1], ['r', 1], ['m', 1], ['s', 9]]], [4, 4], 3), 'd(1/3)r(1/3)m(1/3)s:-:', 3],
    ];
    for (const [label, score, text, count] of cases) {
      const view = viewOf(score);
      expect(textsOf(view)[0], label).toBe(text);
      expect(countUnsupportedDurations(view), label).toBe(count);
      expect(tokensOf(view).filter((t) => !t.supported).length, label).toBe(count);
    }
    expect(unsupportedNotice(1)).toContain('1 note or rest has a duration');
    expect(UNSUPPORTED_RULE_TEXT).toContain('1/2, 1, 1 1/2, 2, 3 and 4 crotchets');
  });
});

describe('bundled samples use the new patterns', () => {
  const sample = async (name: string): Promise<ScoreView> => {
    const loaded = await loadSampleScore(name);
    if (!loaded.ok) throw new Error(loaded.error.message);
    return viewOf(loaded.value);
  };

  it('Alleluia measure 8 reads m:-:- and Evening Song measure 3 contains s,:-:', async () => {
    const alleluia = await sample('alleluia');
    const evening = await sample('evening-song');
    expect(textsOf(alleluia)[7]).toContain('m:-:-');
    expect(textsOf(evening)[2]).toContain('s,:-:'); // soprano median 72: Do = F5, so C5 is s,
    expect(countUnsupportedDurations(alleluia)).toBe(0);
    expect(countUnsupportedDurations(evening)).toBe(0);
    for (const view of [alleluia, evening]) expect(tokensOf(view).some((t) => /\(/.test(t.duration))).toBe(false);
  });
});
