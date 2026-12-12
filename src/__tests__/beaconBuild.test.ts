// Builds the app in memory to prove the analytics beacon is opt-in at build time (D-097).
// Both cases are independent of .env files (envDir: false) and of the shell (the variable is set or deleted explicitly).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { build } from 'vite';

const VAR = 'VITE_CF_BEACON_TOKEN';

/** `envDir` defaults to disabling .env loading; a test may point it at a directory to prove a .env would be honoured. */
async function bundleText(token: string | undefined, envDir: string | false = false): Promise<string> {
  if (token === undefined) delete process.env[VAR];
  else process.env[VAR] = token;
  const result = await build({ logLevel: 'silent', envDir, build: { write: false } });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ('output' in r ? r.output : []));
  return outputs
    .map((o) => (o.type === 'chunk' ? o.code : typeof o.source === 'string' ? o.source : ''))
    .join('\n');
}

const original = process.env[VAR];
const tempDirs: string[] = [];
afterEach(() => {
  if (original === undefined) delete process.env[VAR];
  else process.env[VAR] = original;
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('analytics beacon build switch', () => {
  it('contains no beacon without VITE_CF_BEACON_TOKEN', async () => {
    const text = await bundleText(undefined);
    expect(text).not.toContain('cloudflareinsights');
    expect(text).not.toContain('data-cf-beacon');
  }, 60_000);

  it('contains the beacon code and token when the variable is set', async () => {
    const text = await bundleText('dummytoken0123456789');
    expect(text).toContain('https://static.cloudflareinsights.com/beacon.min.js');
    expect(text).toContain('data-cf-beacon');
    expect(text).toContain('dummytoken0123456789');
  }, 60_000);

  it('ignores a .env file that sets the token in the "no token" case', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'beacon-env-'));
    tempDirs.push(dir);
    writeFileSync(join(dir, '.env'), `${VAR}=decoytoken9876543210\n`);

    // Control: the decoy .env really is honoured when .env loading is not disabled.
    const control = await bundleText(undefined, dir);
    expect(control).toContain('decoytoken9876543210');

    // The "no token" configuration, with the same decoy .env present, must show no beacon.
    const isolated = await bundleText(undefined);
    expect(isolated).not.toContain('decoytoken9876543210');
    expect(isolated).not.toContain('cloudflareinsights');
    expect(isolated).not.toContain('data-cf-beacon');
  }, 120_000);
});
