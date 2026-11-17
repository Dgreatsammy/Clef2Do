// @vitest-environment happy-dom
// Regression tests for D-048 (proposed): chord tones stay on the note event of their voice, in file
// order, and reach ties, transposition, sol-fa, the score view and playback. Self-authored fixtures.
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { runImportPipeline } from '../pipeline.ts';
import { buildScore } from '../../music/buildScore.ts';
import { transposeScore } from '../../music/transpose.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { measureXml, noteXml, partXml, restXml, scorePartXml, scoreXml, ATTRS } from './musicXmlBuilders.ts';
import type { Score, NoteEvent } from '../../music/types.ts';

const tie = (type: 'start' | 'stop'): string => `<tie type="${type}"/>`;
const tone = (step: string, extra = '', duration = 4, type = 'quarter'): string =>
  noteXml(extra, step, duration, type).replace('<note>', '<note><chord/>');
/** A chord on one beat: the first tone, then the others in the order given. */
const chord = (steps: string[], extra = ''): string =>
  noteXml(extra, steps[0] ?? 'C') + steps.slice(1).map((s) => tone(s, extra)).join('');
const build = (measures: string): Score =>
  buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measures) })));
const notes = (s: Score): NoteEvent[] =>
  (s.parts[0]?.measures ?? []).flatMap((m) => m.beatCells.flatMap((c) => c.events)).filter((e): e is NoteEvent => e.kind === 'note');
const view = (s: Score) => buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);

describe('D-048: chord tones are kept on the note event', () => {
  it('keeps every tone in file order on one voice without adding parts', () => {
    const s = build(measureXml('1', ATTRS + chord(['G', 'C', 'E']) + noteXml() + noteXml() + noteXml()));
    expect(s.parts).toHaveLength(1);
    const first = notes(s)[0];
    expect(first?.pitch.step).toBe('G');
    expect(first?.chordTones?.map((t) => t.pitch.step)).toEqual(['C', 'E']);
    expect(notes(s)).toHaveLength(4);
    expect(notes(s)[1]?.chordTones).toBeUndefined();
  });

  it('does not change the measure length', () => {
    expect(() => build(measureXml('1', ATTRS + chord(['C', 'E', 'G']) + chord(['C', 'F']) + noteXml() + noteXml()))).not.toThrow();
  });

  it('shows all tones slash-joined in file order, and a screen-reader label naming them', () => {
    const s = build(measureXml('1', ATTRS + chord(['C', 'E', 'G']) + noteXml() + noteXml() + noteXml()));
    const item = view(s).measures[0]?.rows[0]?.cells[0]?.items[0];
    expect(item?.text).toBe('Do/Mi/Sol');
    expect(item?.ariaLabel).toBe('chord of Do, Mi, Sol');
  });

  it('reports a chromatic tone in a chord as a letter name and a notice', () => {
    const sharp = noteXml('<chord/>', 'F').replace('<pitch><step>F</step>', '<pitch><step>F</step><alter>1</alter>');
    const s = build(measureXml('1', ATTRS + noteXml() + sharp + noteXml() + noteXml() + noteXml()));
    const v = view(s);
    expect(v.measures[0]?.rows[0]?.cells[0]?.items[0]?.text).toBe('Do/F♯');
    expect(v.notices.some((n) => n.kind === 'chromatic')).toBe(true);
  });

  it('plays every tone: one timeline note per tone, starting together', () => {
    const s = build(measureXml('1', ATTRS + chord(['C', 'E', 'G']) + noteXml() + noteXml() + noteXml()));
    const t = buildTimeline(s).parts[0]?.notes ?? [];
    expect(t).toHaveLength(6);
    expect(t.slice(0, 3).map((n) => n.startBeat)).toEqual([0, 0, 0]);
    expect(new Set(t.slice(0, 3).map((n) => Math.round(n.frequency))).size).toBe(3);
  });

  it('ties each tone: both tones continue across the barline', () => {
    const s = build(
      measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + chord(['C', 'E'], tie('start'))) +
        measureXml('2', chord(['C', 'E'], tie('stop')) + noteXml() + noteXml() + noteXml()),
    );
    const t = buildTimeline(s).parts[0]?.notes ?? [];
    // 3 single notes + 2 tied tones + 3 single notes
    expect(t).toHaveLength(8);
    expect(t.filter((n) => n.lengthBeats === 2)).toHaveLength(2);
    const stop = notes(s).find((n) => n.tieStop);
    expect(view(s).measures[1]?.rows[0]?.cells[0]?.items[0]?.tied).toBe(true);
    expect(stop?.chordTones?.[0]?.tieStop).toBe(true);
  });

  it('ties only the tones that carry a tie', () => {
    const s = build(
      measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + noteXml('<tie type="start"/>') + tone('E')) +
        measureXml('2', noteXml(tie('stop')) + tone('E') + noteXml() + noteXml() + noteXml()),
    );
    const t = buildTimeline(s).parts[0]?.notes ?? [];
    // the C tone is held (one note of 2 beats); the E tone is sounded again
    expect(t.filter((n) => n.lengthBeats === 2)).toHaveLength(1);
    expect(t).toHaveLength(3 + 2 + 1 + 3);
  });

  it('transposes every tone', () => {
    const s = build(measureXml('1', ATTRS + chord(['C', 'E', 'G']) + noteXml() + noteXml() + noteXml()));
    const up = transposeScore(s, 2);
    expect(up).not.toBeNull();
    const first = up === null ? undefined : notes(up)[0];
    expect(first?.pitch).toEqual({ step: 'D', alter: 0, octave: 4 });
    expect(first?.chordTones?.map((x) => x.pitch)).toEqual([
      { step: 'F', alter: 1, octave: 4 },
      { step: 'A', alter: 0, octave: 4 },
    ]);
    const freqs = buildTimeline(s, { transposeSemitones: 2 }).parts[0]?.notes.slice(0, 3).map((n) => n.frequency) ?? [];
    const base = buildTimeline(s).parts[0]?.notes.slice(0, 3).map((n) => n.frequency) ?? [];
    freqs.forEach((f, i) => expect(f / (base[i] ?? 1)).toBeCloseTo(Math.pow(2, 2 / 12), 6));
  });
});

describe('D-048: chords that cannot be kept are rejected by name', () => {
  const one = (body: string): string =>
    scoreXml({ list: scorePartXml('P1', 'Soprano'), parts: partXml('P1', measureXml('1', ATTRS + body)) });
  const code = (xml: string): unknown => (caught(() => parseMusicXml(xml)) as { code?: unknown }).code;

  it('a chord tone with nothing before it', () => {
    expect(code(one(tone('E') + noteXml() + noteXml() + noteXml()))).toBe('UNSUPPORTED_CHORD');
  });

  it('a chord tone after a rest', () => {
    expect(code(one(restXml() + tone('E') + noteXml() + noteXml() + noteXml()))).toBe('UNSUPPORTED_CHORD');
  });

  it('a chord tone that lasts longer than the note before it', () => {
    expect(code(one(noteXml() + tone('E', '', 8, 'half') + noteXml() + noteXml() + noteXml()))).toBe('UNSUPPORTED_CHORD');
  });

  it('a chord tone with a lyric', () => {
    const lyric = '<lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>';
    expect(code(one(noteXml() + tone('E', lyric) + noteXml() + noteXml() + noteXml()))).toBe('UNSUPPORTED_CHORD');
  });

  it('a chord tone after a backup', () => {
    expect(code(one(noteXml() + '<backup><duration>4</duration></backup>' + tone('E') + noteXml() + noteXml() + noteXml()))).toBe('UNSUPPORTED_CHORD');
  });

  it('names the part, measure and voice', () => {
    const e = caught(() => parseMusicXml(one(tone('E', '<voice>2</voice>')))) as { message?: string };
    expect(e.message).toContain('part P1 (Soprano), measure 1, voice 2');
  });

  it('is typed through the pipeline', async () => {
    const xml = one(noteXml() + tone('E', '', 8, 'half') + noteXml() + noteXml() + noteXml());
    const result = await runImportPipeline(new File([xml], 'c.musicxml'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('UNSUPPORTED_CHORD');
  });
});

describe('error messages: part and staff count', () => {
  it('names the part and the number of staves', () => {
    const xml = scoreXml({
      list: scorePartXml('P1', 'Piano'),
      parts: partXml('P1', measureXml('1', '<attributes><divisions>4</divisions><staves>3</staves></attributes>' + noteXml())),
    });
    const e = caught(() => parseMusicXml(xml)) as { code?: string; message?: string };
    expect(e.code).toBe('UNSUPPORTED_NOTATION');
    expect(e.message).toContain('part P1 (Piano) has 3 staves');
  });

  it('names the voice of a note with an unsupported feature', () => {
    const xml = scoreXml({
      list: scorePartXml('P1', 'Soprano'),
      parts: partXml('P1', measureXml('1', ATTRS + noteXml('<voice>2</voice><unpitched/>'))),
    });
    const e = caught(() => parseMusicXml(xml)) as { message?: string };
    expect(e.message).toContain('part P1 (Soprano), measure 1, voice 2');
  });
});
