// @vitest-environment happy-dom
// Keeps public/library honest: every file is the one the catalogue describes, imports, and says where it came from.
import { describe, expect, it } from 'vitest';
import { parseCatalogue } from '../libraryTypes.ts';
import type { LibraryCatalogue } from '../libraryTypes.ts';
import {
  LIBRARY_COMMIT,
  LIBRARY_LICENCE,
  LIBRARY_LICENCE_URL,
  LIBRARY_REPO_URL,
  LIBRARY_SOURCES,
  permalinkFor,
} from '../librarySources.ts';
import { readFileFacts } from './fileFacts.ts';

interface NodeFs {
  readFileSync: (path: string) => Uint8Array;
  readdirSync: (path: string) => string[];
}
interface NodeCrypto {
  createHash: (algorithm: string) => { update: (data: Uint8Array) => { digest: (enc: string) => string } };
}
const fsSpec = 'node:fs';
const cryptoSpec = 'node:crypto';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const { createHash } = (await import(/* @vite-ignore */ cryptoSpec)) as NodeCrypto;

const libraryDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../../public/library`;
const BUDGET_BYTES = 2 * 1024 * 1024;

const raw: unknown = JSON.parse(new TextDecoder().decode(fs.readFileSync(`${libraryDir}/catalogue.json`)));
const parsed = parseCatalogue(raw);

describe('library catalogue', () => {
  it('has the expected shape', () => {
    expect(parsed).toEqual({ ok: true, value: expect.anything() });
  });

  const catalogue = (parsed.ok ? parsed.value : { entries: [] }) as LibraryCatalogue;

  it('is a small curated set within the size budget', () => {
    expect(catalogue.entries.length).toBeLessThanOrEqual(30);
    const total = catalogue.entries.reduce((sum, e) => sum + e.bytes, 0);
    expect(total).toBe(catalogue.totalBytes);
    expect(total).toBeLessThan(BUDGET_BYTES);
  });

  it('matches the curated source list one to one', () => {
    expect(catalogue.entries.map((e) => e.id)).toEqual(LIBRARY_SOURCES.map((s) => s.id));
    for (const entry of catalogue.entries) {
      expect(entry.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(entry.source.path).toBe(LIBRARY_SOURCES.find((s) => s.id === entry.id)?.path);
    }
  });

  it('has no files that the catalogue does not list, and none missing', () => {
    const onDisk = fs.readdirSync(libraryDir).filter((n) => n.endsWith('.mxl')).sort();
    expect(onDisk).toEqual(catalogue.entries.map((e) => e.file).sort());
  });

  it('gives every entry its source, licence and attribution', () => {
    for (const entry of catalogue.entries) {
      expect(entry.source.repoUrl).toBe(LIBRARY_REPO_URL);
      expect(entry.source.commit).toBe(LIBRARY_COMMIT);
      expect(entry.source.licence).toBe(LIBRARY_LICENCE);
      expect(entry.source.licenceUrl).toBe(LIBRARY_LICENCE_URL);
      expect(entry.source.permalink).toBe(permalinkFor(entry.source.path));
      expect(entry.source.attribution).toContain(entry.composer);
      expect(entry.source.attribution).toContain('CC0');
      expect(entry.fileRights).toBe('OpenScore (CC0)');
    }
  });

  it('never includes sources that were judged not free to share', () => {
    const banned = /bach_js|chorale-corpus|musetrainer|maialib/i;
    for (const entry of catalogue.entries) {
      expect(`${entry.source.repoUrl} ${entry.source.path} ${entry.source.name}`).not.toMatch(banned);
    }
  });

  for (const entry of (parsed.ok ? parsed.value.entries : [])) {
    it(`${entry.id}: the file is the catalogued one and imports`, async () => {
      const bytes = fs.readFileSync(`${libraryDir}/${entry.file}`);
      expect(bytes.length).toBe(entry.bytes);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      expect(sha256).toBe(entry.sha256);
      expect(entry.file).toBe(`${entry.id}-${sha256.slice(0, 8)}.mxl`);

      const facts = await readFileFacts(bytes, entry.file);
      expect(facts.rights).toBe('OpenScore (CC0)');
      expect(facts.key).toBe(entry.key);
      expect(facts.keyChanges).toBe(entry.keyChanges);
      expect(facts.parts).toBe(entry.parts);
      expect(facts.partCount).toBe(entry.partCount);
      expect(facts.composer).toBe(entry.composer);
      expect(facts.lyricist).toBe(entry.lyricist);
      expect(facts.arranger).toBe(entry.arranger);
      expect(facts.translator).toBe(entry.translator);
    }, 30000);
  }
});

describe('parseCatalogue', () => {
  const sample = {
    id: 'a-tune',
    title: 'A tune',
    altTitles: [],
    composer: 'Someone',
    lyricist: null,
    arranger: null,
    translator: null,
    tune: null,
    category: ['Hymn'],
    key: '1 sharp',
    keyChanges: false,
    format: 'MXL',
    parts: 'Voice',
    partCount: 1,
    file: 'a-tune-00000000.mxl',
    bytes: 10,
    sha256: '0'.repeat(64),
    fileRights: 'Public domain',
    source: {
      name: 'Source',
      repoUrl: 'https://example.test/repo',
      commit: 'a'.repeat(40),
      path: 'a.mxl',
      permalink: 'https://example.test/a.mxl',
      licence: 'CC0 1.0',
      licenceUrl: 'https://example.test/cc0',
      attribution: 'Someone',
    },
  };
  const good = { version: 1, generatedBy: 't', count: 2, totalBytes: 20, entries: [sample, { ...sample, id: 'b-tune' }] };

  it('accepts an empty catalogue and a good one', () => {
    expect(parseCatalogue({ ...good, count: 0, totalBytes: 0, entries: [] }).ok).toBe(true);
    expect(parseCatalogue(good).ok).toBe(true);
  });

  it('rejects a catalogue whose entry lacks a source field', () => {
    const bad = structuredClone(good) as { entries: { source: Record<string, unknown> }[] };
    delete bad.entries[0].source.commit;
    expect(parseCatalogue(bad).ok).toBe(false);
  });

  it('rejects duplicate ids and a wrong count', () => {
    const dup = structuredClone(good) as { entries: { id: string }[]; count: number };
    dup.entries[1].id = dup.entries[0].id;
    expect(parseCatalogue(dup).ok).toBe(false);
    expect(parseCatalogue({ ...good, count: 3 }).ok).toBe(false);
    expect(parseCatalogue(null).ok).toBe(false);
  });
});
