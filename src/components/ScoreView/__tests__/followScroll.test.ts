import { describe, expect, it } from 'vitest';
import { followScrollPaused, pauseFollowScroll } from '../followScroll.ts';

describe('follow-scroll pause (D-063)', () => {
  it('does not pause on its own', () => {
    expect(followScrollPaused(false)).toBe(false);
  });

  it('stays paused while the sounding cell is out of view and ends once it is in view', () => {
    pauseFollowScroll();
    expect(followScrollPaused(false)).toBe(true);
    expect(followScrollPaused(false)).toBe(true);
    expect(followScrollPaused(true)).toBe(false);
    expect(followScrollPaused(false)).toBe(false);
  });
});
