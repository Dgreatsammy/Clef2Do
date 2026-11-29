import { describe, expect, it } from 'vitest';
import { groupIntoSystems, MEASURES_PER_SYSTEM, systemOverflows } from '../systems.ts';

describe('groupIntoSystems (D-095)', () => {
  it('is four measures per system', () => {
    expect(MEASURES_PER_SYSTEM).toBe(4);
  });

  it('breaks after every fourth measure by index and keeps the short last system', () => {
    for (let count = 0; count <= 13; count++) {
      const systems = groupIntoSystems(count);
      expect(systems.flat()).toEqual(Array.from({ length: count }, (_, i) => i));
      expect(systems).toHaveLength(Math.ceil(count / 4));
      systems.forEach((s, i) => {
        expect(s.length).toBeLessThanOrEqual(4);
        if (i < systems.length - 1) expect(s).toHaveLength(4);
      });
    }
  });

  it('counts a pickup (index 0) as one of the first four measures', () => {
    expect(groupIntoSystems(9)).toEqual([[0, 1, 2, 3], [4, 5, 6, 7], [8]]);
  });
});

describe('systemOverflows (D-095)', () => {
  it('is false when the system fits and true when it scrolls', () => {
    expect(systemOverflows(800, 800, 4, false, 16)).toBe(false);
    expect(systemOverflows(1000, 800, 4, false, 16)).toBe(true);
  });

  it('does not change its answer when the labels of the later measures are switched on', () => {
    // Three later measures gain 2rem (32px) each when labelled.
    expect(systemOverflows(800 + 96, 800, 4, true, 16)).toBe(false);
    expect(systemOverflows(900 + 96, 800, 4, true, 16)).toBe(true);
    expect(systemOverflows(900, 800, 1, true, 16)).toBe(true);
  });
});
