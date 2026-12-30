#!/usr/bin/env node
// Validates, merges and builds the hymn catalogue. Node only, no dependencies beyond the app's own sources and
// happy-dom (already a dev dependency, used here only to give the real MusicXML importer a DOMParser).
//
//   node scripts/catalogue-import.mjs check [--source FILE]
//   node scripts/catalogue-import.mjs build [--source FILE] [--out DIR] [--check]
//   node scripts/catalogue-import.mjs add FILE.csv|FILE.json [--source FILE] [--out DIR] [--dry-run]
//   node scripts/catalogue-import.mjs template
//
// See docs/architecture/CATALOGUE.md. Exit code 0 means everything passed; 1 means the data was refused.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function parseArgs(argv) {
  const args = { _: [], flags: new Set(), source: join(root, 'data/catalogue/catalogue.json'), out: join(root, 'public/catalogue'), library: join(root, 'public/library') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--source' || a === '--out' || a === '--library') args[a.slice(2)] = resolve(argv[++i] ?? '');
    else if (a.startsWith('--')) args.flags.add(a.slice(2));
    else args._.push(a);
  }
  return args;
}

function fail(errors) {
  for (const e of errors) console.error(`  - ${e}`);
  console.error(`Refused: ${errors.length} problem${errors.length === 1 ? '' : 's'}. Nothing was written.`);
  process.exit(1);
}

async function useImporter() {
  const { Window } = await import('happy-dom');
  const window = new Window();
  globalThis.DOMParser ??= window.DOMParser;
  globalThis.Node ??= window.Node;
  return import('../src/import/pipeline.ts');
}

/** Reads public/library/catalogue.json and checks each file the catalogue may point to: exists, SHA-256, imports. */
async function libraryFacts(libraryDir, wantedIds) {
  const catalogue = JSON.parse(readFileSync(join(libraryDir, 'catalogue.json'), 'utf8'));
  const problems = [];
  const facts = [];
  let importer = null;
  for (const entry of catalogue.entries) {
    const fact = { id: entry.id, sha256: entry.sha256, format: entry.format, key: entry.key, parts: entry.parts, file: entry.file, verified: false };
    facts.push(fact);
    if (!wantedIds.has(entry.id)) continue;
    const path = join(libraryDir, entry.file);
    if (!existsSync(path)) {
      problems.push(`score file ${entry.file} (library entry ${entry.id}) does not exist`);
      continue;
    }
    const bytes = readFileSync(path);
    if (sha256(bytes) !== entry.sha256) {
      problems.push(`score file ${entry.file} does not match the SHA-256 in the library catalogue`);
      continue;
    }
    importer ??= await useImporter();
    const result = await importer.runImportPipeline(new File([bytes], entry.file));
    if (!result.ok) {
      problems.push(`score file ${entry.file} does not import with the app importer (${result.error.code})`);
      continue;
    }
    fact.verified = true;
    fact.hasLyrics = await scoreHasLyrics(bytes, entry.file);
  }
  return { facts, problems };
}

/** Reads the score's MusicXML (unzipping an .mxl with the app's own reader) and says whether it holds lyric text. */
async function scoreHasLyrics(bytes, file) {
  if (file.toLowerCase().endsWith('.mxl')) {
    const { decompressMxl } = await import('../src/import/decompressMxl.ts');
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return (await import('../src/catalogue/files.ts')).hasLyricText(await decompressMxl(copy));
  }
  const { decodeXmlBytes } = await import('../src/import/decompressMxl.ts');
  return (await import('../src/catalogue/files.ts')).hasLyricText(decodeXmlBytes(new Uint8Array(bytes), file, true).text);
}

function writeFiles(out, files) {
  mkdirSync(join(out, 'hymns'), { recursive: true });
  for (const name of readdirSync(join(out, 'hymns'))) if (!(`hymns/${name}` in files)) rmSync(join(out, 'hymns', name));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(out, name), text);
}

function sameFiles(out, files) {
  const drift = [];
  for (const [name, text] of Object.entries(files)) {
    const path = join(out, name);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) drift.push(`${name} is missing or out of date`);
  }
  const hymnsDir = join(out, 'hymns');
  if (existsSync(hymnsDir)) for (const name of readdirSync(hymnsDir)) if (!(`hymns/${name}` in files)) drift.push(`hymns/${name} is not in the build`);
  return drift;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];
  const files = await import('../src/catalogue/files.ts');
  const csv = await import('../src/catalogue/importCsv.ts');
  if (command === 'template') {
    process.stdout.write(csv.csvTemplate());
    return;
  }
  if (!['check', 'build', 'add'].includes(command ?? '')) {
    console.error('Usage: catalogue-import.mjs check|build|add|template (see docs/architecture/CATALOGUE.md)');
    process.exit(2);
  }

  let source = JSON.parse(readFileSync(args.source, 'utf8'));
  if (command === 'add') {
    const input = args._[1];
    if (input === undefined || !existsSync(input)) fail([`input file ${input ?? '(none given)'} not found`]);
    const text = readFileSync(input, 'utf8');
    if (input.toLowerCase().endsWith('.json')) {
      const incoming = JSON.parse(text);
      const clash = [];
      for (const key of ['hymns', 'tunes', 'topics', 'editions']) {
        for (const item of incoming[key] ?? []) {
          const have = source[key].find((x) => x.id === item.id);
          if (have !== undefined && JSON.stringify(have) !== JSON.stringify(item)) clash.push(`${key} ${item.id} already exists with different content`);
        }
      }
      if (clash.length > 0) fail(clash);
      for (const key of ['editions', 'editionEntries', 'hymns', 'tunes', 'associations', 'scores', 'topics', 'rights', 'verifications']) {
        const ids = new Set(source[key].map((x) => x.id ?? JSON.stringify(x)));
        for (const item of incoming[key] ?? []) if (!ids.has(item.id ?? JSON.stringify(item))) source[key].push(item);
      }
    } else {
      const parsed = csv.csvToRows(text);
      if (!parsed.ok) fail(parsed.errors);
      const wanted = new Set(parsed.rows.flatMap((r) => (r.library_id === undefined ? [] : [r.library_id])));
      const { facts, problems } = await libraryFacts(args.library, wanted);
      if (problems.length > 0) fail(problems);
      const merged = csv.mergeRows(source, parsed.rows, { library: facts, label: input.split(/[\\/]/).pop(), today: new Date().toISOString().slice(0, 10) });
      if (!merged.ok) fail(merged.errors);
      source = merged.catalogue;
      console.log(`Adding ${merged.added.length} hymn(s): ${merged.added.join(', ')}`);
    }
    source.dataVersion = new Date().toISOString().slice(0, 10);
  }

  const wanted = new Set(source.scores.filter((s) => s.libraryEntryId !== null).map((s) => s.libraryEntryId));
  const { facts, problems } = await libraryFacts(args.library, wanted);
  if (problems.length > 0) fail(problems);
  const built = files.buildCatalogueFiles(source, { library: facts.map((f) => ({ id: f.id, sha256: f.sha256, format: f.format })), sha256 });
  if (!built.ok) fail(built.errors);
  const lyricErrors = files.lyricErrors(source, new Set(facts.filter((f) => f.hasLyrics === true).map((f) => f.id)));
  if (lyricErrors.length > 0) fail(lyricErrors);
  const { counts } = built.manifest;
  const summary = `${counts.hymns} hymn(s), ${counts.numbered} with a hymn number, ${counts.withScore} with a score; index ${built.manifest.index.bytes} bytes`;

  if (command === 'check') {
    console.log(`OK: ${summary}`);
    return;
  }
  if (command === 'build' && args.flags.has('check')) {
    const drift = sameFiles(args.out, built.files);
    if (drift.length > 0) fail(drift.map((d) => `${d}. Run: node scripts/catalogue-import.mjs build`));
    console.log(`OK: ${args.out} is up to date (${summary})`);
    return;
  }
  if (command === 'add' && args.flags.has('dry-run')) {
    console.log(`Dry run, nothing written. Would build ${summary}`);
    return;
  }
  if (command === 'add') writeFileSync(args.source, `${JSON.stringify(source, null, 2)}\n`);
  writeFiles(args.out, built.files);
  console.log(`Wrote ${Object.keys(built.files).length} files to ${args.out}: ${summary}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
