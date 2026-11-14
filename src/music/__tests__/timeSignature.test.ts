import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { ImportError, InvalidTimeSignatureError } from '../../import/errors.ts';
import {
  classifyTimeSignature,
  defaultTimeSignature,
  parseTimeSignature,
  resolveClassification,
} from '../rhythm/timeSignature.ts';

describe('parseTimeSignature', () => {
  it('returns valid combinations', () => {
    expect(parseTimeSignature(4, 4)).toEqual({ beats: 4, beatType: 4 });
    expect(parseTimeSignature(6, 8)).toEqual({ beats: 6, beatType: 8 });
    expect(parseTimeSignature(1, 1)).toEqual({ beats: 1, beatType: 1 });
    expect(parseTimeSignature(32, 32)).toEqual({ beats: 32, beatType: 32 });
  });

  it('rejects invalid beats', () => {
    for (const beats of [null, 0, -3, 33, 2.5, Number.NaN]) {
      expect(caught(() => parseTimeSignature(beats, 4))).toMatchObject({ code: 'TIME_SIG_INVALID' });
      expect(() => parseTimeSignature(beats, 4)).toThrow(InvalidTimeSignatureError);
    }
    expect(() => parseTimeSignature(null, 4)).toThrow(/beats/);
  });

  it('rejects invalid beat type', () => {
    for (const beatType of [null, 0, -4, 3, 5, 6, 64, 128]) {
      expect(caught(() => parseTimeSignature(4, beatType))).toMatchObject({ code: 'TIME_SIG_INVALID' });
    }
    expect(() => parseTimeSignature(4, null)).toThrow(/beat-type/);
  });

  it('rejects a present <time> with exactly one null child', () => {
    expect(() => parseTimeSignature(4, null)).toThrow(InvalidTimeSignatureError);
    expect(() => parseTimeSignature(null, 4)).toThrow(InvalidTimeSignatureError);
    expect(() => parseTimeSignature(null, null)).toThrow(InvalidTimeSignatureError);
  });

  it('errors are ImportError instances with message under 200 chars', () => {
    try {
      parseTimeSignature(0, 4);
      expect(true).toBe(false);
    } catch (e) {
      expect(e).toBeInstanceOf(ImportError);
      expect((e as Error).message.length).toBeLessThanOrEqual(200);
    }
  });
});

describe('defaultTimeSignature', () => {
  it('is 4/4', () => {
    expect(defaultTimeSignature()).toEqual({ beats: 4, beatType: 4 });
  });
});

describe('classifyTimeSignature', () => {
  it('classifies simple signatures', () => {
    expect(classifyTimeSignature({ beats: 2, beatType: 4 })).toBe('simple');
    expect(classifyTimeSignature({ beats: 3, beatType: 4 })).toBe('simple');
    expect(classifyTimeSignature({ beats: 4, beatType: 4 })).toBe('simple');
    expect(classifyTimeSignature({ beats: 2, beatType: 8 })).toBe('simple');
  });

  it('classifies compound signatures', () => {
    expect(classifyTimeSignature({ beats: 6, beatType: 8 })).toBe('compound');
    expect(classifyTimeSignature({ beats: 9, beatType: 8 })).toBe('compound');
    expect(classifyTimeSignature({ beats: 12, beatType: 8 })).toBe('compound');
  });
});

describe('resolveClassification', () => {
  it('returns the single true classification', () => {
    expect(resolveClassification(true, false)).toBe('simple');
    expect(resolveClassification(false, true)).toBe('compound');
  });

  it('throws when both flags are true', () => {
    expect(() => resolveClassification(true, true)).toThrow(InvalidTimeSignatureError);
    expect(caught(() => resolveClassification(true, true))).toMatchObject({ code: 'TIME_SIG_INVALID' });
  });

  it('throws when neither flag is true', () => {
    expect(() => resolveClassification(false, false)).toThrow(InvalidTimeSignatureError);
    expect(caught(() => resolveClassification(false, false))).toMatchObject({ code: 'TIME_SIG_INVALID' });
  });
});
