// @vitest-environment happy-dom
// Keeps public/library honest: every file is the one the catalogue describes, imports, and says where it came from.
import { describe, expect, it } from 'vitest';
import { parseCatalogue } from '../libraryTypes.ts';
import type { LibraryCatalogue } from '../libraryTypes.ts';
import { LIBRARY_ORIGINS, LIBRARY_SOURCES, permalinkFor } from '../librarySources.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { runImportPipeline } from '../../import/pipeline.ts';
import { isSatb, readFileFacts } from './fileFacts.ts';
import { SatbVoice } from '../../music/types.ts';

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
const isScoreFile = (n: string): boolean => /\.(mxl|musicxml)$/.test(n);

const raw: unknown = JSON.parse(new TextDecoder().decode(fs.readFileSync(`${libraryDir}/catalogue.json`)));
const parsed = parseCatalogue(raw);

describe('satb fact (D-106)', () => {
  it('is true only for Lift Every Voice and Sing, and only with four parts', () => {
    const cat = (parsed.ok ? parsed.value : { entries: [] }) as LibraryCatalogue;
    expect(cat.entries.filter((e) => e.satb).map((e) => e.id)).toEqual(['lift-every-voice-and-sing']);
    for (const e of cat.entries.filter((x) => x.satb)) expect(e.partCount).toBe(4);
  });

  it('is computed from the importer’s own identification, once per voice', () => {
    expect(isSatb([SatbVoice.Soprano, SatbVoice.Alto, SatbVoice.Tenor, SatbVoice.Bass])).toBe(true);
    expect(isSatb([SatbVoice.Bass, SatbVoice.Tenor, SatbVoice.Alto, SatbVoice.Soprano])).toBe(true);
    expect(isSatb([SatbVoice.Soprano, SatbVoice.Alto, SatbVoice.Tenor])).toBe(false);
    expect(isSatb([SatbVoice.Soprano, SatbVoice.Soprano, SatbVoice.Tenor, SatbVoice.Bass])).toBe(false);
    expect(isSatb([SatbVoice.Soprano, SatbVoice.Alto, SatbVoice.Tenor, null])).toBe(false);
    expect(isSatb([null, null, null, null])).toBe(false);
    expect(isSatb([])).toBe(false);
  });
});

describe('library catalogue', () => {
  it('has the expected shape', () => {
    expect(parsed).toEqual({ ok: true, value: expect.anything() });
  });

  const catalogue = (parsed.ok ? parsed.value : { entries: [] }) as LibraryCatalogue;

  it('is a small curated set within the size budget', () => {
    expect(catalogue.entries.length).toBeGreaterThanOrEqual(1);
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
    const onDisk = fs.readdirSync(libraryDir).filter(isScoreFile).sort();
    expect(onDisk).toEqual(catalogue.entries.map((e) => e.file).sort());
  });

  it('gives every entry its source, pinned commit, licence and attribution', () => {
    for (const entry of catalogue.entries) {
      const item = LIBRARY_SOURCES.find((s) => s.id === entry.id);
      expect(item, entry.id).toBeDefined();
      if (item === undefined) continue;
      const origin = LIBRARY_ORIGINS[item.origin];
      expect(entry.source.name).toBe(origin.name);
      expect(entry.source.repoUrl).toBe(origin.repoUrl);
      expect(entry.source.repoUrl).toMatch(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/);
      expect(entry.source.commit).toBe(origin.commit);
      expect(entry.source.licence).toBe(item.licence);
      expect(entry.source.licenceUrl).toBe(item.licenceUrl);
      expect(entry.source.permalink).toBe(permalinkFor(item.origin, entry.source.path));
      expect(entry.source.permalink).toContain(origin.commit);
      expect(entry.source.attribution).toContain(entry.composer);
      expect(entry.source.attribution).toContain(item.licence);
      expect(entry.source.attribution).toContain(origin.repoUrl);
      expect(entry.fileRights).toBe(item.fileRights);
      expect(entry.format).toBe(entry.file.endsWith('.mxl') ? 'MXL' : 'MusicXML');
    }
  });

  it('never includes sources that were judged not free to share', () => {
    const banned = /bach_js|chorale-corpus|musetrainer|maialib|real-hymns|OpenScore\/Lieder/i;
    for (const entry of catalogue.entries) {
      expect(`${entry.source.repoUrl} ${entry.source.path} ${entry.source.name}`).not.toMatch(banned);
    }
  });

  it('takes no file whose own rights text is empty, and no music21 Bach chorale or unlicensed hymn repository (D-092)', () => {
    const banned = /music21\/corpus\/bach\/|sjbowden|mzealey\/openhymnal|Cantus-Proprius/i;
    for (const entry of catalogue.entries) {
      expect(entry.fileRights.trim().length).toBeGreaterThan(0);
      expect(`${entry.source.repoUrl} ${entry.source.path}`).not.toMatch(banned);
    }
  });

  for (const entry of (parsed.ok ? parsed.value.entries : [])) {
    it(`${entry.id}: the file is the catalogued one and imports`, async () => {
      const bytes = fs.readFileSync(`${libraryDir}/${entry.file}`);
      expect(bytes.length).toBe(entry.bytes);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      expect(sha256).toBe(entry.sha256);
      expect(entry.file).toMatch(new RegExp(`^${entry.id}-${sha256.slice(0, 8)}\\.(mxl|musicxml)$`));

      const facts = await readFileFacts(bytes, entry.file);
      expect(facts.rights).toBe(entry.fileRights);
      expect(facts.key).toBe(entry.key);
      expect(facts.keyChanges).toBe(entry.keyChanges);
      expect(facts.parts).toBe(entry.parts);
      expect(facts.partCount).toBe(entry.partCount);
      expect(facts.satb).toBe(entry.satb);
      expect(facts.composer).toBe(entry.composer);
      expect(facts.lyricist).toBe(entry.lyricist);
      expect(facts.arranger).toBe(entry.arranger);
      expect(facts.translator).toBe(entry.translator);

      // It imports with the app's own importer and plays to the end: the last notes sound in the last measures.
      const imported = await runImportPipeline(new File([new Uint8Array(bytes).buffer as ArrayBuffer], entry.file));
      expect(imported.ok).toBe(true);
      if (!imported.ok) return;
      const timeline = buildTimeline(imported.value);
      expect(timeline.totalBeats).toBeGreaterThan(0);
      const notes = timeline.parts.flatMap((p) => p.notes);
      expect(notes.length).toBeGreaterThan(0);
      const lastEnd = Math.max(...notes.map((n) => n.startBeat + n.lengthBeats));
      expect(lastEnd).toBeLessThanOrEqual(timeline.totalBeats + 1e-6);
      expect(lastEnd).toBeGreaterThanOrEqual(timeline.totalBeats * 0.9);
      const measures = Math.max(...imported.value.parts.map((p) => p.measures.length));
      expect(Math.max(...notes.map((n) => n.measureIndex))).toBeGreaterThanOrEqual(Math.floor(measures * 0.9) - 1);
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
    satb: false,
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

  it('requires the satb fact, and refuses satb for anything but four parts', () => {
    const missing = structuredClone(good) as { entries: Record<string, unknown>[] };
    delete missing.entries[0].satb;
    expect(parseCatalogue(missing).ok).toBe(false);
    const twoParts = structuredClone(good) as { entries: { satb: boolean; partCount: number }[] };
    twoParts.entries[0].satb = true;
    twoParts.entries[0].partCount = 2;
    expect(parseCatalogue(twoParts).ok).toBe(false);
    twoParts.entries[0].partCount = 4;
    expect(parseCatalogue(twoParts).ok).toBe(true);
  });

  it('rejects duplicate ids and a wrong count', () => {
    const dup = structuredClone(good) as { entries: { id: string }[]; count: number };
    dup.entries[1].id = dup.entries[0].id;
    expect(parseCatalogue(dup).ok).toBe(false);
    expect(parseCatalogue({ ...good, count: 3 }).ok).toBe(false);
    expect(parseCatalogue(null).ok).toBe(false);
  });
});
