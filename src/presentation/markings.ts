// Display text for the compact style's barlines, endings and navigation markings (D-055). Pure.
// These are annotations: none of this text is part of compactRowText, compactBeatText or the parser grammar.
import type { ViewBar, ViewMeasure, ViewNavMark } from './scoreViewModel.ts';

export type BarEdgeKind = 'none' | 'double' | 'final' | 'repeat-start' | 'repeat-end';

/** The drawn kind of an edge. A single, 'other' or absent bar keeps the existing look ('none'). */
export function edgeKind(bar: ViewBar | undefined): BarEdgeKind {
  switch (bar?.kind) {
    case 'double':
      return 'double';
    case 'final':
      return 'final';
    case 'repeat-start':
      return 'repeat-start';
    case 'repeat-end':
    case 'repeat-end-final':
      return 'repeat-end';
    default:
      return 'none';
  }
}

const KIND_WORDS: Record<ViewBar['kind'], string> = {
  single: 'single barline',
  double: 'double barline',
  final: 'final barline',
  'repeat-start': 'start repeat',
  'repeat-end': 'end repeat',
  'repeat-end-final': 'end repeat on the final barline',
  other: 'barline',
};

export interface BarChip {
  key: string;
  side: 'left' | 'right' | 'middle';
  text: string;
  title: string;
  fermata?: 'above' | 'below';
}

/** Edges to draw and the small labels that belong to them (repeat count, fermata on a barline, barlines inside the measure). */
export function barSides(measure: ViewMeasure): { left: BarEdgeKind; right: BarEdgeKind; chips: BarChip[] } {
  const bars = measure.bars;
  const chips: BarChip[] = [];
  const repeatTimes = (bar: ViewBar | undefined, side: 'left' | 'right'): void => {
    if (bar?.repeat?.times != null) {
      chips.push({ key: `${side}-times`, side, text: `${bar.repeat.times}×`, title: `Repeat: ${bar.repeat.times} times` });
    }
    if (bar?.fermata !== undefined) {
      chips.push({ key: `${side}-fermata`, side, text: '', title: `Fermata ${bar.fermata} the barline`, fermata: bar.fermata });
    }
  };
  repeatTimes(bars?.left, 'left');
  repeatTimes(bars?.right, 'right');
  (bars?.middle ?? []).forEach((bar, i) => {
    // A barline inside a measure cannot be drawn without moving tokens, so it is named in the label row.
    chips.push({ key: `middle-${i}`, side: 'middle', text: `bar inside the measure: ${KIND_WORDS[bar.kind]}`, title: `A ${KIND_WORDS[bar.kind]} is written inside this measure. It is kept but not drawn at its place.` });
  });
  return { left: edgeKind(bars?.left), right: edgeKind(bars?.right), chips };
}

export function endingTitle(label: string): string {
  return label === '' ? 'Alternate ending' : `Alternate ending ${label}`;
}

const TARGET_WORD: Record<string, string> = { dalsegno: 'segno', tocoda: 'coda', dacapo: '' };

/** Visible resolution text: "→ segno at measure 5", "→ start of the score", "destination not identified". */
export function markDestinationText(mark: ViewNavMark): string {
  const d = mark.destination;
  if (d === undefined) return '';
  if (d.status === 'not-identified') return 'destination not identified';
  if (d.status === 'start-of-score') return '→ start of the score';
  return `→ ${TARGET_WORD[mark.kind] ?? ''} at measure ${d.measure}`.replace('→  at', '→ at');
}

/** The second leg of "al Fine" and "al Coda". */
export function markAlText(mark: ViewNavMark): string {
  if (mark.al === undefined) return '';
  const word = mark.al.kind === 'fine' ? 'Fine' : 'coda';
  return mark.al.destination.status === 'resolved' ? `→ ${word} at measure ${mark.al.destination.measure}` : `${word} not identified`;
}

export function markTitle(mark: ViewNavMark): string {
  const name = mark.kind === 'segno' ? 'Segno' : mark.kind === 'coda' ? 'Coda' : mark.text;
  const where = mark.position === 'end' ? ' (at the end of the measure)' : mark.position === 'middle' ? ' (inside the measure)' : '';
  const parts = [markDestinationText(mark), markAlText(mark)].filter((t) => t !== '');
  return `${name}${where}${parts.length > 0 ? `: ${parts.join('; ')}` : ''}`;
}

/** Start marks, then middle, then end, each in file order. */
export function orderedMarks(measure: ViewMeasure): ViewNavMark[] {
  const rank = { start: 0, middle: 1, end: 2 } as const;
  return [...(measure.marks ?? [])].sort((a, b) => rank[a.position] - rank[b.position]);
}
