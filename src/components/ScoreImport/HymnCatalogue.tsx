import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { loadCatalogueIndex, loadHymnDetail, loadLibraryEntries, CATALOGUE_UNAVAILABLE_MESSAGE } from '../../catalogue/client.ts'
import type { CatalogueIndex, HymnDetail, IndexHymn, IndexScore, IndexTune, Manifest } from '../../catalogue/files.ts'
import { filterOptions, metreLabel, searchIndex } from '../../catalogue/indexSearch.ts'
import type { IndexResult } from '../../catalogue/indexSearch.ts'
import { describeRights, searchHymns } from '../../catalogue/search.ts'
import type { RightsRecord } from '../../catalogue/types.ts'
import { fetchScoreFile } from '../../library/libraryClient.ts'
import type { LibraryEntry } from '../../library/libraryTypes.ts'
import type { LibraryLoad } from './MusicLibrary.tsx'
import SubmissionPanel from './SubmissionPanel.tsx'
import type { RequestPrefill } from './SubmissionPanel.tsx'

export const CATALOGUE_PAGE_SIZE = 20
export const SATB_LABEL = 'SATB score (4 parts)'
export const NOT_SATB_LABEL = 'Playable score — piano/other arrangement, not SATB'
export const NO_SCORE_LABEL = 'No score available'

/** What the catalogue may say about a hymn's score. SATB comes only from the entry's own data-derived fact (D-106). */
function scoreLabel(entry: LibraryEntry | null): string {
  if (entry === null) return NO_SCORE_LABEL
  return entry.satb ? SATB_LABEL : NOT_SATB_LABEL
}

interface HymnCatalogueProps {
  /** Receives a score exactly as the Music Practice Library does, so it is not saved and a practice link works. Resolves true when the score is on screen. */
  beginLoad: () => LibraryLoad
  /** Set when the importer refused the last hymn score; the previous score is still loaded. */
  importFailure?: { libraryId: string; fileLabel: string; message: string; guidance: string } | null
  currentLabel?: string | null
}

type Loaded =
  | { state: 'loading' }
  | { state: 'ready'; index: CatalogueIndex; manifest: Manifest; library: LibraryEntry[] }
  | { state: 'failed'; message: string }

/** The library entry a score may be opened from, or null. The SHA-256 prefix is checked against the library here. */
function openableEntry(score: IndexScore | undefined, library: readonly LibraryEntry[]): LibraryEntry | null {
  if (score === undefined) return null
  const entry = library.find((e) => e.id === score[0])
  return entry !== undefined && entry.sha256.startsWith(score[1]) ? entry : null
}

const RIGHTS_TEXT: Record<IndexHymn['r'], string> = {
  pd: 'Words: public domain',
  lic: 'Words: shared under a licence',
  perm: 'Words: shown with the rights holder’s permission',
  rst: 'Words: restricted, details only',
  unk: 'Words: rights not assessed, so no words are shown',
}

function DetailView({ detail, topics }: { detail: HymnDetail; topics: Map<string, string> }): ReactElement {
  const result = searchHymns(detail, '')[0]
  if (result === undefined) return <p className="library__meta">No further details.</p>
  const { hymn } = result
  const notices = detail.rights.filter((r): r is RightsRecord => r.notice !== null)
  return (
    <div className="catalogue__detail">
      {result.firstLine !== null ? <p className="library__meta">First line: {result.firstLine}</p> : null}
      {hymn.lyrics !== undefined && result.textRights.uses.showFullLyrics ? (
        <>
          <p className="library__meta catalogue__heading">Words</p>
          <p className="catalogue__lyrics">{hymn.lyrics}</p>
        </>
      ) : null}
      <p className="library__meta">Text rights: {describeRights(result.textRights)}.</p>
      {hymn.topics.length > 0 ? <p className="library__meta">Topics: {hymn.topics.map((t) => topics.get(t) ?? t).join(', ')}</p> : null}
      {result.tunes.length > 0 ? (
        <ul className="catalogue__list" role="list">
          {result.tunes.map((t) => (
            <li key={`${t.tune.id}-${t.editionId ?? 'any'}`}>
              {t.tune.name}
              {t.tune.composer !== null ? `, ${t.tune.composer}` : ''}: {t.role}
              {t.verses !== null && t.verses !== 'all' ? `, verses ${t.verses}` : ''}
              {t.verification === 'source-stated' ? (t.sourceKind === 'secondary' ? ', per a secondary source' : ', per its source') : ''}
              {t.verification === 'unverified' ? ', unverified' : ''}
              {t.verification === 'disputed' ? ', disputed' : ''}.
            </li>
          ))}
        </ul>
      ) : null}
      {detail.scores.map((s) => {
        const rights = detail.rights.find((r) => r.subjectType === 'score' && r.subjectId === s.id)
        return (
          <p key={s.id} className="library__meta">
            Score ({s.key}): {describeRights(rights)}.
          </p>
        )
      })}
      {notices.map((r) => (
        <p key={r.id} className="library__meta">
          {r.notice}
          {r.licenceUrl !== null ? (
            <>
              {' '}
              <a href={r.licenceUrl} target="_blank" rel="noopener noreferrer">
                {r.licence ?? 'Licence'} licence
              </a>
            </>
          ) : null}
        </p>
      ))}
      {hymn.notes !== undefined ? <p className="library__meta">{hymn.notes}</p> : null}
      {detail.associations.length > 0 ? (
        <ul className="catalogue__list" role="list">
          {detail.associations.map((a) => (
            <li key={a.id}>
              {detail.tunes.find((t) => t.id === a.tuneId)?.name ?? a.tuneId}: {a.source.note}{' '}
              {a.source.url !== null ? (
                <a href={a.source.url} target="_blank" rel="noopener noreferrer">
                  {a.source.name}
                </a>
              ) : (
                a.source.name
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

interface CardProps {
  result: IndexResult
  index: CatalogueIndex
  library: readonly LibraryEntry[]
  busyKey: string | null
  failure: string | null
  onOpen: (hymn: IndexHymn, tune: IndexTune | null, entry: LibraryEntry) => void
  onRequest: (hymn: IndexHymn, tune: IndexTune) => void
}

function ResultCard({ result, index, library, busyKey, failure, onOpen, onRequest }: CardProps): ReactElement {
  const { hymn } = result
  const edition = new Map(index.editions.map((e) => [e.id, e.short]))
  const topics = new Map(index.topics.map((t) => [t.id, t.name]))
  const detailId = useId()
  const [detail, setDetail] = useState<{ state: 'closed' } | { state: 'loading' } | { state: 'open'; detail: HymnDetail } | { state: 'failed'; message: string }>({ state: 'closed' })
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  // The detail file is fetched only when the card's Details button is pressed.
  const toggle = (): void => {
    if (detail.state !== 'closed') {
      setDetail({ state: 'closed' })
      return
    }
    setDetail({ state: 'loading' })
    void loadHymnDetail(index, hymn.id, library).then((r) => {
      if (alive.current) setDetail(r.ok ? { state: 'open', detail: r.detail } : { state: 'failed', message: r.message })
    })
  }
  const tunes = hymn.tu ?? []
  const own = openableEntry(hymn.s, library)
  const scored = [
    ...(own === null ? [] : [{ tune: null as IndexTune | null, entry: own }]),
    ...tunes.flatMap((t) => {
      const entry = openableEntry(t.s, library)
      return entry === null ? [] : [{ tune: t, entry }]
    }),
  ]
  const metre = hymn.m ?? null
  // A hymn that is only listed (restricted or unassessed rights, nothing to open) says so below. It must not also say "score not yet
  // available" and offer a request: a request is shown only where a score could legitimately be added.
  const listedOnly = scored.length === 0 && (hymn.r === 'rst' || hymn.r === 'unk')
  const requestable = !listedOnly
  return (
    <li className="catalogue__card">
      <h3 className="library__title">{hymn.t}</h3>
      {(hymn.n ?? []).length > 0 ? (
        <p className="library__meta catalogue__numbers">
          {(hymn.n ?? []).map(([e, n]) => `${edition.get(e) ?? e} No. ${n}`).join(' · ')}
        </p>
      ) : null}
      {(hymn.a ?? []).length > 0 ? <p className="library__meta">Also called: {(hymn.a ?? []).join('; ')}</p> : null}
      {result.matchedOn.length > 0 ? <p className="library__meta">Matched: {result.matchedOn.join('; ')}</p> : null}
      <p className="library__meta">
        Metre: {metre === null ? 'unknown' : metreLabel(metre)}
        {metre !== null && hymn.mu === 1 ? ' (not confirmed)' : ''}
      </p>
      {(hymn.tp ?? []).length > 0 ? <p className="library__meta">Topics: {(hymn.tp ?? []).map((t) => topics.get(t) ?? t).join(', ')}</p> : null}
      {tunes.length > 0 ? (
        <>
          <p className="library__meta catalogue__heading">{tunes.length === 1 ? 'Tune' : `${tunes.length} tunes`}</p>
          <ul className="catalogue__list catalogue__tunes" role="list">
            {tunes.map((t) => {
              const entry = openableEntry(t.s, library)
              const key = `${hymn.id}:${t.i}`
              return (
                <li key={t.i} data-matched={result.matchedTunes.includes(t.i) ? 'yes' : undefined}>
                  <span>
                    {t.n}
                    {t.m !== undefined ? ` (${metreLabel(t.m)})` : ''}
                    {t.p === 1 && tunes.length > 1 ? ' · main tune' : ''}
                    {entry === null && requestable ? ' · score not yet available' : ''}
                  </span>
                  {entry !== null ? (
                    <button
                      type="button"
                      className="import__button library__load"
                      aria-label={`${busyKey === key ? 'Opening…' : `Open ${tunes.length > 1 ? 'this tune' : 'score'}`}: ${hymn.t}, tune ${t.n}${entry.satb ? ', SATB' : ''}`}
                      disabled={busyKey === key}
                      onClick={() => onOpen(hymn, t, entry)}
                    >
                      {busyKey === key ? 'Opening…' : `Open ${tunes.length > 1 ? 'this tune' : 'score'}`}
                    </button>
                  ) : !requestable ? null : (
                    <button
                      type="button"
                      className="import__button library__load"
                      aria-label={`Request this score: ${hymn.t}, tune ${t.n}`}
                      onClick={() => onRequest(hymn, t)}
                    >
                      Request this score
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <p className="library__meta">Tune: unknown</p>
      )}
      <p className="library__meta">
        {RIGHTS_TEXT[hymn.r]}
        {hymn.ss === 1 && (hymn.r === 'pd' || hymn.r === 'lic') ? ' (as stated by the score file’s source; not independently verified)' : ''}.
      </p>
      {(() => {
        const main = scored[0]?.entry ?? null
        return (
          <p className="catalogue__score-status" data-satb={main === null ? 'none' : main.satb ? 'yes' : 'no'}>
            <strong>{scoreLabel(main)}</strong>
          </p>
        )
      })()}
      {own !== null ? (
        <p className="catalogue__open">
          <button
            type="button"
            className="import__button library__load"
            aria-label={`${busyKey === hymn.id ? 'Opening…' : own.satb ? 'Practise SATB' : 'Open score'}: ${hymn.t}`}
            disabled={busyKey === hymn.id}
            onClick={() => onOpen(hymn, null, own)}
          >
            {busyKey === hymn.id ? 'Opening…' : own.satb ? 'Practise SATB' : 'Open score'}
          </button>
        </p>
      ) : scored.length === 0 ? (
        <p className="library__meta">{listedOnly ? 'Listed only. Nothing can be opened.' : 'No playable score yet.'}</p>
      ) : null}
      {failure !== null ? (
        <p role="alert" className="library__error">
          {failure}
        </p>
      ) : null}
      <p>
        <button type="button" className="import__button catalogue__more" aria-expanded={detail.state !== 'closed'} aria-controls={detailId} aria-label={`${detail.state === 'closed' ? 'Show' : 'Hide'} details: ${hymn.t}`} onClick={toggle}>
          {detail.state === 'closed' ? 'Details' : 'Hide details'}
        </button>
      </p>
      <div id={detailId} aria-live="polite">
        {detail.state === 'loading' ? <p className="library__meta">Loading details…</p> : null}
        {detail.state === 'failed' ? <p className="library__error">{detail.message}</p> : null}
        {detail.state === 'open' ? <DetailView detail={detail.detail} topics={topics} /> : null}
      </div>
    </li>
  )
}

function HymnCatalogue({ beginLoad, importFailure = null, currentLabel = null }: HymnCatalogueProps): ReactElement {
  const inputId = useId()
  const helpId = useId()
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [topicFilter, setTopicFilter] = useState<string[]>([])
  const [metreFilter, setMetreFilter] = useState<string[]>([])
  const [shown, setShown] = useState(CATALOGUE_PAGE_SIZE)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [failure, setFailure] = useState<{ hymnId: string; message: string } | null>(null)
  const [prefill, setPrefill] = useState<RequestPrefill | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([loadCatalogueIndex(), loadLibraryEntries()]).then(([r, library]) => {
      if (cancelled) return
      if (!r.ok) setLoaded({ state: 'failed', message: r.message })
      else if (library === null) setLoaded({ state: 'failed', message: CATALOGUE_UNAVAILABLE_MESSAGE })
      else {
        setLoaded({ state: 'ready', index: r.index, manifest: r.manifest, library })
      }
    })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const index = loaded.state === 'ready' ? loaded.index : null
  const results = useMemo(
    () => (index === null ? [] : searchIndex(index, query, { topics: topicFilter, metres: metreFilter })),
    [index, query, topicFilter, metreFilter],
  )
  const options = useMemo(() => (index === null ? null : filterOptions(index)), [index])

  // Only the press that set the busy state may clear it (a superseded press ending later must not).
  const lastPress = useRef(0)

  function open(hymn: IndexHymn, tune: IndexTune | null, entry: LibraryEntry): void {
    lastPress.current += 1
    const mine = lastPress.current
    const isMine = (): boolean => lastPress.current === mine
    setBusyKey(tune === null ? hymn.id : `${hymn.id}:${tune.i}`)
    setFailure(null)
    const pressed = beginLoad()
    fetchScoreFile(entry).then(
      (file) => {
        // A refused file leaves the previous score on screen; the app reports it (D-106).
        pressed.load(file, entry.id).then(
          () => {
            if (isMine()) setBusyKey(null)
          },
          () => {
            if (isMine()) setBusyKey(null)
          },
        )
      },
      (error: unknown) => {
        if (isMine()) setBusyKey(null)
        if (!pressed.isCurrent()) return // something newer started; do not report over it
        setFailure({ hymnId: hymn.id, message: error instanceof Error ? error.message : 'Could not load this score.' })
      },
    )
  }

  // "Request this score": fills the request form with the hymn and tune. Nothing is sent.
  function request(hymn: IndexHymn, tune: IndexTune): void {
    setPrefill((p) => ({
      n: (p?.n ?? 0) + 1,
      number: (hymn.n ?? [])[0]?.[1] ?? '',
      title: hymn.t,
      tune: tune.n,
      metre: tune.m ?? hymn.m ?? '',
    }))
  }

  const toggle = (list: string[], set: (v: string[]) => void, value: string): void => {
    set(list.includes(value) ? list.filter((v) => v !== value) : [...list, value])
    setShown(CATALOGUE_PAGE_SIZE)
  }
  const total = index?.hymns.length ?? 0
  const filtering = query.trim() !== '' || topicFilter.length > 0 || metreFilter.length > 0

  return (
    <div className="library catalogue">
      {loaded.state === 'ready' ? (
        <p className="guide__note catalogue__growing" data-testid="catalogue-growing">
          <strong>
            {total} {total === 1 ? 'hymn' : 'hymns'} available; more coming.
          </strong>{' '}
          This is a growing catalogue, not the complete CAC hymnbook.{' '}
          {loaded.manifest.counts.numbered === 0
            ? 'CAC hymn numbers will appear here once the verified list is added.'
            : `${loaded.manifest.counts.numbered} have a hymn number.`}{' '}
          Searching happens on this device.
        </p>
      ) : null}
      {loaded.state === 'failed' ? (
        <div role="status" className="library__error">
          <p>{loaded.message}</p>
          <button
            type="button"
            className="import__button"
            onClick={() => {
              setLoaded({ state: 'loading' })
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </button>
        </div>
      ) : null}
      {loaded.state === 'ready' && options !== null ? (
        <>
          <label htmlFor={inputId} className="library__label">
            Search the hymn catalogue
          </label>
          <input
            id={inputId}
            type="search"
            className="library__input"
            value={query}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="search"
            aria-describedby={helpId}
            onChange={(event) => {
              setQuery(event.target.value)
              setShown(CATALOGUE_PAGE_SIZE)
            }}
          />
          <p id={helpId} className="guide__hint">
            Search by hymn number, title, tune, metre (such as 8.7.8.7, CM, LM or SM) or topic.
          </p>
          {options.topics.length > 0 ? (
            <div role="group" aria-label="Filter by topic" className="catalogue__chips">
              {options.topics.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="catalogue__chip"
                  aria-pressed={topicFilter.includes(t.id)}
                  onClick={() => toggle(topicFilter, setTopicFilter, t.id)}
                >
                  {t.name} ({t.count})
                </button>
              ))}
            </div>
          ) : null}
          {options.metres.length > 0 ? (
            <div role="group" aria-label="Filter by metre" className="catalogue__chips">
              {options.metres.slice(0, 12).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className="catalogue__chip"
                  aria-pressed={metreFilter.includes(m.key)}
                  onClick={() => toggle(metreFilter, setMetreFilter, m.key)}
                >
                  {m.label} ({m.count})
                </button>
              ))}
            </div>
          ) : null}
          {filtering ? (
            <p>
              <button
                type="button"
                className="import__button"
                onClick={() => {
                  setQuery('')
                  setTopicFilter([])
                  setMetreFilter([])
                  setShown(CATALOGUE_PAGE_SIZE)
                }}
              >
                Clear search and filters
              </button>
            </p>
          ) : null}
        </>
      ) : null}
      <p role="status" className="library__count">
        {loaded.state === 'loading' ? 'Loading the hymn catalogue…' : loaded.state === 'ready' ? (results.length === 1 ? '1 hymn found' : `${results.length} hymns found`) : ''}
      </p>
      {loaded.state === 'ready' && results.length === 0 ? (
        <p className="library__empty">
          No hymns match{query.trim() !== '' ? ` “${query.trim()}”` : ' these filters'}. Try a number, a title or a tune name. If it is missing, you can request it below.
        </p>
      ) : null}
      {importFailure !== null ? (
        <div role="alert" className="library__error" data-testid="hymn-import-failure">
          <p>
            “{importFailure.fileLabel}” was not loaded. {importFailure.message}
          </p>
          <p>{importFailure.guidance}</p>
          <p>{currentLabel !== null ? `The score still loaded is “${currentLabel}”. It was not changed.` : 'No score is loaded.'}</p>
        </div>
      ) : null}
      {currentLabel !== null && loaded.state === 'ready' ? (
        <p className="library__hint" data-testid="replace-hint">
          Opening a score replaces the one on screen (“{currentLabel}”). Nothing is opened until you press a button.
        </p>
      ) : null}
      {loaded.state === 'ready' ? (
        <>
          <h2 className="sr-only">Hymns found</h2>
          <ul className="catalogue__results" role="list">
            {results.slice(0, shown).map((result) => (
              <ResultCard
                key={result.hymn.id}
                result={result}
                index={loaded.index}
                library={loaded.library}
                busyKey={busyKey !== null && (busyKey === result.hymn.id || busyKey.startsWith(`${result.hymn.id}:`)) ? busyKey : null}
                failure={failure !== null && failure.hymnId === result.hymn.id ? failure.message : null}
                onOpen={open}
                onRequest={request}
              />
            ))}
          </ul>
        </>
      ) : null}
      {results.length > shown ? (
        <button type="button" className="import__button" onClick={() => setShown((n) => n + CATALOGUE_PAGE_SIZE)}>
          Show more ({results.length - shown} left)
        </button>
      ) : null}
      <SubmissionPanel prefill={prefill} />
    </div>
  )
}

export default HymnCatalogue
