// Hymn submissions and requests made on this device (docs/architecture/CATALOGUE.md, "Submissions").
// Local first: they live in this browser's localStorage under their own key and are never part of the catalogue, never
// uploaded by the app, and never touched by an app update (the key is versioned inside the record, not the name).
// The saved scores (IndexedDB database `clef2do-scores`) are a different store; nothing here reads or writes them.
// An older request list (`solfa-studio.catalogue-requests`, D-104) is copied in once and left in place.
import { loadRequests } from './requests.ts';

export const SUBMISSIONS_STORAGE_KEY = 'clef2do.hymn-submissions';
export const SUBMISSIONS_RECORD_VERSION = 1;
export const MAX_SUBMISSIONS = 100;
export const MAX_FIELD = 300;
export const MAX_NOTES = 2000;

export type SubmissionRights = 'own-work' | 'public-domain' | 'permission-granted' | 'unsure';
export type ScoreFile = 'yes' | 'no' | 'unsure';
/** `saved`: only on this device. `exported`: a file or a prepared message was made; the app cannot know if it was sent. */
export type SubmissionStatus = 'saved' | 'exported';

export const RIGHTS_LABELS: Record<SubmissionRights, string> = {
  'own-work': 'My own work',
  'public-domain': 'Public domain',
  'permission-granted': 'I have permission from the rights holder',
  unsure: 'I am not sure',
};

export const CONSENT_TEXT =
  'I understand that this is saved only on this device, that nothing is sent unless I choose to send it, and that sending it does not mean it will be added to the catalogue. I will only share material I have the right to share.';

export interface Submission {
  version: number;
  id: string;
  createdAt: string;
  updatedAt: string;
  status: SubmissionStatus;
  number: string;
  title: string;
  tune: string;
  metre: string;
  topic: string;
  /** Where the words come from, or notes about them. Not the lyrics of a hymn the submitter has no right to share. */
  lyricsSource: string;
  scoreFile: ScoreFile;
  rights: SubmissionRights;
  name: string;
  contact: string;
  consent: true;
}

export type SubmissionInput = Partial<Omit<Submission, 'version' | 'id' | 'createdAt' | 'updatedAt' | 'status' | 'consent'>> & { consent?: boolean };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export type SaveResult = { ok: true; submission: Submission; all: Submission[] } | { ok: false; message: string };

function defaultStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function clean(v: string | undefined, max = MAX_FIELD): string {
  const printable = Array.from(v ?? '')
    .filter((c) => c === '\n' || c === '\t' || c.charCodeAt(0) >= 32)
    .join('');
  return printable.replace(/[ \t]+/g, ' ').trim().slice(0, max);
}

function isSubmission(v: unknown): v is Submission {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    typeof s.title === 'string' &&
    typeof s.createdAt === 'string' &&
    typeof s.updatedAt === 'string' &&
    (s.status === 'saved' || s.status === 'exported') &&
    typeof s.rights === 'string' &&
    s.rights in RIGHTS_LABELS
  );
}

function storedItems(store: Store): { found: boolean; items: unknown[] } {
  try {
    const raw = store.getItem(SUBMISSIONS_STORAGE_KEY);
    if (raw === null) return { found: false, items: [] };
    const parsed: unknown = JSON.parse(raw);
    const list = typeof parsed === 'object' && parsed !== null ? (parsed as { items?: unknown }).items : undefined;
    return { found: true, items: Array.isArray(list) ? list : [] };
  } catch {
    return { found: true, items: [] };
  }
}

/** Writes the list. Stored records this version cannot read (for example from a newer version) are written back as they were. */
function write(all: Submission[], store: Store): boolean {
  const unreadable = storedItems(store).items.filter((i) => !isSubmission(i));
  try {
    store.setItem(SUBMISSIONS_STORAGE_KEY, JSON.stringify({ version: SUBMISSIONS_RECORD_VERSION, items: [...all, ...unreadable] }));
    return true;
  } catch {
    return false;
  }
}

/** Reads the saved submissions. A missing or damaged store gives an empty list and never throws. */
export function loadSubmissions(store: Store | null = defaultStore()): Submission[] {
  if (store === null) return [];
  const stored = storedItems(store);
  if (stored.found) return stored.items.filter(isSubmission);
  // First use: bring the older request list in, once. The old key stays as it is.
  const old = loadRequests(store).map(
    (r): Submission => ({
      version: SUBMISSIONS_RECORD_VERSION,
      id: `old-${r.id}`,
      createdAt: r.createdAt,
      updatedAt: r.createdAt,
      status: 'saved',
      number: r.requestedNumber ?? '',
      title: r.requestedTitle,
      tune: r.tuneOrFirstLine ?? '',
      metre: '',
      topic: '',
      lyricsSource: r.requesterSource,
      scoreFile: 'unsure',
      rights: 'unsure',
      name: '',
      contact: '',
      consent: true,
    }),
  );
  if (old.length > 0) write(old, store);
  return old;
}

const NUMBER_RE = /^[0-9]{1,4}[a-zA-Z]?$/;

/** Checks and tidies a form. Returns a message for the first problem, in plain words. */
export function checkInput(input: SubmissionInput): { ok: true; value: Omit<Submission, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'version'> } | { ok: false; message: string } {
  const title = clean(input.title);
  const number = clean(input.number, 8);
  if (title === '' && number === '') return { ok: false, message: 'Enter a hymn title or a hymn number.' };
  if (number !== '' && !NUMBER_RE.test(number)) return { ok: false, message: 'A hymn number is up to four digits, for example 123 or 123a.' };
  if (input.rights === undefined || !(input.rights in RIGHTS_LABELS)) return { ok: false, message: 'Choose a rights statement. “I am not sure” is a valid answer.' };
  if (input.consent !== true) return { ok: false, message: 'Tick the box to confirm you have read the notice.' };
  return {
    ok: true,
    value: {
      number,
      title,
      tune: clean(input.tune),
      metre: clean(input.metre, 40),
      topic: clean(input.topic),
      lyricsSource: clean(input.lyricsSource, MAX_NOTES),
      scoreFile: input.scoreFile === 'yes' || input.scoreFile === 'no' ? input.scoreFile : 'unsure',
      rights: input.rights,
      name: clean(input.name),
      contact: clean(input.contact),
      consent: true,
    },
  };
}

function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID !== undefined ? c.randomUUID() : `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Saves a new submission. It starts as `saved`, which means only that it is on this device. */
export function addSubmission(input: SubmissionInput, store: Store | null = defaultStore(), now: Date = new Date()): SaveResult {
  const checked = checkInput(input);
  if (!checked.ok) return checked;
  if (store === null) return { ok: false, message: 'This browser cannot save on this device. Try another browser.' };
  const existing = loadSubmissions(store);
  if (existing.length >= MAX_SUBMISSIONS) return { ok: false, message: `You have ${MAX_SUBMISSIONS} saved submissions. Delete one first.` };
  const stamp = now.toISOString();
  const submission: Submission = { version: SUBMISSIONS_RECORD_VERSION, id: newId(), createdAt: stamp, updatedAt: stamp, status: 'saved', ...checked.value };
  const all = [...existing, submission];
  if (!write(all, store)) return { ok: false, message: 'This device’s storage is full, so it was not saved.' };
  return { ok: true, submission, all };
}

/** Changes a saved submission. Editing returns it to `saved`, because an exported copy no longer matches. */
export function updateSubmission(id: string, input: SubmissionInput, store: Store | null = defaultStore(), now: Date = new Date()): SaveResult {
  const checked = checkInput(input);
  if (!checked.ok) return checked;
  if (store === null) return { ok: false, message: 'This browser cannot save on this device.' };
  const existing = loadSubmissions(store);
  const old = existing.find((s) => s.id === id);
  if (old === undefined) return { ok: false, message: 'That submission is no longer on this device.' };
  const submission: Submission = { ...old, ...checked.value, status: 'saved', updatedAt: now.toISOString() };
  const all = existing.map((s) => (s.id === id ? submission : s));
  if (!write(all, store)) return { ok: false, message: 'This device’s storage is full, so the change was not saved.' };
  return { ok: true, submission, all };
}

/** Marks submissions as exported (a file was made or a message was prepared). It never says they were received. */
export function markExported(ids: readonly string[], store: Store | null = defaultStore()): Submission[] {
  const existing = loadSubmissions(store);
  if (store === null) return existing;
  const all = existing.map((s) => (ids.includes(s.id) ? { ...s, status: 'exported' as const } : s));
  write(all, store);
  return all;
}

/** Deletes one submission from this device. */
export function deleteSubmission(id: string, store: Store | null = defaultStore()): Submission[] {
  const all = loadSubmissions(store).filter((s) => s.id !== id);
  if (store !== null) write(all, store);
  return all;
}

export const EXPORT_FORMAT = 'clef2do-hymn-submissions';

/** The file the owner receives. It holds exactly what the person typed, with their name and contact if they gave them. */
export function exportJson(items: readonly Submission[], now: Date = new Date()): string {
  return `${JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: SUBMISSIONS_RECORD_VERSION,
      exportedAt: now.toISOString(),
      note: 'Made on the sender’s device by Clef2Do. Receiving this file does not mean the hymn is accepted.',
      submissions: items.map(({ id, createdAt, updatedAt, number, title, tune, metre, topic, lyricsSource, scoreFile, rights, name, contact }) => ({
        id,
        createdAt,
        updatedAt,
        number,
        title,
        tune,
        metre,
        topic,
        lyricsSource,
        scoreFile,
        rights,
        rightsLabel: RIGHTS_LABELS[rights],
        name,
        contact,
      })),
    },
    null,
    2,
  )}\n`;
}

export const ISSUE_URL_BASE = 'https://github.com/Dgreatsammy/Clef2Do/issues/new';
const MAX_URL = 6000;

/** The plain-text body of a request. It leaves out the name and contact: a GitHub issue is public. */
export function issueBody(s: Submission): string {
  const rows = [
    ['Hymn number', s.number],
    ['Title', s.title],
    ['Tune', s.tune],
    ['Metre', s.metre],
    ['Topic', s.topic],
    ['Words: source or notes', s.lyricsSource],
    ['Has a MusicXML or MXL file', s.scoreFile === 'yes' ? 'Yes (not attached)' : s.scoreFile === 'no' ? 'No' : 'Not sure'],
    ['Rights statement', RIGHTS_LABELS[s.rights]],
  ].filter(([, v]) => v !== '');
  return [
    'Hymn request made in Clef2Do (not a confirmation that it will be added).',
    '',
    ...rows.map(([k, v]) => `- ${k}: ${v}`),
    '',
    'Name and contact are not included here because this issue is public. Send the exported file privately if you want them to be used.',
  ].join('\n');
}

/** A link that opens a prefilled new GitHub issue. It is only a URL: the app calls no API and holds no token. */
export function issueUrl(s: Submission): string {
  const make = (body: string): string =>
    `${ISSUE_URL_BASE}?${new URLSearchParams({ title: `Hymn request: ${s.title || `No. ${s.number}`}`.slice(0, 120), body }).toString()}`;
  let body = issueBody(s);
  let url = make(body);
  while (url.length > MAX_URL && body.length > 200) {
    body = `${body.slice(0, Math.floor(body.length * 0.8))}…`;
    url = make(body);
  }
  return url;
}
