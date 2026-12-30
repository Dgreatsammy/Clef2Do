import { describe, expect, it } from 'vitest';
import type { CatalogueIndex, IndexHymn } from '../files.ts';
import { filterOptions, metreLabel, normaliseMetre, parseMetre, searchIndex } from '../indexSearch.ts';

// SYNTHETIC index: every title, tune and number is invented for these tests.
const h = (id: string, t: string, extra: Partial<IndexHymn> = {}): IndexHymn => ({ id, t, r: 'pd', h: '0'.repeat(16), ...extra });
const index: Pick<CatalogueIndex, 'hymns' | 'topics'> = {
  topics: [
    { id: 'praise', name: 'Praise' },
    { id: 'harvest', name: 'Harvest Thanksgiving' },
    { id: 'empty', name: 'Nobody has this' },
  ],
  hymns: [
    h('h12', 'Morning Light', { n: [['cac', '12']], m: '8.7.8.7', tp: ['praise'], tu: [{ i: 't-one', n: 'Alpha Tune', p: 1 }] }),
    h('h120', 'Evening Rest', { n: [['cac', '120']], m: '8.6.8.6', tp: ['harvest'] }),
    h('h123a', 'Crossing Over', { n: [['cac', '123a']], m: '8.8.8.8' }),
    h('h1', 'Another Morning', { n: [['cac', '1']], m: '6.6.8.6' }),
    h('hmulti', 'Many Tunes', {
      n: [['cac', '300'], ['old', '12']],
      m: '8.7.8.7 D',
      tp: ['praise', 'harvest'],
      tu: [
        { i: 'm-a', n: 'First Tune', p: 1, m: '8.7.8.7 D' },
        { i: 'm-b', n: 'Second Tune', an: ['Tune Zwei'], m: '8.7.8.7' },
        { i: 'm-c', n: 'Third' },
      ],
    }),
    h('haccent', 'Élan de Noël', { tu: [{ i: 'x', n: 'Königsberg' }] }),
    h('hten', 'Ten Lines', { m: '10.10.10.10', n: [['cac', '40']] }),
    h('hno', 'Plain Words Only'),
  ],
};
const ids = (q: string, f = {}): string[] => searchIndex(index, q, f).map((r) => r.hymn.id);

describe('parseMetre and normaliseMetre', () => {
  it('reads every common way to write a metre', () => {
    for (const w of ['8.7.8.7', '87 87', '8787', '8,7,8,7', '8 7 8 7', 'metre 8.7.8.7']) expect(normaliseMetre(w), w).toBe('8.7.8.7');
    expect(normaliseMetre('8.7.8.7 D')).toBe('8.7.8.7 D');
    expect(normaliseMetre('8787D')).toBe('8.7.8.7 D');
    expect(normaliseMetre('10.10.10.10')).toBe('10.10.10.10');
    expect(normaliseMetre('10 10 10 10')).toBe('10.10.10.10');
    expect(normaliseMetre('11.10.11.10')).toBe('11.10.11.10');
  });

  it('reads CM, LM and SM, with or without D, in any case', () => {
    expect(normaliseMetre('CM')).toBe('8.6.8.6');
    expect(normaliseMetre('cm')).toBe('8.6.8.6');
    expect(normaliseMetre('LM')).toBe('8.8.8.8');
    expect(normaliseMetre('SM')).toBe('6.6.8.6');
    expect(normaliseMetre('CMD')).toBe('8.6.8.6 D');
    expect(normaliseMetre('LM D')).toBe('8.8.8.8 D');
  });

  it('rejects what is not a metre', () => {
    for (const w of ['', 'hello', '8', '12', 'cmx', '0.0']) expect(parseMetre(w), w).toBeNull();
  });

  it('labels the common metres', () => {
    expect(metreLabel('8.6.8.6')).toBe('8.6.8.6 (CM)');
    expect(metreLabel('8.6.8.6 D')).toBe('8.6.8.6 D (CMD)');
    expect(metreLabel('8.7.8.7')).toBe('8.7.8.7');
  });
});

describe('searchIndex: number', () => {
  it('puts an exact number first, then numbers that start with it', () => {
    expect(ids('12').slice(0, 2).sort()).toEqual(['h12', 'hmulti']); // both have an exact 12 (hmulti in another edition)
    expect(ids('12').slice(2)).toEqual(['h120', 'h123a']);
  });

  it('matches a number with a letter, and a prefix of it', () => {
    expect(ids('123a')).toEqual(['h123a']);
    expect(ids('123')).toEqual(['h123a']);
    expect(ids('12').slice(0, 2)).toContain('h12');
  });

  it('accepts "No. 12", "number 12" and "hymn 12"', () => {
    for (const q of ['No. 12', 'number 12', 'hymn 12']) expect(ids(q).slice(0, 2), q).toContain('h12');
  });

  it('finds a hymn by any of its numbers (two editions)', () => {
    expect(ids('300')).toEqual(['hmulti']);
    expect(ids('1')[0]).toBe('h1');
    expect(ids('1').slice(1, 3).sort()).toEqual(['h12', 'hmulti']);
    expect(ids('1').slice(3)).toEqual(['h120', 'h123a']);
  });

  it('is not fooled by a short number matching metres: 6 does not list every 8.6.8.6 hymn', () => {
    expect(ids('6')).toEqual([]);
  });
});

describe('searchIndex: title, tune, topic', () => {
  it('matches title words by prefix, ignoring case and accents', () => {
    expect(ids('morn')).toEqual(['h12', 'h1']);
    expect(ids('MORNING')).toEqual(['h12', 'h1']);
    expect(ids('elan')).toEqual(['haccent']);
    expect(ids('noel')).toEqual(['haccent']);
    expect(ids('konigsberg')).toEqual(['haccent']);
  });

  it('ranks an exact title above a title that starts with the query above a word match', () => {
    expect(ids('morning light')).toEqual(['h12']);
    expect(ids('another morning')[0]).toBe('h1');
    expect(ids('morning')).toEqual(['h12', 'h1']);
    const r = searchIndex(index, 'morning light');
    expect(r[0]?.rank).toBe(2);
    expect(searchIndex(index, 'morning')[0]?.rank).toBe(3);
    expect(searchIndex(index, 'morning')[1]?.rank).toBe(4);
  });

  it('matches every tune of a hymn that has several, by name or alternative name, and says which tune matched', () => {
    const r = searchIndex(index, 'zwei');
    expect(r.map((x) => x.hymn.id)).toEqual(['hmulti']);
    expect(r[0]?.matchedTunes).toEqual(['m-b']);
    expect(searchIndex(index, 'third')[0]?.matchedTunes).toEqual(['m-c']);
    expect(ids('first tune')).toEqual(['hmulti']);
    expect(ids('alpha tune')).toEqual(['h12']);
  });

  it('matches a topic by name and by word prefix', () => {
    expect(ids('praise').sort()).toEqual(['h12', 'hmulti']);
    expect(ids('thanks').sort()).toEqual(['h120', 'hmulti']);
    expect(ids('harvest').sort()).toEqual(['h120', 'hmulti']);
  });

  it('requires every word of the query, which may come from title, tune and topic together', () => {
    expect(ids('morning praise')).toEqual(['h12']);
    expect(ids('morning zzz')).toEqual([]);
  });

  it('finds nothing for text that is nowhere', () => {
    expect(ids('zzzz')).toEqual([]);
  });
});

describe('searchIndex: metre', () => {
  it('matches a metre however it is written, and by CM, LM and SM', () => {
    for (const q of ['8.6.8.6', '86 86', '8686', 'CM', 'cm']) expect(ids(q), q).toEqual(['h120']);
    expect(ids('LM')).toEqual(['h123a']);
    expect(ids('SM')).toEqual(['h1']);
    expect(ids('10.10.10.10')).toEqual(['hten']);
  });

  it('finds a hymn by the metre of any of its tunes, and a plain metre also lists the doubled ones, after the exact ones', () => {
    expect(ids('8.7.8.7').sort()).toEqual(['h12', 'hmulti']);
    const r = searchIndex(index, '8.7.8.7 D');
    expect(r.map((x) => x.hymn.id)).toEqual(['hmulti']);
    expect(r[0]?.matchedTunes).toContain('m-a');
  });
});

describe('searchIndex: empty query and filters', () => {
  it('lists everything by number then title when the query is empty', () => {
    // hmulti's smallest number is also 12 (in another edition); equal numbers fall back to the title.
    expect(ids('')).toEqual(['h1', 'hmulti', 'h12', 'hten', 'h120', 'h123a', 'haccent', 'hno']);
    expect(ids('')).toHaveLength(index.hymns.length);
  });

  it('filters by topic (any of the chosen) and by metre', () => {
    expect(ids('', { topics: ['praise'] }).sort()).toEqual(['h12', 'hmulti']);
    expect(ids('', { topics: ['praise', 'harvest'] }).sort()).toEqual(['h12', 'h120', 'hmulti']);
    expect(ids('', { metres: ['8.6.8.6'] })).toEqual(['h120']);
    expect(ids('', { metres: ['8.7.8.7'] }).sort()).toEqual(['h12', 'hmulti']);
  });

  it('combines filters with the query (topic AND metre AND text)', () => {
    expect(ids('morning', { topics: ['praise'] })).toEqual(['h12']);
    expect(ids('', { topics: ['praise'], metres: ['8.7.8.7 D'] })).toEqual(['hmulti']);
    expect(ids('morning', { metres: ['8.6.8.6'] })).toEqual([]);
  });

  it('builds chips only from topics and metres that exist, most common metre first', () => {
    const o = filterOptions(index);
    expect(o.topics.map((t) => `${t.name}:${t.count}`)).toEqual(['Harvest Thanksgiving:2', 'Praise:2']);
    expect(o.metres[0]?.key).toBe('8.7.8.7');
    expect(o.metres.find((m) => m.key === '8.6.8.6')?.label).toBe('8.6.8.6 (CM)');
  });
});

describe('searchIndex at 1,000+ hymns', () => {
  it('stays instant on a synthetic index of 1,200 hymns', () => {
    const many: IndexHymn[] = Array.from({ length: 1200 }, (_, i) =>
      h(`syn-${i}`, `Synthetic hymn ${i} of many`, { n: [['cac', String(i + 1)]], m: i % 3 === 0 ? '8.6.8.6' : '8.7.8.7', tu: [{ i: `tune-${i}`, n: `Tune ${i}` }] }),
    );
    const big = { hymns: many, topics: [] };
    const start = performance.now();
    for (const q of ['1', '600', 'hymn 9', 'many', 'CM', '8.7.8.7', 'tune 77']) searchIndex(big, q);
    expect(performance.now() - start).toBeLessThan(1500);
    expect(searchIndex(big, '1000')[0]?.hymn.id).toBe('syn-999');
    expect(searchIndex(big, '12').map((r) => r.hymn.id).slice(0, 2)).toEqual(['syn-11', 'syn-119']);
  });
});
