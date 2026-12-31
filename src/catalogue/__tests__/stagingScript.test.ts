// Runs scripts/catalogue-import.mjs (stage, publish, report, build) for real on copies of the data in a temporary
// folder. All hymns here are synthetic TEST DATA; nothing in this file is shipped. The shipped data is only read.
import { afterAll, describe, expect, it } from 'vitest';
import { nodeScript } from './nodeSupport.ts';
import { searchIndex } from '../indexSearch.ts';
import type { CatalogueIndex } from '../files.ts';
import { buildReport, parseBatch, readBatch, mergeIntoStore, STAGING_COLUMNS, stagingTemplateCsv, stagingTemplateJson, VERIFIER_ROLE } from '../staging.ts';
import type { RawRow, StagingStore } from '../staging.ts';
import type { HymnCatalogue } from '../types.ts';

interface NodeFs {
  mkdtempSync: (prefix: string) => string;
  mkdirSync: (p: string, o?: { recursive: boolean }) => void;
  writeFileSync: (p: string, d: string) => void;
  readFileSync: (p: string, enc: string) => string;
  existsSync: (p: string) => boolean;
  readdirSync: (p: string) => string[];
  cpSync: (a: string, b: string, o?: { recursive: boolean }) => void;
  rmSync: (p: string, o: { recursive: boolean; force: boolean }) => void;
  symlinkSync: (target: string, path: string) => void;
  statSync: (p: string) => { size: number; isDirectory: () => boolean };
}
interface NodeCp {
  spawnSync: (cmd: string, args: string[], o: { encoding: 'utf8'; cwd: string; env?: Record<string, string | undefined> }) => { status: number | null; stdout: string; stderr: string };
}
const load = async <T,>(spec: string): Promise<T> => (await import(/* @vite-ignore */ spec)) as T;
const fs = await load<NodeFs>('node:fs');
const cp = await load<NodeCp>('node:child_process');
const os = await load<{ tmpdir: () => string }>('node:os');
const nodeCrypto = await load<{ createHash: (n: string) => { update: (s: string) => { digest: (e: string) => string } } }>('node:crypto');
const root = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;
const script = `${root}/scripts/catalogue-import.mjs`;

interface Sandbox {
  dir: string;
  source: string;
  out: string;
  library: string;
  staging: string;
  scores: string;
  topics: string;
}

const made: string[] = [];
afterAll(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

function sandbox(withEdition = false): Sandbox {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/cac-staging-`);
  made.push(dir);
  fs.mkdirSync(`${dir}/library`);
  fs.mkdirSync(`${dir}/scores`);
  const lib = JSON.parse(fs.readFileSync(`${root}/public/library/catalogue.json`, 'utf8')) as { entries: { file: string }[] };
  for (const e of lib.entries) fs.cpSync(`${root}/public/library/${e.file}`, `${dir}/library/${e.file}`);
  fs.cpSync(`${root}/public/library/catalogue.json`, `${dir}/library/catalogue.json`);
  const cat = JSON.parse(fs.readFileSync(`${root}/data/catalogue/catalogue.json`, 'utf8')) as HymnCatalogue;
  if (withEdition) {
    cat.editions.push({ id: 'testbook', shortName: 'TEST BOOK', title: 'TEST DATA book (synthetic)', publisher: null, year: null, version: null, language: 'en', sourceEvidence: 'synthetic test data', rightsStatus: 'licensed' });
    cat.rights.push({ id: 'r-ed-testbook', subjectType: 'edition-listing', subjectId: 'testbook', status: 'licensed', licence: 'MIT', licenceUrl: 'https://example.test/mit', evidenceRef: null, notice: null, source: 'synthetic', uses: { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: false } });
  }
  fs.writeFileSync(`${dir}/catalogue.json`, `${JSON.stringify(cat, null, 2)}\n`);
  fs.writeFileSync(`${dir}/topics.json`, '{"topics":[{"id":"praise","name":"Praise"}]}\n');
  return { dir, source: `${dir}/catalogue.json`, out: `${dir}/out`, library: `${dir}/library`, staging: `${dir}/staging.json`, scores: `${dir}/scores`, topics: `${dir}/topics.json` };
}

function run(sb: Sandbox, args: string[], env: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string } {
  return cp.spawnSync(
    process.execPath,
    [...nodeScript.flags, script, ...args, '--source', sb.source, '--out', sb.out, '--library', sb.library, '--staging', sb.staging, '--scores', sb.scores, '--topics', sb.topics],
    { encoding: 'utf8', cwd: root, env: { ...process.env, ...env } },
  );
}
/** Runs the script with exactly the given arguments (no sandbox paths added). */
function runRaw(args: string[], env: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string } {
  return cp.spawnSync(process.execPath, [...nodeScript.flags, script, ...args], { encoding: 'utf8', cwd: root, env: { ...process.env, ...env } });
}

/** The test score: a copy of the Amazing Grace library file (a .musicxml file). */
const SCORE = 'lib.musicxml';

const base = (over: RawRow = {}): RawRow => ({
  edition: 'testbook',
  number: '1',
  title: 'TEST DATA Alpha',
  metre: '8.6.8.6',
  topics: 'Praise',
  tune: 'TEST-TUNE-ONE',
  source_name: 'TEST DATA source',
  source_reference: 'TEST DATA reference',
  ...over,
});
const csvOf = (rows: RawRow[]): string => {
  const cell = (v: string): string => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return `${STAGING_COLUMNS.join(',')}\n${rows.map((r) => STAGING_COLUMNS.map((c) => cell(r[c] ?? '')).join(',')).join('\n')}\n`;
};
const write = (sb: Sandbox, name: string, text: string): string => {
  fs.writeFileSync(`${sb.dir}/${name}`, text);
  return `${sb.dir}/${name}`;
};
const outText = (sb: Sandbox): string => {
  if (!fs.existsSync(sb.out)) return '';
  const names = [...fs.readdirSync(sb.out).filter((n) => n.endsWith('.json')), ...fs.readdirSync(`${sb.out}/hymns`).map((n) => `hymns/${n}`)];
  return names.map((n) => `${n}\n${fs.readFileSync(`${sb.out}/${n}`, 'utf8')}`).join('\n');
};

describe.skipIf(!nodeScript.supported)('stage', { timeout: 60000 }, () => {
  it('stages a valid hymn-list batch, never publishes it, and keeps the shipped output free of it', () => {
    const sb = sandbox();
    const before = fs.readFileSync(sb.source, 'utf8');
    const file = write(sb, 'list.csv', csvOf([base(), base({ number: '2', title: 'TEST DATA Beta', tune: 'TEST-TUNE-TWO' })]));
    const r = run(sb, ['stage', file]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('2 added, 0 updated, 0 unchanged, 0 rejected');
    expect(JSON.parse(fs.readFileSync(sb.staging, 'utf8')).records).toHaveLength(2);
    expect(fs.readFileSync(sb.source, 'utf8')).toBe(before);
    const pub = run(sb, ['publish']);
    expect(pub.status, pub.stderr).toBe(0);
    expect(pub.stdout).toContain('Publishing 0 verified hymn(s)');
    const built = run(sb, ['build']);
    expect(built.status, built.stderr).toBe(0);
    expect(built.stdout).toContain('Staged (not published): 2 (verified 0, awaiting rights 0, missing score 0, unverified 2)');
    expect(built.stdout).not.toContain('TEST DATA');
    expect(outText(sb)).not.toContain('TEST');
    expect(fs.readFileSync(sb.source, 'utf8')).toBe(before);
    const index = JSON.parse(fs.readFileSync(`${sb.out}/index.json`, 'utf8')) as CatalogueIndex;
    expect(index.hymns).toHaveLength(9);
    expect(searchIndex(index, 'TEST DATA')).toEqual([]);
    expect(searchIndex(index, 'TEST-TUNE-ONE')).toEqual([]);
  });

  it('is idempotent: the same file again changes nothing, byte for byte', () => {
    const sb = sandbox();
    const file = write(sb, 'list.csv', csvOf([base(), base({ number: '2', title: 'TEST DATA Beta', tune: 'T2' })]));
    expect(run(sb, ['stage', file]).status).toBe(0);
    const first = fs.readFileSync(sb.staging, 'utf8');
    const again = run(sb, ['stage', file]);
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toContain('0 added, 0 updated, 2 unchanged');
    expect(fs.readFileSync(sb.staging, 'utf8')).toBe(first);
    const copy = write(sb, 'renamed.csv', fs.readFileSync(file, 'utf8'));
    expect(run(sb, ['stage', copy]).stdout).toContain('0 added, 0 updated, 2 unchanged');
    expect(fs.readFileSync(sb.staging, 'utf8')).toBe(first);
  });

  it('refuses an invalid batch with file, row, field, reason and fix, writes nothing and exits 1', () => {
    const sb = sandbox();
    const file = write(sb, 'bad.csv', csvOf([base(), base({ number: '2', title: 'TEST DATA Beta', tune: 'T2', metre: 'nonsense' }), base({ number: '3', title: 'TEST DATA Gamma', tune: 'T3', topics: 'Nope' })]));
    const r = run(sb, ['stage', file]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('ERROR  bad.csv, row 3, metre: "nonsense" is not a recognised metre. Fix:');
    expect(r.stderr).toContain('bad.csv, row 4, topics: topic "Nope" is not in the controlled list. Fix:');
    expect(r.stderr).toContain('Refused: 2 error(s)');
    expect(fs.existsSync(sb.staging)).toBe(false);
  });

  it('with --skip-invalid stages the valid hymns, skips the others and exits 3', () => {
    const sb = sandbox();
    const file = write(sb, 'mixed.csv', csvOf([base(), base({ number: '2', title: 'TEST DATA Beta', tune: 'T2', metre: 'nonsense' })]));
    const r = run(sb, ['stage', file, '--skip-invalid']);
    expect(r.status).toBe(3);
    expect((JSON.parse(fs.readFileSync(sb.staging, 'utf8')) as StagingStore).records.map((x) => x.number)).toEqual(['1']);
  });

  it('refuses a file it cannot read: unknown column, empty file, missing file, bad JSON', () => {
    const sb = sandbox();
    expect(run(sb, ['stage', write(sb, 'a.csv', 'edition,number,titel,tune\nx,1,t,u\n')]).status).toBe(1);
    expect(run(sb, ['stage', write(sb, 'b.csv', '')]).status).toBe(1);
    expect(run(sb, ['stage', `${sb.dir}/none.csv`]).status).toBe(1);
    const bad = run(sb, ['stage', write(sb, 'c.json', '{nope')]);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('not valid JSON');
    expect(run(sb, ['nonsense']).status).toBe(2);
  });

  it('--dry-run prints the difference of an update and writes nothing', () => {
    const sb = sandbox();
    expect(run(sb, ['stage', write(sb, 'one.csv', csvOf([base()]))]).status).toBe(0);
    const before = fs.readFileSync(sb.staging, 'utf8');
    const r = run(sb, ['stage', write(sb, 'two.csv', csvOf([base({ metre: '8.8.8.8' })])), '--dry-run']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('changed testbook#1');
    expect(r.stdout).toContain('~ metre: "8.6.8.6" -> "8.8.8.8"');
    expect(r.stdout).toContain('Dry run, nothing written. 0 added, 1 updated');
    expect(fs.readFileSync(sb.staging, 'utf8')).toBe(before);
  });

  it('keeps a verified record when an unverified batch tries to overwrite it', () => {
    const sb = sandbox(true);
    const verified = base({ score_file: SCORE, words_rights: 'public-domain-verified', music_rights: 'public-domain-verified', arrangement_rights: 'public-domain-verified', status: 'verified', verified_by: 'TEST verifier', verified_on: '2020-01-01' });
    copyScore(sb, SCORE);
    expect(run(sb, ['stage', write(sb, 'v.csv', csvOf([verified]))]).status).toBe(0);
    const before = fs.readFileSync(sb.staging, 'utf8');
    const r = run(sb, ['stage', write(sb, 'u.csv', csvOf([base({ metre: '8.8.8.8' })]))]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('replace a verified record with unverified data');
    expect(fs.readFileSync(sb.staging, 'utf8')).toBe(before);
  });

  it('adds new topics only on request, and then to the topics file', () => {
    const sb = sandbox();
    const file = write(sb, 't.csv', csvOf([base({ topics: 'TEST New Topic' })]));
    expect(run(sb, ['stage', file]).status).toBe(1);
    expect(run(sb, ['stage', file, '--add-topics']).status).toBe(0);
    expect(JSON.parse(fs.readFileSync(sb.topics, 'utf8')).topics.map((t: { id: string }) => t.id)).toContain('test-new-topic');
  });

  it('refuses the shipped template placeholder row', () => {
    const sb = sandbox();
    for (const name of ['cac-hymns-template.csv', 'cac-hymns-template.json']) {
      const r = run(sb, ['stage', `${root}/data/catalogue/templates/${name}`, '--add-topics']);
      expect(r.status, name).toBe(1);
      expect(r.stderr).toContain('placeholder');
    }
    expect(fs.existsSync(sb.staging)).toBe(false);
  });
});

/** Copies a real library score (Amazing Grace, .musicxml) into the sandbox's scores folder under `name`. */
function copyScore(sb: Sandbox, name: string): void {
  const lib = JSON.parse(fs.readFileSync(`${sb.library}/catalogue.json`, 'utf8')) as { entries: { id: string; file: string }[] };
  const e = lib.entries.find((x) => x.id === 'amazing-grace') ?? (lib.entries[0] as { file: string });
  fs.cpSync(`${sb.library}/${e.file}`, `${sb.scores}/${name}`);
}

describe.skipIf(!nodeScript.supported)('stage and publish with a real score and every status', { timeout: 60000 }, () => {
  const verifiedRow = (over: RawRow = {}): RawRow =>
    base({ score_file: SCORE, words_rights: 'public-domain-verified', music_rights: 'public-domain-verified', arrangement_rights: 'licensed', licence: 'CC0 1.0', licence_url: 'https://creativecommons.org/publicdomain/zero/1.0/', status: 'verified', verified_by: 'TEST verifier', verified_on: '2020-01-01', ...over });

  it('records the score checksum and lets a tune stay without a score', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    const r = run(sb, ['stage', write(sb, 'v.csv', csvOf([verifiedRow(), base({ tune: 'TEST-TUNE-TWO', title: '', metre: '', topics: '', source_name: '', source_reference: '' })]))]);
    expect(r.status, r.stderr).toBe(0);
    const rec = (JSON.parse(fs.readFileSync(sb.staging, 'utf8')) as StagingStore).records[0];
    expect(rec?.tunes[0]?.scoreSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(rec?.tunes[1]?.scoreFile).toBeNull();
  });

  it('rejects a score file that is missing, that does not import, or that climbs out of the folder', () => {
    const sb = sandbox(true);
    fs.writeFileSync(`${sb.scores}/broken.mxl`, 'not music');
    for (const [file, reason] of [['nothere.mxl', 'does not exist'], ['broken.mxl', 'does not import'], ['../x.mxl', 'not an allowed score path']] as const) {
      const r = run(sb, ['stage', write(sb, 's.csv', csvOf([base({ score_file: file })]))]);
      expect(r.status, file).toBe(1);
      expect(r.stderr).toContain(reason);
    }
  });

  it('publishes only the verified record, with its tunes, lyrics and provenance; the rest stays staged', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    const lyrics = '1. TEST DATA verse one\n\n2. TEST DATA verse two\n\nRefrain: TEST DATA refrain';
    const rows: RawRow[] = [
      verifiedRow({ lyrics_authorised: 'yes', lyrics, tune: 'TEST-TUNE-ONE', permission_granted_by: 'TEST grantor' }),
      base({ title: '', metre: '', topics: '', source_name: '', source_reference: '', tune: 'TEST-TUNE-TWO' }),
      base({ number: '2', title: 'TEST DATA Unverified', tune: 'T-U' }),
      verifiedRow({ number: '3', title: 'TEST DATA Rights Pending', tune: 'T-R', words_rights: 'pending' }),
      verifiedRow({ number: '4', title: 'TEST DATA No Score', tune: 'T-N', score_file: '' }),
    ];
    const staged = run(sb, ['stage', write(sb, 'v.csv', csvOf(rows))]);
    expect(staged.status, staged.stderr).toBe(0);
    const report = run(sb, ['report']).stdout;
    expect(report).toContain('| Staged: verified, ready to publish | 1 |');
    expect(report).toContain('| Staged: awaiting rights confirmation | 1 |');
    expect(report).toContain('| Staged: missing score material | 1 |');
    expect(report).toContain('| Staged: imported but unverified | 1 |');

    const dry = run(sb, ['publish', '--dry-run']);
    expect(dry.status, dry.stderr).toBe(0);
    expect(dry.stdout, dry.stderr).toContain('Publishing 1 verified hymn(s): testbook#1');
    expect(JSON.parse(fs.readFileSync(sb.source, 'utf8')).hymns).toHaveLength(9);

    const pub = run(sb, ['publish']);
    expect(pub.status, pub.stderr).toBe(0);
    const cat = JSON.parse(fs.readFileSync(sb.source, 'utf8')) as HymnCatalogue;
    expect(cat.hymns).toHaveLength(10);
    const hymn = cat.hymns.find((h) => h.title === 'TEST DATA Alpha');
    expect(hymn?.lyrics).toContain('Refrain: TEST DATA refrain');
    expect(hymn?.firstLine).toBe('TEST DATA verse one');
    expect(cat.associations.filter((a) => a.hymnId === hymn?.id).map((a) => a.tuneId)).toEqual(['test-tune-one', 'test-tune-two']);
    expect(cat.editionEntries.filter((e) => e.editionId === 'testbook')).toEqual([expect.objectContaining({ number: '1' })]);
    expect(cat.verifications.some((v) => v.subjectId === hymn?.id && v.checker === VERIFIER_ROLE)).toBe(true);
    expect(JSON.stringify(cat)).not.toContain('TEST verifier');
    expect(JSON.stringify(cat)).not.toContain('TEST grantor');

    const shipped = outText(sb);
    expect(shipped).toContain('TEST DATA Alpha');
    for (const hidden of ['TEST DATA Unverified', 'TEST DATA Rights Pending', 'TEST DATA No Score', 'T-U', 'T-R', 'T-N']) expect(shipped).not.toContain(hidden);
    const index = JSON.parse(fs.readFileSync(`${sb.out}/index.json`, 'utf8')) as CatalogueIndex;
    const found = searchIndex(index, '1');
    expect(found[0]?.hymn.t).toBe('TEST DATA Alpha');
    const tunes = found[0]?.hymn.tu ?? [];
    expect(tunes.map((t) => [t.n, t.s !== undefined])).toEqual([['TEST-TUNE-ONE', true], ['TEST-TUNE-TWO', false]]);
    expect(searchIndex(index, '2')).toEqual([]);
    expect(run(sb, ['check']).status).toBe(0);
    expect(run(sb, ['build', '--check']).status).toBe(0);

    const again = run(sb, ['publish']);
    expect(again.stdout).toContain('Publishing 0 verified hymn(s)');
    expect((JSON.parse(fs.readFileSync(sb.source, 'utf8')) as HymnCatalogue).hymns).toHaveLength(10);
  });

  it('blocks a verified hymn whose edition is not defined, or whose score is not in the library', () => {
    const sb = sandbox(false);
    copyScore(sb, SCORE);
    run(sb, ['stage', write(sb, 'v.csv', csvOf([verifiedRow()]))]);
    const r = run(sb, ['publish']);
    expect(r.stdout).toContain('Publishing 0');
    expect(r.stderr).toContain('edition "testbook" is not defined');

    const sb2 = sandbox(true);
    copyScore(sb2, SCORE);
    // Same bytes as a library file, so it is found there; changing the store checksum simulates a score the library lacks.
    run(sb2, ['stage', write(sb2, 'v.csv', csvOf([verifiedRow()]))]);
    const store = JSON.parse(fs.readFileSync(sb2.staging, 'utf8')) as StagingStore;
    (store.records[0] as { tunes: { scoreSha256: string }[] }).tunes[0]!.scoreSha256 = 'f'.repeat(64);
    fs.writeFileSync(sb2.staging, JSON.stringify(store));
    const blocked = run(sb2, ['publish']);
    expect(blocked.stderr).toContain('no score file with the recorded checksum is in public/library');
    expect((JSON.parse(fs.readFileSync(sb2.source, 'utf8')) as HymnCatalogue).hymns).toHaveLength(9);
  });

  it('never publishes a placeholder record, even one forced to verified in the store file: the whole publish is refused', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    run(sb, ['stage', write(sb, 'v.csv', csvOf([verifiedRow()]))]);
    const store = JSON.parse(fs.readFileSync(sb.staging, 'utf8')) as StagingStore;
    (store.records[0] as { edition: string }).edition = 'example-only';
    fs.writeFileSync(sb.staging, JSON.stringify(store));
    const before = fs.readFileSync(sb.source, 'utf8');
    const r = run(sb, ['publish']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('placeholder');
    expect(fs.readFileSync(sb.source, 'utf8')).toBe(before);
    expect(outText(sb)).not.toContain('TEST DATA Alpha');
  });

  it('refuses a staging file of an unsupported version', () => {
    const sb = sandbox();
    fs.writeFileSync(sb.staging, '{"stagingVersion":9,"records":[]}');
    const r = run(sb, ['report']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('version 9 is not supported');
  });
});

describe('scale: 1,200 synthetic TEST DATA rows', { timeout: 60000 }, () => {
  const words = ['amber', 'birch', 'cedar', 'delta', 'sorrel', 'fjord', 'grove', 'haven', 'ivory', 'jasper'];
  const lookAlike = ['amber', 'ember', 'umber', 'timber', 'amble', 'ambre', 'embers', 'number', 'lumber', 'ambers'];
  const rows = (n: number, pool: string[] = words): RawRow[] =>
    Array.from({ length: n }, (_, i) => {
      const d = String(i).padStart(4, '0').split('').map((c) => pool[Number(c)] as string);
      return base({ number: String(i + 1), title: `TEST DATA ${d.join(' ')} Ọlọ́run`, tune: `TEST-TUNE-${d.join('-')}`, topics: i % 2 === 0 ? 'Praise' : 'Thanksgiving' });
    });
  const topics = new Map([['praise', 'praise'], ['thanksgiving', 'thanksgiving']]);

  it('validates and merges 1,200 rows quickly, in memory', () => {
    const t0 = performance.now();
    const csv = csvOf(rows(1200));
    const batch = readBatch(csv, 'scale.csv');
    const parsed = parseBatch(batch.rows, { file: 'scale.csv', today: '2030-01-01', topics });
    const merged = mergeIntoStore({ stagingVersion: 1, records: [] }, parsed.records, 'scale.csv');
    const again = mergeIntoStore(merged.store, parsed.records, 'scale.csv');
    const ms = performance.now() - t0;
    console.info(`[scale] 1,200 rows: read, validate, duplicate-check, merge and re-merge in ${ms.toFixed(0)} ms`);
    expect(parsed.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(merged.summary.added).toHaveLength(1200);
    expect(again.summary.unchanged).toHaveLength(1200);
    expect(again.summary.updated).toEqual([]);
    expect(parsed.issues.filter((i) => i.severity === 'warning')).toEqual([]);
    expect(ms).toBeLessThan(4000);
    const report = buildReport({ catalogue: { editionEntries: [], hymns: [], rights: [] } as unknown as HymnCatalogue, store: merged.store, topics: [] });
    expect(report).toContain('| Staged: imported but unverified | 1200 |');
  });

  it('caps the near-duplicate warnings of a batch full of look-alike titles, and still finishes fast', () => {
    const t0 = performance.now();
    const parsed = parseBatch(readBatch(csvOf(rows(1200, lookAlike)), 'alike.csv').rows, { file: 'alike.csv', today: '2030-01-01', topics });
    const ms = performance.now() - t0;
    console.info(`[scale] 1,200 look-alike titles: ${ms.toFixed(0)} ms`);
    const warnings = parsed.issues.filter((i) => i.severity === 'warning');
    expect(warnings.length).toBe(51);
    expect(warnings[50]?.reason).toContain('more near-duplicate title pairs exist');
    expect(parsed.records).toHaveLength(1200);
    expect(ms).toBeLessThan(4000);
  });

  it.skipIf(!nodeScript.supported)('stages 1,200 rows through the script, twice, with an identical result and nothing shipped', () => {
    const sb = sandbox();
    const file = write(sb, 'scale.csv', csvOf(rows(1200)));
    const t0 = performance.now();
    const first = run(sb, ['stage', file, '--add-topics']);
    const ms = performance.now() - t0;
    console.info(`[scale] script stage of 1,200 rows: ${ms.toFixed(0)} ms (includes Node start-up)`);
    expect(first.status, first.stderr.slice(0, 500)).toBe(0);
    expect(first.stdout).toContain('1200 added');
    const stored = fs.readFileSync(sb.staging, 'utf8');
    const second = run(sb, ['stage', file]);
    expect(second.stdout).toContain('0 added, 0 updated, 1200 unchanged');
    expect(fs.readFileSync(sb.staging, 'utf8')).toBe(stored);
    expect(run(sb, ['build']).stdout).toContain('Staged (not published): 1200');
    expect(outText(sb)).not.toContain('TEST DATA');
  });
});

describe.skipIf(!nodeScript.supported)('shipped files', { timeout: 60000 }, () => {
  it('has a template CSV and JSON that match the generator, each with one placeholder row that cannot be published', () => {
    expect(fs.readFileSync(`${root}/data/catalogue/templates/cac-hymns-template.csv`, 'utf8')).toBe(stagingTemplateCsv());
    expect(fs.readFileSync(`${root}/data/catalogue/templates/cac-hymns-template.json`, 'utf8')).toBe(stagingTemplateJson());
    const csv = readBatch(stagingTemplateCsv(), 'cac-hymns-template.csv');
    expect(csv.rows).toHaveLength(1);
    const r = parseBatch(csv.rows, { file: 't.csv', today: '2030-01-01', topics: new Map(), allowNewTopics: true });
    expect(r.records).toEqual([]);
    expect(r.issues.some((i) => i.severity === 'error' && i.reason.includes('placeholder'))).toBe(true);
  });

  it('has a report in docs that is current, whatever the owner has staged locally (M10)', () => {
    // The local staging file is untracked and may hold anything, so the report is generated from an empty store.
    const sb = sandbox();
    const r = runRaw(['report', '--staging', `${sb.dir}/no-such-staging.json`]);
    expect(r.status, r.stderr).toBe(0);
    expect(fs.readFileSync(`${root}/docs/architecture/CAC-DATA-REPORT.md`, 'utf8')).toBe(r.stdout);
  });

  it('keeps the shipped catalogue output free of staging and placeholder content', () => {
    const names = ['index.json', 'manifest.json', ...fs.readdirSync(`${root}/public/catalogue/hymns`).map((n) => `hymns/${n}`)];
    for (const n of names) {
      const text = fs.readFileSync(`${root}/public/catalogue/${n}`, 'utf8');
      expect(text, n).not.toMatch(/EXAMPLE-ONLY|example-only|staging/i);
    }
  });

  it('puts no staging, template or example file in public/, and only the expected files in public/catalogue (LOW)', () => {
    const walk = (dir: string, prefix = ''): string[] =>
      fs.readdirSync(dir).flatMap((n) => {
        const full = `${dir}/${n}`;
        return fs.statSync(full).isDirectory() ? walk(full, `${prefix}${n}/`) : [`${prefix}${n}`];
      });
    const all = walk(`${root}/public`);
    expect(all.filter((n) => /staging|template|example|permission|evidence|\.csv$/i.test(n))).toEqual([]);
    const shipped = walk(`${root}/public/catalogue`).sort();
    expect(shipped.filter((n) => !/^hymns\/[a-z0-9-]+\.[0-9a-f]{16}\.json$/.test(n))).toEqual(['index.json', 'manifest.json']);
  });
});

const git = (args: string[]): { status: number | null; stdout: string } => cp.spawnSync('git', args, { encoding: 'utf8', cwd: root });
const inGit = git(['rev-parse', '--is-inside-work-tree']).stdout.trim() === 'true';

describe.skipIf(!inGit)('the staging area stays on the owner machine (H2)', () => {
  it('tracks nothing under data/catalogue/staging/ except the README and .gitkeep', () => {
    const tracked = git(['ls-files', 'data/catalogue/staging']).stdout.split('\n').filter((n) => n !== '');
    const extra = tracked.filter((n) => !['data/catalogue/staging/README.md', 'data/catalogue/staging/.gitkeep'].includes(n));
    expect(extra, `these private staging files are tracked by git: ${extra.join(', ')}. Run: git rm --cached <file>`).toEqual([]);
  });

  it('ignores the store, staged scores and any permission or evidence file, but not the README', () => {
    const ignored = (p: string): boolean => git(['check-ignore', '-q', p]).status === 0;
    for (const p of ['staging.json', 'staging.json.tmp-123', 'scores/Some Hymn.mxl', 'scores/.gitkeep', 'permission-letter.pdf', 'evidence/email.eml', 'notes.txt']) {
      expect(ignored(`data/catalogue/staging/${p}`), p).toBe(true);
    }
    expect(ignored('data/catalogue/staging/README.md')).toBe(false);
    expect(ignored('data/catalogue/staging/.gitkeep')).toBe(false);
    expect(ignored('data/catalogue/topics.json')).toBe(false);
  });

  it('has a README that says the folder is local only', () => {
    const text = fs.readFileSync(`${root}/data/catalogue/staging/README.md`, 'utf8');
    expect(text).toMatch(/never committed/i);
    expect(text).toMatch(/back it up/i);
  });
});

// ---- review fixes (PR #37) ---------------------------------------------------------------------------------------------

/** A verified, publishable row for the sandbox: needs copyScore(sb, SCORE) and a sandbox with the edition. */
const verifiedRowOf = (over: RawRow = {}): RawRow =>
  base({ score_file: SCORE, words_rights: 'public-domain-verified', music_rights: 'public-domain-verified', arrangement_rights: 'licensed', licence: 'CC0 1.0', licence_url: 'https://creativecommons.org/publicdomain/zero/1.0/', status: 'verified', verified_by: 'TEST verifier Jane Doe', verified_on: '2020-01-01', ...over });
const readAll = (dir: string, prefix = ''): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!fs.existsSync(dir)) return out;
  for (const n of fs.readdirSync(dir)) {
    const full = `${dir}/${n}`;
    if (fs.statSync(full).isDirectory()) Object.assign(out, readAll(full, `${prefix}${n}/`));
    else out[`${prefix}${n}`] = fs.readFileSync(full, 'utf8');
  }
  return out;
};
const staged = (sb: Sandbox): StagingStore => JSON.parse(fs.readFileSync(sb.staging, 'utf8')) as StagingStore;

describe.skipIf(!nodeScript.supported)('missing staging file is an empty store (H2)', { timeout: 60000 }, () => {
  it('every command works without staging.json, and stage creates it (and its folder) on first use', () => {
    const sb = { ...sandbox(true), staging: '' };
    sb.staging = `${sb.dir}/not/yet/there/staging.json`;
    for (const cmd of [['report'], ['check'], ['build'], ['build', '--check'], ['publish', '--dry-run']]) {
      const r = run(sb, cmd);
      expect(r.status, `${cmd.join(' ')}: ${r.stderr}`).toBe(0);
    }
    expect(fs.existsSync(sb.staging)).toBe(false);
    const r = run(sb, ['stage', write(sb, 'one.csv', csvOf([base()]))]);
    expect(r.status, r.stderr).toBe(0);
    expect(staged(sb).records).toHaveLength(1);
  });
});

describe.skipIf(!nodeScript.supported)('writes are atomic and consistent (M1)', { timeout: 120000 }, () => {
  function prepared(): Sandbox {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    expect(run(sb, ['build']).status).toBe(0);
    expect(run(sb, ['stage', write(sb, 'v.csv', csvOf([verifiedRowOf()]))]).status).toBe(0);
    return sb;
  }
  const writeCounts = [0, 4, 9, 10, 11, 12];
  for (const at of writeCounts) {
    it(`restores every file when write number ${at} of the publish fails: shipped files and source stay as they were`, () => {
      const sb = prepared();
      // A stale hymn file the build would remove, to prove it is only removed once the new set is complete.
      fs.writeFileSync(`${sb.out}/hymns/stale-file.json`, '{"stale":true}');
      const sourceBefore = fs.readFileSync(sb.source, 'utf8');
      const outBefore = readAll(sb.out);
      const r = run(sb, ['publish'], { CATALOGUE_IMPORT_FAIL_WRITE_AT: String(at) });
      expect(r.status, r.stdout + r.stderr).toBe(1);
      expect(r.stderr).toContain('Write failed: injected write failure');
      expect(r.stderr).toContain('put back as it was');
      expect(fs.readFileSync(sb.source, 'utf8')).toBe(sourceBefore);
      expect(readAll(sb.out)).toEqual(outBefore);
      expect(Object.keys(readAll(sb.dir)).filter((n) => n.includes('.tmp-'))).toEqual([]);
    });
  }

  it('after a failed publish, the same publish succeeds and the result passes "build --check"', () => {
    const sb = prepared();
    expect(run(sb, ['publish'], { CATALOGUE_IMPORT_FAIL_WRITE_AT: '12' }).status).toBe(1);
    const ok = run(sb, ['publish']);
    expect(ok.status, ok.stderr).toBe(0);
    expect(run(sb, ['build', '--check']).status).toBe(0);
    expect((JSON.parse(fs.readFileSync(sb.source, 'utf8')) as HymnCatalogue).hymns).toHaveLength(10);
    expect(Object.keys(readAll(sb.dir)).filter((n) => n.includes('.tmp-'))).toEqual([]);
  });

  it('removes stale hymn files only when the new set is written', () => {
    const sb = prepared();
    fs.writeFileSync(`${sb.out}/hymns/stale-file.json`, '{"stale":true}');
    expect(run(sb, ['publish']).status).toBe(0);
    expect(fs.existsSync(`${sb.out}/hymns/stale-file.json`)).toBe(false);
  });
});

describe.skipIf(!nodeScript.supported)('options are checked (M2)', { timeout: 60000 }, () => {
  it('exits 2 and writes nothing for an unknown option, a misspelt dry run, a missing value or a stray argument', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    run(sb, ['stage', write(sb, 'v.csv', csvOf([verifiedRowOf()]))]);
    const sourceBefore = fs.readFileSync(sb.source, 'utf8');
    const stagingBefore = fs.readFileSync(sb.staging, 'utf8');
    const file = write(sb, 'x.csv', csvOf([base({ number: '9', title: 'TEST DATA Nine', tune: 'T9' })]));
    const cases: string[][] = [
      ['publish', '--dryrun'],
      ['publish', '--dry_run'],
      ['publish', '--dry-run=true'],
      ['publish', '-n'],
      ['stage', file, '--skip_invalid'],
      ['stage', file, '--add-topic'],
      ['build', '--chek'],
      ['check', '--dry-run'],
      ['report', '--json'],
      ['template', '--out', 'x'],
      ['publish', 'extra-argument'],
      ['nonsense'],
    ];
    for (const c of cases) {
      const r = run(sb, c);
      expect(r.status, c.join(' ') + r.stdout).toBe(2);
      expect(r.stderr).toMatch(/Unknown|takes/);
    }
    for (const c of [['publish', '--out'], ['build', '--out', '--check'], ['stage', file, '--staging'], ['report', '--write']]) {
      const r = runRaw(c);
      expect(r.status, c.join(' ')).toBe(2);
      expect(r.stderr).toContain('needs a value');
    }
    expect(runRaw([]).status).toBe(2);
    expect(fs.readFileSync(sb.source, 'utf8')).toBe(sourceBefore);
    expect(fs.readFileSync(sb.staging, 'utf8')).toBe(stagingBefore);
    expect(fs.existsSync(sb.out)).toBe(false);
  });

  it('still accepts the documented options', () => {
    const sb = sandbox(true);
    expect(run(sb, ['build']).status).toBe(0);
    expect(run(sb, ['build', '--check']).status).toBe(0);
    expect(run(sb, ['publish', '--dry-run']).status).toBe(0);
    expect(run(sb, ['report', '--write', `${sb.dir}/report.md`]).status).toBe(0);
    expect(runRaw(['staging-template', '--json']).status).toBe(0);
  });
});

describe.skipIf(!nodeScript.supported)('duplicates across batches and numbers with leading zeros (M3)', { timeout: 60000 }, () => {
  it('refuses the same title and tune under another number in a later batch, and treats 07 and 7 as one hymn', () => {
    const sb = sandbox();
    expect(run(sb, ['stage', write(sb, 'a.csv', csvOf([base({ number: '7' })]))]).status).toBe(0);
    const dup = run(sb, ['stage', write(sb, 'b.csv', csvOf([base({ number: '8' })]))]);
    expect(dup.status).toBe(1);
    expect(dup.stderr).toContain('the same title and tune as hymn 7');
    expect(dup.stderr).toContain('which is already staged');
    const again = run(sb, ['stage', write(sb, 'c.csv', csvOf([base({ number: '07' })]))]);
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toContain('0 added, 0 updated, 1 unchanged');
    expect(staged(sb).records.map((r) => r.number)).toEqual(['7']);
  });

  it('migrates a store written with "07": reads it as 7 and writes 7 on the next stage', () => {
    const sb = sandbox();
    expect(run(sb, ['stage', write(sb, 'a.csv', csvOf([base({ number: '7' })]))]).status).toBe(0);
    const store = staged(sb);
    (store.records[0] as { number: string }).number = '07';
    fs.writeFileSync(sb.staging, JSON.stringify(store));
    expect(run(sb, ['report']).status).toBe(0);
    expect(run(sb, ['stage', write(sb, 'b.csv', csvOf([base({ number: '9', title: 'TEST DATA Nine', tune: 'T9' })]))]).status).toBe(0);
    expect(staged(sb).records.map((r) => r.number)).toEqual(['7', '9']);
  });
});

describe.skipIf(!nodeScript.supported)('rows that could not be read are never staged (M4)', { timeout: 60000 }, () => {
  const line = (r: RawRow, titleOverride?: string): string => STAGING_COLUMNS.map((c) => (c === 'title' && titleOverride !== undefined ? titleOverride : (r[c] ?? ''))).join(',');
  it('drops a row whose unquoted comma shifted its columns, and the other rows of the same hymn, with --skip-invalid', () => {
    const sb = sandbox();
    const good = base({ number: '1' });
    const shifted = base({ number: '2', title: 'TEST DATA Beta', tune: 'T2' });
    const shiftedTune = base({ number: '2', title: '', metre: '', topics: '', source_name: '', source_reference: '', tune: 'T2b' });
    const text = `${STAGING_COLUMNS.join(',')}\n${line(good)}\n${line(shifted, 'TEST DATA Beta, Part 2')}\n${line(shiftedTune)}\n`;
    const r = run(sb, ['stage', write(sb, 'shift.csv', text), '--skip-invalid']);
    expect(r.status, r.stderr).toBe(3);
    expect(r.stderr).toContain('row 3: the row has more cells than the header');
    expect(staged(sb).records.map((x) => x.number)).toEqual(['1']);
    const strict = run(sandbox(), ['stage', write(sb, 'shift2.csv', text)]);
    expect(strict.status).toBe(1);
  });

  it('drops a JSON row with an unknown field', () => {
    const sb = sandbox();
    const json = JSON.stringify({ rows: [base({ number: '1' }), { ...base({ number: '2', title: 'TEST DATA Beta', tune: 'T2' }), tune_name: 'x' }] });
    const r = run(sb, ['stage', write(sb, 'u.json', json), '--skip-invalid']);
    expect(r.status).toBe(3);
    expect(staged(sb).records.map((x) => x.number)).toEqual(['1']);
  });
});

describe.skipIf(!nodeScript.supported)('a damaged staging file cannot break the shipping build (M5)', { timeout: 60000 }, () => {
  const damaged: [string, string][] = [
    ['a merge conflict', '<<<<<<< HEAD\n{"stagingVersion":1,"records":[]}\n=======\n{"stagingVersion":1,"records":[]}\n>>>>>>> branch\n'],
    ['an unsupported version', '{"stagingVersion":9,"records":[]}'],
    ['a malformed record', '{"stagingVersion":1,"records":[{"edition":"x"}]}'],
    ['an empty file', ''],
  ];
  for (const [name, text] of damaged) {
    it(`check, build and build --check still pass with ${name}, with a warning; other commands refuse`, () => {
      const sb = sandbox();
      expect(run(sb, ['build']).status).toBe(0);
      fs.writeFileSync(sb.staging, text);
      for (const cmd of [['check'], ['build', '--check'], ['build']]) {
        const r = run(sb, cmd);
        expect(r.status, `${cmd.join(' ')}: ${r.stderr}`).toBe(0);
        expect(r.stderr).toContain('warning: the local staging file was not read');
        expect(r.stdout).toContain('Staged (not published): not read');
      }
      for (const cmd of [['report'], ['publish'], ['stage', write(sb, 'a.csv', csvOf([base()]))]]) expect(run(sb, cmd).status, cmd[0]).toBe(1);
    });
  }
});

describe.skipIf(!nodeScript.supported)('topic display names (M6)', { timeout: 60000 }, () => {
  it('keeps Yoruba diacritics in topics.json and in the published catalogue', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    const name = 'Ìgbàgbọ́ àti Ìrètí'.normalize('NFC');
    const r = run(sb, ['stage', write(sb, 'y.csv', csvOf([verifiedRowOf({ topics: name })])), '--add-topics']);
    expect(r.status, r.stderr).toBe(0);
    const topics = JSON.parse(fs.readFileSync(sb.topics, 'utf8')) as { topics: { id: string; name: string }[] };
    expect(topics.topics).toContainEqual({ id: 'igbagbo-ati-ireti', name });
    const pub = run(sb, ['publish']);
    expect(pub.status, pub.stderr).toBe(0);
    const cat = JSON.parse(fs.readFileSync(sb.source, 'utf8')) as HymnCatalogue;
    expect(cat.topics.find((t) => t.id === 'igbagbo-ati-ireti')?.name).toBe(name);
    // A second batch that uses the topic by its display name finds it.
    expect(run(sb, ['stage', write(sb, 'z.csv', csvOf([base({ number: '2', title: 'TEST DATA Two', tune: 'T2', topics: name })]))]).status).toBe(0);
  });
});

describe.skipIf(!nodeScript.supported)('personal data does not reach public/catalogue (M7)', { timeout: 60000 }, () => {
  it('ships neither the verifier, the grantor, the contact, the permission date nor the owner, only a reference id', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    const row = verifiedRowOf({
      words_rights: 'permission-granted',
      evidence_ref: 'PERM-2024-07',
      permission_granted_by: 'TEST grantor Ade Bello ade@example.test +000 000 0000',
      permission_date: '2020-02-03',
      words_owner: 'TEST owner Chike Obi',
      music_owner: 'TEST music owner',
      compilation_owner: 'TEST compiler Ngozi',
      notes: 'TEST private note about the grantor',
    });
    expect(run(sb, ['stage', write(sb, 'p.csv', csvOf([row]))]).status).toBe(0);
    const pub = run(sb, ['publish']);
    expect(pub.status, pub.stderr).toBe(0);
    const everything = `${fs.readFileSync(sb.source, 'utf8')}\n${outText(sb)}`;
    for (const secret of ['Jane Doe', 'TEST verifier', 'Ade Bello', 'ade@example.test', '+000', '2020-02-03', 'TEST owner', 'TEST music owner', 'TEST compiler', 'private note', 'Permission granted by']) {
      expect(everything, secret).not.toContain(secret);
    }
    expect(everything).toContain('PERM-2024-07');
    expect(everything).toContain(VERIFIER_ROLE);
    // It all remains in the local staging file.
    expect(fs.readFileSync(sb.staging, 'utf8')).toContain('TEST grantor Ade Bello');
  });
});

describe.skipIf(!nodeScript.supported)('rights follow the library entry and each component (M8)', { timeout: 60000 }, () => {
  it('refuses to publish when the staged arrangement rights disagree with the library entry licence', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    run(sb, ['stage', write(sb, 'v.csv', csvOf([verifiedRowOf({ arrangement_rights: 'public-domain-verified', licence: '', licence_url: '' })]))]);
    const before = fs.readFileSync(sb.source, 'utf8');
    const r = run(sb, ['publish']);
    expect(r.stdout).toContain('Publishing 0 verified hymn(s); 1 blocked');
    expect(r.stderr).toContain('disagree with the licence the library entry');
    expect(fs.readFileSync(sb.source, 'utf8')).toBe(before);
  });

  it('writes separate text, tune and score rights records, each with only what its status needs', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    run(sb, ['stage', write(sb, 'v.csv', csvOf([verifiedRowOf({ words_rights: 'permission-granted', evidence_ref: 'REF-5', permission_granted_by: 'TEST grantor', permission_date: '2020-01-01' })]))]);
    expect(run(sb, ['publish']).status).toBe(0);
    const cat = JSON.parse(fs.readFileSync(sb.source, 'utf8')) as HymnCatalogue;
    const by = (type: string): { status: string; licence: string | null; evidenceRef: string | null }[] => cat.rights.filter((x) => x.subjectType === type && /test/i.test(x.subjectId));
    expect(by('hymn-text')).toEqual([expect.objectContaining({ status: 'permission-granted', licence: null, evidenceRef: 'REF-5' })]);
    expect(by('tune')).toEqual([expect.objectContaining({ status: 'public-domain-verified', licence: null, evidenceRef: null })]);
    expect(by('score')).toEqual([expect.objectContaining({ status: 'licensed', licence: 'CC0 1.0', evidenceRef: null })]);
    expect(run(sb, ['check']).status).toBe(0);
    expect(run(sb, ['build', '--check']).status).toBe(0);
  });
});

describe.skipIf(!nodeScript.supported)('score files: names, links and sizes (M9)', { timeout: 60000 }, () => {
  const copyAs = (sb: Sandbox, name: string): void => copyScore(sb, name);
  it('finds a file whose name is stored decomposed (macOS), however the cell is written, and collapses double spaces', () => {
    const nfc = 'Ọlọ́run Ọba.musicxml'.normalize('NFC');
    const nfd = nfc.normalize('NFD');
    expect(nfc).not.toBe(nfd);
    for (const [onDisk, inCell] of [[nfd, nfc], [nfc, nfd], [nfc, nfc.replace(' ', '  ')], [nfd, nfc.replace(' ', '  ')]] as const) {
      const sb = sandbox();
      copyAs(sb, onDisk);
      const r = run(sb, ['stage', write(sb, 'n.csv', csvOf([base({ score_file: inCell })]))]);
      expect(r.status, `${JSON.stringify([onDisk, inCell])}: ${r.stderr}`).toBe(0);
      const rec = staged(sb).records[0];
      expect(rec?.tunes[0]?.scoreFile).toBe(nfc);
      expect(rec?.tunes[0]?.scoreSha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('refuses a link that leads out of the scores folder', () => {
    const sb = sandbox();
    copyAs(sb, '../outside.musicxml');
    const outside = `${sb.dir}/outside.musicxml`;
    expect(fs.existsSync(outside)).toBe(true);
    try {
      fs.symlinkSync(outside, `${sb.scores}/link.musicxml`);
    } catch {
      return; // the platform does not allow links
    }
    const r = run(sb, ['stage', write(sb, 'l.csv', csvOf([base({ score_file: 'link.musicxml' })]))]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('outside the scores folder');
    expect(fs.existsSync(sb.staging)).toBe(false);
  });

  it('accepts a link that stays inside the scores folder', () => {
    const sb = sandbox();
    copyAs(sb, 'real.musicxml');
    try {
      fs.symlinkSync(`${sb.scores}/real.musicxml`, `${sb.scores}/inside.musicxml`);
    } catch {
      return;
    }
    expect(run(sb, ['stage', write(sb, 'l.csv', csvOf([base({ score_file: 'inside.musicxml' })]))]).status).toBe(0);
  });

  it('refuses a score file or a batch file over the size cap, with a clear message', () => {
    const sb = sandbox();
    fs.writeFileSync(`${sb.scores}/huge.musicxml`, 'x'.repeat(10 * 1024 * 1024 + 1));
    const big = run(sb, ['stage', write(sb, 'h.csv', csvOf([base({ score_file: 'huge.musicxml' })]))]);
    expect(big.status).toBe(1);
    expect(big.stderr).toContain('the limit is 10 MB');
    const huge = run(sb, ['stage', write(sb, 'huge.csv', `${STAGING_COLUMNS.join(',')}\n${'x'.repeat(5 * 1024 * 1024 + 1)}\n`)]);
    expect(huge.status).toBe(1);
    expect(huge.stderr).toContain('the limit is 5 MB');
  });
});

describe.skipIf(!nodeScript.supported)('publish checks library files only for the hymns it publishes (LOW)', { timeout: 60000 }, () => {
  it('is not blocked by a corrupt library file that only an unverified record names', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    // A second, valid score with another checksum, listed in the library but not in the catalogue, then damaged on disk.
    const lib = JSON.parse(fs.readFileSync(`${sb.library}/catalogue.json`, 'utf8')) as { entries: Record<string, unknown>[]; count: number };
    const grace = lib.entries.find((e) => e.id === 'amazing-grace') as { file: string };
    const altered = `${fs.readFileSync(`${sb.library}/${grace.file}`, 'utf8')}\n<!-- TEST DATA variant -->\n`;
    fs.writeFileSync(`${sb.scores}/variant.musicxml`, altered);
    const sha = nodeCrypto.createHash('sha256').update(altered).digest('hex');
    lib.entries.push({ ...(lib.entries.find((e) => e.id === 'amazing-grace') as Record<string, unknown>), id: 'extra-unused', file: 'extra-unused.musicxml', sha256: sha });
    fs.writeFileSync(`${sb.library}/catalogue.json`, JSON.stringify(lib));
    fs.writeFileSync(`${sb.library}/extra-unused.musicxml`, 'damaged on disk');
    const rows = [verifiedRowOf(), base({ number: '2', title: 'TEST DATA Two', tune: 'T2', score_file: 'variant.musicxml' })];
    expect(run(sb, ['stage', write(sb, 'v.csv', csvOf(rows))]).status).toBe(0);
    const r = run(sb, ['publish']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('Publishing 1 verified hymn(s): testbook#1');
  });
});

describe.skipIf(!nodeScript.supported)('publish refuses a hand-edited staging file (H1, through the script)', { timeout: 60000 }, () => {
  const forge = (edit: (r: Record<string, unknown>) => void): { sb: Sandbox; before: string; result: { status: number | null; stdout: string; stderr: string } } => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    expect(run(sb, ['stage', write(sb, 'v.csv', csvOf([verifiedRowOf()]))]).status).toBe(0);
    const store = staged(sb);
    edit(store.records[0] as unknown as Record<string, unknown>);
    fs.writeFileSync(sb.staging, JSON.stringify(store));
    const before = fs.readFileSync(sb.source, 'utf8');
    return { sb, before, result: run(sb, ['publish']) };
  };
  const cases: [string, (r: Record<string, unknown>) => void, string][] = [
    ['an empty verifier and no date', (r) => { r.verification = { declared: 'verified', verifiedBy: null, verifiedOn: null }; }, 'needs verification.verifiedBy'],
    ['a verification date in the future', (r) => { (r.verification as Record<string, unknown>).verifiedOn = '2999-01-01'; }, 'in the future'],
    ['no verification object at all', (r) => { delete r.verification; }, 'verification is missing'],
    ['a checksum of the wrong shape', (r) => { ((r.tunes as Record<string, unknown>[])[0] as Record<string, unknown>).scoreSha256 = 'zz'; }, '64 lower-case hex'],
    ['no source name', (r) => { (r.source as Record<string, unknown>).name = ''; }, 'source.name'],
    ['a source link that is not https', (r) => { (r.source as Record<string, unknown>).url = 'http://example.test/x'; }, 'https'],
    ['template text in a tune name', (r) => { ((r.tunes as Record<string, unknown>[])[0] as Record<string, unknown>).name = 'EXAMPLE-TUNE-A'; }, 'EXAMPLE marker'],
    ['lyrics that are not authorised', (r) => { r.lyrics = { verses: [{ n: 1, text: 'TEST DATA verse' }], refrain: null }; (r.rights as Record<string, unknown>).lyricsAuthorised = false; }, 'not authorised'],
  ];
  for (const [name, edit, expected] of cases) {
    it(`fails closed on ${name}: names the record, writes nothing`, () => {
      const { sb, before, result } = forge(edit);
      expect(result.status, result.stdout).toBe(1);
      expect(result.stderr).toContain(expected);
      expect(result.stderr).toContain('testbook#1');
      expect(fs.readFileSync(sb.source, 'utf8')).toBe(before);
      expect(fs.existsSync(sb.out)).toBe(false);
    });
  }
});
