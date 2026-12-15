import { describe, expect, it } from 'vitest';
import { describeTuneBasis as tuneBasis } from '../search.ts';
import type { TuneRef } from '../search.ts';

const ref = (over: Partial<TuneRef>): TuneRef => ({
  tune: { id: 't', name: 'T', altNames: [], composer: null, metre: null },
  role: 'primary',
  verses: null,
  verification: 'source-stated',
  sourceKind: null,
  editionId: null,
  otherHymns: [],
  ...over,
});

describe('tuneBasis', () => {
  it('says "per a secondary source" for a source-stated pairing from a secondary source', () => {
    expect(tuneBasis(ref({ sourceKind: 'secondary' }))).toBe(', per a secondary source');
  });
  it('says "per its source" for other source-stated pairings', () => {
    expect(tuneBasis(ref({ sourceKind: 'library-provenance' }))).toBe(', per its source');
    expect(tuneBasis(ref({}))).toBe(', per its source');
  });
  it('keeps the unverified and disputed caveats, and says nothing extra for a musically verified one', () => {
    expect(tuneBasis(ref({ verification: 'unverified' }))).toBe(', unverified');
    expect(tuneBasis(ref({ verification: 'disputed' }))).toBe(', disputed');
    expect(tuneBasis(ref({ verification: 'musically-verified' }))).toBe('');
  });
});
