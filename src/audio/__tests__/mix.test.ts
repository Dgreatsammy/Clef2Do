import { describe, it, expect } from 'vitest';
import { partGains } from '../mix.ts';
import type { PartMixState } from '../types.ts';

const off: PartMixState = { soloed: false };
const solo: PartMixState = { soloed: true };

describe('partGains', () => {
  it('plays every part at full gain by default', () => {
    expect(partGains([off, off, off, off], null)).toEqual([1, 1, 1, 1]);
  });

  it('lets only soloed parts sound when any part is soloed', () => {
    expect(partGains([off, solo, off, solo], null)).toEqual([0, 1, 0, 1]);
  });

  it('plays my part at full gain and the others at one quarter', () => {
    expect(partGains([off, off, off, off], 2)).toEqual([0.25, 0.25, 1, 0.25]);
  });

  it('ignores my part levels while a solo is active', () => {
    expect(partGains([off, solo, off], 0)).toEqual([0, 1, 0]);
  });

  it('plays exactly the soloed parts for every combination of four solo flags', () => {
    for (let mask = 0; mask < 16; mask += 1) {
      const states = [0, 1, 2, 3].map((i): PartMixState => ({ soloed: (mask & (1 << i)) !== 0 }));
      const expected = mask === 0 ? [1, 1, 1, 1] : states.map((s) => (s.soloed ? 1 : 0));
      expect(partGains(states, null)).toEqual(expected);
      // "My part" only matters while nothing is soloed.
      if (mask !== 0) expect(partGains(states, 2)).toEqual(expected);
    }
  });

  it('restores my part levels once every solo is cleared', () => {
    expect(partGains([solo, off, off], 1)).toEqual([1, 0, 0]);
    expect(partGains([off, off, off], 1)).toEqual([0.25, 1, 0.25]);
  });

  it('returns an empty list for no parts', () => {
    expect(partGains([], null)).toEqual([]);
  });
});
