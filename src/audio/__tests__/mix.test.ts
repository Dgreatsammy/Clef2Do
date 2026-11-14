import { describe, it, expect } from 'vitest';
import { partGains } from '../mix.ts';
import type { PartMixState } from '../types.ts';

const off: PartMixState = { muted: false, soloed: false };
const muted: PartMixState = { muted: true, soloed: false };
const solo: PartMixState = { muted: false, soloed: true };

describe('partGains', () => {
  it('plays every part at full gain by default', () => {
    expect(partGains([off, off, off, off], null)).toEqual([1, 1, 1, 1]);
  });

  it('silences muted parts', () => {
    expect(partGains([off, muted, off, muted], null)).toEqual([1, 0, 1, 0]);
  });

  it('lets only soloed parts sound when any part is soloed', () => {
    expect(partGains([off, solo, off, solo], null)).toEqual([0, 1, 0, 1]);
  });

  it('lets solo win over mute', () => {
    expect(partGains([{ muted: true, soloed: true }, off], null)).toEqual([1, 0]);
  });

  it('plays my part at full gain and the others at one quarter', () => {
    expect(partGains([off, off, off, off], 2)).toEqual([0.25, 0.25, 1, 0.25]);
  });

  it('keeps muted parts silent while my part is chosen', () => {
    expect(partGains([off, muted, off], 0)).toEqual([1, 0, 0.25]);
    expect(partGains([muted, off, off], 0)).toEqual([0, 0.25, 0.25]);
  });

  it('ignores my part levels while a solo is active', () => {
    expect(partGains([off, solo, off], 0)).toEqual([0, 1, 0]);
  });

  it('returns an empty list for no parts', () => {
    expect(partGains([], null)).toEqual([]);
  });
});
