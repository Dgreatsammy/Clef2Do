// Play order: the sequence of measures playback follows (D-062). Pure: no DOM, no Web Audio.
//
// Input is the repeat barlines, alternate endings and navigation markings already read per D-055.
// Output is a list of measure indices, one per measure played, in the order they sound. Without any
// supported marking the order is 0, 1, 2, ... (the written order, as before).
//
// Followed: forward and backward repeat barlines (with `times`), alternate endings (volta), D.C.,
// D.S., Fine, To Coda and Coda, including "al Fine" and "al Coda". Not followed, because only the
// listed placements are read and tested: a repeat barline that is not a left forward or a right
// backward barline, a repeat or direction in the middle of a measure (a D.C., D.S., Fine or To Coda
// takes effect at the end of its measure, a segno or coda at its start), and "D.C./D.S. with repeats".
// Bar styles (double, final, ...) are never read here: only <repeat>, <ending> and navigation count.
import type { Barline, Measure, NavigationMark, Score } from '../music/types.ts';

/** Most times a section is played, whatever `times` says (a bad file cannot make the order huge). */
export const MAX_REPEAT_TIMES = 99;
/** Most measure slots one play order may hold; a longer order is cut and reported. */
export const MAX_PLAY_ORDER = 20000;

export interface MeasureMarkup {
  barlines?: readonly Barline[];
  navigation?: readonly NavigationMark[];
}

export type PlayOrderIssueKind =
  /** A D.S. names no segno that exists (or several segnos and no id to choose). Ignored. */
  | 'noSegno'
  /** A To Coda names no coda later in the score. Ignored. */
  | 'noCoda'
  /** An alternate ending whose number cannot be read. The measures play on every pass. */
  | 'endingNumber'
  /** A repeat count above MAX_REPEAT_TIMES, played MAX_REPEAT_TIMES times. */
  | 'timesCapped'
  /** The order reached MAX_PLAY_ORDER measures and was cut. */
  | 'tooLong';

export interface PlayOrderIssue {
  kind: PlayOrderIssueKind;
  measureIndex: number;
}

export interface PlayOrder {
  /** Measure indices in playing order. */
  order: number[];
  issues: PlayOrderIssue[];
  /** True when the order differs from 0..n-1. */
  navigated: boolean;
}

/** Numbers named by an <ending number>: "1", "1, 2", "1-3", "1." Null when unreadable. */
export function parseEndingNumbers(text: string): Set<number> | null {
  const out = new Set<number>();
  const parts = text.split(',');
  for (const raw of parts) {
    const token = raw.trim().replace(/\.$/, '').trim();
    const single = /^(\d{1,3})$/.exec(token);
    const range = /^(\d{1,3})\s*-\s*(\d{1,3})$/.exec(token);
    if (single?.[1] !== undefined) {
      const n = Number(single[1]);
      if (n < 1) return null;
      out.add(n);
    } else if (range?.[1] !== undefined && range[2] !== undefined) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (from < 1 || to < from) return null;
      for (let i = from; i <= to; i++) out.add(i);
    } else {
      return null;
    }
  }
  return out.size === 0 ? null : out;
}

interface Frame {
  start: number;
  pass: number;
}

export function buildPlayOrder(measures: readonly MeasureMarkup[]): PlayOrder {
  const n = measures.length;
  const issues: PlayOrderIssue[] = [];
  const noted = new Set<string>();
  const report = (kind: PlayOrderIssueKind, measureIndex: number): void => {
    const key = `${kind}:${measureIndex}`;
    if (noted.has(key)) return;
    noted.add(key);
    issues.push({ kind, measureIndex });
  };

  // ---- repeats and endings, per measure ----
  const forwardAt: boolean[] = [];
  const backwardAt: Array<number | null | undefined> = []; // undefined: none; null: no count; number: times
  const endingSet: Array<Set<number> | null> = [];
  const runOf: number[] = [];
  const runMax = new Map<number, number>();
  const runFirst = new Map<number, number>();
  let open: Set<number> | null = null;
  let run = -1;
  const runSeen = new Set<number>();
  for (let m = 0; m < n; m++) {
    const barlines = measures[m]?.barlines ?? [];
    forwardAt[m] = barlines.some((b) => b.repeat?.direction === 'forward' && b.location === 'left');
    const back = barlines.find((b) => b.repeat?.direction === 'backward' && b.location === 'right');
    backwardAt[m] = back?.repeat === undefined ? undefined : back.repeat.times;
    if (back?.repeat?.times !== undefined && back.repeat.times !== null && back.repeat.times > MAX_REPEAT_TIMES) report('timesCapped', m);

    for (const b of barlines) {
      if (b.ending?.type !== 'start') continue;
      const set = parseEndingNumbers(b.ending.number);
      if (set === null) {
        report('endingNumber', m);
        open = null;
        continue;
      }
      open = set;
      // A new group starts after a measure without an ending, or when a number comes again (1, 2, then 1).
      const previousHadEnding = m > 0 && endingSet[m - 1] !== null && endingSet[m - 1] !== undefined;
      if (run < 0 || !previousHadEnding || [...set].some((x) => runSeen.has(x))) {
        run += 1;
        runSeen.clear();
      }
      for (const x of set) runSeen.add(x);
    }
    endingSet[m] = open;
    if (open !== null) {
      runOf[m] = run;
      runMax.set(run, Math.max(runMax.get(run) ?? 0, ...open));
      if (!runFirst.has(run)) runFirst.set(run, m);
    } else {
      runOf[m] = -1;
    }
    const closes = barlines.some((b) => b.ending !== undefined && b.ending.type !== 'start');
    if (closes) open = null;
  }

  // ---- navigation destinations ----
  const marksOf = (kind: NavigationMark['kind']): Array<{ measure: number; mark: NavigationMark }> => {
    const out: Array<{ measure: number; mark: NavigationMark }> = [];
    measures.forEach((x, measure) => {
      for (const mark of x.navigation ?? []) if (mark.kind === kind) out.push({ measure, mark });
    });
    return out;
  };
  const segnos = marksOf('segno');
  const codas = marksOf('coda');
  const segnoFor = (id: string | null): number | null => {
    if (id !== null) return segnos.find((s) => s.mark.id === id)?.measure ?? null;
    return segnos.length === 1 ? (segnos[0]?.measure ?? null) : null;
  };
  const codaFor = (id: string | null, after: number): number | null =>
    codas.find((c) => c.measure > after && (id === null || c.mark.id === id))?.measure ?? null;
  const marksAt = (m: number, kind: NavigationMark['kind']): NavigationMark[] =>
    (measures[m]?.navigation ?? []).filter((x) => x.kind === kind);

  // ---- the walk ----
  const order: number[] = [];
  const stack: Frame[] = [];
  let implicit: Frame = { start: 0, pass: 1 };
  const frame = (): Frame => stack[stack.length - 1] ?? implicit;
  let jumping = false; // after a D.C. or D.S.: repeats are not taken again
  let jumpAl: 'fine' | 'coda' | undefined;
  let codaTaken = false;
  const jumpedFrom = new Set<number>();

  // The pass an ending belongs to is the pass of the repeat that was running when its group of
  // endings was entered; a repeat nested inside an ending does not change it.
  let lastRun = -1;
  const runPass = new Map<number, number>();
  const passOf = (m: number): number => {
    const r = runOf[m] ?? -1;
    return r >= 0 && lastRun === r ? (runPass.get(r) ?? frame().pass) : frame().pass;
  };
  const selected = (m: number): boolean => {
    const set = endingSet[m] ?? null;
    if (set === null) return true;
    // After a jump the repeat is not taken, so the ending that leads on (the highest number) plays.
    return jumping ? set.has(runMax.get(runOf[m] ?? -1) ?? 0) : set.has(passOf(m));
  };
  /** Moving to `target` by a jump: the endings entered so far stay current only if it is the same group. */
  const landed = (target: number): void => {
    if ((runOf[target] ?? -1) !== lastRun) lastRun = -1;
  };

  let m = 0;
  while (m < n) {
    if (order.length >= MAX_PLAY_ORDER) {
      report('tooLong', m);
      break;
    }
    if (!selected(m)) {
      m += 1;
      continue;
    }
    const group = runOf[m] ?? -1;
    if (group >= 0 && lastRun !== group) runPass.set(group, frame().pass);
    lastRun = group;
    if (!jumping && forwardAt[m] === true && stack[stack.length - 1]?.start !== m) stack.push({ start: m, pass: 1 });
    order.push(m);

    // End of the measure: the repeat bar first, then the navigation text.
    const back = backwardAt[m];
    if (!jumping && back !== undefined) {
      const f = frame();
      const g = runOf[m] ?? -1;
      // A repeat sign that closes an ending of a group started inside its own section, with no count
      // of its own, goes back once for every ending the group names (1, 2, 3 ... plays that many times).
      const ownsGroup = g >= 0 && f.start < (runFirst.get(g) ?? 0);
      const times = Math.min(MAX_REPEAT_TIMES, Math.max(1, back ?? (ownsGroup ? (runMax.get(g) ?? 2) : 2)));
      if (f.pass < times) {
        f.pass += 1;
        m = f.start;
        landed(m);
        continue;
      }
      // The next section starts after this sign, unless this repeat sat inside a group of endings.
      const inner = stack.length > 0 && g >= 0 && f.start >= (runFirst.get(g) ?? 0);
      if (stack.length > 0) stack.pop();
      if (!inner) implicit = { start: m + 1, pass: 1 };
    }

    // A D.C. or D.S. is taken once, from the measure that holds it; that bounds the number of jumps.
    const dc = marksAt(m, 'dacapo')[0];
    const ds = marksAt(m, 'dalsegno')[0];
    const jump = dc ?? ds;
    if (jump !== undefined && !jumpedFrom.has(m)) {
      const target = dc !== undefined ? 0 : segnoFor(ds?.id ?? null);
      if (target === null) {
        report('noSegno', m);
      } else {
        jumpedFrom.add(m);
        jumping = true;
        jumpAl = jump.al;
        codaTaken = false;
        stack.length = 0;
        m = target;
        lastRun = -1;
        continue;
      }
    }
    if (jumping) {
      if (!codaTaken && jumpAl !== 'coda' && marksAt(m, 'fine').length > 0) break;
      const toCoda = marksAt(m, 'tocoda')[0];
      if (!codaTaken && jumpAl !== 'fine' && toCoda !== undefined) {
        const target = codaFor(toCoda.id, m);
        if (target === null) {
          report('noCoda', m);
        } else {
          codaTaken = true;
          m = target;
          lastRun = -1;
          continue;
        }
      }
    }

    // Next measure in written order, skipping endings that are not played on this pass.
    let next = m + 1;
    while (next < n && !selected(next)) next += 1;
    const leaving = runOf[m] ?? -1;
    if (!jumping && next < n && leaving !== -1 && runOf[next] !== leaving) {
      // Leaving a group of endings: the repeat it belonged to is finished.
      const first = runFirst.get(leaving) ?? 0;
      // Frames opened inside the endings stay (their closing sign may follow); the owner goes.
      let owner = stack.length - 1;
      while (owner >= 0 && (stack[owner]?.start ?? 0) >= first) owner -= 1;
      if (owner >= 0) stack.splice(owner, 1);
      else implicit = { start: next, pass: 1 };
    }
    m = next;
  }
  const navigated = order.length !== n || order.some((x, i) => x !== i);
  return { order, issues, navigated };
}

/**
 * Markup for each measure index of a score. Barlines and navigation come from the first part that
 * has them (the importer copies measure-level markings into every part, D-055).
 */
export function markupOf(score: Score): MeasureMarkup[] {
  const count = score.parts.reduce((max, p) => Math.max(max, p.measures.length), 0);
  const out: MeasureMarkup[] = [];
  for (let i = 0; i < count; i++) {
    const at = (pick: (m: Measure) => unknown): Measure | undefined =>
      score.parts.map((p) => p.measures[i]).find((x) => x !== undefined && pick(x) !== undefined);
    const markup: MeasureMarkup = {};
    const withBars = at((x) => x.barlines);
    if (withBars?.barlines !== undefined) markup.barlines = withBars.barlines;
    const withNav = at((x) => x.navigation);
    if (withNav?.navigation !== undefined) markup.navigation = withNav.navigation;
    out.push(markup);
  }
  return out;
}

export function playOrderOf(score: Score): PlayOrder {
  return buildPlayOrder(markupOf(score));
}
