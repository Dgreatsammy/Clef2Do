// Runs scripts/catalogue-import.mjs (stage, publish, report, build) for real on copies of the data in a temporary
// folder. All hymns here are synthetic TEST DATA; nothing in this file is shipped. The shipped data is only read.
import { describe, expect, it } from 'vitest';
import { searchIndex } from '../indexSearch.ts';
import type { CatalogueIndex } from '../files.ts';
import { buildReport, parseBatch, readBatch, mergeIntoStore, STAGING_COLUMNS, stagingTemplateCsv, stagingTemplateJson } from '../staging.ts';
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
}
interface NodeCp {
  spawnSync: (cmd: string, args: string[], o: { encoding: 'utf8'; cwd: string }) => { status: number | null; stdout: string; stderr: string };
}
const load = async <T,>(spec: string): Promise<T> => (await import(/* @vite-ignore */ spec)) as T;
const fs = await load<NodeFs>('node:fs');
const cp = await load<NodeCp>('node:child_process');
const os = await load<{ tmpdir: () => string }>('node:os');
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

function sandbox(withEdition = false): Sandbox {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/cac-staging-`);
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

function run(sb: Sandbox, args: string[]): { status: number | null; stdout: string; stderr: string } {
  return cp.spawnSync(
    process.execPath,
    [script, ...args, '--source', sb.source, '--out', sb.out, '--library', sb.library, '--staging', sb.staging, '--scores', sb.scores, '--topics', sb.topics],
    { encoding: 'utf8', cwd: root },
  );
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

describe('stage', { timeout: 60000 }, () => {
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

describe('stage and publish with a real score and every status', { timeout: 60000 }, () => {
  const verifiedRow = (over: RawRow = {}): RawRow =>
    base({ score_file: SCORE, words_rights: 'public-domain-verified', music_rights: 'public-domain-verified', arrangement_rights: 'public-domain-verified', status: 'verified', verified_by: 'TEST verifier', verified_on: '2020-01-01', ...over });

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
    expect(dry.stdout).toContain('Publishing 1 verified hymn(s): testbook#1');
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
    expect(cat.verifications.some((v) => v.subjectId === hymn?.id && v.checker === 'TEST verifier')).toBe(true);
    expect(cat.rights.find((r) => r.subjectId === hymn?.id)?.source).toContain('Permission granted by TEST grantor');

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

  it('never publishes a placeholder record, even one forced to verified in the store file', () => {
    const sb = sandbox(true);
    copyScore(sb, SCORE);
    run(sb, ['stage', write(sb, 'v.csv', csvOf([verifiedRow()]))]);
    const store = JSON.parse(fs.readFileSync(sb.staging, 'utf8')) as StagingStore;
    (store.records[0] as { edition: string }).edition = 'example-only';
    fs.writeFileSync(sb.staging, JSON.stringify(store));
    const r = run(sb, ['publish']);
    expect(r.stdout).toContain('Publishing 0');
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

  it('stages 1,200 rows through the script, twice, with an identical result and nothing shipped', () => {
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

describe('shipped files', () => {
  it('has a template CSV and JSON that match the generator, each with one placeholder row that cannot be published', () => {
    expect(fs.readFileSync(`${root}/data/catalogue/templates/cac-hymns-template.csv`, 'utf8')).toBe(stagingTemplateCsv());
    expect(fs.readFileSync(`${root}/data/catalogue/templates/cac-hymns-template.json`, 'utf8')).toBe(stagingTemplateJson());
    const csv = readBatch(stagingTemplateCsv(), 'cac-hymns-template.csv');
    expect(csv.rows).toHaveLength(1);
    const r = parseBatch(csv.rows, { file: 't.csv', today: '2030-01-01', topics: new Map(), allowNewTopics: true });
    expect(r.records).toEqual([]);
    expect(r.issues.some((i) => i.severity === 'error' && i.reason.includes('placeholder'))).toBe(true);
  });

  it('holds no staged hymn today, and the report in docs is current', () => {
    const store = JSON.parse(fs.readFileSync(`${root}/data/catalogue/staging/staging.json`, 'utf8')) as StagingStore;
    expect(store).toEqual({ stagingVersion: 1, records: [] });
    const r = cp.spawnSync(process.execPath, [script, 'report'], { encoding: 'utf8', cwd: root });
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
});
