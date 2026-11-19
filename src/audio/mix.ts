// Part gains from solo and "my part" (D-036 item 6, amended by D-063). Pure.
import type { PartMixState } from './types.ts';

/** Gain of the other parts while one part is chosen as "my part". */
export const OTHER_PART_GAIN = 0.25;

/**
 * Solo is a multi-select: when any part is soloed, exactly the soloed parts sound, at full gain.
 * With no solo, every part sounds; when "my part" is chosen it is at full gain and the others at 0.25.
 */
export function partGains(states: PartMixState[], myPart: number | null): number[] {
  const anySolo = states.some((s) => s.soloed);
  return states.map((state, index) => {
    if (anySolo) return state.soloed ? 1 : 0;
    if (myPart === null) return 1;
    return index === myPart ? 1 : OTHER_PART_GAIN;
  });
}
