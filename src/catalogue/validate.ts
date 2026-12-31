// Runtime validator for the hymn catalogue. It never throws; it returns every problem it finds so a bad data
// file can be fixed in one pass. No dependencies. Rules are listed in docs/architecture/cac-catalogue.md, section 11.
import { CURRENT_SCHEMA_VERSION } from './types.ts';
import type { HymnCatalogue, LibraryRef, RightsRecord } from './types.ts';

export type ValidationResult = { ok: true; value: HymnCatalogue } | { ok: false; errors: string[] };

export interface ValidateOptions {
  /** The library entries a playable score is checked against. */
  library: readonly LibraryRef[];
}

type Obj = Record<string, unknown>;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const NUMBER = /^[0-9]{1,4}[a-z]?$/;
const SHA = /^[0-9a-f]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ['public-domain-verified', 'licensed', 'permission-granted', 'unknown', 'restricted'];
const SUBJECT_TYPES = ['hymn-text', 'tune', 'arrangement', 'score', 'edition-listing'];
const TOP_LEVEL = [
  'schemaVersion',
  'dataVersion',
  'editions',
  'editionEntries',
  'hymns',
  'tunes',
  'associations',
  'scores',
  'topics',
  'rights',
  'verifications',
];
/** Hymn.altTitles and Hymn.notes are for short labels and caveats. Anything longer could be hymn text, which only lyrics (rights-gated) may hold. */
export const MAX_ALT_TITLE_LENGTH = 80;
export const MAX_NOTES_LENGTH = 500;
const FORBIDDEN_KEY = /^(private)?evidence(text|file|url|document)?$/i;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function text(o: Obj, k: string): boolean {
  return typeof o[k] === 'string' && (o[k] as string).trim() !== '';
}
function textOrNull(o: Obj, k: string): boolean {
  return o[k] === null || text(o, k);
}
function textList(o: Obj, k: string): boolean {
  return Array.isArray(o[k]) && (o[k] as unknown[]).every((s) => typeof s === 'string' && s.trim() !== '');
}

function findForbiddenKeys(value: unknown, path: string, errors: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => findForbiddenKeys(v, `${path}[${i}]`, errors));
  } else if (isObj(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEY.test(k)) errors.push(`${path}.${k}: evidence must stay private; keep only a reference id in evidenceRef`);
      findForbiddenKeys(v, `${path}.${k}`, errors);
    }
  }
}

/** The records of one collection as objects, or an empty list (with an error) when the collection is malformed. */
function collection(json: Obj, key: string, errors: string[]): Obj[] {
  const list = json[key];
  if (!Array.isArray(list)) {
    errors.push(`${key} must be a list`);
    return [];
  }
  const out: Obj[] = [];
  list.forEach((item, i) => {
    if (isObj(item)) out.push(item);
    else errors.push(`${key}[${i}] is not an object`);
  });
  return out;
}

function checkIds(items: Obj[], key: string, errors: string[]): Set<string> {
  const seen = new Set<string>();
  items.forEach((item, i) => {
    const id = item.id;
    if (typeof id !== 'string' || !SLUG.test(id)) {
      errors.push(`${key}[${i}].id must be a lower-case slug`);
      return;
    }
    if (/^[0-9]+$/.test(id)) errors.push(`${key}[${i}].id "${id}" is only digits; a hymn number is never an id`);
    if (seen.has(id)) errors.push(`${key}: duplicate id ${id}`);
    seen.add(id);
  });
  return seen;
}

function usesOk(r: Obj, at: string, errors: string[]): void {
  const u = r.uses;
  if (!isObj(u) || !['listMetadata', 'showFirstLine', 'showFullLyrics', 'publishScore'].every((k) => typeof u[k] === 'boolean')) {
    errors.push(`${at}.uses must hold four true/false flags`);
    return;
  }
  if (u.listMetadata !== true) errors.push(`${at}: a record in the catalogue must allow listMetadata`);
  if (u.showFullLyrics === true && u.showFirstLine !== true) errors.push(`${at}: showFullLyrics needs showFirstLine`);
  if (r.status === 'unknown' || r.status === 'restricted') {
    if (u.showFirstLine === true || u.showFullLyrics === true || u.publishScore === true) {
      errors.push(`${at}: ${String(r.status)} rights can permit listMetadata only`);
    }
  }
}

/** True for a string that parses as an https: URL. A link in the catalogue must not be http:, javascript: or any other scheme. */
function isHttps(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  try {
    return new URL(v).protocol === 'https:';
  } catch {
    return false;
  }
}

function rightsErrors(rights: Obj[], errors: string[]): void {
  rights.forEach((r, i) => {
    const at = `rights[${i}]`;
    if (!text(r, 'source')) errors.push(`${at}.source is missing`);
    if (typeof r.status !== 'string' || !STATUSES.includes(r.status)) errors.push(`${at}.status is invalid`);
    if (typeof r.subjectType !== 'string' || !SUBJECT_TYPES.includes(r.subjectType)) errors.push(`${at}.subjectType is invalid`);
    if (!text(r, 'subjectId')) errors.push(`${at}.subjectId is missing`);
    if (r.status === 'licensed' && !(text(r, 'licence') && text(r, 'licenceUrl'))) errors.push(`${at}: licensed needs licence and licenceUrl`);
    if (r.status === 'permission-granted' && !text(r, 'evidenceRef')) errors.push(`${at}: permission-granted needs an evidenceRef (a reference id)`);
    if (r.sourceStatedOnly !== undefined && typeof r.sourceStatedOnly !== 'boolean') errors.push(`${at}.sourceStatedOnly must be true or false when present`);
    if (!textOrNull(r, 'notice')) errors.push(`${at}.notice must be text or null`);
    if (!textOrNull(r, 'licence') || !textOrNull(r, 'licenceUrl') || !textOrNull(r, 'evidenceRef')) errors.push(`${at}: licence, licenceUrl and evidenceRef must be text or null`);
    if (typeof r.licenceUrl === 'string' && !isHttps(r.licenceUrl)) errors.push(`${at}.licenceUrl must be an https: link`);
    usesOk(r, at, errors);
  });
}

function numberKey(n: string): string {
  return n.toLowerCase().replace(/^0+(?=[0-9])/, '');
}

/** Checks a parsed catalogue. Pass the library entries so playable scores can be matched to a real file. */
export function validateCatalogue(json: unknown, options: ValidateOptions): ValidationResult {
  const errors: string[] = [];
  if (!isObj(json)) return { ok: false, errors: ['The catalogue is not an object'] };
  if (json.schemaVersion !== CURRENT_SCHEMA_VERSION) return { ok: false, errors: ['Unsupported schemaVersion'] };
  if (typeof json.dataVersion !== 'string' || !DATE.test(json.dataVersion)) errors.push('dataVersion must be a YYYY-MM-DD date');
  for (const key of Object.keys(json)) {
    if (!TOP_LEVEL.includes(key)) {
      errors.push(
        key.toLowerCase().includes('request')
          ? `${key}: local requests must never be part of the catalogue file`
          : `${key}: unknown top-level key`,
      );
    }
  }
  findForbiddenKeys(json, 'catalogue', errors);

  const editions = collection(json, 'editions', errors);
  const entries = collection(json, 'editionEntries', errors);
  const hymns = collection(json, 'hymns', errors);
  const tunes = collection(json, 'tunes', errors);
  const associations = collection(json, 'associations', errors);
  const scores = collection(json, 'scores', errors);
  const topics = collection(json, 'topics', errors);
  const rights = collection(json, 'rights', errors);
  const verifications = collection(json, 'verifications', errors);

  const editionIds = checkIds(editions, 'editions', errors);
  const hymnIds = checkIds(hymns, 'hymns', errors);
  const tuneIds = checkIds(tunes, 'tunes', errors);
  const assocIds = checkIds(associations, 'associations', errors);
  const scoreIds = checkIds(scores, 'scores', errors);
  const topicIds = checkIds(topics, 'topics', errors);
  checkIds(rights, 'rights', errors);

  rightsErrors(rights, errors);
  const rightsFor = new Map<string, RightsRecord>();
  for (const r of rights as unknown as RightsRecord[]) {
    const key = `${r.subjectType}:${r.subjectId}`;
    if (rightsFor.has(key)) errors.push(`rights: two records for ${key}`);
    rightsFor.set(key, r);
  }
  const rightsOf = (type: string, id: string): RightsRecord | undefined => rightsFor.get(`${type}:${id}`);
  for (const r of rights as unknown as RightsRecord[]) {
    const known: Record<string, Set<string>> = {
      'hymn-text': hymnIds,
      tune: tuneIds,
      score: scoreIds,
      'edition-listing': editionIds,
      arrangement: new Set<string>(),
    };
    if (known[r.subjectType] !== undefined && r.subjectType !== 'arrangement' && !known[r.subjectType]?.has(r.subjectId)) {
      errors.push(`rights ${r.id}: ${r.subjectType} ${r.subjectId} does not exist`);
    }
  }

  topics.forEach((t, i) => {
    if (!text(t, 'name') || !text(t, 'source')) errors.push(`topics[${i}] needs a name and a source`);
  });

  editions.forEach((e, i) => {
    const at = `editions[${i}]`;
    for (const k of ['shortName', 'title', 'language', 'sourceEvidence']) if (!text(e, k)) errors.push(`${at}.${k} is missing`);
    for (const k of ['publisher', 'version']) if (!textOrNull(e, k)) errors.push(`${at}.${k} must be text or null`);
    if (e.year !== null && !Number.isInteger(e.year)) errors.push(`${at}.year must be a whole number or null`);
    const r = typeof e.id === 'string' ? rightsOf('edition-listing', e.id) : undefined;
    if (r === undefined) errors.push(`${at}: no edition-listing RightsRecord`);
    else if (r.status !== e.rightsStatus) errors.push(`${at}.rightsStatus does not match its RightsRecord`);
  });

  hymns.forEach((h, i) => {
    const at = `hymns[${i}]`;
    if (!text(h, 'title') || !text(h, 'language')) errors.push(`${at} needs a title and a language`);
    if (!textList(h, 'altTitles') || !textList(h, 'topics')) errors.push(`${at}.altTitles and topics must be lists of text`);
    if (!textOrNull(h, 'firstLine') || !textOrNull(h, 'author') || !textOrNull(h, 'metre')) errors.push(`${at}.firstLine, author and metre must be text or null`);
    if (h.notes !== undefined && !text(h, 'notes')) errors.push(`${at}.notes must be text when present`);
    if (typeof h.notes === 'string' && h.notes.length > MAX_NOTES_LENGTH) {
      errors.push(`${at}.notes is longer than ${MAX_NOTES_LENGTH} characters; notes are for short caveats, not hymn text`);
    }
    if (Array.isArray(h.altTitles)) {
      for (const t of h.altTitles) {
        if (typeof t === 'string' && t.length > MAX_ALT_TITLE_LENGTH) {
          errors.push(`${at}.altTitles has an entry longer than ${MAX_ALT_TITLE_LENGTH} characters; alternative titles are not for hymn text`);
        }
      }
    }
    if (h.lyrics !== undefined && !text(h, 'lyrics')) errors.push(`${at}.lyrics must be text when present`);
    if (Array.isArray(h.topics)) {
      for (const t of h.topics) if (!topicIds.has(String(t))) errors.push(`${at}: unknown topic ${String(t)}`);
    }
    if (typeof h.metre === 'string' && !/^\d+(\.\d+)+( D)?$/.test(h.metre)) errors.push(`${at}.metre "${h.metre}" must look like 8.6.8.6 or 8.7.8.7 D`);
    const r = typeof h.id === 'string' ? rightsOf('hymn-text', h.id) : undefined;
    if (r === undefined) {
      errors.push(`${at}: hymn ${String(h.id)} has no hymn-text RightsRecord`);
      return;
    }
    if (h.firstLine !== null && h.firstLine !== undefined && !r.uses.showFirstLine) {
      errors.push(`${at}: firstLine is stored but the rights do not allow showFirstLine`);
    }
    if (h.lyrics !== undefined && !r.uses.showFullLyrics) errors.push(`${at}: lyrics are stored but the rights do not allow showFullLyrics`);
  });

  tunes.forEach((t, i) => {
    const at = `tunes[${i}]`;
    if (!text(t, 'name')) errors.push(`${at}.name is missing`);
    if (!textList(t, 'altNames') || !textOrNull(t, 'composer') || !textOrNull(t, 'metre')) errors.push(`${at} has an invalid altNames, composer or metre`);
    if (typeof t.metre === 'string' && !/^\d+(\.\d+)+( D)?$/.test(t.metre)) errors.push(`${at}.metre "${t.metre}" must look like 8.6.8.6`);
  });

  const editionById = new Map(editions.map((e) => [String(e.id), e]));
  const numbers = new Set<string>();
  entries.forEach((e, i) => {
    const at = `editionEntries[${i}]`;
    if (typeof e.editionId !== 'string' || !editionIds.has(e.editionId)) errors.push(`${at}: unknown edition ${String(e.editionId)}`);
    if (typeof e.hymnId !== 'string' || !hymnIds.has(e.hymnId)) errors.push(`${at}: unknown hymn ${String(e.hymnId)}`);
    if (typeof e.number !== 'string' || !NUMBER.test(e.number)) errors.push(`${at}.number must be an edition-local string such as "5" or "123a"`);
    else {
      const key = `${String(e.editionId)}#${numberKey(e.number)}`;
      if (numbers.has(key)) errors.push(`${at}: number ${e.number} is used twice in edition ${String(e.editionId)}`);
      numbers.add(key);
    }
    if (!textOrNull(e, 'printedTitle') || !textOrNull(e, 'printedFirstLine') || !textList(e, 'tuneRefs')) errors.push(`${at} has an invalid printedTitle, printedFirstLine or tuneRefs`);
    if (typeof e.printedFirstLine === 'string') {
      const r = typeof e.hymnId === 'string' ? rightsOf('hymn-text', e.hymnId) : undefined;
      if (r === undefined || !r.uses.showFirstLine) errors.push(`${at}: printedFirstLine is stored but the rights do not allow showFirstLine`);
    }
    const edition = typeof e.editionId === 'string' ? editionById.get(e.editionId) : undefined;
    if (edition?.demo === true && e.demo !== true) errors.push(`${at}: an entry of a demonstration edition must be marked demo`);
  });

  const primaries = new Set<string>();
  associations.forEach((a, i) => {
    const at = `associations[${i}]`;
    if (typeof a.hymnId !== 'string' || !hymnIds.has(a.hymnId)) errors.push(`${at}: unknown hymn ${String(a.hymnId)}`);
    if (typeof a.tuneId !== 'string' || !tuneIds.has(a.tuneId)) errors.push(`${at}: unknown tune ${String(a.tuneId)}`);
    if (a.editionId !== null && (typeof a.editionId !== 'string' || !editionIds.has(a.editionId))) errors.push(`${at}: unknown edition ${String(a.editionId)}`);
    if (a.role !== 'primary' && a.role !== 'alternative') errors.push(`${at}.role must be primary or alternative`);
    if (!['unverified', 'source-stated', 'musically-verified', 'disputed'].includes(String(a.verification))) errors.push(`${at}.verification is invalid`);
    if (a.verses !== null && !(typeof a.verses === 'string' && /^(all|\d+(-\d+)?(,\d+(-\d+)?)*)$/.test(a.verses))) errors.push(`${at}.verses must be "all", a list such as "1,2,4", or null`);
    if (!textOrNull(a, 'notes')) errors.push(`${at}.notes must be text or null`);
    const s = a.source;
    if (!isObj(s) || !text(s, 'name') || !text(s, 'note') || !textOrNull(s, 'url')) errors.push(`${at}: every association needs a source with a name and a note`);
    else if (s.kind !== undefined && !['primary', 'secondary', 'library-provenance'].includes(String(s.kind))) errors.push(`${at}.source.kind must be primary, secondary or library-provenance when present`);
    if (isObj(s) && typeof s.url === 'string' && !isHttps(s.url)) errors.push(`${at}.source.url must be an https: link`);
    if (a.role === 'primary') {
      const scope = `${String(a.hymnId)}@${String(a.editionId)}`;
      if (primaries.has(scope)) errors.push(`${at}: a second primary tune for hymn ${String(a.hymnId)} in the same edition scope`);
      primaries.add(scope);
    }
    const edition = typeof a.editionId === 'string' ? editionById.get(a.editionId) : undefined;
    if (edition?.demo === true && a.demo !== true) errors.push(`${at}: an association in a demonstration edition must be marked demo`);
  });

  const library = new Map(options.library.map((l) => [l.id, l]));
  const verified = new Set(
    verifications.filter((v) => v.subjectType === 'score' && v.field === 'score' && v.result === 'pass').map((v) => String(v.subjectId)),
  );
  scores.forEach((s, i) => {
    const at = `scores[${i}]`;
    if (typeof s.hymnId !== 'string' || !hymnIds.has(s.hymnId)) errors.push(`${at}: unknown hymn ${String(s.hymnId)}`);
    if (s.tuneId !== null && (typeof s.tuneId !== 'string' || !tuneIds.has(s.tuneId))) errors.push(`${at}: unknown tune ${String(s.tuneId)}`);
    if (!text(s, 'key') || !text(s, 'version')) errors.push(`${at} needs a key and a version`);
    if (!textOrNull(s, 'arrangement') || !textOrNull(s, 'libraryEntryId') || !textOrNull(s, 'file')) errors.push(`${at} has an invalid arrangement, libraryEntryId or file`);
    if (s.format !== 'MXL' && s.format !== 'MusicXML') errors.push(`${at}.format must be MXL or MusicXML`);
    if (typeof s.sha256 !== 'string' || !SHA.test(s.sha256)) errors.push(`${at}.sha256 is invalid`);
    if (typeof s.playable !== 'boolean') errors.push(`${at}.playable must be true or false`);
    const linked = typeof s.libraryEntryId === 'string' ? library.get(s.libraryEntryId) : undefined;
    if (linked?.format !== undefined && linked.format !== s.format) errors.push(`${at}.format ${String(s.format)} differs from the library entry's ${linked.format}`);
    if (linked?.hymnId !== undefined && linked.hymnId !== s.hymnId) errors.push(`${at}.hymnId ${String(s.hymnId)} differs from the library entry's hymn ${linked.hymnId}`);
    const r = typeof s.id === 'string' ? rightsOf('score', s.id) : undefined;
    if (r === undefined) errors.push(`${at}: no score RightsRecord`);
    if (s.playable === true) {
      if (r === undefined || !r.uses.publishScore) errors.push(`${at}: playable, but the rights do not allow publishScore`);
      const lib = typeof s.libraryEntryId === 'string' ? library.get(s.libraryEntryId) : undefined;
      if (lib === undefined) errors.push(`${at}: playable, but libraryEntryId is not an existing library entry`);
      else if (lib.sha256 !== s.sha256) errors.push(`${at}: playable, but its sha256 differs from the library entry`);
      if (!verified.has(String(s.id))) errors.push(`${at}: playable, but it has no passing score VerificationRecord`);
    }
  });

  const subjects: Record<string, Set<string>> = {
    hymn: hymnIds,
    tune: tuneIds,
    association: assocIds,
    score: scoreIds,
    edition: editionIds,
  };
  verifications.forEach((v, i) => {
    const at = `verifications[${i}]`;
    if (typeof v.subjectType !== 'string' || subjects[v.subjectType] === undefined || !subjects[v.subjectType]?.has(String(v.subjectId))) {
      errors.push(`${at}: unknown subject ${String(v.subjectType)} ${String(v.subjectId)}`);
    }
    if (!['metadata', 'lyrics', 'score', 'notation'].includes(String(v.field))) errors.push(`${at}.field is invalid`);
    if (!['pass', 'fail', 'partial'].includes(String(v.result))) errors.push(`${at}.result is invalid`);
    if (!text(v, 'checker') || !text(v, 'notes')) errors.push(`${at} needs a checker and notes`);
    if (typeof v.date !== 'string' || !DATE.test(v.date)) errors.push(`${at}.date must be YYYY-MM-DD`);
  });

  return errors.length === 0 ? { ok: true, value: json as unknown as HymnCatalogue } : { ok: false, errors };
}
