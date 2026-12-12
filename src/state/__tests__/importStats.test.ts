// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IMPORT_STATS_STORAGE_KEY,
  clearImportStats,
  emptyStats,
  formatOf,
  readImportStats,
  recordFileImport,
} from '../importStats.ts';
import { APP_VERSION } from '../../buildInfo.ts';

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function throwingStorage(methods: readonly string[]): void {
  const store: Record<string, () => never> = {};
  for (const m of methods) {
    store[m] = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
  }
  vi.stubGlobal('localStorage', store);
}

describe('formatOf', () => {
  it('maps extensions case-insensitively and everything else to other', () => {
    expect(formatOf('a.musicxml')).toBe('musicxml');
    expect(formatOf('A.XML')).toBe('xml');
    expect(formatOf('x.y.MXL')).toBe('mxl');
    expect(formatOf('notes.txt')).toBe('other');
    expect(formatOf('noextension')).toBe('other');
    expect(formatOf('score.pdf')).toBe('other');
  });
});

describe('recordFileImport', () => {
  it('starts empty', () => {
    expect(readImportStats()).toEqual(emptyStats());
  });

  it('counts attempts, successes and failures by format and failure code', () => {
    recordFileImport('one.mxl', null);
    recordFileImport('two.mxl', null);
    recordFileImport('three.musicxml', 'MEASURE_DURATION_MISMATCH');
    recordFileImport('four.txt', 'FILE_UNSUPPORTED_EXTENSION');
    recordFileImport('five.xml', 'XML_MALFORMED');
    recordFileImport('six.xml', 'XML_MALFORMED');
    const s = readImportStats();
    expect(s.totals).toEqual({ attempted: 6, succeeded: 2, failed: 4 });
    expect(s.byFormat.mxl).toEqual({ attempted: 2, succeeded: 2, failed: 0 });
    expect(s.byFormat.musicxml).toEqual({ attempted: 1, succeeded: 0, failed: 1 });
    expect(s.byFormat.xml).toEqual({ attempted: 2, succeeded: 0, failed: 2 });
    expect(s.byFormat.other).toEqual({ attempted: 1, succeeded: 0, failed: 1 });
    expect(s.byFailure).toEqual({ MEASURE_DURATION_MISMATCH: 1, FILE_UNSUPPORTED_EXTENSION: 1, XML_MALFORMED: 2 });
    expect(s.appVersion).toBe(APP_VERSION);
  });

  it('never stores the file name or any part of it', () => {
    recordFileImport('Secret Hymn Title.mxl', null);
    recordFileImport('/home/me/Private Anthem.xml', 'XML_MALFORMED');
    const raw = localStorage.getItem(IMPORT_STATS_STORAGE_KEY) ?? '';
    expect(raw).not.toMatch(/secret|hymn|private|anthem|home/i);
    expect(raw).not.toContain('/');
  });

  it('replaces an unrecognised failure code instead of storing it', () => {
    recordFileImport('a.xml', 'my file name.xml');
    expect(readImportStats().byFailure).toEqual({ INTERNAL_ERROR: 1 });
  });

  it('ignores malformed saved data', () => {
    localStorage.setItem(IMPORT_STATS_STORAGE_KEY, '{"totals":{"attempted":"x","failed":-3},"byFailure":{"bad key":5}}');
    expect(readImportStats()).toEqual(emptyStats());
    localStorage.setItem(IMPORT_STATS_STORAGE_KEY, 'not json');
    expect(readImportStats()).toEqual(emptyStats());
    expect(recordFileImport('a.mxl', null)).toBe(true);
    expect(readImportStats().totals.attempted).toBe(1);
  });

  it('clears the counts', () => {
    recordFileImport('a.mxl', null);
    expect(clearImportStats()).toBe(true);
    expect(localStorage.getItem(IMPORT_STATS_STORAGE_KEY)).toBeNull();
    expect(readImportStats().totals.attempted).toBe(0);
  });
});

describe('storage failures are swallowed', () => {
  it('does not throw when setItem throws', () => {
    throwingStorage(['setItem']);
    expect(() => recordFileImport('a.mxl', null)).not.toThrow();
    expect(recordFileImport('a.mxl', null)).toBe(false);
  });

  it('does not throw when getItem and removeItem throw', () => {
    throwingStorage(['getItem', 'setItem', 'removeItem']);
    expect(() => recordFileImport('a.mxl', 'XML_MALFORMED')).not.toThrow();
    expect(readImportStats()).toEqual(emptyStats());
    expect(clearImportStats()).toBe(false);
  });

  it('does not throw when the localStorage property itself throws', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(recordFileImport('a.mxl', null)).toBe(false);
    expect(readImportStats()).toEqual(emptyStats());
  });
});
