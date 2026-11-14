import { describe, it, expect } from 'vitest';
import { clearPrintMarks, printScore } from '../triggerPrint.ts';
import type { MarkableRow, PrintEnvironment } from '../triggerPrint.ts';

class FakeRow implements MarkableRow {
  private readonly attributes = new Map<string, string>();
  constructor(partId: string) {
    this.attributes.set('data-part-id', partId);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  get hidden(): boolean {
    return this.attributes.has('data-print-hide');
  }
}

interface Fake {
  env: PrintEnvironment;
  rows: FakeRow[];
  /** Hidden flags captured at the moment print() ran. */
  atPrint: boolean[][];
  fire(type: string): void;
}

function makeFake(): Fake {
  const rows = ['S', 'A', 'S', 'A'].map((id) => new FakeRow(id));
  const listeners = new Map<string, Set<() => void>>();
  const atPrint: boolean[][] = [];
  const env: PrintEnvironment = {
    root: {
      querySelectorAll(selector: string): Iterable<MarkableRow> {
        if (selector === '[data-part-id]') return rows;
        if (selector === '[data-print-hide]') return rows.filter((row) => row.hidden);
        throw new Error(`unexpected selector ${selector}`);
      },
    },
    print: () => {
      atPrint.push(rows.map((row) => row.hidden));
    },
    addListener: (type, listener) => {
      const set = listeners.get(type) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(type, set);
    },
    removeListener: (type, listener) => {
      listeners.get(type)?.delete(listener);
    },
  };
  const fire = (type: string): void => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener();
  };
  return { env, rows, atPrint, fire };
}

function hiddenFlags(fake: Fake): boolean[] {
  return fake.rows.map((row) => row.hidden);
}

describe('printScore', () => {
  it('marks the other parts before print() runs', () => {
    const fake = makeFake();
    printScore('S', fake.env);
    expect(fake.atPrint).toEqual([[false, true, false, true]]);
  });

  it('keeps the marks after print() returns, with no timer, until afterprint', () => {
    const fake = makeFake();
    printScore('A', fake.env);
    expect(hiddenFlags(fake)).toEqual([true, false, true, false]);
    fake.fire('afterprint');
    expect(hiddenFlags(fake)).toEqual([false, false, false, false]);
  });

  it('replaces the marks of an earlier print', () => {
    const fake = makeFake();
    printScore('S', fake.env);
    printScore('A', fake.env);
    expect(fake.atPrint[1]).toEqual([true, false, true, false]);
    expect(hiddenFlags(fake)).toEqual([true, false, true, false]);
    fake.fire('afterprint');
    expect(hiddenFlags(fake)).toEqual([false, false, false, false]);
  });

  it('sets no marks for All parts and clears earlier ones', () => {
    const fake = makeFake();
    printScore('S', fake.env);
    printScore(null, fake.env);
    expect(fake.atPrint[1]).toEqual([false, false, false, false]);
    expect(hiddenFlags(fake)).toEqual([false, false, false, false]);
  });

  it('clears on the next pointerdown or keydown when afterprint never fires', () => {
    const fake = makeFake();
    printScore('S', fake.env);
    fake.fire('keydown');
    expect(hiddenFlags(fake)).toEqual([false, false, false, false]);
    printScore('S', fake.env);
    fake.fire('pointerdown');
    expect(hiddenFlags(fake)).toEqual([false, false, false, false]);
  });

  it('clearPrintMarks removes the marks on demand', () => {
    const fake = makeFake();
    printScore('S', fake.env);
    clearPrintMarks();
    expect(hiddenFlags(fake)).toEqual([false, false, false, false]);
  });

  it('clears the marks even if print() throws', () => {
    const fake = makeFake();
    const failing: PrintEnvironment = {
      ...fake.env,
      print: () => {
        throw new Error('blocked');
      },
    };
    expect(() => printScore('S', failing)).toThrow('blocked');
    fake.fire('keydown');
    expect(hiddenFlags(fake)).toEqual([false, false, false, false]);
  });
});
