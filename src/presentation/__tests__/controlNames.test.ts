// @vitest-environment happy-dom
// The playback controls name a voice Soprano, Alto, Tenor or Bass exactly when its sol-fa row label is S, A, T or B.
import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../../audio/timeline.ts';
import { partGains } from '../../audio/mix.ts';
import type { PartMixState } from '../../audio/types.ts';
import { fixtureScore, viewOf } from './compactFixtures.ts';
import { closedScore, namedParts } from './controlNameFixtures.ts';

const names = (s: Parameters<typeof viewOf>[0]): string[] => viewOf(s).summary.parts.map((p) => p.controlName);
const labels = (s: Parameters<typeof viewOf>[0]): string[] => viewOf(s).summary.parts.map((p) => p.abbreviation);

describe('controlName', () => {
  it('names the four voices of a closed score Soprano, Alto, Tenor, Bass', () => {
    expect(names(closedScore())).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    expect(labels(closedScore())).toEqual(['S', 'A', 'T', 'B']);
  });

  it('names the parts of an open score from its part names', () => {
    const s = fixtureScore([[['C5:8']], [['G4:8']], [['E3:8']], [['C3:8']]]);
    expect(names(s)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
  });

  it('names the voices of shared staves called "Soprano/Alto" and "Tenor/Bass"', () => {
    expect(names(closedScore(['Soprano/Alto', 'Tenor/Bass']))).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
  });

  it('keeps source names where no SATB role is established', () => {
    expect(names(closedScore(['Violin', 'Cello']))).toEqual([
      'Violin (staff 1), voice 1',
      'Violin (staff 1), voice 2',
      'Cello (staff 2), voice 1',
      'Cello (staff 2), voice 2',
    ]);
    expect(names(namedParts(['Flute', 'Oboe']))).toEqual(['Flute', 'Oboe']);
    expect(names(closedScore(['Solo/Descant', 'Tenor/Bass']))).toEqual(['Solo/Descant (staff 1), voice 1', 'Solo/Descant (staff 1), voice 2', 'Tenor', 'Bass']);
  });

  it('uses the same identity as the sol-fa row label, and playback follows it', () => {
    const score = closedScore();
    const view = viewOf(score);
    const timeline = buildTimeline(score);
    const hz = timeline.parts.map((p) => Math.round(p.notes[0]?.frequency ?? 0));
    const expectedHz: Record<string, number> = { Soprano: 659, Alto: 523, Tenor: 165, Bass: 131 };
    const rowLabelOf: Record<string, string> = { Soprano: 'S', Alto: 'A', Tenor: 'T', Bass: 'B' };
    view.summary.parts.forEach((part, index) => {
      expect(part.abbreviation).toBe(rowLabelOf[part.controlName]);
      const states: PartMixState[] = view.summary.parts.map((_, i) => ({ soloed: i === index }));
      const gains = partGains(states, null);
      timeline.parts.forEach((pt, i) => {
        if (gains[i] === 1) expect(Math.round(pt.notes[0]?.frequency ?? 0)).toBe(expectedHz[part.controlName]);
      });
      expect(gains.filter((g) => g === 1)).toHaveLength(1);
      expect(gains[index]).toBe(1);
      expect(hz[index]).toBe(expectedHz[part.controlName]);
      // Clearing the solo restores every voice.
      expect(partGains(states.map(() => ({ soloed: false })), null)).toEqual([1, 1, 1, 1]);
    });
  });
});
