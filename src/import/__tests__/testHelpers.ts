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
