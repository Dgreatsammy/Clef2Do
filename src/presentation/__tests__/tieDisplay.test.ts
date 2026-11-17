// @vitest-environment happy-dom
// The "tied" label agrees with playback (music/ties.ts, D-036 item 3): a note is shown as tied only
// when the timeline holds it on from the previous note. A rest, unresolved time (D-044), an untied
// note or a different pitch before a tie-stop ends the chain; the note is then sounded again and
// shown without the label.
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { loadSampleScore, runImportPipeline } from '../../import/pipeline.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { continuesTie } from '../../music/ties.ts';
import { transposeScore } from '../../music/transpose.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { ATTRS, measureXml, partXml, scorePartXml, scoreXml } from '../../import/__tests__/musicXmlBuilders.ts';
import type { NoteEvent, Score } from '../../music/types.ts';

const TYPES: Record<number, string> = { 4: 'quarter', 8: 'half', 16: 'whole' };
const n = (step: string, d: number, tie: '' | 'start' | 'stop' | 'both' = '', voice = '1'): string => {
  const ties = tie === '' ? '' : tie === 'both' ? '<tie type="stop"/><tie type="start"/>' : `<tie type="${tie}"/>`;
  return `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${d}</duration>${ties}<voice>${voice}</voice><type>${TYPES[d] ?? 'quarter'}</type></note>`;
};
const r = (d: number, voice = '1'): string => `<note><rest/><duration>${d}</duration><voice>${voice}</voice><type>${TYPES[d] ?? 'quarter'}</type></note>`;
const back = (d: number): string => `<backup><duration>${d}</duration></backup>`;
const fwd = (d: number): string => `<forward><duration>${d}</duration></forward>`;

function score(name: string, measures: string[]): Score {
  const body = measures.map((m, i) => measureXml(String(i + 1), (i === 0 ? ATTRS : '') + m)).join('');
  return buildScore(parseMusicXml(scoreXml({ list: scorePartXml('P1', name), parts: partXml('P1', body) })));
}
const view = (s: Score): ReturnType<typeof buildScoreView> => buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);

/** [text, tied] of every note item of row `p`, in order. */
function shown(s: Score, p = 0): [string, boolean][] {
  return view(s).measures.flatMap((m) => m.rows[p]?.cells.flatMap((c) => c.items) ?? []).filter((i) => i.kind === 'note').map((i) => [i.text, i.tied]);
}
/** [start beat, length in beats] of every sounding note of part `p`. */
const sounding = (s: Score, p = 0): [number, number][] => (buildTimeline(s).parts[p]?.notes ?? []).map((x) => [x.startBeat, x.lengthBeats]);

describe('tied label follows playback (single part)', () => {
  it('a tie across the barline at the same pitch: shown tied, one sounding note', () => {
    const s = score('Soprano', [r(8) + n('C', 8, 'start'), n('C', 8, 'stop') + r(8)]);
    expect(shown(s)).toEqual([['Do', false], ['Do', true]]);
    expect(sounding(s)).toEqual([[2, 4]]);
  });

  it('a chain of three tied notes: the second and third are shown tied, one sounding note', () => {
    const s = score('Soprano', [n('C', 8, 'start') + n('C', 8, 'both'), n('C', 16, 'stop')]);
    expect(shown(s)).toEqual([['Do', false], ['Do', true], ['Do', true]]);
    expect(sounding(s)).toEqual([[0, 8]]);
  });

  it('a written rest between the tie start and the tie stop: not shown tied, sounded again', () => {
    const s = score('Soprano', [n('C', 8, 'start') + r(8), n('C', 16, 'stop')]);
    expect(shown(s)).toEqual([['Do', false], ['Do', false]]);
    expect(sounding(s)).toEqual([[0, 2], [4, 4]]);
  });

  it('a tie stop after a note without a tie start: not shown tied, sounded again', () => {
    const s = score('Soprano', [n('C', 8) + n('C', 8, 'stop'), n('D', 16)]);
    expect(shown(s)).toEqual([['Do', false], ['Do', false], ['Re', false]]);
    expect(sounding(s)).toEqual([[0, 2], [2, 2], [4, 4]]);
  });

  it('a tie stop at a different pitch: not shown tied, sounded again', () => {
    const s = score('Soprano', [n('C', 8) + n('D', 8, 'start'), n('E', 16, 'stop')]);
    expect(shown(s)).toEqual([['Do', false], ['Re', false], ['Mi', false]]);
    expect(sounding(s)).toEqual([[0, 2], [2, 2], [4, 4]]);
  });

  it('a tie start with nothing after it shows no label and sounds once', () => {
    const s = score('Soprano', [n('C', 16, 'start')]);
    expect(shown(s)).toEqual([['Do', false]]);
    expect(sounding(s)).toEqual([[0, 4]]);
  });

  it('the label survives transposition, because the rule compares the notes of the same score', () => {
    const s = score('Soprano', [r(8) + n('C', 8, 'start'), n('C', 8, 'stop') + n('C', 8, 'stop')]);
    const moved = transposeScore(s, 2);
    expect(moved === null ? null : shown(moved).map(([, t]) => t)).toEqual([false, true, false]);
  });
});

describe('tied label follows playback (shared staff, D-044)', () => {
  it('a tie in voice 2 into unresolved time: not shown tied, sounded again after the gap', () => {
    const m1 = n('E', 16, '', '1') + back(16) + n('C', 8, 'start', '2') + fwd(8);
    const m2 = n('E', 16, '', '1') + back(16) + n('C', 16, 'stop', '2');
    const s = score('Soprano Alto', [m1, m2]);
    expect(shown(s, 1)).toEqual([['Do', false], ['Do', false]]);
    expect(sounding(s, 1)).toEqual([[0, 2], [4, 4]]);
  });

  it('a tie in voice 2 into an implied rest: not shown tied, sounded again after the rest', () => {
    const m1 = n('E', 8, '', '1') + r(8, '1') + back(16) + n('C', 8, 'start', '2') + fwd(8);
    const m2 = n('E', 16, '', '1') + back(16) + n('C', 16, 'stop', '2');
    const s = score('Soprano Alto', [m1, m2]);
    expect(s.parts[1]?.measures[0]?.beatCells.flatMap((c) => c.events).map((e) => (e.kind === 'rest' ? `rest${e.implied === true ? '*' : ''}` : e.kind))).toEqual(['note', 'rest*']);
    expect(shown(s, 1)).toEqual([['Do', false], ['Do', false]]);
    expect(sounding(s, 1)).toEqual([[0, 2], [4, 4]]);
  });

  it('a tie in voice 2 across the barline with no gap: shown tied, one sounding note', () => {
    const m1 = n('E', 16, '', '1') + back(16) + r(8, '2') + n('C', 8, 'start', '2');
    const m2 = n('E', 16, '', '1') + back(16) + n('C', 8, 'stop', '2') + r(8, '2');
    const s = score('Soprano Alto', [m1, m2]);
    expect(shown(s, 1)).toEqual([['Do', false], ['Do', true]]);
    expect(sounding(s, 1)).toEqual([[2, 4]]);
  });
});

/** Every note shown as tied is one that playback holds on, and the reverse: counts must match. */
function agrees(s: Score): void {
  const v = view(s);
  const t = buildTimeline(s);
  s.parts.forEach((part, p) => {
    const notes = part.measures.flatMap((m) => m.beatCells.flatMap((c) => c.events)).filter((e): e is NoteEvent => e.kind === 'note');
    const tiedShown = v.measures.flatMap((m) => m.rows[p]?.cells.flatMap((c) => c.items) ?? []).filter((i) => i.kind === 'note' && i.tied).length;
    const heldOn = notes.length - (t.parts[p]?.notes.length ?? 0);
    expect(tiedShown, part.id).toBe(heldOn);
  });
}

describe('display and playback agree on every bundled and fixture score', () => {
  it('both samples', async () => {
    for (const entry of SAMPLE_CATALOGUE) {
      const result = await loadSampleScore(entry.name);
      expect(result.ok).toBe(true);
      if (result.ok) agrees(result.value);
    }
  });

  it('the closed-score fixtures, including the four-voice hark-style score with a cross-barline tie', async () => {
    const spec = 'node:fs';
    const fs = (await import(/* @vite-ignore */ spec)) as { readFileSync: (p: string, e: string) => string };
    const dir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../import/__tests__/fixtures`;
    for (const f of ['alleluia-closed-score.musicxml', 'evening-song-closed-score.musicxml', 'hark-style-closed-score.musicxml']) {
      const result = await runImportPipeline(new File([fs.readFileSync(`${dir}/${f}`, 'utf8')], f));
      expect(result.ok, f).toBe(true);
      if (result.ok) agrees(result.value);
    }
  });

  it('continuesTie needs a preceding tie-start note at the same pitch', () => {
    const note = (o: Partial<NoteEvent>): NoteEvent => ({
      kind: 'note', pitch: { step: 'C', alter: 0, octave: 4 }, durationTicks: 4, durationType: 'quarter', dotCount: 0,
      tieStart: false, tieStop: false, lyrics: [], ...o,
    });
    const stop = note({ tieStop: true });
    expect(continuesTie(note({ tieStart: true }), stop)).toBe(true);
    expect(continuesTie(null, stop)).toBe(false);
    expect(continuesTie(note({}), stop)).toBe(false);
    expect(continuesTie(note({ tieStart: true, pitch: { step: 'C', alter: 1, octave: 4 } }), stop)).toBe(false);
    expect(continuesTie({ kind: 'rest', durationTicks: 4, durationType: 'quarter', dotCount: 0 }, stop)).toBe(false);
    expect(continuesTie({ kind: 'unresolved', durationTicks: 4, durationType: 'quarter', dotCount: 0 }, stop)).toBe(false);
    expect(continuesTie(note({ tieStart: true }), note({}))).toBe(false);
  });
});
