// Test-only helpers. Not imported by production code.

/** Calls fn and returns the thrown value. Fails if fn does not throw. */
export function caught(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e: unknown) {
    return e;
  }
  throw new Error('expected function to throw');
}

/** Awaits a promise (or promise factory) and returns its rejection value. Fails if it resolves. */
export async function caughtAsync(p: Promise<unknown> | (() => Promise<unknown>)): Promise<unknown> {
  try {
    await (typeof p === 'function' ? p() : p);
  } catch (e: unknown) {
    return e;
  }
  throw new Error('expected promise to reject');
}

/**
 * D-090: the bars that were read as written (they do not add up to their time signature), as "partIndex:number"
 * strings in file order, and whether any measure was read as an unmarked pickup. Used where a test used to
 * expect MEASURE_DURATION_MISMATCH: the file is no longer rejected.
 */
export function asWritten(score: {
  parts: { measures: { number: string; irregular?: unknown; inferredPickup?: true }[] }[];
}): { irregular: string[]; inferredPickup: boolean } {
  const irregular: string[] = [];
  let inferredPickup = false;
  score.parts.forEach((p, i) => {
    for (const m of p.measures) {
      if (m.irregular !== undefined) irregular.push(`${i}:${m.number}`);
      if (m.inferredPickup === true) inferredPickup = true;
    }
  });
  const result = { irregular, inferredPickup };
  if (FILL_OUT !== '') appendFileSync(FILL_OUT, `${JSON.stringify(result)}\n`);
  return result;
}
const fsSpec = 'node:fs';
const FILL_OUT = (import.meta.env as Record<string, string | undefined>).SOLFA_FILL_OUT ?? '';
const { appendFileSync } = (await import(/* @vite-ignore */ fsSpec)) as { appendFileSync: (p: string, d: string) => void };
