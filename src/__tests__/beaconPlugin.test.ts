import { describe, expect, it } from 'vitest';
import { BEACON_SRC, beaconTag, injectBeacon, validBeaconToken } from '../../build/beaconPlugin.ts';

const TOKEN = '0123456789abcdef0123456789abcdef';
const PAGE = '<html><head></head><body><div id="root"></div></body></html>';

describe('beacon token validation', () => {
  it('accepts plain identifiers of 8 to 128 characters', () => {
    expect(validBeaconToken(TOKEN)).toBe(true);
    expect(validBeaconToken('abc_DEF-12')).toBe(true);
  });
  it('rejects absent, short, long and unsafe values', () => {
    for (const bad of [undefined, '', 'short', 'a'.repeat(129), 'abc"}<script>', "abcdefgh'", 'abcdefg<h', 'abcdefgh ij', 42]) {
      expect(validBeaconToken(bad)).toBe(false);
    }
  });
});

describe('injectBeacon', () => {
  it('adds exactly one deferred script with the token JSON before </body>', () => {
    const out = injectBeacon(PAGE, TOKEN);
    expect(out.split(BEACON_SRC)).toHaveLength(2);
    expect(out).toContain(`data-cf-beacon='{"token":"${TOKEN}"}'`);
    expect(out).toContain(`<script defer src="${BEACON_SRC}"`);
    expect(out.indexOf(BEACON_SRC)).toBeLessThan(out.indexOf('</body>'));
  });
  it('leaves the page unchanged without a valid token', () => {
    expect(injectBeacon(PAGE, undefined)).toBe(PAGE);
    expect(injectBeacon(PAGE, 'abc"}<script>')).toBe(PAGE);
    expect(beaconTag('bad')).toBe('');
  });
});
