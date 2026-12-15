// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { REQUESTS_STORAGE_KEY, REQUEST_FORM_URL, addRequest, loadRequests, removeRequest, requestText } from '../requests.ts';
import { searchHymns } from '../search.ts';
import { validateCatalogue } from '../validate.ts';
import { LIBRARY, syntheticCatalogue } from './fixtures.ts';

describe('community requests', () => {
  beforeEach(() => localStorage.clear());

  it('uses the solfa-studio storage prefix and the existing feedback form', () => {
    expect(REQUESTS_STORAGE_KEY).toBe('solfa-studio.catalogue-requests');
    expect(REQUEST_FORM_URL).toBe('https://tally.so/r/4a7O8r');
  });

  it('saves a request locally with moderation fields at their defaults', () => {
    const r = addRequest({ requestedTitle: '  A hymn  ', requestedNumber: '12a', requesterSource: 'my choir book, p. 4' });
    expect(r.ok).toBe(true);
    const saved = loadRequests();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ requestedTitle: 'A hymn', requestedNumber: '12a', moderationStatus: 'submitted', rightsReviewStatus: 'not-reviewed', editionId: null });
    expect(typeof saved[0]!.id).toBe('string');
  });

  it('needs a title or a number', () => {
    expect(addRequest({ requestedTitle: '   ' }).ok).toBe(false);
    expect(addRequest({ requestedTitle: '', requestedNumber: '7' }).ok).toBe(true);
  });

  it('never enters search results or the catalogue', () => {
    addRequest({ requestedTitle: 'Zzyzx hymn', requestedNumber: '5' });
    const c = syntheticCatalogue();
    expect(searchHymns(c, 'zzyzx')).toEqual([]);
    expect(JSON.stringify(c)).not.toContain('Zzyzx');
    expect(validateCatalogue({ ...c, requests: loadRequests() }, { library: LIBRARY }).ok).toBe(false);
  });

  it('survives damaged storage, a full store and no storage', () => {
    localStorage.setItem(REQUESTS_STORAGE_KEY, '{not json');
    expect(loadRequests()).toEqual([]);
    localStorage.setItem(REQUESTS_STORAGE_KEY, JSON.stringify([{ nope: 1 }, 'x']));
    expect(loadRequests()).toEqual([]);
    const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    expect(addRequest({ requestedTitle: 'x' }, full).ok).toBe(false);
    expect(addRequest({ requestedTitle: 'x' }, null).ok).toBe(false);
  });

  it('removes a request and builds copyable text without personal data', () => {
    const a = addRequest({ requestedTitle: 'One' });
    const b = addRequest({ requestedTitle: 'Two', tuneOrFirstLine: 'first words', editionId: 'Some book' });
    if (!a.ok || !b.ok) throw new Error('not saved');
    const text = requestText(loadRequests());
    expect(text).toContain('Title: One');
    expect(text).toContain('Tune or first line: first words');
    expect(text).toContain('Edition: Some book');
    expect(removeRequest(a.request.id).map((r) => r.requestedTitle)).toEqual(['Two']);
    expect(loadRequests()).toHaveLength(1);
  });
});
