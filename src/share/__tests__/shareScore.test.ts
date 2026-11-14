import { describe, expect, it } from 'vitest';
import { shareOrDownload } from '../shareScore.ts';
import type { AnchorLike, ShareDeps, ShareNavigatorLike } from '../shareScore.ts';

function setup(nav: ShareNavigatorLike) {
  const log: string[] = [];
  const anchors: AnchorLike[] = [];
  const deps: ShareDeps = {
    navigator: nav,
    createAnchor: () => {
      const anchor: AnchorLike = {
        href: '',
        download: '',
        click: () => void log.push('click'),
        remove: () => void log.push('remove'),
      };
      anchors.push(anchor);
      return anchor;
    },
    appendAnchor: () => void log.push('append'),
    createObjectUrl: () => {
      log.push('create');
      return 'blob:test';
    },
    revokeObjectUrl: (url) => void log.push('revoke ' + url),
    later: (task) => task(),
  };
  return { deps, log, anchors };
}

const file = new File(['<score-partwise/>'], 'My Song.musicxml');

function abort(): Error {
  const error = new Error('cancelled');
  error.name = 'AbortError';
  return error;
}

describe('shareOrDownload', () => {
  it('shares the file when the browser can share files', async () => {
    const shared: File[][] = [];
    const { deps, log } = setup({
      canShare: () => true,
      share: async (data) => void shared.push(data.files),
    });
    expect(await shareOrDownload(file, deps)).toBe('shared');
    expect(shared).toEqual([[file]]);
    expect(log).toHaveLength(0);
  });

  it('downloads when sharing is unavailable', async () => {
    const { deps, log, anchors } = setup({});
    expect(await shareOrDownload(file, deps)).toBe('downloaded');
    expect(anchors[0]?.download).toBe('My Song.musicxml');
    expect(anchors[0]?.href).toBe('blob:test');
    expect(log).toEqual(['create', 'append', 'click', 'remove', 'revoke blob:test']);
  });

  it('downloads when canShare says files are not supported', async () => {
    let called = false;
    const { deps } = setup({ canShare: () => false, share: async () => void (called = true) });
    expect(await shareOrDownload(file, deps)).toBe('downloaded');
    expect(called).toBe(false);
  });

  it('downloads when canShare throws', async () => {
    const { deps } = setup({
      canShare: () => {
        throw new TypeError('bad');
      },
      share: async () => undefined,
    });
    expect(await shareOrDownload(file, deps)).toBe('downloaded');
  });

  it('reports cancelled, without downloading, when the share sheet is dismissed', async () => {
    const { deps, log } = setup({
      canShare: () => true,
      share: async () => {
        throw abort();
      },
    });
    expect(await shareOrDownload(file, deps)).toBe('cancelled');
    expect(log).toHaveLength(0);
  });

  it('falls back to a download on other share errors', async () => {
    const { deps, log } = setup({
      canShare: () => true,
      share: async () => {
        throw new Error('NotAllowedError');
      },
    });
    expect(await shareOrDownload(file, deps)).toBe('downloaded');
    expect(log).toContain('click');
  });
});
