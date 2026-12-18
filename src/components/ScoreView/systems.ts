/** Measures per line of the compact sol-fa view (D-095). */
export const MEASURES_PER_SYSTEM = 4

/**
 * Groups measure indices 0..count-1 into systems of `size` consecutive measures, by index.
 * The pickup (index 0) counts as one of the first system's measures; the last system may be shorter.
 */
export function groupIntoSystems(count: number, size: number = MEASURES_PER_SYSTEM): number[][] {
  const systems: number[][] = []
  for (let start = 0; start < count; start += size) {
    const system: number[] = []
    for (let i = start; i < Math.min(count, start + size); i += 1) system.push(i)
    systems.push(system)
  }
  return systems
}

/** The screens on which a system holds as many measures as fit (D-095 amendment); the same width as the phone CSS. `screen and` keeps a print
 * media evaluation from ever selecting the phone path (print always uses four per line). */
/** Sent on window when a page that was hidden is shown again, so a score view can refit before the scroll position is restored. */
export const PAGE_SHOWN_EVENT = 'clef2do:page-shown'

export const PHONE_QUERY = 'screen and (max-width: 39.99rem)'

/**
 * Phone layout (D-095 amendment): the sizes of consecutive systems, filling each system with measures while their
 * natural widths plus the gaps fit in `available`, at most `max` per system and at least one (a measure is never split;
 * one that is wider than the box scrolls sideways inside its own system). Widths and `available` use the same unit.
 */
export function fitSystemSizes(widths: readonly number[], available: number, gap: number, max: number = MEASURES_PER_SYSTEM): number[] {
  const sizes: number[] = []
  let count = 0
  let used = 0
  for (const width of widths) {
    const next = used + (count === 0 ? 0 : gap) + width
    if (count > 0 && (count >= max || next > available + 0.5)) {
      sizes.push(count)
      count = 0
      used = 0
    }
    used = used + (count === 0 ? 0 : gap) + width
    count += 1
  }
  if (count > 0) sizes.push(count)
  return sizes
}

/** Consecutive measure indices cut into systems of the given sizes. */
export function groupBySizes(sizes: readonly number[]): number[][] {
  const systems: number[][] = []
  let start = 0
  for (const size of sizes) {
    systems.push(Array.from({ length: size }, (_, i) => start + i))
    start += size
  }
  return systems
}

/** Width of the row labels a measure gains when its labels are shown (2rem, D-095), in rem. */
export const LABEL_WIDTH_REM = 2

/**
 * True when a system is wider than its box without the labels of its later measures, so it scrolls sideways and every
 * measure keeps its labels. The width the system has without those labels is derived from the measured one, so the
 * answer does not change when the labels are switched on (no flicker).
 */
export function systemOverflows(scrollWidth: number, clientWidth: number, measureCount: number, labelled: boolean, rem: number): boolean {
  const labelsWidth = labelled ? Math.max(0, measureCount - 1) * LABEL_WIDTH_REM * rem : 0
  return scrollWidth - labelsWidth > clientWidth + 1
}
