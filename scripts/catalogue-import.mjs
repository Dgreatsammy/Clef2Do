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
//   options: --staging FILE (default data/catalogue/staging/staging.json, local only and git-ignored; a missing file is an empty store),
//            --scores DIR (default data/catalogue/staging/scores), --topics FILE (default data/catalogue/topics.json)
//   Unknown options, and options without a value, are a usage error (exit 2). Files are written through temporary files and renames;
//   `publish` and `add` write the hymn files, index, manifest and, last, the source, and put everything back if any write fails.
//
// See docs/architecture/CATALOGUE.md. Exit codes: 0 passed, 1 data refused (nothing written), 2 usage error,
// 3 stage --skip-invalid imported some hymns and skipped others.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const MAX_SCORE_BYTES = 10 * 1024 * 1024;
const MAX_BATCH_BYTES = 5 * 1024 * 1024;

// Flags each command accepts. Anything else is a usage error (exit 2), so a typo such as --dryrun never runs for real.
const PATH_FLAGS = ['source', 'out', 'library', 'staging', 'scores', 'topics'];
const COMMANDS = {
  check: { values: PATH_FLAGS, bools: [], positional: 0 },
  build: { values: PATH_FLAGS, bools: ['check'], positional: 0 },
  add: { values: PATH_FLAGS, bools: ['dry-run'], positional: 1 },
  publish: { values: PATH_FLAGS, bools: ['dry-run'], positional: 0 },
  stage: { values: PATH_FLAGS, bools: ['dry-run', 'skip-invalid', 'add-topics'], positional: 1 },
  report: { values: [...PATH_FLAGS, 'write'], bools: [], positional: 0 },
  template: { values: [], bools: [], positional: 0 },
  'staging-template': { values: [], bools: ['json'], positional: 0 },
};

function usage(message) {
  console.error(message);
  console.error('Usage: catalogue-import.mjs check|build|add|template|stage|publish|report|staging-template (see docs/architecture/CATALOGUE.md and CAC-DATA-GUIDE.md)');
  process.exit(2);
}

function parseArgs(argv) {
  const command = argv[0];
  const spec = COMMANDS[command ?? ''];
  if (spec === undefined || !Object.hasOwn(COMMANDS, command)) usage(command === undefined ? 'No command given.' : `Unknown command "${command}".`);
  const args = {
    _: [command],
    flags: new Set(),
    source: join(root, 'data/catalogue/catalogue.json'),
    out: join(root, 'public/catalogue'),
    library: join(root, 'public/library'),
    staging: join(root, 'data/catalogue/staging/staging.json'),
    scores: join(root, 'data/catalogue/staging/scores'),
    topics: join(root, 'data/catalogue/topics.json'),
    write: null,
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('-') && a !== '-') {
      const name = a.replace(/^--?/, '');
      if (!a.startsWith('--') || name.includes('=')) usage(`Unknown option "${a}" for "${command}". Write options as --name or --name VALUE.`);
      if (spec.values.includes(name)) {
        const value = argv[i + 1];
        if (value === undefined || value.startsWith('--') || value === '') usage(`Option --${name} needs a value.`);
        args[name] = resolve(value);
        i += 1;
      } else if (spec.bools.includes(name)) args.flags.add(name);
      else usage(`Unknown option "${a}" for "${command}". Allowed: ${[...spec.values, ...spec.bools].map((x) => `--${x}`).join(', ') || 'none'}.`);
    } else args._.push(a);
  }
  if (args._.length - 1 > spec.positional) usage(`"${command}" takes ${spec.positional === 0 ? 'no file argument' : 'one file argument'}, got: ${args._.slice(1 + spec.positional).join(' ')}`);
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
    const declared = { fileRights: entry.fileRights ?? '', licence: entry.source?.licence ?? null, licenceUrl: entry.source?.licenceUrl ?? null, sourceName: entry.source?.name ?? '' };
    const fact = { id: entry.id, sha256: entry.sha256, format: entry.format, key: entry.key, parts: entry.parts, file: entry.file, verified: false, declared };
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

/** Writes a file by writing a temporary file in the same folder and renaming it, so a reader never sees half a file. */
function atomicWrite(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(tmp, data);
    renameSync(tmp, path);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

/** Test hook: CATALOGUE_IMPORT_FAIL_WRITE_AT=N makes the Nth (0-based) write of a commit fail, to prove the rollback. */
let commitWrites = 0;
function commitWrite(path, data) {
  const at = process.env.CATALOGUE_IMPORT_FAIL_WRITE_AT;
  if (at !== undefined && commitWrites++ === Number(at)) throw new Error(`injected write failure before ${path}`);
  atomicWrite(path, data);
}

/**
 * Writes the built files and, last, the source file. Order: hymn files, index, manifest, then stale hymn files are removed
 * (only after the new set is complete), then the source. If anything fails, or the result disagrees with the build
 * (`verify`), every file is put back as it was and the error is thrown, so the shipped files and the source never disagree.
 */
function commitFiles(out, files, sourcePath, sourceText, verify) {
  const hymnsDir = join(out, 'hymns');
  const names = Object.keys(files);
  const order = [...names.filter((n) => n.startsWith('hymns/')).sort(), 'index.json', 'manifest.json', ...names.filter((n) => !n.startsWith('hymns/') && n !== 'index.json' && n !== 'manifest.json')].filter((n) => n in files);
  const stale = existsSync(hymnsDir) ? readdirSync(hymnsDir).filter((n) => !(`hymns/${n}` in files)) : [];
  const backup = new Map();
  const snap = (path) => backup.set(path, existsSync(path) ? readFileSync(path) : null);
  for (const n of order) snap(join(out, n));
  for (const n of stale) snap(join(hymnsDir, n));
  if (sourceText !== undefined) snap(sourcePath);
  try {
    for (const n of order) commitWrite(join(out, n), files[n]);
    for (const n of stale) rmSync(join(hymnsDir, n));
    if (sourceText !== undefined) commitWrite(sourcePath, sourceText);
    const problems = verify();
    if (problems.length > 0) throw new Error(`the written files disagree with the build: ${problems.join('; ')}`);
  } catch (error) {
    const failed = [];
    for (const [path, bytes] of backup) {
      try {
        if (bytes === null) rmSync(path, { force: true });
        else atomicWrite(path, bytes);
      } catch (e) {
        failed.push(`${path}: ${e instanceof Error ? e.message : e}`);
      }
    }
    const why = error instanceof Error ? error.message : String(error);
    console.error(`Write failed: ${why}`);
    console.error(failed.length === 0 ? 'Every file was put back as it was. The shipped files and the source are unchanged.' : `WARNING: could not restore: ${failed.join('; ')}. Run "build --check" and restore from git.`);
    process.exit(1);
  }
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

/** Reads the local staging file. A missing file is an empty store. Throws an Error with the problems when it is unreadable or any record is malformed. */
function loadStagingStore(staging, path) {
  if (!existsSync(path)) return { stagingVersion: staging.STAGING_VERSION, records: [] };
  let json;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`the staging file ${path} is not valid JSON (${error instanceof Error ? error.message : 'parse error'}). If it holds a merge conflict, restore your last backup.`);
  }
  const read = staging.readStore(json, today());
  if (!read.ok) throw Object.assign(new Error(read.message), { problems: read.errors });
  return read.store;
}

function readStagingStore(staging, path) {
  try {
    return loadStagingStore(staging, path);
  } catch (error) {
    return fail(error.problems ?? [error instanceof Error ? error.message : String(error)]);
  }
}

function writeStagingStore(path, store) {
  atomicWrite(path, `${JSON.stringify(store, null, 2)}\n`);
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

/** Finds a file under `dir` by a relative name, matching each folder or file name by its NFC form (macOS stores names decomposed). */
function findScore(dir, name) {
  let cur = dir;
  for (const seg of name.split('/')) {
    if (seg === '' || seg === '.') return null;
    let next = join(cur, seg);
    if (!existsSync(next)) {
      let hit;
      try {
        hit = readdirSync(cur).find((n) => n.normalize('NFC').replace(/\s+/g, ' ').trim() === seg);
      } catch {
        return null;
      }
      if (hit === undefined) return null;
      next = join(cur, hit);
    }
    cur = next;
  }
  return cur;
}

/** Facts about each score file a batch names: inside the scores directory (after symlinks), a normal file of sane size, SHA-256, imports with the app importer. */
async function scoreFactsFor(rows, scoresDir, staging) {
  const facts = new Map();
  let importer = null;
  // The same cleaning parseBatch applies to each name, so the lookup keys match.
  const names = new Set(rows.flatMap((r) => staging.scoreNames(r.data.score_file)));
  const rootReal = existsSync(scoresDir) ? realpathSync(scoresDir) : null;
  for (const name of names) {
    const found = rootReal === null || !staging.isSafeScorePath(name) ? null : findScore(scoresDir, name);
    if (found === null || !existsSync(found)) {
      facts.set(name, { exists: false });
      continue;
    }
    const real = realpathSync(found);
    const rel = relative(rootReal, real);
    if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      facts.set(name, { exists: false, reason: 'it resolves to a place outside the scores folder (a link or shortcut). Copy the file into the folder instead' });
      continue;
    }
    const info = statSync(real);
    if (!info.isFile()) {
      facts.set(name, { exists: false, reason: 'it is not a normal file' });
      continue;
    }
    if (info.size > MAX_SCORE_BYTES) {
      facts.set(name, { exists: false, reason: `it is ${Math.round(info.size / 1024 / 1024)} MB; the limit is ${MAX_SCORE_BYTES / 1024 / 1024} MB` });
      continue;
    }
    const bytes = readFileSync(real);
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
    if (h !== undefined) m.set(`${e.editionId}#${staging.canonNumber(e.number)}`, staging.titleKey(h.title));
  }
  return m;
}

/** The published hymns with their tune names, for duplicate checks. A hymn with no edition number has edition ''. */
function publishedHymnsOf(source, staging) {
  const out = [];
  for (const h of source.hymns) {
    const tunes = source.associations.filter((a) => a.hymnId === h.id).flatMap((a) => {
      const t = source.tunes.find((x) => x.id === a.tuneId);
      return t === undefined ? [] : [t.name];
    });
    const entries = source.editionEntries.filter((e) => e.hymnId === h.id);
    if (entries.length === 0) out.push({ edition: '', number: '', title: h.title, tunes });
    for (const e of entries) out.push({ edition: e.editionId, number: staging.canonNumber(e.number), title: h.title, tunes });
  }
  return out;
}

function readTextCapped(path, max, what) {
  const size = statSync(path).size;
  if (size > max) fail([`${what} ${path} is ${Math.round(size / 1024 / 1024)} MB; the limit is ${max / 1024 / 1024} MB. Split it into several files.`]);
  return readFileSync(path, 'utf8');
}

async function runStage(args, staging) {
  const input = args._[1];
  if (input === undefined || !existsSync(input)) fail([`input file ${input ?? '(none given)'} not found`]);
  const source = JSON.parse(readFileSync(args.source, 'utf8'));
  const store = readStagingStore(staging, args.staging);
  const topics = loadTopics(args.topics, source);
  const file = input.split(/[\\/]/).pop();
  const batch = staging.readBatch(readTextCapped(input, MAX_BATCH_BYTES, 'the batch file'), file);
  const wholeFile = batch.issues.filter((i) => i.severity === 'error' && (i.row === null || (i.row === 1 && !file.toLowerCase().endsWith('.json'))));
  if (wholeFile.length > 0 || batch.rows.length === 0) {
    printIssues(batch.issues);
    if (batch.rows.length === 0 && wholeFile.length === 0) console.error('  ERROR  the file has no rows');
    console.error('Refused: the file could not be read. Nothing was written.');
    process.exit(1);
  }
  const rowIssues = batch.issues.filter((i) => !wholeFile.includes(i));
  // A row that could not be read properly (a shifted column, an unknown field) is never staged, and neither is another row of the same hymn:
  // the hymn would otherwise be staged without that row's tune.
  const unreadable = new Set(rowIssues.filter((i) => i.severity === 'error' && i.row !== null).map((i) => i.row));
  const poisoned = new Set(batch.rows.filter((r) => unreadable.has(r.row)).flatMap((r) => {
    const k = staging.keyOfRow(r.data);
    return k === null ? [] : [k];
  }));
  const usable = batch.rows.filter((r) => !unreadable.has(r.row) && !poisoned.has(staging.keyOfRow(r.data)));
  const scoreFacts = await scoreFactsFor(usable, args.scores, staging);
  const parsed = staging.parseBatch(usable, {
    file,
    today: today(),
    topics: topics.map,
    allowNewTopics: args.flags.has('add-topics'),
    scoreFacts,
    published: publishedMap(source, staging),
    publishedHymns: publishedHymnsOf(source, staging),
    existing: store.records,
    editions: new Set(source.editions.map((e) => e.id)),
  });
  const merged = staging.mergeIntoStore(store, parsed.records, file);
  const issues = [...rowIssues, ...parsed.issues, ...merged.issues];
  const errors = issues.filter((i) => i.severity === 'error');
  const skipped = new Set([...parsed.rejected, ...merged.rejected, ...poisoned]);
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
  if (dry) console.log(`Dry run, nothing written. ${counts}`);
  else {
    // New topics are written only when the owner asked for them and a record that uses them was accepted. The display name is kept as typed.
    if (args.flags.has('add-topics')) {
      const known = new Set(topics.list.map((t) => t.id));
      const used = new Set(merged.store.records.flatMap((r) => r.topics));
      const extra = existsSync(args.topics) ? JSON.parse(readFileSync(args.topics, 'utf8')) : { topics: [] };
      let changed = false;
      for (const t of parsed.newTopics) {
        if (known.has(t.id) || !used.has(t.id)) continue;
        extra.topics.push({ id: t.id, name: t.name });
        known.add(t.id);
        changed = true;
      }
      if (changed) atomicWrite(args.topics, `${JSON.stringify(extra, null, 2)}\n`);
    }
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
    atomicWrite(args.write, text);
    console.log(`Wrote ${args.write}`);
  }
}

/**
 * One line about the local staging area, shown by check and build. Counts only: no title is ever printed. Best effort:
 * build and check never read staged records for their result (D-112), so a missing, damaged or conflicted staging file
 * only produces a warning here and never fails the build.
 */
function stagedLine(staging, args) {
  try {
    const store = loadStagingStore(staging, args.staging);
    const real = store.records.filter((r) => !staging.isPlaceholder(r));
    if (real.length === 0) return 'Staged (not published): 0';
    const by = (s) => real.filter((r) => staging.contentStatus(r) === s).length;
    return `Staged (not published): ${real.length} (verified ${by('verified')}, awaiting rights ${by('awaiting-rights')}, missing score ${by('missing-material')}, unverified ${by('unverified')})`;
  } catch (error) {
    console.error(`warning: the local staging file was not read, so the staged count is skipped (${error instanceof Error ? error.message.slice(0, 300) : String(error)}). The build is not affected.`);
    return 'Staged (not published): not read';
  }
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

  let source = JSON.parse(readFileSync(args.source, 'utf8'));
  let publishNote = '';
  if (command === 'publish') {
    const store = readStagingStore(staging, args.staging);
    // Library files are checked only for the hymns that are about to be published.
    const shas = new Set(staging.publishCandidates(source, store).flatMap((r) => r.tunes.flatMap((t) => (t.scoreSha256 === null ? [] : [t.scoreSha256]))));
    const lib = JSON.parse(readFileSync(join(args.library, 'catalogue.json'), 'utf8'));
    const wantedIds = new Set(lib.entries.filter((e) => shas.has(e.sha256)).map((e) => e.id));
    const { facts, problems } = await libraryFacts(args.library, wantedIds);
    if (problems.length > 0) fail(problems);
    const topicNames = new Map(loadTopics(args.topics, source).list.map((t) => [t.id, t.name]));
    const result = staging.publishStaged(source, store, facts, today(), { topicNames });
    if (result.errors.length > 0) fail(result.errors);
    for (const b of result.blocked) console.error(`  not published ${b.key}: ${b.reason}`);
    publishNote = `Publishing ${result.published.length} verified hymn(s)${result.published.length > 0 ? `: ${result.published.join(', ')}` : ''}; ${result.blocked.length} blocked. Everything not verified stays in staging.`;
    console.log(publishNote);
    source = result.catalogue;
    if (result.published.length > 0) source.dataVersion = today();
  }
  if (command === 'add') {
    const input = args._[1];
    if (input === undefined || !existsSync(input)) fail([`input file ${input ?? '(none given)'} not found`]);
    const text = readTextCapped(input, MAX_BATCH_BYTES, 'the input file');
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
  const libraryRefs = facts.map((f) => ({ id: f.id, sha256: f.sha256, format: f.format }));
  const built = files.buildCatalogueFiles(source, { library: libraryRefs, sha256 });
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
  const writesSource = command === 'add' || command === 'publish';
  const sourceText = writesSource ? `${JSON.stringify(source, null, 2)}\n` : undefined;
  // After the write, rebuild from the file on disk and compare it with the written files, as "build --check" would.
  const verify = () => {
    const onDisk = writesSource ? JSON.parse(readFileSync(args.source, 'utf8')) : source;
    const again = files.buildCatalogueFiles(onDisk, { library: libraryRefs, sha256 });
    return again.ok ? sameFiles(args.out, again.files) : again.errors;
  };
  commitFiles(args.out, built.files, args.source, sourceText, verify);
  console.log(`Wrote ${Object.keys(built.files).length} files to ${args.out}: ${summary}`);
  console.log(stagedLine(staging, args));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
