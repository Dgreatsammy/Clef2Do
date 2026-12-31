#!/usr/bin/env node
// Validates, merges and builds the hymn catalogue. Node only, no dependencies beyond the app's own sources and
// happy-dom (already a dev dependency, used here only to give the real MusicXML importer a DOMParser).
//
//   node scripts/catalogue-import.mjs check [--source FILE]
//   node scripts/catalogue-import.mjs build [--source FILE] [--out DIR] [--check]
//   node scripts/catalogue-import.mjs add FILE.csv|FILE.json [--source FILE] [--out DIR] [--dry-run]
//   node scripts/catalogue-import.mjs template
//
// CAC staging (batch authoring; staged records are never shipped, see docs/architecture/CAC-DATA-GUIDE.md):
//   node scripts/catalogue-import.mjs stage FILE.csv|FILE.json [--dry-run] [--skip-invalid] [--add-topics]
//   node scripts/catalogue-import.mjs publish [--dry-run]       moves verified, authorised staged hymns into catalogue.json and rebuilds
//   node scripts/catalogue-import.mjs report [--write FILE]     summary by status and what the owner must provide
//   node scripts/catalogue-import.mjs staging-template [--json]
//   options: --staging FILE (default data/catalogue/staging/staging.json), --scores DIR (default data/catalogue/staging/scores),
//            --topics FILE (default data/catalogue/topics.json)
//
// See docs/architecture/CATALOGUE.md. Exit codes: 0 passed, 1 data refused (nothing written), 2 usage error,
// 3 stage --skip-invalid imported some hymns and skipped others.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function parseArgs(argv) {
  const args = {
    _: [],
    flags: new Set(),
    source: join(root, 'data/catalogue/catalogue.json'),
    out: join(root, 'public/catalogue'),
    library: join(root, 'public/library'),
    staging: join(root, 'data/catalogue/staging/staging.json'),
    scores: join(root, 'data/catalogue/staging/scores'),
    topics: join(root, 'data/catalogue/topics.json'),
    write: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (['--source', '--out', '--library', '--staging', '--scores', '--topics', '--write'].includes(a)) args[a.slice(2)] = resolve(argv[++i] ?? '');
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

const today = () => new Date().toISOString().slice(0, 10);

function printIssues(issues) {
  for (const i of issues) {
    const where = [i.file, i.row === null ? null : `row ${i.row}`, i.field].filter((x) => x !== null && x !== undefined).join(', ');
    console.error(`  ${i.severity === 'error' ? 'ERROR' : 'warning'}  ${where}: ${i.reason}. Fix: ${i.fix}`);
  }
}

function readStagingStore(staging, path) {
  if (!existsSync(path)) return { stagingVersion: staging.STAGING_VERSION, records: [] };
  const read = staging.readStore(JSON.parse(readFileSync(path, 'utf8')));
  if (!read.ok) fail([read.message]);
  return read.store;
}

function writeStagingStore(path, store) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(store, null, 2)}\n`);
}

/** The controlled topic list: the topics of the catalogue file plus data/catalogue/topics.json. */
function loadTopics(path, source) {
  const list = [...source.topics.map((t) => ({ id: t.id, name: t.name }))];
  if (existsSync(path)) for (const t of JSON.parse(readFileSync(path, 'utf8')).topics ?? []) if (!list.some((x) => x.id === t.id)) list.push({ id: t.id, name: t.name });
  const map = new Map();
  for (const t of list) {
    map.set(t.id.toLowerCase(), t.id);
    map.set(t.name.toLowerCase(), t.id);
  }
  return { list, map };
}

/** Facts about each score file a batch names: inside the scores directory, exists, SHA-256, imports with the app importer. */
async function scoreFactsFor(rows, scoresDir) {
  const facts = new Map();
  let importer = null;
  const names = new Set(rows.flatMap((r) => (r.data.score_file ?? '').split(';').map((x) => x.trim()).filter((x) => x !== '')));
  for (const name of names) {
    const path = resolve(scoresDir, name);
    if (/^[a-z]:|^[\\/]|\.\.|\\|\0/i.test(name) || !path.startsWith(`${resolve(scoresDir)}/`) || !existsSync(path)) {
      facts.set(name, { exists: false });
      continue;
    }
    const bytes = readFileSync(path);
    importer ??= await useImporter();
    const result = await importer.runImportPipeline(new File([bytes], name));
    facts.set(name, { exists: true, sha256: sha256(bytes), importOk: result.ok, ...(result.ok ? {} : { importError: result.error.code }) });
  }
  return facts;
}

function publishedMap(source, staging) {
  const m = new Map();
  for (const e of source.editionEntries) {
    const h = source.hymns.find((x) => x.id === e.hymnId);
    if (h !== undefined) m.set(`${e.editionId}#${e.number.toLowerCase()}`, staging.titleKey(h.title));
  }
  return m;
}

async function runStage(args, staging) {
  const input = args._[1];
  if (input === undefined || !existsSync(input)) fail([`input file ${input ?? '(none given)'} not found`]);
  const source = JSON.parse(readFileSync(args.source, 'utf8'));
  const store = readStagingStore(staging, args.staging);
  const topics = loadTopics(args.topics, source);
  const file = input.split(/[\\/]/).pop();
  const batch = staging.readBatch(readFileSync(input, 'utf8'), file);
  const wholeFile = batch.issues.filter((i) => i.severity === 'error' && (i.row === null || (i.row === 1 && !file.toLowerCase().endsWith('.json'))));
  if (wholeFile.length > 0 || batch.rows.length === 0) {
    printIssues(batch.issues);
    if (batch.rows.length === 0 && wholeFile.length === 0) console.error('  ERROR  the file has no rows');
    console.error('Refused: the file could not be read. Nothing was written.');
    process.exit(1);
  }
  const scoreFacts = await scoreFactsFor(batch.rows, args.scores);
  const parsed = staging.parseBatch(batch.rows, {
    file,
    today: today(),
    topics: topics.map,
    allowNewTopics: args.flags.has('add-topics'),
    scoreFacts,
    published: publishedMap(source, staging),
    editions: new Set(source.editions.map((e) => e.id)),
  });
  const rowIssues = batch.issues.filter((i) => !wholeFile.includes(i));
  const merged = staging.mergeIntoStore(store, parsed.records, file);
  const issues = [...rowIssues, ...parsed.issues, ...merged.issues];
  const errors = issues.filter((i) => i.severity === 'error');
  const skipped = new Set([...parsed.rejected, ...merged.rejected]);
  for (const e of rowIssues) if (e.severity === 'error' && e.row !== null) skipped.add(`row ${e.row}`);
  const { summary } = merged;
  printIssues(issues);
  const dry = args.flags.has('dry-run');
  for (const u of summary.updated) {
    console.log(`  changed ${u.key}:`);
    for (const line of u.changes) console.log(`      ${line}`);
  }
  const counts = `${summary.added.length} added, ${summary.updated.length} updated, ${summary.unchanged.length} unchanged, ${skipped.size} rejected, ${issues.filter((i) => i.severity === 'warning').length} warning(s)`;
  if (errors.length > 0 && !args.flags.has('skip-invalid')) {
    console.error(`Refused: ${errors.length} error(s) in ${skipped.size} hymn(s)/row(s). Nothing was written. (${counts}) Use --skip-invalid to import the valid hymns and skip these.`);
    process.exit(1);
  }
  // New topics are written only when the owner asked for them and the records using them were accepted.
  if (args.flags.has('add-topics') && !dry) {
    const known = new Set(topics.list.map((t) => t.id));
    const extra = existsSync(args.topics) ? JSON.parse(readFileSync(args.topics, 'utf8')) : { topics: [] };
    for (const r of merged.store.records) for (const t of r.topics) if (!known.has(t)) { extra.topics.push({ id: t, name: t }); known.add(t); }
    writeFileSync(args.topics, `${JSON.stringify(extra, null, 2)}\n`);
  }
  if (dry) console.log(`Dry run, nothing written. ${counts}`);
  else {
    writeStagingStore(args.staging, merged.store);
    console.log(`Staged. ${counts}. Staged hymns are not published; run "report" to see what each still needs.`);
  }
  if (errors.length > 0) process.exit(3);
}

async function runReport(args, staging) {
  const source = JSON.parse(readFileSync(args.source, 'utf8'));
  const store = readStagingStore(staging, args.staging);
  const text = `${staging.buildReport({ catalogue: source, store, topics: loadTopics(args.topics, source).list.map((t) => t.name) })}\n`;
  if (args.write === null) process.stdout.write(text);
  else {
    writeFileSync(args.write, text);
    console.log(`Wrote ${args.write}`);
  }
}

/** One line about the staging area, shown by check and build. Counts only: no title is ever printed. */
function stagedLine(staging, args) {
  const store = readStagingStore(staging, args.staging);
  const real = store.records.filter((r) => !staging.isPlaceholder(r));
  if (real.length === 0) return 'Staged (not published): 0';
  const by = (s) => real.filter((r) => staging.contentStatus(r) === s).length;
  return `Staged (not published): ${real.length} (verified ${by('verified')}, awaiting rights ${by('awaiting-rights')}, missing score ${by('missing-material')}, unverified ${by('unverified')})`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];
  const files = await import('../src/catalogue/files.ts');
  const csv = await import('../src/catalogue/importCsv.ts');
  const staging = await import('../src/catalogue/staging.ts');
  if (command === 'template') {
    process.stdout.write(csv.csvTemplate());
    return;
  }
  if (command === 'staging-template') {
    process.stdout.write(args.flags.has('json') ? staging.stagingTemplateJson() : staging.stagingTemplateCsv());
    return;
  }
  if (command === 'stage') return runStage(args, staging);
  if (command === 'report') return runReport(args, staging);
  if (!['check', 'build', 'add', 'publish'].includes(command ?? '')) {
    console.error('Usage: catalogue-import.mjs check|build|add|template|stage|publish|report|staging-template (see docs/architecture/CATALOGUE.md and CAC-DATA-GUIDE.md)');
    process.exit(2);
  }

  let source = JSON.parse(readFileSync(args.source, 'utf8'));
  let publishNote = '';
  if (command === 'publish') {
    const store = readStagingStore(staging, args.staging);
    const shas = new Set(store.records.flatMap((r) => r.tunes.flatMap((t) => (t.scoreSha256 === null ? [] : [t.scoreSha256]))));
    const lib = JSON.parse(readFileSync(join(args.library, 'catalogue.json'), 'utf8'));
    const wantedIds = new Set(lib.entries.filter((e) => shas.has(e.sha256)).map((e) => e.id));
    const { facts, problems } = await libraryFacts(args.library, wantedIds);
    if (problems.length > 0) fail(problems);
    const result = staging.publishStaged(source, store, facts, today());
    for (const b of result.blocked) console.error(`  not published ${b.key}: ${b.reason}`);
    publishNote = `Publishing ${result.published.length} verified hymn(s)${result.published.length > 0 ? `: ${result.published.join(', ')}` : ''}; ${result.blocked.length} blocked. Everything not verified stays in staging.`;
    console.log(publishNote);
    source = result.catalogue;
    if (result.published.length > 0) source.dataVersion = today();
  }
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
    console.log(stagedLine(staging, args));
    return;
  }
  if (command === 'build' && args.flags.has('check')) {
    const drift = sameFiles(args.out, built.files);
    if (drift.length > 0) fail(drift.map((d) => `${d}. Run: node scripts/catalogue-import.mjs build`));
    console.log(`OK: ${args.out} is up to date (${summary})`);
    console.log(stagedLine(staging, args));
    return;
  }
  if ((command === 'add' || command === 'publish') && args.flags.has('dry-run')) {
    console.log(`Dry run, nothing written. Would build ${summary}`);
    return;
  }
  if (command === 'add' || command === 'publish') writeFileSync(args.source, `${JSON.stringify(source, null, 2)}\n`);
  writeFiles(args.out, built.files);
  console.log(`Wrote ${Object.keys(built.files).length} files to ${args.out}: ${summary}`);
  console.log(stagedLine(staging, args));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
