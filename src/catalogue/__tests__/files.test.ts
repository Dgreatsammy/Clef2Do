import { describe, expect, it } from 'vitest';
import { buildCatalogueFiles, detailHashes, detailPath, diffHashes, shipErrors } from '../files.ts';
import type { BuildOptions } from '../files.ts';
import type { HymnCatalogue } from '../types.ts';
import { validateCatalogue } from '../validate.ts';
import { LIBRARY, SHA_A, syntheticCatalogue } from './fixtures.ts';

interface NodeCrypto {
  createHash: (name: string) => { update: (s: string) => { digest: (enc: string) => string } };
}
const cryptoSpec = 'node:crypto';
const nodeCrypto = (await import(/* @vite-ignore */ cryptoSpec)) as NodeCrypto;
const sha256 = (s: string): string => nodeCrypto.createHash('sha256').update(s).digest('hex');
const options: BuildOptions = { library: LIBRARY, sha256 };

/** The synthetic catalogue with every unknown right made known, so it may ship. */
function shippable(): HymnCatalogue {
  const c = syntheticCatalogue();
  for (const r of c.rights) if (r.status === 'unknown') r.status = 'restricted';
  return c;
}

describe('buildCatalogueFiles', () => {
  it('builds an index, one detail file per hymn and a manifest', () => {
    const r = buildCatalogueFiles(shippable(), options);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.files).filter((n) => n.startsWith('hymns/'))).toHaveLength(4);
    expect(r.manifest.counts).toMatchObject({ hymns: 4, numbered: 3, withScore: 1 });
    expect(r.manifest.index.sha256).toBe(sha256(r.files['index.json']!));
    expect(r.manifest.index.bytes).toBe(new TextEncoder().encode(r.files['index.json']!).length);
  });

  it('puts number, title, tunes, metre, topics and rights in the index, and the playable score on its tune', () => {
    const r = buildCatalogueFiles(shippable(), options);
    if (!r.ok) throw new Error('build failed');
    const alpha = r.index.hymns.find((h) => h.id === 'syn-alpha')!;
    expect(alpha).toMatchObject({ t: 'Synthetic Alpha', a: ['Alpha Prime'], m: '8.7.8.7', tp: ['praise'], r: 'pd' });
    expect(alpha.n).toEqual([['ed-one', '5'], ['ed-two', '17']]);
    expect(alpha.tu?.map((t) => t.n)).toEqual(['SYNTHETIC ONE', 'Synthetic Two']);
    expect(alpha.tu?.[0]).toMatchObject({ p: 1, an: ['Tune Uno'], m: '8.7.8.7', s: ['lib-a', SHA_A.slice(0, 12)] });
    expect(alpha.tu?.[1]?.s).toBeUndefined();
    expect(r.index.hymns.find((h) => h.id === 'syn-beta')?.s).toBeUndefined();
  });

  it('keeps lyrics and first lines out of the index and only in the detail file', () => {
    const r = buildCatalogueFiles(shippable(), options);
    if (!r.ok) throw new Error('build failed');
    expect(r.files['index.json']).not.toContain('zebra');
    expect(r.files['index.json']).not.toContain('first line');
    const detail = r.files[detailPath('syn-alpha', r.index.hymns[0]!.h)]!;
    expect(detail).toContain('zebra');
  });

  it('writes self-contained detail files that validate on their own, with the hash in the name', () => {
    const r = buildCatalogueFiles(shippable(), options);
    if (!r.ok) throw new Error('build failed');
    for (const h of r.index.hymns) {
      const text = r.files[detailPath(h.id, h.h)]!;
      expect(sha256(text).startsWith(h.h)).toBe(true);
      const parsed = validateCatalogue(JSON.parse(text), { library: LIBRARY });
      expect(parsed.ok ? [] : parsed.errors).toEqual([]);
      expect((JSON.parse(text) as HymnCatalogue).hymns.map((x) => x.id)).toEqual([h.id]);
    }
    expect(r.manifest.counts.detailBytes).toBe(
      Object.entries(r.files).filter(([n]) => n.startsWith('hymns/')).reduce((n, [, t]) => n + new TextEncoder().encode(t).length, 0),
    );
  });

  it('is deterministic', () => {
    const a = buildCatalogueFiles(shippable(), options);
    const b = buildCatalogueFiles(shippable(), options);
    expect(a.ok && b.ok && JSON.stringify(a.files) === JSON.stringify(b.files)).toBe(true);
  });

  it('only a changed hymn gets a new file name and hash (incremental update)', () => {
    const before = buildCatalogueFiles(shippable(), options);
    const edited = shippable();
    edited.hymns.find((h) => h.id === 'syn-beta')!.altTitles = ['Beta Prime'];
    const after = buildCatalogueFiles(edited, options);
    if (!before.ok || !after.ok) throw new Error('build failed');
    const diff = diffHashes(detailHashes(before.index), after.index);
    expect(diff).toEqual({ added: [], changed: ['syn-beta'], removed: [] });
    const oldNames = new Set(Object.keys(before.files));
    const fresh = Object.keys(after.files).filter((n) => n.startsWith('hymns/') && !oldNames.has(n));
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toContain('syn-beta.');
  });

  it('reports added and removed hymns, and everything as added for a device that has nothing', () => {
    const base = buildCatalogueFiles(shippable(), options);
    if (!base.ok) throw new Error('build failed');
    const smaller = { ...base.index, hymns: base.index.hymns.filter((h) => h.id !== 'syn-delta') };
    expect(diffHashes(detailHashes(base.index), smaller)).toEqual({ added: [], changed: [], removed: ['syn-delta'] });
    expect(diffHashes(detailHashes(smaller), base.index)).toEqual({ added: ['syn-delta'], changed: [], removed: [] });
    expect(diffHashes(null, base.index).added).toHaveLength(4);
    expect(diffHashes(detailHashes(base.index), base.index)).toEqual({ added: [], changed: [], removed: [] });
  });
});

describe('rights gate on shipping', () => {
  it('refuses an item with unknown rights and no score of known rights', () => {
    const r = buildCatalogueFiles(syntheticCatalogue(), options);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.join('\n')).toContain('rights for hymn-text syn-gamma are unknown, so it is refused');
  });

  it('allows unknown text rights when the hymn has a playable score whose own rights are known, and marks it unk', () => {
    const c = shippable();
    c.rights.find((r) => r.subjectId === 'syn-alpha' && r.subjectType === 'hymn-text')!.status = 'unknown';
    c.rights.find((r) => r.subjectId === 'syn-alpha')!.uses = { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: false };
    c.hymns.find((h) => h.id === 'syn-alpha')!.firstLine = null;
    delete c.hymns.find((h) => h.id === 'syn-alpha')!.lyrics;
    const r = buildCatalogueFiles(c, options);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.index.hymns.find((h) => h.id === 'syn-alpha')?.r).toBe('unk');
  });

  it('refuses unknown rights when the only score has unknown rights too', () => {
    const c = shippable();
    c.rights.find((r) => r.subjectId === 'syn-alpha' && r.subjectType === 'hymn-text')!.status = 'unknown';
    c.rights.find((r) => r.subjectId === 'syn-alpha' && r.subjectType === 'hymn-text')!.uses = { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: false };
    c.hymns.find((h) => h.id === 'syn-alpha')!.firstLine = null;
    delete c.hymns.find((h) => h.id === 'syn-alpha')!.lyrics;
    c.rights.find((r) => r.id === 'r-sc-alpha')!.status = 'unknown';
    c.rights.find((r) => r.id === 'r-sc-alpha')!.uses.publishScore = false;
    c.scores[0]!.playable = false;
    expect(shipErrors(c).join('\n')).toContain('syn-alpha');
  });

  it('refuses demonstration records', () => {
    const c = shippable();
    c.hymns[0]!.demo = true;
    expect(shipErrors(c).join('\n')).toContain('demonstration records are not shipped');
    expect(buildCatalogueFiles(c, options).ok).toBe(false);
  });

  it('refuses a catalogue the validator refuses (a malformed metre, a duplicated number, a missing rights record)', () => {
    const bad = shippable();
    bad.hymns[0]!.metre = 'eight seven';
    expect(buildCatalogueFiles(bad, options).ok).toBe(false);
    const dup = shippable();
    dup.editionEntries.push({ editionId: 'ed-one', number: '5', hymnId: 'syn-beta', printedTitle: null, printedFirstLine: null, tuneRefs: [] });
    const r = buildCatalogueFiles(dup, options);
    expect(r.ok ? '' : r.errors.join('\n')).toContain('used twice');
    const none = shippable();
    none.rights = none.rights.filter((x) => x.id !== 'r-beta');
    expect(buildCatalogueFiles(none, options).ok).toBe(false);
  });
});
