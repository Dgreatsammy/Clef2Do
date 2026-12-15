// Community requests for the hymn catalogue. They live in this browser's localStorage only. Nothing is sent
// anywhere and a request never becomes catalogue data by itself: the catalogue file is built by maintainers, and
// its validator rejects a file that carries requests. To send a request, the user copies its text into the
// project's feedback form.
import { SUGGEST_FEATURE_URL } from '../components/SuggestFeature.tsx';
import type { CommunityRequest } from './types.ts';

export const REQUESTS_STORAGE_KEY = 'solfa-studio.catalogue-requests';
export const REQUEST_FORM_URL = SUGGEST_FEATURE_URL;
export const MAX_REQUESTS = 50;
const MAX_FIELD = 300;

export interface RequestInput {
  requestedTitle: string;
  requestedNumber?: string;
  editionId?: string | null;
  tuneOrFirstLine?: string;
  requesterSource?: string;
}

export type AddResult = { ok: true; request: CommunityRequest; all: CommunityRequest[] } | { ok: false; message: string };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function clean(v: string | undefined | null): string | null {
  const t = (v ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_FIELD);
  return t === '' ? null : t;
}

function isRequest(v: unknown): v is CommunityRequest {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.requestedTitle === 'string' &&
    typeof r.requesterSource === 'string' &&
    typeof r.createdAt === 'string' &&
    typeof r.moderationStatus === 'string' &&
    typeof r.rightsReviewStatus === 'string'
  );
}

/** Reads the saved requests. A missing, unreadable or damaged store gives an empty list; it never throws. */
export function loadRequests(store: Store | null = defaultStore()): CommunityRequest[] {
  if (store === null) return [];
  try {
    const raw = store.getItem(REQUESTS_STORAGE_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isRequest) : [];
  } catch {
    return [];
  }
}

function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID !== undefined ? c.randomUUID() : `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Saves a new request locally with the moderation fields at their defaults. */
export function addRequest(input: RequestInput, store: Store | null = defaultStore(), now: Date = new Date()): AddResult {
  const title = clean(input.requestedTitle);
  const number = clean(input.requestedNumber);
  if (title === null && number === null) return { ok: false, message: 'Enter a hymn title or a hymn number.' };
  if (store === null) return { ok: false, message: 'This browser cannot save requests. You can still copy the text below.' };
  const existing = loadRequests(store);
  if (existing.length >= MAX_REQUESTS) return { ok: false, message: `You have ${MAX_REQUESTS} saved requests. Remove one first.` };
  const request: CommunityRequest = {
    id: newId(),
    requestedTitle: title ?? '',
    requestedNumber: number,
    editionId: clean(input.editionId),
    tuneOrFirstLine: clean(input.tuneOrFirstLine),
    requesterSource: clean(input.requesterSource) ?? '',
    createdAt: now.toISOString(),
    moderationStatus: 'submitted',
    rightsReviewStatus: 'not-reviewed',
  };
  const all = [...existing, request];
  try {
    store.setItem(REQUESTS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    return { ok: false, message: 'This device’s storage is full, so the request was not saved. You can still copy the text below.' };
  }
  return { ok: true, request, all };
}

/** Removes one saved request. */
export function removeRequest(id: string, store: Store | null = defaultStore()): CommunityRequest[] {
  const all = loadRequests(store).filter((r) => r.id !== id);
  try {
    store?.setItem(REQUESTS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Nothing to do: the list shown stays what is stored.
  }
  return all;
}

/** Plain text a person can paste into the feedback form. No personal data is included. */
export function requestText(requests: readonly CommunityRequest[]): string {
  const lines = ['Clef2Do hymn catalogue request (saved on this device, not yet sent)'];
  requests.forEach((r, i) => {
    lines.push('', `Request ${i + 1}`);
    if (r.requestedTitle !== '') lines.push(`Title: ${r.requestedTitle}`);
    if (r.requestedNumber !== null) lines.push(`Number: ${r.requestedNumber}`);
    if (r.editionId !== null) lines.push(`Edition: ${r.editionId}`);
    if (r.tuneOrFirstLine !== null) lines.push(`Tune or first line: ${r.tuneOrFirstLine}`);
    if (r.requesterSource !== '') lines.push(`Where I saw it: ${r.requesterSource}`);
    lines.push(`Saved: ${r.createdAt.slice(0, 10)}`);
  });
  return lines.join('\n');
}
