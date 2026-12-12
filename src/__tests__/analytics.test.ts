// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { BEACON_SRC, installBeacon, validBeaconToken } from '../analytics.ts';

beforeEach(() => {
  document.head.innerHTML = '';
});

describe('installBeacon', () => {
  it('adds nothing without a token', () => {
    expect(installBeacon(undefined)).toBe(false);
    expect(installBeacon('')).toBe(false);
    expect(document.head.querySelector('script')).toBeNull();
  });

  it('rejects tokens that are not plain identifiers', () => {
    expect(validBeaconToken('abc"}<script>')).toBe(false);
    expect(installBeacon('abc"}<script>')).toBe(false);
    expect(document.head.querySelector('script')).toBeNull();
  });

  it('adds one deferred beacon script carrying the token', () => {
    expect(installBeacon('0123456789abcdef0123456789abcdef')).toBe(true);
    const script = document.head.querySelector('script');
    expect(script?.getAttribute('src')).toBe(BEACON_SRC);
    expect(script?.defer).toBe(true);
    expect(script?.async).toBe(true);
    expect(JSON.parse(script?.getAttribute('data-cf-beacon') ?? '{}')).toEqual({ token: '0123456789abcdef0123456789abcdef' });
  });
});
