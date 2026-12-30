// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { REQUESTS_STORAGE_KEY } from '../requests.ts';
import {
  CONSENT_TEXT,
  MAX_SUBMISSIONS,
  SUBMISSIONS_STORAGE_KEY,
  addSubmission,
  checkInput,
  deleteSubmission,
  exportJson,
  issueBody,
  issueUrl,
  loadSubmissions,
  markExported,
  updateSubmission,
} from '../submissions.ts';
import type { SubmissionInput } from '../submissions.ts';
import { DB_NAME, saveScore, listScores } from '../../state/savedScores.ts';
import { FakeIndexedDb } from '../../state/__tests__/fakeIndexedDb.ts';

class MemoryStore {
  data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
}

const input = (extra: SubmissionInput = {}): SubmissionInput => ({ title: 'Synthetic Request', rights: 'unsure', consent: true, ...extra });
const NOW = new Date('2026-12-30T10:00:00Z');

describe('submission store', () => {
  it('adds a submission as saved, trims and limits every field, and keeps it after a reload', () => {
    const store = new MemoryStore();
    const r = addSubmission(input({ title: '  Spaced   Title  ', number: '12a', tune: 'T', metre: 'CM', lyricsSource: 'x'.repeat(5000), name: 'N', contact: 'c@e.test', scoreFile: 'yes' }), store, NOW);
    expect(r.ok).toBe(true);
    const [s] = loadSubmissions(store);
    expect(s).toMatchObject({ title: 'Spaced Title', number: '12a', status: 'saved', scoreFile: 'yes', rights: 'unsure', createdAt: NOW.toISOString(), consent: true });
    expect(s!.lyricsSource).toHaveLength(2000);
  });

  it('refuses an empty request, a bad number, a missing rights statement and a missing consent, with a plain message', () => {
    const store = new MemoryStore();
    expect(addSubmission(input({ title: '', number: '' }), store)).toEqual({ ok: false, message: 'Enter a hymn title or a hymn number.' });
    expect(checkInput(input({ number: '12345' }))).toMatchObject({ ok: false });
    expect(checkInput(input({ rights: undefined }))).toMatchObject({ ok: false, message: expect.stringContaining('rights') as string });
    expect(checkInput(input({ consent: false }))).toMatchObject({ ok: false, message: expect.stringContaining('Tick the box') as string });
    expect(checkInput(input({ number: '', title: 'x' }))).toMatchObject({ ok: true });
    expect(loadSubmissions(store)).toEqual([]);
    expect(CONSENT_TEXT).toMatch(/only on this device/);
    expect(CONSENT_TEXT).toMatch(/does not mean it will be added/);
  });

  it('edits a submission, returns it to saved and keeps its identity and creation time', () => {
    const store = new MemoryStore();
    const a = addSubmission(input(), store, NOW);
    if (!a.ok) throw new Error('add failed');
    markExported([a.submission.id], store);
    expect(loadSubmissions(store)[0]!.status).toBe('exported');
    const later = new Date('2026-12-31T10:00:00Z');
    const e = updateSubmission(a.submission.id, input({ title: 'Edited' }), store, later);
    expect(e.ok).toBe(true);
    const [s] = loadSubmissions(store);
    expect(s).toMatchObject({ id: a.submission.id, title: 'Edited', status: 'saved', createdAt: NOW.toISOString(), updatedAt: later.toISOString() });
    expect(updateSubmission('missing', input(), store)).toMatchObject({ ok: false });
  });

  it('deletes one submission and leaves the others', () => {
    const store = new MemoryStore();
    const a = addSubmission(input({ title: 'One' }), store);
    addSubmission(input({ title: 'Two' }), store);
    if (!a.ok) throw new Error('add failed');
    expect(deleteSubmission(a.submission.id, store).map((s) => s.title)).toEqual(['Two']);
    expect(loadSubmissions(store).map((s) => s.title)).toEqual(['Two']);
  });

  it('limits how many are kept, and reports a full device instead of losing data', () => {
    const store = new MemoryStore();
    for (let i = 0; i < MAX_SUBMISSIONS; i++) expect(addSubmission(input({ title: `T${i}` }), store).ok).toBe(true);
    expect(addSubmission(input(), store)).toMatchObject({ ok: false });
    const full = new MemoryStore();
    full.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    expect(addSubmission(input(), full)).toMatchObject({ ok: false, message: expect.stringContaining('full') as string });
    expect(addSubmission(input(), null)).toMatchObject({ ok: false });
  });

  it('never throws on a damaged store, and keeps records it cannot read when it writes', () => {
    const store = new MemoryStore();
    store.setItem(SUBMISSIONS_STORAGE_KEY, '{not json');
    expect(loadSubmissions(store)).toEqual([]);
    const future = { id: 'f', futureShape: true };
    store.setItem(SUBMISSIONS_STORAGE_KEY, JSON.stringify({ version: 9, items: [future] }));
    expect(loadSubmissions(store)).toEqual([]);
    addSubmission(input(), store);
    const stored = JSON.parse(store.getItem(SUBMISSIONS_STORAGE_KEY)!) as { items: unknown[] };
    expect(stored.items).toContainEqual(future);
    expect(loadSubmissions(store)).toHaveLength(1);
  });

  it('copies the older request list in once, and leaves the old key as it was', () => {
    const store = new MemoryStore();
    const old = [{ id: 'r1', requestedTitle: 'Old Request', requestedNumber: '7', editionId: null, tuneOrFirstLine: 'Some tune', requesterSource: 'my book', createdAt: '2026-12-01T00:00:00.000Z', moderationStatus: 'submitted', rightsReviewStatus: 'not-reviewed' }];
    store.setItem(REQUESTS_STORAGE_KEY, JSON.stringify(old));
    const [s] = loadSubmissions(store);
    expect(s).toMatchObject({ id: 'old-r1', title: 'Old Request', number: '7', tune: 'Some tune', lyricsSource: 'my book', rights: 'unsure', status: 'saved' });
    expect(JSON.parse(store.getItem(REQUESTS_STORAGE_KEY)!)).toEqual(old);
    deleteSubmission('old-r1', store);
    expect(loadSubmissions(store)).toEqual([]); // not copied in again after the user deleted it
  });
});

describe('coexistence with saved scores', () => {
  it('does not touch the saved-scores database or its records, and saved scores do not touch submissions', async () => {
    const idb = new FakeIndexedDb();
    (globalThis as { indexedDB?: unknown }).indexedDB = idb;
    try {
      const bytes = new TextEncoder().encode('<score-partwise/>');
      const saved = await saveScore(new File([bytes], 'a.musicxml'), idb as never);
      expect(saved.status).toBe('saved');
      const store = new MemoryStore();
      addSubmission(input(), store);
      expect(store.data.has(SUBMISSIONS_STORAGE_KEY)).toBe(true);
      expect([...store.data.keys()]).toEqual([SUBMISSIONS_STORAGE_KEY]);
      const list = await listScores(idb as never);
      expect(list.status === 'ok' && list.entries.map((e) => e.name)).toEqual(['a.musicxml']);
      expect(DB_NAME).toBe('clef2do-scores');
      expect(SUBMISSIONS_STORAGE_KEY).not.toContain(DB_NAME);
    } finally {
      delete (globalThis as { indexedDB?: unknown }).indexedDB;
    }
  });
});

describe('export and prepared message', () => {
  const sub = (): ReturnType<typeof loadSubmissions>[number] => {
    const store = new MemoryStore();
    const r = addSubmission(
      input({ title: 'Prepared & "quoted" Hymn', number: '5', tune: 'Tune', metre: '8.7.8.7', topic: 'Peace', lyricsSource: 'Hymnal 1950', scoreFile: 'yes', rights: 'public-domain', name: 'Ada', contact: 'ada@e.test' }),
      store,
      NOW,
    );
    if (!r.ok) throw new Error('add failed');
    return r.submission;
  };

  it('exports JSON with the format name, the rights label and the sender note, and no claim of acceptance', () => {
    const json = JSON.parse(exportJson([sub()], NOW)) as { format: string; version: number; exportedAt: string; note: string; submissions: Record<string, string>[] };
    expect(json).toMatchObject({ format: 'clef2do-hymn-submissions', version: 1, exportedAt: NOW.toISOString() });
    expect(json.note).toContain('does not mean the hymn is accepted');
    expect(json.submissions[0]).toMatchObject({ title: 'Prepared & "quoted" Hymn', rights: 'public-domain', rightsLabel: 'Public domain', name: 'Ada', contact: 'ada@e.test', scoreFile: 'yes' });
    expect(JSON.stringify(json)).not.toMatch(/"status"|accepted"/);
  });

  it('builds a GitHub issue link that is only a URL, prefilled, and leaves the name and contact out', () => {
    const s = sub();
    const url = new URL(issueUrl(s));
    expect(url.origin + url.pathname).toBe('https://github.com/Dgreatsammy/Clef2Do/issues/new');
    expect(url.searchParams.get('title')).toBe('Hymn request: Prepared & "quoted" Hymn');
    const body = url.searchParams.get('body')!;
    expect(body).toContain('- Hymn number: 5');
    expect(body).toContain('- Rights statement: Public domain');
    expect(body).toContain('Yes (not attached)');
    expect(body).not.toContain('Ada');
    expect(body).not.toContain('ada@e.test');
    expect(body).toContain('not a confirmation that it will be added');
    expect(issueBody(s)).toBe(body);
  });

  it('keeps the link short enough for a browser even when the notes are very long', () => {
    const store = new MemoryStore();
    const r = addSubmission(input({ lyricsSource: 'long text '.repeat(400) }), store);
    if (!r.ok) throw new Error('add failed');
    expect(issueUrl(r.submission).length).toBeLessThanOrEqual(6000);
  });
});
