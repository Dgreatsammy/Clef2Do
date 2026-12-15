// @vitest-environment happy-dom
// A "Saved" or "Not saved" notice belongs to the import that triggered it (D-100).
import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveResult } from '../savedScores.ts';
import type { SavedScoresApi } from '../useSavedScores.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pending = new Map<string, (result: SaveResult) => void>();

vi.mock('../savedScores.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../savedScores.ts')>();
  return {
    ...original,
    listScores: () => Promise.resolve({ status: 'ok', entries: [], unreadable: [] }),
    saveScore: (file: File) => new Promise<SaveResult>((resolve) => pending.set(file.name, resolve)),
  };
});

const { useSavedScores } = await import('../useSavedScores.ts');

let container: HTMLElement;
let root: Root;
const latest: { api: SavedScoresApi | null } = { api: null };
const api = new Proxy({} as SavedScoresApi, { get: (_t, key) => latest.api![key as keyof SavedScoresApi] });

function Probe(): null {
  const value = useSavedScores();
  useEffect(() => {
    latest.api = value;
  });
  return null;
}

beforeEach(async () => {
  pending.clear();
  container = document.createElement('div');
  root = createRoot(container);
  await act(async () => root.render(createElement(Probe)));
});
afterEach(() => act(() => root.unmount()));

const file = (name: string): File => new File(['x'], name);

describe('save notice ordering', () => {
  it('a slow earlier save cannot replace the notice of a newer import', async () => {
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => { first = api.saveImported(file('a.xml')); });
    act(() => { api.clearNotice(); }); // a newer import starts
    act(() => { second = api.saveImported(file('b.xml')); });
    await act(async () => { pending.get('b.xml')!({ status: 'saved', id: 'b', name: 'b.xml' }); await second; });
    expect(api.notice).toEqual({ kind: 'saved', id: 'b', name: 'b.xml' });
    await act(async () => { pending.get('a.xml')!({ status: 'saved', id: 'a', name: 'a.xml' }); await first; });
    expect(api.notice).toEqual({ kind: 'saved', id: 'b', name: 'b.xml' });
  });

  it('a save that finishes after a newer import started shows nothing', async () => {
    let first!: Promise<void>;
    act(() => { first = api.saveImported(file('a.xml')); });
    act(() => { api.clearNotice(); });
    await act(async () => { pending.get('a.xml')!({ status: 'full' }); await first; });
    expect(api.notice).toBeNull();
  });

  it('the latest save still reports', async () => {
    let first!: Promise<void>;
    act(() => { first = api.saveImported(file('a.xml')); });
    await act(async () => { pending.get('a.xml')!({ status: 'saved', id: 'a', name: 'a.xml' }); await first; });
    expect(api.notice).toEqual({ kind: 'saved', id: 'a', name: 'a.xml' });
  });
});
