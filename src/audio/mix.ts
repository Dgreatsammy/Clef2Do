// Part gains from mute, solo and "my part" (D-036 item 6). Pure.
import type { PartMixState } from './types.ts';

/** Gain of the other parts while one part is chosen as "my part". */
export const OTHER_PART_GAIN = 0.25;

/**
 * Solo wins: when any part is soloed, only soloed parts sound, at full gain.
 * Otherwise a muted part is silent, "my part" is at full gain and the others at 0.25.
 */
export function partGains(states: PartMixState[], myPart: number | null): number[] {
  const anySolo = states.some((s) => s.soloed);
  return states.map((state, index) => {
    if (anySolo) return state.soloed ? 1 : 0;
    if (state.muted) return 0;
    if (myPart === null) return 1;
    return index === myPart ? 1 : OTHER_PART_GAIN;
  });
}
