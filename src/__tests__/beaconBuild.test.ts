// Builds the app in memory to prove the analytics beacon is opt-in at build time and lands in index.html only (D-097).
// Builds use envDir: false (no .env loading); the variable is set or deleted in process.env, which Vite still reads for VITE_ names.
// The last test proves a .env in the project root is ignored by that configuration.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { build } from 'vite';

const VAR = 'VITE_CF_BEACON_TOKEN';

/** `envDir` defaults to disabling .env loading; a test may point it at a directory to prove a .env would be honoured. */
async function bundle(token: string | undefined, envDir: string | false = false): Promise<{ html: string; js: string; all: string }> {
  if (token === undefined) delete process.env[VAR];
  else process.env[VAR] = token;
  const result = await build({ logLevel: 'silent', envDir, build: { write: false } });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ('output' in r ? r.output : []));
  const text = (o: (typeof outputs)[number]): string => (o.type === 'chunk' ? o.code : typeof o.source === 'string' ? o.source : '');
  const html = outputs.filter((o) => o.fileName === 'index.html').map(text).join('\n');
  const js = outputs.filter((o) => o.type === 'chunk').map(text).join('\n');
  return { html, js, all: outputs.map(text).join('\n') };
}

const original = process.env[VAR];
const tempDirs: string[] = [];
/** Set only when this test created the project-root .env, so cleanup never deletes a file it did not write. */
let createdRootEnv: string | undefined;
afterEach(() => {
  if (createdRootEnv) rmSync(createdRootEnv, { force: true });
  createdRootEnv = undefined;
  if (original === undefined) delete process.env[VAR];
  else process.env[VAR] = original;
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SCRIPT = 'static.cloudflareinsights.com/beacon.min.js';
const count = (text: string, needle: string): number => text.split(needle).length - 1;

describe('analytics beacon build switch', () => {
  it('contains no beacon in the HTML or any chunk without VITE_CF_BEACON_TOKEN', async () => {
    const { html, all } = await bundle(undefined);
    expect(html).toContain('<div id="root">');
    expect(all).not.toContain('cloudflareinsights');
    expect(all).not.toContain('data-cf-beacon');
  }, 60_000);

  it('writes exactly one beacon script into index.html when the variable is set', async () => {
    const { html, js } = await bundle('dummytoken0123456789');
    expect(count(html, SCRIPT)).toBe(1);
    expect(count(html, 'data-cf-beacon')).toBe(1);
    expect(html).toContain(`data-cf-beacon='{"token":"dummytoken0123456789"}'`);
    // No runtime injection path: the token and the beacon never reach the JavaScript.
    expect(js).not.toContain('dummytoken0123456789');
    expect(js).not.toContain('cloudflareinsights');
    expect(js).not.toContain('installBeacon');
  }, 60_000);

  it('injects nothing for an invalid token', async () => {
    for (const bad of ['abc"}<script>', 'abcdefgh<ijkl', "abcdefgh'ijkl", 'short']) {
      const { all } = await bundle(bad);
      expect(all).not.toContain('cloudflareinsights');
      expect(all).not.toContain('data-cf-beacon');
    }
  }, 120_000);

  it('ignores a .env file in the project root in the "no token" case', async (ctx) => {
    // The root the builds above use (Vite's default root is the working directory).
    const rootEnv = join(resolve(process.cwd()), '.env');
    if (existsSync(rootEnv)) ctx.skip(`A .env already exists at ${rootEnv}; not overwriting it.`);
    // Control: the decoy's content is picked up when envDir points at a directory holding it.
    const dir = mkdtempSync(join(tmpdir(), 'beacon-env-'));
    tempDirs.push(dir);
    writeFileSync(join(dir, '.env'), `${VAR}=decoytoken9876543210\n`);
    const control = await bundle(undefined, dir);
    expect(control.html).toContain('decoytoken9876543210');

    // Proof: the same decoy sits in the project root, and the "no token" build (envDir: false) must ignore it.
    writeFileSync(rootEnv, `${VAR}=decoytoken9876543210\n`, { flag: 'wx' });
    createdRootEnv = rootEnv;
    const isolated = (await bundle(undefined)).all;
    expect(isolated).not.toContain('decoytoken9876543210');
    expect(isolated).not.toContain('cloudflareinsights');
    expect(isolated).not.toContain('data-cf-beacon');
  }, 120_000);
});
