// Keeps the shipped catalogue honest: the authoring file (data/catalogue/catalogue.json) against the library it points
// to and against its own rules, and the built files in public/catalogue against the authoring file.
import { describe, expect, it } from 'vitest';
import { buildCatalogueFiles, shipErrors } from '../files.ts';
import { searchHymns } from '../search.ts';
import type { HymnCatalogue } from '../types.ts';
import { validateCatalogue } from '../validate.ts';

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
  readdirSync: (path: string) => string[];
}
interface NodeCrypto {
  createHash: (name: string) => { update: (s: string) => { digest: (enc: string) => string } };
}
const fsSpec = 'node:fs';
const cryptoSpec = 'node:crypto';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const nodeCrypto = (await import(/* @vite-ignore */ cryptoSpec)) as NodeCrypto;
const root = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;
const sha256 = (s: string): string => nodeCrypto.createHash('sha256').update(s).digest('hex');
const raw = fs.readFileSync(`${root}/data/catalogue/catalogue.json`, 'utf8');
const json = JSON.parse(raw) as HymnCatalogue;
type LibEntry = { id: string; sha256: string; format: 'MXL' | 'MusicXML'; category: string[]; source: { licence: string } };
const library = (JSON.parse(fs.readFileSync(`${root}/public/library/catalogue.json`, 'utf8')) as { entries: LibEntry[] }).entries;
const refs = library.map((l) => ({ id: l.id, sha256: l.sha256, format: l.format, hymnId: l.id }));

describe('shipped hymn catalogue (authoring file)', () => {
  it('passes the validator against the shipped library catalogue', () => {
    const r = validateCatalogue(json, { library: refs });
    expect(r.ok ? [] : r.errors).toEqual([]);
  });

  it('has a schema version and a data version', () => {
    expect(json.schemaVersion).toBe(1);
    expect(json.dataVersion).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('maps the 9 library scores one to one: each library file has one hymn, one score, the same sha', () => {
    expect(json.scores).toHaveLength(library.length);
    for (const entry of library) {
      const score = json.scores.find((s) => s.libraryEntryId === entry.id);
      expect(score?.sha256).toBe(entry.sha256);
      expect(json.hymns.some((h) => h.id === score?.hymnId)).toBe(true);
    }
  });

  it('takes score rights from the library licence fields', () => {
    for (const entry of library) {
      const score = json.scores.find((s) => s.libraryEntryId === entry.id)!;
      const rights = json.rights.find((r) => r.subjectType === 'score' && r.subjectId === score.id)!;
      expect(rights.uses.publishScore).toBe(true);
      if (entry.source.licence === 'CC0 1.0' || entry.source.licence === 'CC BY 3.0') {
        expect(rights.status).toBe('licensed');
        expect(rights.licence).toBe(entry.source.licence);
      } else {
        expect(rights.status).toBe('public-domain-verified');
      }
    }
  });

  it('holds no full lyrics, and a first line only where the rights allow it', () => {
    for (const h of json.hymns) {
      expect(h.lyrics).toBeUndefined();
      const rights = json.rights.find((r) => r.subjectType === 'hymn-text' && r.subjectId === h.id)!;
      if (h.firstLine !== null) expect(rights.uses.showFirstLine).toBe(true);
      expect(rights.uses.showFullLyrics).toBe(false);
    }
    expect(json.hymns.filter((h) => h.firstLine !== null).map((h) => h.id).sort()).toEqual([
      'at-calvary',
      'for-a-thousand-tongues',
      'lift-every-voice-and-sing',
      'where-you-lead',
    ]);
  });

  it('keeps private evidence out of the file', () => {
    expect(raw).not.toMatch(/"(private)?evidence(Text|File|Url|Document)?"\s*:/i);
    expect(json.rights.filter((r) => r.status === 'permission-granted')).toEqual([]);
    expect(json.rights.every((r) => r.evidenceRef === null)).toBe(true);
  });

  it('contains no local requests and no sandbox paths', () => {
    expect(Object.keys(json).some((k) => k.toLowerCase().includes('request'))).toBe(false);
    const forbidden = ['/pro' + 'jects/', '/t' + 'mp/', '/ho' + 'me/', '.com' + 'pat', '.ha' + 'rk', 'inner_' + 'container'];
    for (const bad of forbidden) expect(raw.includes(bad), bad).toBe(false);
  });

  it('holds no demonstration material: no demo flag, no invented edition, no demo hymn', () => {
    expect(raw).not.toMatch(/"demo"\s*:/);
    expect(raw).not.toMatch(/demonstration|Sample edition/i);
    expect(json.editions).toEqual([]);
    expect(json.editionEntries).toEqual([]);
    expect(json.hymns.map((h) => h.id).filter((id) => id.startsWith('demo'))).toEqual([]);
    expect(shipErrors(json)).toEqual([]);
  });

  it('invents no CAC hymn number, title or tune: every hymn is one of the library hymns and carols', () => {
    expect(json.hymns.map((h) => h.id).sort()).toEqual(library.map((l) => l.id).sort());
    expect(json.hymns.map((h) => h.id).sort()).toEqual(
      ['amazing-grace', 'at-calvary', 'deck-the-halls', 'for-a-thousand-tongues', 'good-king-wenceslas', 'lift-every-voice-and-sing', 'silent-night', 'we-wish-you-a-merry-christmas', 'where-you-lead'],
    );
    expect(json.hymns.some((h) => /\bCAC\b/i.test(h.title))).toBe(false);
  });

  it('keeps Find a Score focused: every library entry is a hymn or a carol', () => {
    for (const e of library) expect(e.category.some((c) => c === 'Hymn' || c === 'Carol'), e.id).toBe(true);
  });

  it('demonstrates hymn-to-tune many-to-many only with cited sources, and leaves tune-to-hymn one to one', () => {
    const forAg = json.associations.filter((a) => a.hymnId === 'amazing-grace');
    expect(forAg.map((a) => `${a.tuneId}:${a.role}`)).toEqual(['new-britain:primary', 'hephzibah:alternative', 'arlington:alternative']);
    for (const a of json.associations) {
      expect(a.source.name.length).toBeGreaterThan(0);
      expect(a.source.url).toMatch(/^https:\/\//);
      expect(a.source.note.length).toBeGreaterThan(0);
    }
    const hymnsPerTune = new Map<string, Set<string>>();
    for (const a of json.associations) hymnsPerTune.set(a.tuneId, (hymnsPerTune.get(a.tuneId) ?? new Set()).add(a.hymnId));
    expect([...hymnsPerTune.values()].every((s) => s.size === 1)).toBe(true);
  });

  it('finds the real tunes by name and the one real metre by every spelling', () => {
    expect(searchHymns(json, 'new britain').map((r) => r.hymn.id)).toEqual(['amazing-grace']);
    for (const q of ['8.6.8.6', '86 86', '8686']) expect(searchHymns(json, q).map((r) => r.hymn.id)).toEqual(['amazing-grace']);
    expect(searchHymns(json, 'Hephzibah')[0]!.tunes.map((t) => t.tune.id)).toContain('hephzibah');
  });

  it('does not present the Wikipedia-sourced tune pairings or the implied metre as confirmed', () => {
    const grace = json.associations.filter((a) => a.hymnId === 'amazing-grace' && a.source.kind === 'secondary');
    expect(grace.length).toBeGreaterThan(0);
    for (const a of grace) {
      const v = json.verifications.find((x) => x.subjectType === 'association' && x.subjectId === a.id);
      expect(v?.result).toBe('partial');
      expect(v?.notes).toBe('Secondary source only; not checked against a hymnal.');
    }
    const metre = json.verifications.find((x) => x.subjectType === 'hymn' && x.subjectId === 'amazing-grace');
    expect(metre?.result).toBe('partial');
  });

  it('marks the four text rights that rest on the score file\'s own statement', () => {
    const marked = json.rights.filter((r) => r.sourceStatedOnly === true).map((r) => r.subjectId).sort();
    expect(marked).toEqual(['at-calvary', 'for-a-thousand-tongues', 'lift-every-voice-and-sing', 'where-you-lead']);
    const cc = json.rights.find((r) => r.subjectId === 'for-a-thousand-tongues' && r.subjectType === 'hymn-text');
    expect(cc?.licenceUrl).toMatch(/^https:\/\/creativecommons\.org\//);
  });

  it('ships a hymn with unassessed text rights only because it has a score with known rights (the five carols and Amazing Grace)', () => {
    const unknown = json.rights.filter((r) => r.status === 'unknown').map((r) => r.subjectId).sort();
    expect(unknown).toEqual(['amazing-grace', 'deck-the-halls', 'good-king-wenceslas', 'silent-night', 'we-wish-you-a-merry-christmas']);
    for (const id of unknown) {
      const score = json.scores.find((s) => s.hymnId === id && s.playable)!;
      expect(json.rights.find((r) => r.subjectType === 'score' && r.subjectId === score.id)?.status).not.toBe('unknown');
    }
  });
});

describe('shipped hymn catalogue (built files in public/catalogue)', () => {
  const built = buildCatalogueFiles(json, { library: refs, sha256 });

  it('builds from the authoring file', () => {
    expect(built.ok ? [] : built.errors).toEqual([]);
  });

  it('is exactly what the import script writes: nothing is stale, missing or left over', () => {
    if (!built.ok) throw new Error('build failed');
    for (const [name, text] of Object.entries(built.files)) {
      expect(fs.readFileSync(`${root}/public/catalogue/${name}`, 'utf8'), `${name} is out of date; run node scripts/catalogue-import.mjs build`).toBe(text);
    }
    const onDisk = fs.readdirSync(`${root}/public/catalogue/hymns`).map((n) => `hymns/${n}`).sort();
    expect(onDisk).toEqual(Object.keys(built.files).filter((n) => n.startsWith('hymns/')).sort());
    expect(fs.readdirSync(`${root}/public/catalogue`).sort()).toEqual(['hymns', 'index.json', 'manifest.json']);
  });

  it('keeps the index small: well under 400 bytes a hymn, so 1,000 hymns stay under 400 KB', () => {
    if (!built.ok) throw new Error('build failed');
    const perHymn = built.manifest.index.bytes / built.index.hymns.length;
    expect(perHymn).toBeLessThan(400);
    expect(built.manifest.index.bytes).toBeLessThan(5_000);
  });

  it('ships no sandbox path and no demonstration marker in any built file', () => {
    if (!built.ok) throw new Error('build failed');
    const forbidden = ['/pro' + 'jects/', '/t' + 'mp/', '/ho' + 'me/', 'inner_' + 'container'];
    for (const [name, text] of Object.entries(built.files)) {
      for (const bad of forbidden) expect(text.includes(bad), `${name} ${bad}`).toBe(false);
      expect(text).not.toMatch(/"demo"\s*:|demonstration/i);
    }
  });
});
