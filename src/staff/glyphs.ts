// Glyph shapes for the staff renderer, drawn for this project from plain SVG path commands (D-071).
// No font files and no outlines copied from any music font. Units are staff spaces (one space is the
// distance between two staff lines); y grows downward. Each glyph names its own origin.
import type { AccidentalKind } from './staffGeometry.ts';

/** One SVG path. With `stroke` set it is drawn as an outline of that width, otherwise it is filled. */
export interface Shape {
  d: string;
  stroke?: number;
  /** Fill rule for compound paths such as hollow noteheads. */
  evenOdd?: true;
}

const circle = (cx: number, cy: number, r: number): string =>
  `M${cx - r},${cy} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0 Z`;

const f = (n: number): string => String(Math.round(n * 1000) / 1000);

/** An ellipse as an SVG path (two arcs), tilted by `degrees`. */
function ellipse(cx: number, cy: number, rx: number, ry: number, degrees: number): string {
  const t = (degrees * Math.PI) / 180;
  const dx = rx * Math.cos(t);
  const dy = rx * Math.sin(t);
  return `M${f(cx - dx)},${f(cy - dy)} A${rx},${ry} ${degrees} 1,0 ${f(cx + dx)},${f(cy + dy)} A${rx},${ry} ${degrees} 1,0 ${f(cx - dx)},${f(cy - dy)} Z`;
}

/** Half width of a notehead; stems sit at +-HEAD_HALF_WIDTH from the head centre. */
export const HEAD_HALF_WIDTH = 0.66;
export const WHOLE_HEAD_HALF_WIDTH = 0.86;

/** Notehead centred on (0, 0). */
export function headShape(kind: 'filled' | 'half' | 'whole'): Shape {
  if (kind === 'filled') return { d: ellipse(0, 0, 0.68, 0.46, -22) };
  if (kind === 'half') return { d: `${ellipse(0, 0, 0.68, 0.46, -22)} ${ellipse(0, 0, 0.5, 0.15, -32)}`, evenOdd: true };
  return { d: `${ellipse(0, 0, 0.88, 0.48, 0)} ${ellipse(0, 0, 0.3, 0.42, -35)}`, evenOdd: true };
}

/** Flag hanging from a stem tip at (0, 0), for an up stem. A down stem mirrors it vertically. */
export const FLAG: Shape = { d: 'M0,0 C0.15,1.0 1.5,1.15 1.15,3.0 C1.0,2.1 0.5,1.55 0,1.3 Z' };
export const FLAG_SPACING = 0.9;

/** Accidentals, centred on the line or space of the note at (0, 0). Roughly 1 space wide. */
export function accidentalShapes(kind: AccidentalKind): Shape[] {
  switch (kind) {
    case 'sharp':
      return [
        { d: 'M-0.26,-1.3 L-0.26,1.6', stroke: 0.12 },
        { d: 'M0.26,-1.6 L0.26,1.3', stroke: 0.12 },
        { d: 'M-0.55,0.45 L0.55,0.12', stroke: 0.3 },
        { d: 'M-0.55,-0.4 L0.55,-0.73', stroke: 0.3 },
      ];
    case 'flat':
      return [
        { d: 'M-0.28,-2.0 L-0.28,0.5', stroke: 0.13 },
        { d: 'M-0.28,0.5 C0.3,0.2 0.85,-0.2 0.8,-0.65 C0.75,-1.2 0.05,-1.05 -0.28,-0.3', stroke: 0.17 },
      ];
    case 'natural':
      return [
        { d: 'M-0.3,-1.6 L-0.3,0.6', stroke: 0.12 },
        { d: 'M0.3,-0.6 L0.3,1.6', stroke: 0.12 },
        { d: 'M-0.3,-0.5 L0.3,-0.72', stroke: 0.28 },
        { d: 'M-0.3,0.72 L0.3,0.5', stroke: 0.28 },
      ];
    case 'double-sharp':
      return [
        { d: 'M-0.45,-0.45 L0.45,0.45 M-0.45,0.45 L0.45,-0.45', stroke: 0.32 },
        { d: 'M-0.6,-0.6 h0.3 v0.3 h-0.3 Z M0.3,-0.6 h0.3 v0.3 h-0.3 Z M-0.6,0.3 h0.3 v0.3 h-0.3 Z M0.3,0.3 h0.3 v0.3 h-0.3 Z' },
      ];
    case 'double-flat':
      return [
        { d: 'M-0.55,-2.0 L-0.55,0.5', stroke: 0.13 },
        { d: 'M-0.55,0.5 C-0.1,0.2 0.35,-0.2 0.3,-0.65 C0.25,-1.2 -0.4,-1.05 -0.55,-0.3', stroke: 0.15 },
        { d: 'M0.2,-2.0 L0.2,0.5', stroke: 0.13 },
        { d: 'M0.2,0.5 C0.7,0.2 1.15,-0.2 1.1,-0.65 C1.05,-1.2 0.4,-1.05 0.2,-0.3', stroke: 0.15 },
      ];
  }
}

/** Horizontal room an accidental takes, to the left of its head. */
export function accidentalWidth(kind: AccidentalKind): number {
  return kind === 'double-flat' ? 1.5 : 1.1;
}

/** Treble clef, origin on the G line (the line the curl circles). Spans about -5 to +4 spaces. */
export const TREBLE_CLEF: Shape[] = [
  {
    d: 'M-0.75,3.3 C-0.8,4.2 0.45,4.3 0.5,3.3 C0.52,2.6 0.3,1.5 0.2,0.2 C0.1,-1.3 0.0,-2.7 0.12,-3.9 C0.2,-4.8 0.95,-5.3 1.15,-4.3 C1.35,-3.2 -1.2,-2.2 -1.15,0.1 C-1.1,1.6 0.35,1.9 0.95,1.0 C1.5,0.1 0.7,-0.95 -0.2,-0.6 C-0.85,-0.3 -0.8,0.7 -0.1,0.95',
    stroke: 0.3,
  },
  { d: circle(-0.75, 3.3, 0.22) },
];

/** Bass clef, origin on the F line (between the two dots). */
export const BASS_CLEF: Shape[] = [
  { d: circle(-0.95, 0, 0.55) },
  { d: 'M-0.9,-0.5 C0.2,-1.05 1.55,-0.55 1.5,0.9 C1.4,2.1 0.3,3.0 -1.45,3.7', stroke: 0.3 },
  { d: circle(2.1, -0.55, 0.22) },
  { d: circle(2.1, 0.55, 0.22) },
];

/** C clef, origin on its centre line. Spans -2 to +2 spaces. */
export const C_CLEF: Shape[] = [
  { d: 'M-1.2,-2 h0.55 v4 h-0.55 Z' },
  { d: 'M-0.35,-2 L-0.35,2', stroke: 0.12 },
  { d: 'M-0.1,-0.15 C0.9,-0.1 1.8,-0.6 1.8,-1.35 C1.8,-2.15 0.55,-2.2 0.5,-1.45 C0.5,-1.1 0.95,-1.0 1.0,-1.35', stroke: 0.26 },
  { d: 'M-0.1,0.15 C0.9,0.1 1.8,0.6 1.8,1.35 C1.8,2.15 0.55,2.2 0.5,1.45 C0.5,1.1 0.95,1.0 1.0,1.35', stroke: 0.26 },
];

/** Percussion clef, origin on the centre of the staff. */
export const PERCUSSION_CLEF: Shape[] = [{ d: 'M-0.9,-1.05 h0.6 v2.1 h-0.6 Z M0.3,-1.05 h0.6 v2.1 h-0.6 Z' }];

/** Octave mark drawn above or below an octave-changing clef. */
export function octaveMarkText(octaveChange: number): string {
  return Math.abs(octaveChange) >= 2 ? '15' : '8';
}

/** Rests. Origin on the middle line of the staff at the horizontal centre. */
export function restShapes(kind: 'whole' | 'half' | 'quarter' | 'flags', flags = 1): Shape[] {
  switch (kind) {
    case 'whole':
      return [{ d: 'M-0.65,-1 h1.3 v0.5 h-1.3 Z' }]; // hangs from the line above the middle line
    case 'half':
      return [{ d: 'M-0.65,-0.5 h1.3 v0.5 h-1.3 Z' }]; // sits on the middle line
    case 'quarter':
      return [{ d: 'M-0.35,-1.55 L0.4,-0.5 L-0.3,0.45 L0.35,1.3 C-0.55,1.05 -0.65,2.05 0.25,2.15', stroke: 0.32 }];
    case 'flags': {
      const n = Math.max(1, flags);
      const shapes: Shape[] = [];
      const top = -0.5 - (n - 1) * 0.5;
      const bottom = 1.6 + (n - 1) * 0.5;
      const lean = 0.2 * (n - 1);
      shapes.push({ d: `M${f(0.5)},${f(top - 0.4)} L${f(-0.2 - lean)},${f(bottom)}`, stroke: 0.24 });
      for (let i = 0; i < n; i++) {
        const y = top + i;
        const x = -0.5 + (n - 1 - i) * 0 - i * 0.2;
        shapes.push({ d: circle(x, y, 0.3) });
        shapes.push({ d: `M${f(x + 0.2)},${f(y + 0.2)} C${f(x + 0.6)},${f(y + 0.15)} ${f(x + 0.9)},${f(y - 0.1)} ${f(x + 1.0)},${f(y - 0.4)}`, stroke: 0.22 });
      }
      return shapes;
    }
  }
}

/** Fermata above a note: origin at the centre of the dot. The inverted form is mirrored vertically. */
export const FERMATA: Shape[] = [
  { d: 'M-1.15,0.1 C-1.1,-1.6 1.1,-1.6 1.15,0.1', stroke: 0.2 },
  { d: circle(0, -0.1, 0.2) },
];

/** Brace, drawn in the unit box (0,0)-(1,1) and scaled to the height of the staves it joins. */
export const BRACE: Shape = {
  d: 'M1,0 C0.3,0.1 0.6,0.38 0,0.5 C0.6,0.62 0.3,0.9 1,1 C0.5,0.85 0.75,0.62 0.25,0.5 C0.75,0.38 0.5,0.15 1,0 Z',
};
