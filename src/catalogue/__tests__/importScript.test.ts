// Runs scripts/catalogue-import.mjs for real, on copies of the data in a temporary folder: the validation, the
// file checks with the app's importer, and the build. The shipped files are only read.
import { describe, expect, it } from 'vitest';
import { nodeScript } from './nodeSupport.ts';

interface NodeFs {
  mkdtempSync: (prefix: string) => string;
  mkdirSync: (p: string, o?: { recursive: boolean }) => void;
  writeFileSync: (p: string, d: string) => void;
  readFileSync: (p: string, enc: string) => string;
  existsSync: (p: string) => boolean;
  readdirSync: (p: string) => string[];
  cpSync: (a: string, b: string, o?: { recursive: boolean }) => void;
  rmSync: (p: string, o: { recursive: boolean; force: boolean }) => void;
}
interface NodeCp {
  spawnSync: (cmd: string, args: string[], o: { encoding: 'utf8'; cwd: string }) => { status: number | null; stdout: string; stderr: string };
}
interface NodeCrypto {
  createHash: (name: string) => { update: (s: string) => { digest: (enc: string) => string } };
}
const load = async <T,>(spec: string): Promise<T> => (await import(/* @vite-ignore */ spec)) as T;
const fs = await load<NodeFs>('node:fs');
const cp = await load<NodeCp>('node:child_process');
const nodeCrypto = await load<NodeCrypto>('node:crypto');
const os = await load<{ tmpdir: () => string }>('node:os');
const root = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;
const script = `${root}/scripts/catalogue-import.mjs`;

interface Sandbox {
  dir: string;
  source: string;
  out: string;
  library: string;
}

function sandbox(): Sandbox {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/catalogue-import-`);
  fs.mkdirSync(`${dir}/library`);
  const catalogue = JSON.parse(fs.readFileSync(`${root}/public/library/catalogue.json`, 'utf8')) as { entries: { file: string }[] };
  for (const e of catalogue.entries) fs.cpSync(`${root}/public/library/${e.file}`, `${dir}/library/${e.file}`);
  fs.cpSync(`${root}/public/library/catalogue.json`, `${dir}/library/catalogue.json`);
  fs.cpSync(`${root}/data/catalogue/catalogue.json`, `${dir}/catalogue.json`);
  return { dir, source: `${dir}/catalogue.json`, out: `${dir}/out`, library: `${dir}/library` };
}

function run(sb: Sandbox, args: string[]): { status: number | null; stdout: string; stderr: string } {
  return cp.spawnSync(process.execPath, [...nodeScript.flags, script, ...args, '--source', sb.source, '--out', sb.out, '--library', sb.library], { encoding: 'utf8', cwd: root });
}

const HEADER = 'title,text_rights,text_licence,text_licence_url,text_source,metre,tune,library_id,score_rights,score_licence,score_licence_url,score_source';
const OLD_RIGHTS = 'public-domain-verified';

describe.skipIf(!nodeScript.supported)('scripts/catalogue-import.mjs', () => {
  it('checks the shipped data and finds the shipped built files up to date', () => {
    const check = cp.spawnSync(process.execPath, [...nodeScript.flags, script, 'check'], { encoding: 'utf8', cwd: root });
    expect(check.stderr.replace(/\(node:.*\n?|\(Use .*\n?/g, '')).toBe('');
    expect(check.stdout).toContain('OK: 9 hymn(s), 0 with a hymn number, 9 with a score');
    const drift = cp.spawnSync(process.execPath, [...nodeScript.flags, script, 'build', '--check'], { encoding: 'utf8', cwd: root });
    expect(drift.status, drift.stderr).toBe(0);
    expect(drift.stdout).toContain('is up to date');
  }, 60_000);

  it('refuses a hymn with unassessed text rights whose score file holds lyrics, and writes nothing', () => {
    const sb = sandbox();
    try {
      const cat = JSON.parse(fs.readFileSync(sb.source, 'utf8')) as { hymns: { id: string; firstLine: string | null }[]; rights: { subjectType: string; subjectId: string; status: string; uses: Record<string, boolean>; sourceStatedOnly?: boolean }[] };
      cat.hymns.find((h) => h.id === 'at-calvary')!.firstLine = null;
      const right = cat.rights.find((r) => r.subjectType === 'hymn-text' && r.subjectId === 'at-calvary')!;
      right.status = 'unknown';
      right.uses = { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: false };
      delete right.sourceStatedOnly;
      fs.writeFileSync(sb.source, JSON.stringify(cat, null, 2));
      const r = run(sb, ['build']);
      expect(r.status, r.stderr).toBe(1);
      expect(r.stderr).toContain('hymn at-calvary: the text rights are unknown but its score file (library entry at-calvary) contains lyrics');
      expect(fs.existsSync(sb.out)).toBe(false);
    } finally {
      fs.rmSync(sb.dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('builds the index, the detail files and the manifest into a folder, with the same hashes the manifest states', () => {
    const sb = sandbox();
    try {
      const r = run(sb, ['build']);
      expect(r.status, r.stderr).toBe(0);
      const manifest = JSON.parse(fs.readFileSync(`${sb.out}/manifest.json`, 'utf8')) as { index: { sha256: string }; counts: { hymns: number } };
      expect(manifest.counts.hymns).toBe(9);
      expect(manifest.index.sha256).toBe(nodeCrypto.createHash('sha256').update(fs.readFileSync(`${sb.out}/index.json`, 'utf8')).digest('hex'));
      expect(fs.readdirSync(`${sb.out}/hymns`)).toHaveLength(9);
    } finally {
      fs.rmSync(sb.dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('adds a hymn from a CSV with a score, writes the source and rebuilds; running it again refuses the duplicate', () => {
    const sb = sandbox();
    try {
      const csv = `${sb.dir}/new.csv`;
      fs.writeFileSync(csv, `${HEADER}\nTest Hymn Alpha,${OLD_RIGHTS},,,Synthetic source for the test,LM,Test Tune,silent-night,licensed,CC0 1.0,https://creativecommons.org/publicdomain/zero/1.0/,Synthetic score source\n`);
      const r = run(sb, ['add', csv]);
      expect(r.status, r.stderr).toBe(0);
      const source = JSON.parse(fs.readFileSync(sb.source, 'utf8')) as { hymns: { id: string; metre: string }[] };
      expect(source.hymns.find((h) => h.id === 'test-hymn-alpha')?.metre).toBe('8.8.8.8');
      expect(fs.readdirSync(`${sb.out}/hymns`)).toHaveLength(10);
      const again = run(sb, ['add', csv]);
      expect(again.status).toBe(1);
      expect(again.stderr).toContain('already exists');
    } finally {
      fs.rmSync(sb.dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('refuses unknown rights, a malformed metre and a duplicated number, writes nothing and exits 1', () => {
    const sb = sandbox();
    try {
      const before = fs.readFileSync(sb.source, 'utf8');
      const csv = `${sb.dir}/bad.csv`;
      fs.writeFileSync(csv, `${HEADER}\nBad Rights,unknown,,,src,,,,,,,\nBad Metre,${OLD_RIGHTS},,,src,eight-seven,,,,,,\n`);
      const r = run(sb, ['add', csv]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('text_rights is missing or unknown');
      expect(r.stderr).toContain('malformed metre');
      expect(r.stderr).toContain('Nothing was written');
      expect(fs.readFileSync(sb.source, 'utf8')).toBe(before);
      expect(fs.existsSync(sb.out)).toBe(false);

      const json = `${sb.dir}/dup.json`;
      const edition = { id: 'syn-book', shortName: 'Syn', title: 'Synthetic book', publisher: null, year: null, version: null, language: 'en', sourceEvidence: 'synthetic', rightsStatus: 'licensed' };
      const rightsFor = (type: string, id: string): object => ({ id: `r-${id}`, subjectType: type, subjectId: id, status: type === 'edition-listing' ? 'licensed' : 'public-domain-verified', licence: type === 'edition-listing' ? 'MIT' : null, licenceUrl: type === 'edition-listing' ? 'https://example.test/mit' : null, evidenceRef: null, notice: null, source: 'synthetic', uses: { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: false } });
      const hymn = (id: string): object => ({ id, title: id, altTitles: [], firstLine: null, language: 'en', author: null, topics: [], metre: null });
      fs.writeFileSync(
        json,
        JSON.stringify({
          editions: [edition],
          editionEntries: [
            { editionId: 'syn-book', number: '5', hymnId: 'syn-one', printedTitle: null, printedFirstLine: null, tuneRefs: [] },
            { editionId: 'syn-book', number: '5', hymnId: 'syn-two', printedTitle: null, printedFirstLine: null, tuneRefs: [] },
          ],
          hymns: [hymn('syn-one'), hymn('syn-two')],
          rights: [rightsFor('edition-listing', 'syn-book'), rightsFor('hymn-text', 'syn-one'), rightsFor('hymn-text', 'syn-two')],
        }),
      );
      const d = run(sb, ['add', json]);
      expect(d.status).toBe(1);
      expect(d.stderr).toContain('number 5 is used twice in edition syn-book');
      expect(fs.readFileSync(sb.source, 'utf8')).toBe(before);
    } finally {
      fs.rmSync(sb.dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('refuses a score file that is missing, that does not match its SHA-256, or that the app importer cannot read', () => {
    const sb = sandbox();
    try {
      const csv = `${sb.dir}/s.csv`;
      fs.writeFileSync(csv, `${HEADER}\nScored,${OLD_RIGHTS},,,src,,,silent-night,licensed,CC0 1.0,https://creativecommons.org/publicdomain/zero/1.0/,src\n`);
      const lib = JSON.parse(fs.readFileSync(`${sb.library}/catalogue.json`, 'utf8')) as { entries: { id: string; file: string; sha256: string }[] };
      const entry = lib.entries.find((e) => e.id === 'silent-night')!;
      const original = fs.readFileSync(`${sb.library}/${entry.file}`, 'utf8');

      fs.rmSync(`${sb.library}/${entry.file}`, { recursive: false, force: true });
      const missing = run(sb, ['add', csv]);
      expect(missing.status).toBe(1);
      expect(missing.stderr).toContain('does not exist');

      fs.writeFileSync(`${sb.library}/${entry.file}`, `${original}<!-- changed -->`);
      const changed = run(sb, ['add', csv]);
      expect(changed.status).toBe(1);
      expect(changed.stderr).toContain('does not match the SHA-256');

      const broken = '<score-partwise><part-list></part-list></score-partwise>';
      fs.writeFileSync(`${sb.library}/${entry.file}`, broken);
      entry.sha256 = nodeCrypto.createHash('sha256').update(broken).digest('hex');
      fs.writeFileSync(`${sb.library}/catalogue.json`, JSON.stringify(lib));
      const unreadable = run(sb, ['add', csv]);
      expect(unreadable.status).toBe(1);
      expect(unreadable.stderr).toContain('does not import with the app importer');
    } finally {
      fs.rmSync(sb.dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('reports stale built files when the source changed and they were not rebuilt', () => {
    const sb = sandbox();
    try {
      expect(run(sb, ['build']).status).toBe(0);
      const source = JSON.parse(fs.readFileSync(sb.source, 'utf8')) as { hymns: { id: string; altTitles: string[] }[] };
      // A hymn with known text rights: unknown ones do not ship their alternative titles.
      source.hymns.find((h) => h.id === 'at-calvary')!.altTitles.push('Edited Title');
      fs.writeFileSync(sb.source, JSON.stringify(source));
      const r = run(sb, ['build', '--check']);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('out of date');
    } finally {
      fs.rmSync(sb.dir, { recursive: true, force: true });
    }
  }, 60_000);
});
