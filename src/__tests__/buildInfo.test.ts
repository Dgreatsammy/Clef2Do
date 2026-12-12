import { describe, expect, it } from 'vitest';
import { APP_VERSION, BUILD_COMMIT, BUILD_MARKER } from '../buildInfo.ts';

describe('build marker', () => {
  it('shows the app version and a short commit or "dev"', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
    expect(BUILD_COMMIT).toMatch(/^([0-9a-f]{7}|dev)$/);
    expect(BUILD_MARKER).toBe(`Clef2Do v${APP_VERSION} · ${BUILD_COMMIT}`);
  });
});
