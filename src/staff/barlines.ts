// Barlines between measures (FEAT-003). Pure TypeScript.
import { classifyBarline, endingSpans, measureBars } from '../presentation/scoreViewModel.ts';
import type { ViewBar, ViewMeasure } from '../presentation/scoreViewModel.ts';
import type { Measure } from '../music/types.ts';

export type BarKind = 'single' | 'double' | 'final' | 'heavy' | 'dashed' | 'dotted' | 'none' | 'repeat-start' | 'repeat-end' | 'repeat-both';

/** The drawn kind of one classified barline. */
export function barKind(bar: ViewBar): BarKind {
  switch (bar.kind) {
    case 'repeat-start':
      return 'repeat-start';
    case 'repeat-end':
    case 'repeat-end-final':
      return 'repeat-end';
    case 'double':
      return 'double';
    case 'final':
      return 'final';
    case 'single':
      return 'single';
    case 'other':
      switch (bar.style) {
        case 'dashed':
          return 'dashed';
        case 'dotted':
          return 'dotted';
        case 'none':
          return 'none';
        case 'heavy':
        case 'heavy-light':
          return 'heavy';
        default:
          return 'single';
      }
  }
}

/** Barline kind for one edge of a measure across the voices of the drawn staves, or undefined when none is written. */
export function edgeKind(measures: Measure[], edge: 'left' | 'right'): BarKind | undefined {
  const bars = measureBars(measures);
  const bar = bars?.[edge];
  return bar === undefined ? undefined : barKind(bar);
}

/** The one barline between two measures: the right edge of the first and the left edge of the next. */
export function boundaryKind(right: BarKind | undefined, left: BarKind | undefined): BarKind {
  if (left === 'repeat-start') return right === 'repeat-end' ? 'repeat-both' : 'repeat-start';
  if (right !== undefined && right !== 'single') return right;
  if (left !== undefined && left !== 'single') return left;
  return right ?? left ?? 'single';
}

/** Barline at the end of a system: a repeat start belongs to the next system, so only its closing half is drawn here. */
export function lineEndKind(kind: BarKind): BarKind {
  if (kind === 'repeat-both') return 'repeat-end';
  if (kind === 'repeat-start') return 'single';
  return kind;
}

/** Barline at the start of a system, after a system break: only a repeat start is repeated. */
export function lineStartKind(kind: BarKind): BarKind | null {
  return kind === 'repeat-both' || kind === 'repeat-start' ? 'repeat-start' : null;
}

/** Room, in staff spaces, a barline takes to the left and right of its position. */
export function barRoom(kind: BarKind): { left: number; right: number } {
  switch (kind) {
    case 'repeat-both':
      return { left: 1.8, right: 1.8 };
    case 'repeat-end':
      return { left: 1.8, right: 0.4 };
    case 'repeat-start':
      return { left: 0.4, right: 1.8 };
    case 'final':
    case 'double':
    case 'heavy':
      return { left: 0.5, right: 0.4 };
    default:
      return { left: 0.2, right: 0.2 };
  }
}

export { classifyBarline, endingSpans, measureBars };
export type EndingSpan = NonNullable<ViewMeasure['endingSpan']>;
