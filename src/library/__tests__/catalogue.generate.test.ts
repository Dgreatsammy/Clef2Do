// @vitest-environment happy-dom
// Writes public/library/catalogue.json and copies the chosen files from a checkout of OpenScore/Lieder.
// It does nothing unless SOLFA_LIBRARY_WRITE=1, so a normal `pnpm test` never changes files.
//   SOLFA_LIBRARY_WRITE=1 SOLFA_LIEDER_DIR=<checkout of OpenScore/Lieder at LIBRARY_COMMIT> pnpm exec vitest --run src/library
// Without SOLFA_LIEDER_DIR it re-reads the files already in public/library, so a re-run changes nothing.
import { describe, expect, it } from 'vitest';
import { LIBRARY_CATALOGUE_VERSION, parseCatalogue } from '../libraryTypes.ts';
import type { LibraryCatalogue, LibraryEntry } from '../libraryTypes.ts';
import {
  LIBRARY_COMMIT,
  LIBRARY_LICENCE,
  LIBRARY_LICENCE_URL,
  LIBRARY_REPO_NAME,
  LIBRARY_REPO_URL,
  LIBRARY_SOURCES,
  permalinkFor,
} from '../librarySources.ts';
import { readFileFacts } from './fileFacts.ts';

interface NodeFs {
  readFileSync: (path: string) => Uint8Array;
  writeFileSync: (path: string, data: string | Uint8Array) => void;
  existsSync: (path: string) => boolean;
  readdirSync: (path: string) => string[];
  mkdirSync: (path: string, options: { recursive: true }) => void;
}
interface NodeCrypto {
  createHash: (algorithm: string) => { update: (data: Uint8Array) => { digest: (enc: string) => string } };
}
const fsSpec = 'node:fs';
const cryptoSpec = 'node:crypto';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const { createHash } = (await import(/* @vite-ignore */ cryptoSpec)) as NodeCrypto;

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const libraryDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../../public/library`;
const writing = env.SOLFA_LIBRARY_WRITE === '1';

describe.skipIf(!writing)('library catalogue generator', () => {
  it('writes public/library from the curated source list', async () => {
    const lieder = env.SOLFA_LIEDER_DIR;
    const existing = fs.existsSync(`${libraryDir}/catalogue.json`)
      ? (JSON.parse(new TextDecoder().decode(fs.readFileSync(`${libraryDir}/catalogue.json`))) as LibraryCatalogue)
      : null;
    fs.mkdirSync(libraryDir, { recursive: true });

    const entries: LibraryEntry[] = [];
    for (const item of LIBRARY_SOURCES) {
      let bytes: Uint8Array;
      if (lieder !== undefined && lieder !== '') {
        bytes = fs.readFileSync(`${lieder}/${item.path}`);
      } else {
        const old = existing?.entries.find((e) => e.id === item.id);
        if (old === undefined) throw new Error(`Set SOLFA_LIEDER_DIR: ${item.id} is not in the catalogue yet`);
        bytes = fs.readFileSync(`${libraryDir}/${old.file}`);
      }
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const file = `${item.id}-${sha256.slice(0, 8)}.mxl`;
      const facts = await readFileFacts(bytes, file);
      if (facts.composer === null) throw new Error(`${item.id}: the file names no composer`);
      if (facts.rights !== 'OpenScore (CC0)') throw new Error(`${item.id}: unexpected rights text ${String(facts.rights)}`);
      fs.writeFileSync(`${libraryDir}/${file}`, bytes);
      const credit = [
        `Music: ${facts.composer}`,
        facts.lyricist !== null ? `Words: ${facts.lyricist}` : null,
        facts.translator !== null ? `Translation: ${facts.translator}` : null,
        facts.arranger !== null ? `Score credit: ${facts.arranger}` : null,
      ]
        .filter((part) => part !== null)
        .join('. ');
      entries.push({
        id: item.id,
        title: item.title,
        altTitles: item.altTitles,
        composer: facts.composer,
        lyricist: facts.lyricist,
        arranger: facts.arranger,
        translator: facts.translator,
        tune: item.tune,
        category: item.category,
        key: facts.key,
        keyChanges: facts.keyChanges,
        format: 'MXL',
        parts: facts.parts,
        partCount: facts.partCount,
        file,
        bytes: bytes.length,
        sha256,
        fileRights: facts.rights,
        source: {
          name: LIBRARY_REPO_NAME,
          repoUrl: LIBRARY_REPO_URL,
          commit: LIBRARY_COMMIT,
          path: item.path,
          permalink: permalinkFor(item.path),
          licence: LIBRARY_LICENCE,
          licenceUrl: LIBRARY_LICENCE_URL,
          attribution: `${item.title}. ${credit}. From ${LIBRARY_REPO_NAME}, shared by the OpenScore project under CC0 1.0.`,
        },
      });
    }

    // Remove files that are no longer listed, so the folder matches the catalogue exactly.
    const keep = new Set(entries.map((e) => e.file));
    for (const name of fs.readdirSync(libraryDir)) {
      if (name.endsWith('.mxl') && !keep.has(name)) throw new Error(`public/library/${name} is not in the source list; delete it by hand`);
    }

    const catalogue: LibraryCatalogue = {
      version: LIBRARY_CATALOGUE_VERSION,
      generatedBy: 'src/library/__tests__/catalogue.generate.test.ts (SOLFA_LIBRARY_WRITE=1). Do not edit by hand.',
      count: entries.length,
      totalBytes: entries.reduce((sum, e) => sum + e.bytes, 0),
      entries,
    };
    expect(parseCatalogue(catalogue).ok).toBe(true);
    fs.writeFileSync(`${libraryDir}/catalogue.json`, `${JSON.stringify(catalogue, null, 2)}\n`);
  }, 120000);
});
