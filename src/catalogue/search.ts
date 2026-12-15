// Client-side search over the hymn catalogue. Pure functions: no network, no state.
// Rights gate what is searched AND what is returned: a first line is read only where the hymn-text rights allow
// showFirstLine, and lyrics only where they allow showFullLyrics. A snippet is never built from anything else.
import { normalise } from '../library/search.ts';
import type {
  AssociationRole,
  AssociationSourceKind,
  AssociationVerification,
  Edition,
  EditionEntry,
  HymnCatalogue,
  Hymn,
  RightsRecord,
  Score,
  Tune,
} from './types.ts';

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'english',
  yo: 'yoruba',
  tw: 'twi',
  ig: 'igbo',
  ha: 'hausa',
  fr: 'french',
  de: 'german',
  es: 'spanish',
  pt: 'portuguese',
};

const NUMBER_WORDS = new Set(['no', 'nr', 'num', 'number', 'hymn']);
const NUMBER_RE = /^[0-9]{1,4}[a-z]?$/;

export interface EntryRef {
  edition: Edition;
  entry: EditionEntry;
  /** True when this entry is the one the query matched (a number search); false for "also printed as". */
  matched: boolean;
}

export interface TuneRef {
  tune: Tune;
  role: AssociationRole;
  verses: string | null;
  verification: AssociationVerification;
  /** What kind of source states the pairing, when recorded. */
  sourceKind: AssociationSourceKind | null;
  editionId: string | null;
  /** Other hymns that share this tune in the catalogue. */
  otherHymns: { id: string; title: string }[];
}

export interface SearchResult {
  hymn: Hymn;
  /** The first line, only when the rights allow it. */
  firstLine: string | null;
  /** One line of lyrics around the match, only when showFullLyrics is allowed and the phrase matched there. */
  lyricSnippet: string | null;
  textRights: RightsRecord;
  entries: EntryRef[];
  tunes: TuneRef[];
  scores: Score[];
  /** The first score that is playable by the catalogue's own rules. The caller still checks the library file. */
  playableScore: Score | null;
  /** Why this result matched, in plain words. */
  matchedOn: string[];
  demo: boolean;
}

export interface SearchOptions {
  /** Restrict to one edition, so a number means that edition's number. */
  editionId?: string | null;
}

/** "8.7.8.7", "87 87" and "8787" all become { digits: "8787", doubled: false }; a trailing D marks a doubled metre. */
export function parseMetreQuery(raw: string): { digits: string; doubled: boolean } | null {
  const cleaned = raw
    .toLowerCase()
    .replace(/\b(metre|meter)\b/g, ' ')
    .trim();
  const m = /^([0-9][0-9\s.\-/]*?)\s*(d)?$/.exec(cleaned);
  if (m === null) return null;
  const digits = (m[1] ?? '').replace(/[^0-9]/g, '');
  return digits === '' ? null : { digits, doubled: m[2] === 'd' };
}

/** The same normal form for a stored metre such as "8.7.8.7 D". */
export function metreKey(metre: string | null): { digits: string; doubled: boolean } | null {
  return metre === null ? null : parseMetreQuery(metre);
}

function metreMatches(stored: string | null, query: { digits: string; doubled: boolean }): boolean {
  const key = metreKey(stored);
  if (key === null || key.digits !== query.digits) return false;
  return !query.doubled || key.doubled;
}

function numberOrder(a: string, b: string): number {
  const na = parseInt(a, 10);
  const nb = parseInt(b, 10);
  return na !== nb ? na - nb : a.localeCompare(b);
}

/** Plain-words rights status, for the result card. */
export function describeRights(record: RightsRecord | undefined): string {
  if (record === undefined) return 'Rights not recorded';
  const stated = record.sourceStatedOnly === true;
  switch (record.status) {
    case 'public-domain-verified':
      return stated
        ? 'Public domain as stated by the score file’s source; not independently verified'
        : 'Public domain (checked against a recorded source)';
    case 'licensed':
      return stated
        ? `Shared under ${record.licence ?? 'a licence'}, as stated by the score file’s source; not independently verified`
        : `Shared under ${record.licence ?? 'a licence'}`;
    case 'permission-granted':
      return 'Shown with the rights holder’s permission';
    case 'restricted':
      return 'Restricted: details only, nothing else is shown';
    default:
      return 'Rights not yet established: details only';
  }
}

/** How the pairing is known, from its verification and the kind of its source: never more certain than the source. */
export function describeTuneBasis(t: TuneRef): string {
  switch (t.verification) {
    case 'musically-verified':
      return '';
    case 'disputed':
      return ', disputed';
    case 'unverified':
      return ', unverified';
    default:
      return t.sourceKind === 'secondary' ? ', per a secondary source' : ', per its source';
  }
}

interface Context {
  rightsByHymn: Map<string, RightsRecord>;
  rightsByScore: Map<string, RightsRecord>;
  editions: Map<string, Edition>;
  tunes: Map<string, Tune>;
  topics: Map<string, string>;
}

function context(c: HymnCatalogue): Context {
  const rightsByHymn = new Map<string, RightsRecord>();
  const rightsByScore = new Map<string, RightsRecord>();
  for (const r of c.rights) {
    if (r.subjectType === 'hymn-text') rightsByHymn.set(r.subjectId, r);
    if (r.subjectType === 'score') rightsByScore.set(r.subjectId, r);
  }
  return {
    rightsByHymn,
    rightsByScore,
    editions: new Map(c.editions.map((e) => [e.id, e])),
    tunes: new Map(c.tunes.map((t) => [t.id, t])),
    topics: new Map(c.topics.map((t) => [t.id, t.name])),
  };
}

const NO_RIGHTS: RightsRecord = {
  id: 'none',
  subjectType: 'hymn-text',
  subjectId: 'none',
  status: 'unknown',
  licence: null,
  licenceUrl: null,
  evidenceRef: null,
  notice: null,
  source: 'No rights record',
  uses: { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: false },
};

function lyricLine(lyrics: string, tokens: string[]): string | null {
  const lines = lyrics.split(/\r?\n/).filter((l) => l.trim() !== '');
  const norm = lines.map(normalise);
  const all = norm.findIndex((l) => tokens.every((t) => l.includes(t)));
  const any = norm.findIndex((l) => tokens.some((t) => l.includes(t)));
  const at = all >= 0 ? all : any;
  const line = at >= 0 ? lines[at] : undefined;
  return line === undefined ? null : line.trim().slice(0, 140);
}

/** Splits "sample a no 5" into the editions whose short name starts it and the rest of the query. */
function editionPrefix(editions: readonly Edition[], q: string): { editions: Edition[]; rest: string } | null {
  let best: { editions: Edition[]; rest: string; len: number } | null = null;
  for (const e of editions) {
    const alias = normalise(e.shortName);
    if (alias === '' || !(q === alias || q.startsWith(`${alias} `))) continue;
    if (best === null || alias.length > best.len) best = { editions: [e], rest: q.slice(alias.length).trim(), len: alias.length };
    else if (alias.length === best.len) best.editions.push(e);
  }
  return best === null ? null : { editions: best.editions, rest: best.rest };
}

/** Searches the catalogue. An empty query returns every hymn in catalogue order (or one edition in number order). */
export function searchHymns(catalogue: HymnCatalogue, query: string, options: SearchOptions = {}): SearchResult[] {
  const ctx = context(catalogue);
  const entriesByHymn = new Map<string, EditionEntry[]>();
  for (const e of catalogue.editionEntries) {
    const list = entriesByHymn.get(e.hymnId) ?? [];
    list.push(e);
    entriesByHymn.set(e.hymnId, list);
  }

  // Which editions the query is limited to, and the rest of the query.
  let q = normalise(query);
  let limit: Set<string> | null = options.editionId != null && options.editionId !== '' ? new Set([options.editionId]) : null;
  if (limit === null) {
    const prefix = editionPrefix(catalogue.editions, q);
    if (prefix !== null) {
      limit = new Set(prefix.editions.map((e) => e.id));
      q = prefix.rest;
    }
  }
  const words = q.split(' ').filter((w) => w !== '');
  while (words.length > 1 && NUMBER_WORDS.has(words[0] ?? '')) words.shift();
  const numberToken = words.length === 1 && NUMBER_RE.test(words[0] ?? '') ? (words[0] ?? '') : null;
  const metreQuery = parseMetreQuery(words.join(' '));
  // A query that reads as a number or a metre is not also searched as text ("6" must not match every 8.6.8.6 hymn).
  const textWords = numberToken !== null || metreQuery !== null ? [] : words;

  function build(hymn: Hymn, matchedNumbers: Set<EditionEntry>, matchedOn: string[], snippet: string | null): SearchResult {
    const textRights = ctx.rightsByHymn.get(hymn.id) ?? NO_RIGHTS;
    const entries = (entriesByHymn.get(hymn.id) ?? [])
      .map((entry) => ({ edition: ctx.editions.get(entry.editionId), entry }))
      .filter((r): r is { edition: Edition; entry: EditionEntry } => r.edition !== undefined)
      .map((r) => ({ ...r, matched: matchedNumbers.has(r.entry) }))
      .sort((a, b) => Number(b.matched) - Number(a.matched));
    const tunes: TuneRef[] = [];
    for (const a of catalogue.associations) {
      if (a.hymnId !== hymn.id) continue;
      const tune = ctx.tunes.get(a.tuneId);
      if (tune === undefined) continue;
      const others = new Map<string, string>();
      for (const b of catalogue.associations) {
        if (b.tuneId !== tune.id || b.hymnId === hymn.id) continue;
        const other = catalogue.hymns.find((h) => h.id === b.hymnId);
        if (other !== undefined) others.set(other.id, other.title);
      }
      tunes.push({
        tune,
        role: a.role,
        verses: a.verses,
        verification: a.verification,
        sourceKind: a.source.kind ?? null,
        editionId: a.editionId,
        otherHymns: [...others].map(([id, title]) => ({ id, title })),
      });
    }
    tunes.sort((a, b) => Number(b.role === 'primary') - Number(a.role === 'primary'));
    const scores = catalogue.scores.filter((s) => s.hymnId === hymn.id);
    const playableScore =
      scores.find((s) => s.playable && ctx.rightsByScore.get(s.id)?.uses.publishScore === true) ?? null;
    return {
      hymn,
      firstLine: textRights.uses.showFirstLine ? hymn.firstLine : null,
      lyricSnippet: snippet,
      textRights,
      entries,
      tunes,
      scores,
      playableScore,
      matchedOn,
      demo: hymn.demo === true,
    };
  }

  const inLimit = (e: EditionEntry): boolean => limit === null || limit.has(e.editionId);

  // An empty query: everything, or one edition in number order.
  if (words.length === 0 && metreQuery === null) {
    if (limit === null) return catalogue.hymns.map((h) => build(h, new Set(), [], null));
    const rows = catalogue.editionEntries.filter(inLimit).sort((a, b) => numberOrder(a.number, b.number));
    const seen = new Set<string>();
    const out: SearchResult[] = [];
    for (const row of rows) {
      const hymn = catalogue.hymns.find((h) => h.id === row.hymnId);
      if (hymn === undefined || seen.has(hymn.id)) continue;
      seen.add(hymn.id);
      out.push(build(hymn, new Set(rows.filter((r) => r.hymnId === hymn.id)), ['In this edition'], null));
    }
    return out;
  }

  const results: { result: SearchResult; rank: number; order: number }[] = [];
  catalogue.hymns.forEach((hymn, order) => {
    const textRights = ctx.rightsByHymn.get(hymn.id) ?? NO_RIGHTS;
    const mine = (entriesByHymn.get(hymn.id) ?? []).filter(inLimit);
    if (limit !== null && mine.length === 0) return;
    const matchedOn: string[] = [];
    let rank = 99;
    const matchedEntries = new Set<EditionEntry>();

    if (numberToken !== null) {
      for (const e of mine) {
        if (e.number.toLowerCase() === numberToken) {
          matchedEntries.add(e);
          matchedOn.push(`Number ${e.number} in ${ctx.editions.get(e.editionId)?.title ?? e.editionId}`);
          rank = Math.min(rank, 0);
        }
      }
    }

    const tuneRefs = catalogue.associations.filter((a) => a.hymnId === hymn.id).map((a) => ctx.tunes.get(a.tuneId));
    const tunes = tuneRefs.filter((t): t is Tune => t !== undefined);
    if (metreQuery !== null && (metreMatches(hymn.metre, metreQuery) || tunes.some((t) => metreMatches(t.metre, metreQuery)))) {
      matchedOn.push(`Metre ${hymn.metre ?? tunes.find((t) => metreMatches(t.metre, metreQuery))?.metre ?? ''}`.trim());
      rank = Math.min(rank, 1);
    }

    let snippet: string | null = null;
    if (textWords.length > 0) {
      const allowFirst = textRights.uses.showFirstLine;
      const allowFull = textRights.uses.showFullLyrics && hymn.lyrics !== undefined;
      const language = hymn.language.toLowerCase();
      const fields: { label: string; text: string }[] = [
        { label: 'title', text: [hymn.title, ...hymn.altTitles, ...mine.map((e) => e.printedTitle ?? '')].join(' ') },
        { label: 'tune', text: tunes.flatMap((t) => [t.name, ...t.altNames]).join(' ') },
        { label: 'composer or author', text: [hymn.author ?? '', ...tunes.map((t) => t.composer ?? '')].join(' ') },
        { label: 'metre', text: [hymn.metre ?? '', ...tunes.map((t) => t.metre ?? '')].join(' ') },
        { label: 'topic', text: hymn.topics.map((t) => ctx.topics.get(t) ?? '').join(' ') },
        { label: 'language', text: `${language} ${LANGUAGE_NAMES[language] ?? ''}` },
      ];
      if (allowFirst) fields.push({ label: 'first line', text: [hymn.firstLine ?? '', ...mine.map((e) => e.printedFirstLine ?? '')].join(' ') });
      const norm = fields.map((f) => ({ ...f, text: normalise(f.text) }));
      const lyricsNorm = allowFull ? normalise(hymn.lyrics ?? '') : '';
      const everyTokenFound = textWords.every((w) => norm.some((f) => f.text.includes(w)) || lyricsNorm.includes(w));
      if (everyTokenFound) {
        for (const f of norm) if (textWords.some((w) => f.text.includes(w))) matchedOn.push(`Matches the ${f.label}`);
        const inLyricsOnly = lyricsNorm !== '' && textWords.some((w) => lyricsNorm.includes(w) && !norm.some((f) => f.text.includes(w)));
        if (allowFull && (inLyricsOnly || lyricsNorm.includes(textWords.join(' ')))) {
          snippet = lyricLine(hymn.lyrics ?? '', textWords);
          matchedOn.push('Matches the lyrics');
        }
        const title = normalise(hymn.title);
        rank = Math.min(rank, title === textWords.join(' ') ? 2 : title.startsWith(textWords.join(' ')) ? 3 : 4);
      }
    }
    if (matchedOn.length === 0) return;
    results.push({ result: build(hymn, matchedEntries, [...new Set(matchedOn)], snippet), rank, order });
  });
  results.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return results.map((r) => r.result);
}
