// Instant search over the small catalogue index (src/catalogue/files.ts). Pure functions: no network, no state.
// One ranking for every field. A lower rank is better:
//   0 hymn number, exact          1 hymn number, prefix        2 title, exactly the query
//   3 title starts with the query 4 every word starts a word of the title or an alternative title
//   5 tune name (every word starts a word of a tune name)      6 metre (normalised)
//   7 topic                        8 the words are found across title, tune, metre and topic together
// Ties are broken by hymn number, then title. Filters (topic, metre) narrow the list before ranking.
import { normalise } from '../library/search.ts';
import type { CatalogueIndex, IndexHymn, IndexTune } from './files.ts';

export const COMMON_METRES: Record<string, string> = {
  cm: '8.6.8.6',
  cmd: '8.6.8.6 D',
  lm: '8.8.8.8',
  lmd: '8.8.8.8 D',
  sm: '6.6.8.6',
  smd: '6.6.8.6 D',
};
export const COMMON_METRE_NAMES: Record<string, string> = { '8.6.8.6': 'CM', '8.8.8.8': 'LM', '6.6.8.6': 'SM' };

const NUMBER_RE = /^[0-9]{1,4}[a-z]?$/;
const NUMBER_WORDS = new Set(['no', 'nr', 'num', 'number', 'hymn']);

export interface Metre {
  /** Syllable counts per line: [8, 6, 8, 6]. */
  groups: number[];
  doubled: boolean;
}

/**
 * Reads a metre however it is written: "8.6.8.6", "8.7.8.7 D", "87 87", "8787", "10 10 10 10", "CM", "LMD".
 * Digits with no separator are read one digit per line, except that 10 to 15 stay together ("1010" is 10.10).
 * Returns null when the text is not a metre.
 */
export function parseMetre(raw: string): Metre | null {
  let text = raw.toLowerCase().replace(/\b(metre|meter)\b/g, ' ').trim();
  if (text === '') return null;
  const abbreviation = COMMON_METRES[text.replace(/\s+/g, '')];
  if (abbreviation !== undefined) text = abbreviation.toLowerCase();
  const m = /^([0-9][0-9\s.,\-/]*?)\s*(d|double)?$/.exec(text);
  if (m === null) return null;
  const groups: number[] = [];
  for (const token of (m[1] ?? '').split(/[\s.,\-/]+/).filter((t) => t !== '')) {
    for (const g of token.match(/1[0-5]|[0-9]/g) ?? []) groups.push(parseInt(g, 10));
  }
  if (groups.length < 2 || groups.some((g) => g < 1)) return null;
  return { groups, doubled: m[2] !== undefined };
}

export function metreKey(m: Metre): string {
  return `${m.groups.join('.')}${m.doubled ? ' D' : ''}`;
}

/** The metre in its standard written form ("87 87 D" becomes "8.7.8.7 D"), or null. */
export function normaliseMetre(raw: string): string | null {
  const m = parseMetre(raw);
  return m === null ? null : metreKey(m);
}

/** "8.6.8.6 (CM)" for a common metre, else the metre as stored. Used on chips and cards. */
export function metreLabel(metre: string): string {
  const name = COMMON_METRE_NAMES[metre.replace(/ D$/, '')];
  return name === undefined ? metre : `${metre} (${name}${metre.endsWith(' D') ? 'D' : ''})`;
}

function sameMetre(stored: string | undefined, query: Metre): 0 | 1 | null {
  if (stored === undefined) return null;
  const s = parseMetre(stored);
  if (s === null || s.groups.join('.') !== query.groups.join('.')) return null;
  if (s.doubled === query.doubled) return 0;
  return query.doubled ? null : 1;
}

export interface SearchFilters {
  topics?: readonly string[];
  metres?: readonly string[];
}

export interface IndexResult {
  hymn: IndexHymn;
  rank: number;
  /** Tunes whose name or metre matched, so the list can point at them. */
  matchedTunes: string[];
  /** Plain words: why this hymn is in the list. */
  matchedOn: string[];
}

function words(text: string): string[] {
  return normalise(text).split(' ').filter((w) => w !== '');
}

function allStart(query: string[], hay: string[]): boolean {
  return query.every((q) => hay.some((w) => w.startsWith(q)));
}

function numericValue(n: string): number {
  return parseInt(n, 10);
}

/** Smallest hymn number, for ordering. */
function firstNumber(h: IndexHymn): number {
  const values = (h.n ?? []).map(([, n]) => numericValue(n));
  return values.length === 0 ? Number.MAX_SAFE_INTEGER : Math.min(...values);
}

/** All metres a hymn is known by: its own and those of its tunes, normalised. */
export function hymnMetres(h: IndexHymn): string[] {
  const out = new Set<string>();
  for (const raw of [h.m, ...(h.tu ?? []).map((t) => t.m)]) {
    const key = raw === undefined ? null : normaliseMetre(raw);
    if (key !== null) out.add(key);
  }
  return [...out];
}

function passes(h: IndexHymn, filters: SearchFilters): boolean {
  if (filters.topics !== undefined && filters.topics.length > 0 && !filters.topics.some((t) => (h.tp ?? []).includes(t))) return false;
  if (filters.metres !== undefined && filters.metres.length > 0) {
    const mine = hymnMetres(h);
    if (!filters.metres.some((m) => mine.includes(m))) return false;
  }
  return true;
}

/** Searches the index. An empty query lists everything (after filters), by hymn number then title. */
export function searchIndex(
  index: Pick<CatalogueIndex, 'hymns' | 'topics'>,
  query: string,
  filters: SearchFilters = {},
): IndexResult[] {
  const topicName = new Map(index.topics.map((t) => [t.id, t.name]));
  const qWords = words(query);
  while (qWords.length > 1 && NUMBER_WORDS.has(qWords[0] ?? '')) qWords.shift();
  const phrase = qWords.join(' ');
  const numberToken = qWords.length === 1 && NUMBER_RE.test(qWords[0] ?? '') ? (qWords[0] ?? '') : null;
  const metreQuery = phrase === '' ? null : parseMetre(query.replace(/\b(no|number|hymn)\b/gi, ' '));
  // A query that reads as a number or a metre is not also searched as text ("6" must not match every 8.6.8.6 hymn).
  const textQuery = numberToken !== null || metreQuery !== null ? [] : qWords;

  const out: IndexResult[] = [];
  for (const hymn of index.hymns) {
    if (!passes(hymn, filters)) continue;
    if (qWords.length === 0) {
      out.push({ hymn, rank: 0, matchedTunes: [], matchedOn: [] });
      continue;
    }
    let rank = 99;
    const matchedOn: string[] = [];
    const matchedTunes = new Set<string>();
    const note = (r: number, why: string): void => {
      rank = Math.min(rank, r);
      if (!matchedOn.includes(why)) matchedOn.push(why);
    };

    if (numberToken !== null) {
      for (const [, n] of hymn.n ?? []) {
        const low = n.toLowerCase();
        if (low === numberToken) note(0, `Number ${n}`);
        else if (low.startsWith(numberToken)) note(1, `Number ${n}`);
      }
    }
    if (metreQuery !== null) {
      const own = sameMetre(hymn.m, metreQuery);
      if (own !== null) note(6, `Metre ${hymn.m ?? ''}`);
      for (const t of hymn.tu ?? []) {
        if (sameMetre(t.m, metreQuery) !== null) {
          matchedTunes.add(t.i);
          note(6, `Metre ${t.m ?? ''} (tune ${t.n})`);
        }
      }
    }
    if (textQuery.length > 0) {
      const titles = [hymn.t, ...(hymn.a ?? [])];
      if (titles.some((t) => normalise(t) === phrase)) note(2, 'Title');
      else if (titles.some((t) => normalise(t).startsWith(phrase))) note(3, 'Title');
      else if (titles.some((t) => allStart(textQuery, words(t)))) note(4, 'Title');
      const tuneHit = (t: IndexTune): boolean => [t.n, ...(t.an ?? [])].some((n) => allStart(textQuery, words(n)));
      for (const t of hymn.tu ?? []) {
        if (tuneHit(t)) {
          matchedTunes.add(t.i);
          note(5, `Tune ${t.n}`);
        }
      }
      const topicWords = (hymn.tp ?? []).flatMap((id) => words(topicName.get(id) ?? id));
      if (allStart(textQuery, topicWords)) note(7, 'Topic');
      if (rank === 99) {
        const pool = [
          ...titles.flatMap(words),
          ...(hymn.tu ?? []).flatMap((t) => [t.n, ...(t.an ?? [])].flatMap(words)),
          ...topicWords,
          ...hymnMetres(hymn).flatMap(words),
        ];
        if (allStart(textQuery, pool)) note(8, 'Title, tune or topic');
      }
    }
    if (rank < 99) out.push({ hymn, rank, matchedTunes: [...matchedTunes], matchedOn });
  }
  return out.sort(
    (a, b) => a.rank - b.rank || firstNumber(a.hymn) - firstNumber(b.hymn) || a.hymn.t.localeCompare(b.hymn.t),
  );
}

/** Topic chips: the topics that at least one hymn has, with how many. Metre chips likewise, most common first. */
export function filterOptions(index: Pick<CatalogueIndex, 'hymns' | 'topics'>): {
  topics: { id: string; name: string; count: number }[];
  metres: { key: string; label: string; count: number }[];
} {
  const topicCount = new Map<string, number>();
  const metreCount = new Map<string, number>();
  for (const h of index.hymns) {
    for (const t of h.tp ?? []) topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
    for (const m of hymnMetres(h)) metreCount.set(m, (metreCount.get(m) ?? 0) + 1);
  }
  return {
    topics: index.topics.filter((t) => topicCount.has(t.id)).map((t) => ({ ...t, count: topicCount.get(t.id) ?? 0 })).sort((a, b) => a.name.localeCompare(b.name)),
    metres: [...metreCount]
      .map(([key, count]) => ({ key, label: metreLabel(key), count }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
  };
}
