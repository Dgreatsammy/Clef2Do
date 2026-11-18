// @vitest-environment happy-dom
// Compact SATB: each voice is its own row with its own label and durations; simultaneous events share a beat
// column; "/" joins only the tones of a chord inside ONE voice (D-048). Separate parts never merge into "d/m".
import { afterEach, describe, expect, it } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts';
import { compactBeatTokens, compactColumnWidths, compactRowText } from '../compactNotation.ts';
import { fixtureView, mountScoreView, viewOf } from './compactFixtures.ts';

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
});

describe('bundled samples: four separate voice rows', () => {
  for (const entry of SAMPLE_CATALOGUE) {
    it(`${entry.name}: S A T B rows in every measure, no merged text, shared columns`, async () => {
      const loaded = await loadSampleScore(entry.name);
      if (!loaded.ok) throw new Error(loaded.error.message);
      const view = viewOf(loaded.value);
      for (const measure of view.measures) {
        expect(measure.rows.map((r) => r.label)).toEqual(['S', 'A', 'T', 'B']);
        expect(measure.rows.map((r) => r.voice)).toEqual(['S', 'A', 'T', 'B']);
        expect(measure.rows.map((r) => r.fullName)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
        // Same beat grid in every row, so simultaneous events are in the same column.
        const beats = measure.rows.map((r) => r.cells.map((c) => c.beatIndex));
        for (const b of beats) expect(b).toEqual(beats[0]);
        const widths = compactColumnWidths(measure.rows.map((r) => r.cells));
        expect(widths.length).toBe(beats[0]?.length);
        measure.rows.forEach((r) => r.cells.forEach((cell, k) => expect(widths[k]).toBeGreaterThanOrEqual(compactColumnWidths([[cell]])[0] ?? 0)));
        // No chords in these scores: no row may contain a slash.
        for (const row of measure.rows) expect(compactRowText(row.cells)).not.toContain('/');
      }
      expect(new Set(view.measures.flatMap((m) => m.rows.map((r) => r.partId))).size).toBe(4);
    });

    it(`${entry.name}: in the DOM every row of a measure has the same column template`, async () => {
      const loaded = await loadSampleScore(entry.name);
      if (!loaded.ok) throw new Error(loaded.error.message);
      const mounted = mountScoreView(viewOf(loaded.value), 'compact');
      unmount = mounted.unmount;
      for (const block of mounted.container.querySelectorAll('ol.measures > li.measure')) {
        const lists = [...block.querySelectorAll('ul.row__cells')];
        expect(lists.length).toBe(4);
        const templates = lists.map((l) => (l as HTMLElement).style.gridTemplateColumns);
        expect(templates[0]).not.toBe('');
        for (const t of templates) expect(t).toBe(templates[0]);
      }
    });
  }
});

describe('durations are independent per voice', () => {
  // The bass is written in octave 3: its own median is C3, so its reference Do is C3 and its tokens are unmarked (D-058, Option B).
  // The soprano is only G4s: median 67, C4 is 7 away and C5 is 5 away, so its Do = C5 and its Sol reads s, (nearest-tonic rule).
  // 4/4, divisions 2. S holds 3 crotchets then 1; A moves every crotchet; T has a rest; B has a minim and two crotchets.
  const view = fixtureView([
    [['G4:6', 'G4:2']],
    [['E4:2', 'E4:2', 'F4:2', 'E4:2']],
    [['C4:2', '_:2', 'C4:4']],
    [['C3:4', 'G3:2', 'C3:2']],
  ]);
  const row = (p: number): string => compactRowText(view.measures[0]?.rows[p]?.cells ?? []);

  it('each row has its own tokens and durations', () => {
    expect([0, 1, 2, 3].map(row)).toEqual(['s,:-:s,:', 'm:m:f:m:', 'd:_:d:-', 'd:-s:d:']);
    expect(view.measures[0]?.rows.map((r) => r.label)).toEqual(['S', 'A', 'T', 'B']);
  });

  it('no "/" is made from separate parts, even when they sound the same note together', () => {
    for (const p of [0, 1, 2, 3]) expect(row(p)).not.toContain('/');
    const same = fixtureView([[['C4:8']], [['C4:8']]]);
    expect(same.measures[0]?.rows.map((r) => compactRowText(r.cells))).toEqual(['d:-:-', 'd:-:-']);
  });

  it('simultaneous events are in the same beat cell column; held cells draw nothing', () => {
    const rows = view.measures[0]?.rows ?? [];
    const starts = (p: number): number[] => (rows[p]?.cells ?? []).flatMap((c) => (compactBeatTokens(c).length > 0 ? [c.beatIndex] : []));
    expect(starts(0)).toEqual([0, 3]);
    expect(starts(1)).toEqual([0, 1, 2, 3]);
    expect(starts(2)).toEqual([0, 1, 2]);
    expect(starts(3)).toEqual([0, 2, 3]);
    // Every voice sounds on beat 0: the column is shared.
    expect(rows.every((r) => compactBeatTokens(r.cells[0] ?? { beatIndex: 0, kind: 'empty', items: [], separator: '' }).length === 1)).toBe(true);
  });

  it('in the DOM the soprano long note is one token and the other voices keep their own', () => {
    const mounted = mountScoreView(view, 'compact');
    unmount = mounted.unmount;
    const lists = [...mounted.container.querySelectorAll('ul.row__cells')];
    expect(lists.map((l) => [...l.querySelectorAll('.note__text')].map((n) => n.textContent).join(''))).toEqual(['s,:-:s,:', 'm:m:f:m:', 'd:_:d:-', 'd:-s:d:']);
    expect(lists.map((l) => l.querySelectorAll('li.beat').length)).toEqual([4, 4, 4, 4]);
  });
});

describe('a chord inside one voice still joins its tones with "/"', () => {
  it('s/m: in one row, other rows untouched', () => {
    const view = fixtureView([[['G4:2+E4:2', 'C4:6']], [['C4:8']]]);
    expect(view.measures[0]?.rows.map((r) => compactRowText(r.cells))).toEqual(['s/m:d:-:', 'd:-:-']);
  });
});
