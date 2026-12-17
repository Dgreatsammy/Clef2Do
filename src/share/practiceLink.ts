// Practice links for bundled samples (D-039 item 2). The fragment holds only the sample name and
// view settings, never a user's score content or file name (D-039 item 3). Pure: no DOM.

/** A fragment longer than this is not a practice link. Routing (routes.ts) and the link parsers share this one limit. */
export const MAX_LINK_HASH_LENGTH = 400;

export const MIN_SHIFT = -6;
export const MAX_SHIFT = 6;

export interface PracticeSettings {
  sample: string;
  /** Semitones, an integer from -6 to +6 (0 when absent or invalid). */
  shift: number;
  /** A voice name such as 'Alto', or null for all parts. */
  part: string | null;
}

export interface PracticeLinkContext {
  /** Names of the bundled samples. */
  samples: readonly string[];
  /** Voice names the loaded part list may contain. */
  partNames: readonly string[];
}

/** `baseUrl` is the page URL; any existing fragment is replaced. Zero shift and no part are omitted. */
export function buildPracticeLink(baseUrl: string, settings: PracticeSettings): string {
  const hashAt = baseUrl.indexOf('#');
  const base = hashAt === -1 ? baseUrl : baseUrl.slice(0, hashAt);
  const params = new URLSearchParams();
  params.set('sample', settings.sample);
  if (Number.isInteger(settings.shift) && settings.shift !== 0) params.set('shift', String(settings.shift));
  if (settings.part !== null) params.set('part', settings.part);
  return `${base}#${params.toString()}`;
}

/** Validated settings, or null when the fragment does not name a known sample. Bad values are ignored. */
export function parsePracticeLink(hash: string, context: PracticeLinkContext): PracticeSettings | null {
  if (hash.length > MAX_LINK_HASH_LENGTH) return null;
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const sample = params.get('sample');
  if (sample === null || !context.samples.includes(sample)) return null;

  let shift = 0;
  const rawShift = params.get('shift');
  if (rawShift !== null && /^[+-]?\d{1,2}$/.test(rawShift)) {
    const value = Number(rawShift);
    if (value >= MIN_SHIFT && value <= MAX_SHIFT) shift = value === 0 ? 0 : value; // normalises -0
  }

  const rawPart = params.get('part');
  const part = rawPart !== null && context.partNames.includes(rawPart) ? rawPart : null;
  return { sample, shift, part };
}

// ---- Library links (D-101): #library=<entryId>&shift=<n>&part=<name> ------------------------------

/** Catalogue ids are lower-case words joined by hyphens; anything else cannot name an entry. */
export const LIBRARY_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;
const MAX_PART_LENGTH = 80;

export interface LibraryPracticeSettings {
  /** A catalogue entry id, checked for shape only; the caller checks it against the catalogue. */
  library: string;
  shift: number;
  /** A part name as `linkNameOfPart` gives it (a voice such as 'Tenor', or a unique source part name), or null. */
  part: string | null;
}

/** The value of a key that appears exactly once; a repeated key is ambiguous and counts as absent. */
function onlyValue(params: URLSearchParams, key: string): string | null {
  const all = params.getAll(key);
  return all.length === 1 ? all[0]! : null;
}

function readShift(raw: string | null): number {
  if (raw === null || !/^[+-]?\d{1,2}$/.test(raw)) return 0;
  const value = Number(raw);
  return value >= MIN_SHIFT && value <= MAX_SHIFT ? (value === 0 ? 0 : value) : 0; // normalises -0
}

/** `baseUrl` is the page URL; any existing fragment is replaced. Zero shift and no part are omitted. */
export function buildLibraryLink(baseUrl: string, settings: LibraryPracticeSettings): string {
  const hashAt = baseUrl.indexOf('#');
  const base = hashAt === -1 ? baseUrl : baseUrl.slice(0, hashAt);
  const params = new URLSearchParams();
  params.set('library', settings.library);
  if (Number.isInteger(settings.shift) && settings.shift !== 0) params.set('shift', String(settings.shift));
  if (settings.part !== null) params.set('part', settings.part);
  return `${base}#${params.toString()}`;
}

/**
 * Library link settings, or null when the fragment has no well-formed `library` value. Bad shift or part
 * values are dropped (shift 0, no part). Repeated keys count as absent. Unknown keys are ignored.
 * When a fragment names both `sample` and `library`, the caller gives `sample` precedence if it is a
 * known sample (see `parseAnyPracticeLink`).
 */
export function parseLibraryLink(hash: string): LibraryPracticeSettings | null {
  if (hash.length > MAX_LINK_HASH_LENGTH) return null;
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const library = onlyValue(params, 'library');
  if (library === null || !LIBRARY_ID_PATTERN.test(library)) return null;
  const rawPart = onlyValue(params, 'part');
  const part = rawPart !== null && rawPart !== '' && rawPart.length <= MAX_PART_LENGTH && !Array.from(rawPart).some((c) => c.charCodeAt(0) < 32) ? rawPart : null;
  return { library, shift: readShift(onlyValue(params, 'shift')), part };
}

export type AnyPracticeLink =
  | ({ kind: 'sample' } & PracticeSettings)
  | ({ kind: 'library' } & LibraryPracticeSettings);

/** Precedence: a known `sample` wins; otherwise a well-formed `library`; otherwise null. */
export function parseAnyPracticeLink(hash: string, context: PracticeLinkContext): AnyPracticeLink | null {
  const sample = parsePracticeLink(hash, context);
  if (sample !== null) return { kind: 'sample', ...sample };
  const library = parseLibraryLink(hash);
  return library === null ? null : { kind: 'library', ...library };
}

/**
 * True when the fragment names a sample that does not exist (a well-formed name that is not in the bundled list)
 * and no other link can be read from it. The app then says so, as it does for an unknown library id.
 * A malformed value, a repeated key or a fragment over the length limit stays silent, like a malformed library id.
 */
export function isUnknownSampleLink(hash: string, context: PracticeLinkContext): boolean {
  if (hash.length > MAX_LINK_HASH_LENGTH || parseAnyPracticeLink(hash, context) !== null) return false;
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const sample = onlyValue(params, 'sample');
  return sample !== null && LIBRARY_ID_PATTERN.test(sample) && !context.samples.includes(sample);
}

interface LinkablePart {
  name: string;
  voice: string | null;
  split: unknown;
}

/** The name a part has in a library link: its voice, else its source part name. Null for a split part (D-042). */
export function linkNameOfPart(part: LinkablePart): string | null {
  if (part.split !== null && part.split !== undefined) return null;
  if (part.voice !== null) return part.voice;
  const name = part.name.trim();
  return name === '' || name.length > MAX_PART_LENGTH ? null : name;
}

/** Index of the single part with this link name; -1 when none or more than one has it (never a guess). */
export function findLinkedPart(parts: readonly LinkablePart[], name: string): number {
  let found = -1;
  for (let i = 0; i < parts.length; i++) {
    if (linkNameOfPart(parts[i]!) !== name) continue;
    if (found !== -1) return -1;
    found = i;
  }
  return found;
}

/** The part name for a library link, and whether a chosen part had to be left out (split, or not unique). */
export function libraryLinkPart(parts: readonly LinkablePart[], chosenIndex: number | null): { part: string | null; omitted: boolean } {
  if (chosenIndex === null || parts[chosenIndex] === undefined) return { part: null, omitted: false };
  const name = linkNameOfPart(parts[chosenIndex]!);
  return name !== null && findLinkedPart(parts, name) === chosenIndex ? { part: name, omitted: false } : { part: null, omitted: true };
}

export const LIBRARY_PART_OMITTED_NOTE = 'It does not include your part choice, because that part has no name of its own in this score.';
export const LINK_UNKNOWN_SCORE_NOTICE = "This practice link refers to a score that isn't in the library. Showing the app normally.";
export const LINK_UNKNOWN_PART_NOTICE = 'This practice link names a part that was not found; showing all parts.';

/**
 * The part to put in a practice link for the chosen "my part". A link can only name a voice such
 * as 'Alto', so a chosen part without one (for example a voice split from a shared staff, D-042)
 * is left out and reported as omitted, never replaced by a guessed voice.
 */
export function practiceLinkPart(chosen: { voice: string | null } | null): { part: string | null; omitted: boolean } {
  if (chosen === null) return { part: null, omitted: false };
  return chosen.voice === null ? { part: null, omitted: true } : { part: chosen.voice, omitted: false };
}

export const PART_OMITTED_NOTE =
  'It does not include your part choice, because that part has no Soprano, Alto, Tenor or Bass name.';

/** Status text after copying a practice link. */
export function linkCopiedMessage(partOmitted: boolean, note: string = PART_OMITTED_NOTE): string {
  return partOmitted ? `Link copied. ${note}` : 'Link copied';
}

/** Status text when the link could not be copied and is shown for manual copying. */
export function manualCopyMessage(partOmitted: boolean, note: string = PART_OMITTED_NOTE): string {
  const base = 'Could not copy automatically. Copy the link below.';
  return partOmitted ? `${base} ${note}` : base;
}

