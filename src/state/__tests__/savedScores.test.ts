// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runImportPipeline } from '../../import/pipeline.ts';
import { ATTRS, measureXml, noteXml, restXml, singlePart } from '../../import/__tests__/musicXmlBuilders.ts';
import { buildZip, containerXml, enc } from '../../import/__tests__/zipFixtures.ts';
import {
  BYTES_STORE,
  DB_NAME,
  FULL_MESSAGE,
  MAX_SAVED_SCORES,
  META_STORE,
  listScores,
  loadScore,
  removeAllScores,
  removeScore,
  saveScore,
  savedScoresSupported,
  sha256Hex,
  touchScore,
} from '../savedScores.ts';
import { FakeIndexedDb } from './fakeIndexedDb.ts';

const GOOD_XML = singlePart(measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + restXml()));

function xmlFile(content: string, name: string): File {
  return new File([content], name, { type: 'application/xml' });
}

/** Distinct valid MusicXML per `n`, so each file has its own sha256. */
function uniqueXml(n: number): string {
  return `${GOOD_XML}<!-- ${n} -->`;
}

async function mxlFile(name = 'choir.mxl'): Promise<File> {
  const zip = await buildZip([
    { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')) },
    { name: 'score.xml', data: enc(GOOD_XML) },
  ]);
  return new File([zip], name);
}

let db: FakeIndexedDb;
let factory: IDBFactory;
let clock: number;
const now = (): number => (clock += 1);

beforeEach(() => {
  db = new FakeIndexedDb();
  factory = db.asFactory();
  clock = 1000;
});

describe('saving', () => {
  it('stores the original bytes with name, extension, size, times and sha256 in clef2do-scores v1', async () => {
    const file = xmlFile(GOOD_XML, 'Evening.musicxml');
    const result = await saveScore(file, factory, now);
    expect(result).toMatchObject({ status: 'saved', name: 'Evening.musicxml' });
    expect(db.upgrades).toEqual([[0, 1]]);
    const metas = [...db.records(DB_NAME, META_STORE).values()] as Record<string, unknown>[];
    expect(metas).toHaveLength(1);
    const bytes = await file.arrayBuffer();
    expect(metas[0]).toMatchObject({
      name: 'Evening.musicxml',
      extension: 'musicxml',
      type: 'application/xml',
      size: bytes.byteLength,
      addedAt: 1001,
      lastOpenedAt: 1001,
      sha256: await sha256Hex(bytes),
    });
    const stored = db.records(DB_NAME, BYTES_STORE).get(metas[0]!.id as string) as ArrayBuffer;
    expect(new Uint8Array(stored)).toEqual(new Uint8Array(bytes));
    // The stored value is the file, not a parsed model.
    expect(new TextDecoder().decode(stored)).toBe(GOOD_XML);
  });

  it('a file that fails to import is not saved by the app (see appSavedScores.test.ts); the pipeline rejects it', async () => {
    const result = await runImportPipeline(xmlFile('<not-musicxml/>', 'bad.musicxml'));
    expect(result.ok).toBe(false);
    expect(await listScores(factory)).toEqual({ status: 'ok', entries: [], unreadable: [] });
  });

  it('keeps one record for identical bytes and updates its name and lastOpenedAt', async () => {
    await saveScore(xmlFile(GOOD_XML, 'a.musicxml'), factory, now);
    await saveScore(xmlFile(GOOD_XML, 'b.musicxml'), factory, now);
    const list = await listScores(factory);
    expect(list.status).toBe('ok');
    if (list.status !== 'ok') return;
    expect(list.entries).toHaveLength(1);
    expect(list.entries[0]).toMatchObject({ name: 'b.musicxml', addedAt: 1001, lastOpenedAt: 1002 });
  });

  it('refuses a file over the 20 MB import limit and an empty file', async () => {
    const big = new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'big.mxl');
    expect(await saveScore(big, factory, now)).toEqual({ status: 'too-large' });
    expect(await saveScore(new File([], 'empty.xml'), factory, now)).toEqual({ status: 'too-large' });
    expect(db.opens).toBe(0);
  });

  it('keeps the 20 most recently opened files and evicts the least recently opened first', async () => {
    for (let i = 0; i < MAX_SAVED_SCORES; i += 1) await saveScore(xmlFile(uniqueXml(i), `s${i}.musicxml`), factory, now);
    // Open s0, so s1 is now the least recently opened.
    const first = await listScores(factory);
    if (first.status !== 'ok') throw new Error('expected ok');
    const s0 = first.entries.find((e) => e.name === 's0.musicxml')!;
    await touchScore(s0, factory, now);
    await saveScore(xmlFile(uniqueXml(99), 'new.musicxml'), factory, now);
    const list = await listScores(factory);
    if (list.status !== 'ok') throw new Error('expected ok');
    const names = list.entries.map((e) => e.name);
    expect(names).toHaveLength(MAX_SAVED_SCORES);
    expect(names).toContain('s0.musicxml');
    expect(names).toContain('new.musicxml');
    expect(names).not.toContain('s1.musicxml');
    // The bytes of the evicted record are gone too.
    expect(db.records(DB_NAME, BYTES_STORE).size).toBe(MAX_SAVED_SCORES);
  });
});

describe('removing', () => {
  it('removes one record and removes all', async () => {
    const a = await saveScore(xmlFile(uniqueXml(1), 'a.xml'), factory, now);
    await saveScore(xmlFile(uniqueXml(2), 'b.xml'), factory, now);
    if (a.status !== 'saved') throw new Error('expected saved');
    expect(await removeScore(a.id, factory)).toBe(true);
    let list = await listScores(factory);
    expect(list.status === 'ok' && list.entries.map((e) => e.name)).toEqual(['b.xml']);
    expect(db.records(DB_NAME, BYTES_STORE).size).toBe(1);
    expect(await removeAllScores(factory)).toBe(true);
    list = await listScores(factory);
    expect(list).toEqual({ status: 'ok', entries: [], unreadable: [] });
    expect(db.records(DB_NAME, BYTES_STORE).size).toBe(0);
  });
});

describe('crypto.subtle missing (non-secure context)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reports unavailable without opening the database, and import still works', async () => {
    vi.stubGlobal('crypto', {});
    const open = vi.fn();
    const noOpen = { open } as unknown as IDBFactory;
    expect(savedScoresSupported(noOpen)).toBe(false);
    const file = xmlFile(GOOD_XML, 'a.musicxml');
    expect(await saveScore(file, noOpen, now)).toEqual({ status: 'unavailable' });
    expect(await listScores(noOpen)).toEqual({ status: 'unavailable' });
    expect(await loadScore('x', noOpen)).toEqual({ status: 'unavailable' });
    expect(open).not.toHaveBeenCalled();
    expect((await runImportPipeline(file)).ok).toBe(true);
  });

  it('reports unavailable when crypto itself is missing', () => {
    vi.stubGlobal('crypto', undefined);
    expect(savedScoresSupported(factory)).toBe(false);
  });
});

describe('a blocked open that succeeds later', () => {
  it('closes the database when onsuccess arrives after onblocked', async () => {
    const close = vi.fn();
    const fakeDb = { close, objectStoreNames: { contains: () => true } } as unknown as IDBDatabase;
    const request: Record<string, unknown> = { result: fakeDb };
    const blockedFactory = { open: () => request } as unknown as IDBFactory;
    const pending = listScores(blockedFactory);
    await Promise.resolve();
    (request.onblocked as () => void)();
    expect(await pending).toEqual({ status: 'unavailable' });
    expect(close).not.toHaveBeenCalled();
    (request.onsuccess as () => void)();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('reopening goes through the import pipeline', () => {
  it.each([
    ['.musicxml', 'Hymn.musicxml'],
    ['.xml', 'Hymn.xml'],
    ['.mxl', 'Hymn.mxl'],
  ])('a saved %s opens and imports like the fresh file', async (_label, name) => {
    const original = name.endsWith('.mxl') ? await mxlFile(name) : xmlFile(GOOD_XML, name);
    const fresh = await runImportPipeline(original);
    expect(fresh.ok).toBe(true);
    const saved = await saveScore(original, factory, now);
    if (saved.status !== 'saved') throw new Error('expected saved');
    const loaded = await loadScore(saved.id, factory);
    if (loaded.status !== 'ok') throw new Error('expected ok');
    expect(loaded.file.name).toBe(name);
    expect(new Uint8Array(await loaded.file.arrayBuffer())).toEqual(new Uint8Array(await original.arrayBuffer()));
    const again = await runImportPipeline(loaded.file);
    expect(again).toEqual(fresh);
  });

  it('a saved file that fails to import fails in the pipeline with its normal error', async () => {
    const saved = await saveScore(xmlFile('<broken', 'broken.musicxml'), factory, now);
    if (saved.status !== 'saved') throw new Error('expected saved');
    const loaded = await loadScore(saved.id, factory);
    if (loaded.status !== 'ok') throw new Error('expected ok');
    const result = await runImportPipeline(loaded.file);
    expect(result.ok).toBe(false);
  });
});

describe('failures never reach the import', () => {
  it('IndexedDB missing: every call reports unavailable and does not throw', async () => {
    const file = xmlFile(GOOD_XML, 'a.musicxml');
    expect(await saveScore(file, undefined, now)).toEqual({ status: 'unavailable' });
    expect(await listScores(undefined)).toEqual({ status: 'unavailable' });
    expect(await loadScore('x', undefined)).toEqual({ status: 'unavailable' });
    expect(await removeScore('x', undefined)).toBe(false);
    expect(await removeAllScores(undefined)).toBe(false);
  });

  it('open throws or fails: unavailable', async () => {
    db.faults.openThrows = new Error('SecurityError');
    expect(await saveScore(xmlFile(GOOD_XML, 'a.xml'), factory, now)).toEqual({ status: 'unavailable' });
    expect(await listScores(factory)).toEqual({ status: 'unavailable' });
    db.faults.openThrows = undefined;
    db.faults.openFails = true;
    expect(await listScores(factory)).toEqual({ status: 'unavailable' });
  });

  it('QuotaExceededError thrown by put reports full and leaves nothing half-saved', async () => {
    db.faults.putThrows = new DOMException('full', 'QuotaExceededError');
    expect(await saveScore(xmlFile(GOOD_XML, 'a.xml'), factory, now)).toEqual({ status: 'full' });
    expect(FULL_MESSAGE).toBe("Not saved: this device's storage is full");
    db.faults.putThrows = undefined;
    expect(await listScores(factory)).toEqual({ status: 'ok', entries: [], unreadable: [] });
  });

  it('QuotaExceededError raised by the transaction reports full', async () => {
    db.faults.putAborts = new DOMException('full', 'QuotaExceededError');
    expect(await saveScore(xmlFile(GOOD_XML, 'a.xml'), factory, now)).toEqual({ status: 'full' });
  });

  it('another storage error reports a generic error', async () => {
    db.faults.putAborts = new Error('disk');
    expect(await saveScore(xmlFile(GOOD_XML, 'a.xml'), factory, now)).toEqual({ status: 'error' });
  });

  it('transaction and read failures are caught', async () => {
    await saveScore(xmlFile(GOOD_XML, 'a.xml'), factory, now);
    db.faults.transactionThrows = new Error('boom');
    expect(await saveScore(xmlFile(uniqueXml(2), 'b.xml'), factory, now)).toEqual({ status: 'error' });
    expect(await listScores(factory)).toEqual({ status: 'unavailable' });
    expect(await loadScore('x', factory)).toEqual({ status: 'unreadable', name: null });
    expect(await removeScore('x', factory)).toBe(false);
    expect(await removeAllScores(factory)).toBe(false);
    await expect(touchScore({} as never, factory, now)).resolves.toBeUndefined();
    db.faults.transactionThrows = undefined;
    db.faults.readFails = new Error('read');
    expect(await listScores(factory)).toEqual({ status: 'unavailable' });
  });

  it('a file with an unsupported extension is not saved', async () => {
    expect(await saveScore(new File(['x'], 'notes.txt'), factory, now)).toEqual({ status: 'error' });
  });
});

describe('damaged records', () => {
  async function savedId(): Promise<string> {
    const saved = await saveScore(xmlFile(GOOD_XML, 'a.musicxml'), factory, now);
    if (saved.status !== 'saved') throw new Error('expected saved');
    return saved.id;
  }

  it('missing bytes: skipped in the list, reported as unreadable, removable', async () => {
    const id = await savedId();
    db.records(DB_NAME, BYTES_STORE).delete(id);
    expect(await listScores(factory)).toEqual({ status: 'ok', entries: [], unreadable: [{ id, name: 'a.musicxml' }] });
    expect(await loadScore(id, factory)).toEqual({ status: 'unreadable', name: 'a.musicxml' });
    expect(await removeScore(id, factory)).toBe(true);
    expect(await listScores(factory)).toEqual({ status: 'ok', entries: [], unreadable: [] });
  });

  it('bytes that do not match the sha256: not opened', async () => {
    const id = await savedId();
    db.records(DB_NAME, BYTES_STORE).set(id, new TextEncoder().encode(GOOD_XML.replace('C', 'D')).buffer);
    expect(await loadScore(id, factory)).toMatchObject({ status: 'unreadable', name: 'a.musicxml' });
  });

  it('a bad sha256 field or a metadata record of the wrong shape is skipped', async () => {
    const id = await savedId();
    const metas = db.records(DB_NAME, META_STORE);
    metas.set(id, { ...(metas.get(id) as object), sha256: 'nope' });
    metas.set('junk', { id: 'junk' });
    const list = await listScores(factory);
    expect(list).toMatchObject({ status: 'ok', entries: [] });
    if (list.status !== 'ok') return;
    expect(list.unreadable.map((u) => u.id).sort()).toEqual([id, 'junk'].sort());
    expect(await loadScore(id, factory)).toMatchObject({ status: 'unreadable' });
  });

  it('a record that is gone is reported missing', async () => {
    expect(await loadScore('0'.repeat(64), factory)).toEqual({ status: 'missing' });
  });
});

describe('versions', () => {
  it('opens an existing version 1 database without upgrading it and keeps its records', async () => {
    await saveScore(xmlFile(GOOD_XML, 'a.musicxml'), factory, now);
    await listScores(factory);
    expect(db.upgrades).toEqual([[0, 1]]);
  });

  it('a database without the expected stores is treated as unavailable', async () => {
    db.seedVersion(DB_NAME, 1, { other: { keyPath: null, records: {} } });
    expect(await listScores(factory)).toEqual({ status: 'unavailable' });
  });
});
