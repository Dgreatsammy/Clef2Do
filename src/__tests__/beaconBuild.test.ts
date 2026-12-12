// Builds the app in memory to prove the analytics beacon is opt-in at build time (D-097).
import { afterEach, describe, expect, it } from 'vitest';
import { build } from 'vite';

async function bundleText(token: string | undefined): Promise<string> {
  if (token === undefined) delete process.env.VITE_CF_BEACON_TOKEN;
  else process.env.VITE_CF_BEACON_TOKEN = token;
  const result = await build({ logLevel: 'silent', build: { write: false } });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ('output' in r ? r.output : []));
  return outputs
    .map((o) => (o.type === 'chunk' ? o.code : typeof o.source === 'string' ? o.source : ''))
    .join('\n');
}

const original = process.env.VITE_CF_BEACON_TOKEN;
afterEach(() => {
  if (original === undefined) delete process.env.VITE_CF_BEACON_TOKEN;
  else process.env.VITE_CF_BEACON_TOKEN = original;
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
});
