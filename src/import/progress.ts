// Progress feedback and turn-taking for a long import. Pure of React; the app passes a callback, the pipeline calls it.
// A hymn imports in a fraction of a second and never gives the browser a turn, so it is as fast as before. A large
// score does: between the phases that can be told apart, so the page can repaint the "Importing…" text and stay usable.
import type { Score } from '../music/types.ts';

/** A document with more characters than this is "large": its phases report progress and give the browser a turn. */
export const LARGE_DOCUMENT_CHARS = 1_500_000;

/** A score with at least this many measures over all its parts is "large" for the step that builds its view. */
export const LARGE_SCORE_MEASURES = 1500;

export interface ImportProgress {
  /** Plain-language description of what the import is doing now, such as "Reading the parts (3 of 12)". */
  (text: string): void;
}

/**
 * Lets the browser paint and handle input. Resolves after the next frame, or after 60 ms when no frame comes (a
 * hidden tab does not paint), so a background import is never held up.
 */
export function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (): void => {
      if (finished) return;
      finished = true;
      resolve();
    };
    setTimeout(finish, 60);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(finish, 0));
    else setTimeout(finish, 0);
  });
}

export function isLargeScore(score: Score): boolean {
  return score.parts.reduce((n, p) => n + p.measures.length, 0) >= LARGE_SCORE_MEASURES;
}

/** How long a large import works before it gives the browser a turn between the parts of a score (a frame is about 16 ms). */
const SLICE_MS = 50;

/** Reports a step of a large document and gives the browser a turn, so the text is shown before the work starts. A small document reports nothing. */
export interface Stepper {
  /** Marks the document as large or small. Before this is called the import is treated as small. */
  setLarge(large: boolean): void;
  isLarge(): boolean;
  /**
   * Reports a step. A phase (`slice` false) always gives the browser a turn, since the next phase may take seconds. A step
   * within a phase (`slice` true, one part of a score) gives a turn only when the work has run for 50 ms since the last one, so
   * that dozens of small steps do not each wait for a frame.
   */
  step(text: string, slice?: boolean): Promise<void>;
}

export function createStepper(report: ImportProgress | undefined, now: () => number = () => performance.now()): Stepper {
  let large = false;
  let lastTurn = now();
  return {
    setLarge(value) {
      large = value;
    },
    isLarge() {
      return large;
    },
    async step(text, slice = false) {
      // A small document is imported in a fraction of a second: there is nothing to report and no turn to give.
      if (!large || report === undefined) return;
      report(text);
      if (slice && now() - lastTurn < SLICE_MS) return;
      await yieldToUi();
      lastTurn = now();
    },
  };
}
