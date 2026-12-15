// Keeps public/catalogue/cac-catalogue.json honest against the library it points to and against its own rules.
import { describe, expect, it } from 'vitest';
import { searchHymns } from '../search.ts';
import type { HymnCatalogue } from '../types.ts';
import { validateCatalogue } from '../validate.ts';

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const root = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;
const raw = fs.readFileSync(`${root}/public/catalogue/cac-catalogue.json`, 'utf8');
const json = JSON.parse(raw) as HymnCatalogue;
const library = (JSON.parse(fs.readFileSync(`${root}/public/library/catalogue.json`, 'utf8')) as { entries: { id: string; sha256: string; format: 'MXL' | 'MusicXML'; source: { licence: string } }[] }).entries;

describe('shipped hymn catalogue', () => {
  it('passes the validator against the shipped library catalogue', () => {
    const r = validateCatalogue(json, { library: library.map((l) => ({ id: l.id, sha256: l.sha256, format: l.format, hymnId: l.id })) });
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

  it('marks every edition record as demonstration data, and invents no real edition', () => {
    expect(json.editions.length).toBeGreaterThanOrEqual(2);
    for (const e of json.editions) {
      expect(e.demo).toBe(true);
      expect(e.title).toMatch(/demonstration data, not a real hymnbook/);
    }
    expect(json.editionEntries.every((e) => e.demo === true)).toBe(true);
    expect(json.editionEntries.every((e) => e.printedTitle === null && e.printedFirstLine === null && e.tuneRefs.length === 0)).toBe(true);
    expect(json.hymns.filter((h) => h.demo === true).map((h) => h.id).sort()).toEqual(['demo-hymn-restricted', 'demo-hymn-rights-unknown']);
  });

  it('shows numbering that differs by edition for the same hymn, and the same number for different hymns', () => {
    const numbers = (hymn: string): string[] => json.editionEntries.filter((e) => e.hymnId === hymn).map((e) => `${e.editionId}:${e.number}`);
    expect(numbers('amazing-grace')).toEqual(['demo-edition:5', 'demo-edition-b:105']);
    const results = searchHymns(json, 'number 5');
    expect(results.map((r) => r.hymn.id)).toEqual(['amazing-grace', 'silent-night']);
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

  it('lists a demonstration hymn with unknown rights and one with restricted rights, neither playable', () => {
    for (const [id, status] of [['demo-hymn-rights-unknown', 'unknown'], ['demo-hymn-restricted', 'restricted']] as const) {
      const r = searchHymns(json, id.replace(/-/g, ' '))[0]!;
      expect(r.hymn.id).toBe(id);
      expect(r.textRights.status).toBe(status);
      expect(r.playableScore).toBeNull();
      expect(r.scores).toEqual([]);
    }
  });

  it('finds the real tunes by name and the one real metre by every spelling', () => {
    expect(searchHymns(json, 'new britain').map((r) => r.hymn.id)).toEqual(['amazing-grace']);
    for (const q of ['8.6.8.6', '86 86', '8686']) expect(searchHymns(json, q).map((r) => r.hymn.id)).toEqual(['amazing-grace']);
    expect(searchHymns(json, 'Hephzibah')[0]!.tunes.map((t) => t.tune.id)).toContain('hephzibah');
  });

  it('is small enough to ship with the app', () => {
    expect(raw.length).toBeLessThan(60_000);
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
});
