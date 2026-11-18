// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { splitRegisterMarks } from '../../music/solfa/register.ts';
import type { Score } from '../../music/types.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { buildScoreView } from '../scoreViewModel.ts';
import type { ScoreView } from '../scoreViewModel.ts';

async function viewOf(name: string): Promise<{ score: Score; view: ScoreView }> {
  const result = await loadSampleScore(name);
  if (!result.ok) throw new Error(`sample ${name} failed: ${result.error.message}`);
  return { score: result.value, view: buildScoreView(result.value, solfaForScore(result.value), DEFAULT_CONVENTIONS) };
}

function allStrings(view: ScoreView): string[] {
  const out: string[] = [view.summary.title, view.summary.key ?? '', ...view.notices.map((n) => n.text)];
  for (const m of view.measures) {
    for (const r of m.rows) {
      for (const c of r.cells) {
        for (const i of c.items) out.push(i.text, i.lyric, i.ariaLabel, i.title ?? '');
      }
    }
  }
  return out;
}

describe('bundled samples through the presentation layer', () => {
  for (const entry of SAMPLE_CATALOGUE) {
    describe(entry.name, () => {
      it('builds a view that matches the score structure', async () => {
        const { score, view } = await viewOf(entry.name);
        expect(view.summary.measureCount).toBe(score.parts[0]?.measures.length);
        expect(view.summary.parts).toHaveLength(score.parts.length);
        expect(view.measures).toHaveLength(view.summary.measureCount);
        score.parts.forEach((part, p) => {
          part.measures.forEach((measure, m) => {
            const row = view.measures[m]?.rows[p];
            expect(row?.partId).toBe(part.id);
            expect(view.measures[m]?.number).toBe(score.parts[0]?.measures[m]?.number);
            expect(row?.cells).toHaveLength(measure.beatCells.length);
          });
        });
      });

      it('has diatonic syllables, lyrics and no "So"', async () => {
        const { view } = await viewOf(entry.name);
        const items = view.measures.flatMap((m) => m.rows.flatMap((r) => r.cells.flatMap((c) => c.items)));
        const notes = items.filter((i) => i.kind === 'note');
        expect(notes.length).toBeGreaterThan(0);
        expect(notes.some((i) => i.lyric !== '')).toBe(true);
        for (const s of allStrings(view)) {
          expect(s).not.toBe('So');
          expect(s).not.toMatch(/\bSo\b/);
        }
        for (const n of notes) {
          // The syllable, without its register marks (D-058).
          if (!n.letter) expect(['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Ti']).toContain(splitRegisterMarks(n.text).base);
        }
      });
    });
  }

  it('alleluia reports G major, 4/4 and four voices', async () => {
    const { view } = await viewOf('alleluia');
    expect(view.summary.key).toBe('G major · Do = G');
    expect(view.summary.timeSignature).toBe('4/4');
    expect(view.summary.parts.map((p) => p.abbreviation)).toEqual(['S', 'A', 'T', 'B']);
  });

  it('evening-song reports F major and 3/4', async () => {
    const { view } = await viewOf('evening-song');
    expect(view.summary.key).toBe('F major · Do = F');
    expect(view.summary.timeSignature).toBe('3/4');
  });
});
