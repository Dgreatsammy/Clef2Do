import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { loadHymnCatalogue } from '../../catalogue/loader.ts'
import type { CatalogueLoad } from '../../catalogue/loader.ts'
import { REQUEST_FORM_URL, addRequest, loadRequests, removeRequest, requestText } from '../../catalogue/requests.ts'
import { describeRights, describeTuneBasis, searchHymns } from '../../catalogue/search.ts'
import type { SearchResult } from '../../catalogue/search.ts'
import type { HymnCatalogue as Catalogue, RightsRecord } from '../../catalogue/types.ts'
import { fetchScoreFile } from '../../library/libraryClient.ts'
import type { LibraryLoad } from './MusicLibrary.tsx'
import type { LibraryEntry } from '../../library/libraryTypes.ts'
import type { CommunityRequest } from '../../catalogue/types.ts'

export const CATALOGUE_PAGE_SIZE = 6
export const DEMO_LABEL = 'Demonstration data'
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

type Loaded = { state: 'loading' } | { state: 'ready'; catalogue: Catalogue; library: LibraryEntry[] } | { state: 'failed'; message: string }

function countText(n: number): string {
  return n === 1 ? '1 hymn found' : `${n} hymns found`
}

/** The library entry a score may be opened from, or null. The sha is checked again here, besides the loader. */
function openableEntry(result: SearchResult, library: readonly LibraryEntry[]): LibraryEntry | null {
  const score = result.playableScore
  if (score === null || score.libraryEntryId === null) return null
  const entry = library.find((e) => e.id === score.libraryEntryId)
  return entry !== undefined && entry.sha256 === score.sha256 ? entry : null
}

function ResultCard(props: {
  result: SearchResult
  catalogue: Catalogue
  library: readonly LibraryEntry[]
  busy: boolean
  failure: string | null
  onOpen: (entry: LibraryEntry) => void
}): ReactElement {
  const { result, catalogue, library, busy, failure, onOpen } = props
  const { hymn } = result
  const entry = openableEntry(result, library)
  const scoreRights = result.playableScore === null ? undefined : catalogue.rights.find((r) => r.subjectType === 'score' && r.subjectId === result.playableScore?.id)
  const notices = [result.textRights, scoreRights].filter((r): r is RightsRecord => r !== undefined && r.notice !== null)
  const metreUnconfirmed = catalogue.verifications.some(
    (v) => v.subjectType === 'hymn' && v.subjectId === hymn.id && v.field === 'metadata' && v.result !== 'pass',
  )
  const sources = catalogue.associations.filter((a) => a.hymnId === hymn.id)
  return (
    <li className="catalogue__card">
      <h3 className="library__title">{hymn.title}</h3>
      {hymn.demo === true ? <p className="catalogue__demo">{DEMO_LABEL}</p> : null}
      {result.matchedOn.length > 0 ? <p className="library__meta">Why it matched: {result.matchedOn.join('; ')}</p> : null}
      {result.entries.length > 0 ? (
        <>
          <p className="library__meta catalogue__heading">Printed in</p>
          <ul className="catalogue__list" role="list">
            {result.entries.map(({ edition, entry: e, matched }) => (
              <li key={`${e.editionId}-${e.number}`}>
                {edition.title}, No. {e.number}
                {matched ? <strong> (match)</strong> : null}
                {e.demo === true ? <span className="catalogue__demo-inline"> · {DEMO_LABEL}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="library__meta">Not numbered in any edition in this catalogue.</p>
      )}
      {result.firstLine !== null ? <p className="library__meta">First line: {result.firstLine}</p> : null}
      {result.lyricSnippet !== null ? <p className="library__meta">Lyrics: {result.lyricSnippet}</p> : null}
      <p className="library__meta">Metre: {hymn.metre ?? 'unknown'}{hymn.metre !== null && metreUnconfirmed ? ' (not confirmed)' : ''}</p>
      {result.tunes.length > 0 ? (
        <ul className="catalogue__list" role="list">
          {result.tunes.map((t) => (
            <li key={`${t.tune.id}-${t.editionId ?? 'any'}`}>
              Tune: {t.tune.name} ({t.role}
              {t.verses !== null && t.verses !== 'all' ? `, verses ${t.verses}` : ''}
              {describeTuneBasis(t)}).{' '}
              {t.otherHymns.length > 0
                ? `Other hymns to this tune: ${t.otherHymns.map((h) => h.title).join(', ')}.`
                : 'No other hymn in this catalogue uses this tune.'}
            </li>
          ))}
        </ul>
      ) : (
        <p className="library__meta">Tune: unknown</p>
      )}
      <p className="library__meta">Text rights: {describeRights(result.textRights)}.</p>
      {result.playableScore !== null ? <p className="library__meta">Score rights: {describeRights(scoreRights)}.</p> : null}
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
      <p className="catalogue__score-status" data-satb={entry === null ? 'none' : entry.satb ? 'yes' : 'no'}>
        <strong>{scoreLabel(entry)}</strong>
      </p>
      {entry !== null ? (
        <p className="catalogue__open">
          <button
            type="button"
            className="import__button library__load"
            aria-label={entry.satb ? `Practise SATB: ${hymn.title}` : `Open score: ${hymn.title}`}
            disabled={busy}
            onClick={() => onOpen(entry)}
          >
            {busy ? 'Opening…' : entry.satb ? 'Practise SATB' : 'Open score'}
          </button>
        </p>
      ) : (
        <p className="library__meta">
          {result.textRights.status === 'unknown' || result.textRights.status === 'restricted'
            ? 'Listed only. Nothing can be opened.'
            : 'No playable score yet.'}
        </p>
      )}
      {failure !== null ? (
        <p role="alert" className="library__error">
          {failure}
        </p>
      ) : null}
      {hymn.notes !== undefined || sources.length > 0 ? (
        <details className="library__details">
          <summary>About this record</summary>
          {hymn.notes !== undefined ? <p className="library__meta">{hymn.notes}</p> : null}
          {sources.length > 0 ? (
            <ul className="catalogue__list" role="list">
              {sources.map((a) => (
                <li key={a.id}>
                  {a.tuneId.replace(/-/g, ' ')}: {a.source.note}{' '}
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
        </details>
      ) : null}
    </li>
  )
}

function RequestForm(): ReactElement {
  const ids = { title: useId(), number: useId(), edition: useId(), tune: useId(), where: useId(), copy: useId() }
  const [saved, setSaved] = useState<CommunityRequest[]>(() => loadRequests())
  const [form, setForm] = useState({ title: '', number: '', edition: '', tune: '', where: '' })
  const [message, setMessage] = useState('')
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: event.target.value }))
  const text = requestText(saved)
  return (
    <details className="library__details catalogue__requests">
      <summary>Can’t find a hymn? Save a request on this device</summary>
      <h2 className="sr-only">Hymn requests</h2>
      <p className="guide__note">
        A request is saved in this browser only. Nothing is sent and nothing is added to the catalogue. To send it to the project, copy the text and
        paste it into the feedback form.
      </p>
      <form
        className="catalogue__form"
        onSubmit={(event) => {
          event.preventDefault()
          const result = addRequest({
            requestedTitle: form.title,
            requestedNumber: form.number,
            editionId: form.edition,
            tuneOrFirstLine: form.tune,
            requesterSource: form.where,
          })
          if (result.ok) {
            setSaved(result.all)
            setForm({ title: '', number: '', edition: '', tune: '', where: '' })
            setMessage('Saved on this device. It has not been sent.')
          } else {
            setMessage(result.message)
          }
        }}
      >
        <label htmlFor={ids.title}>Hymn title</label>
        <input id={ids.title} className="library__input" value={form.title} onChange={set('title')} autoComplete="off" />
        <label htmlFor={ids.number}>Hymn number, if you know it</label>
        <input id={ids.number} className="library__input" value={form.number} onChange={set('number')} autoComplete="off" />
        <label htmlFor={ids.edition}>Hymnbook or edition, if you know it</label>
        <input id={ids.edition} className="library__input" value={form.edition} onChange={set('edition')} autoComplete="off" />
        <label htmlFor={ids.tune}>Tune name or first line, if you know it</label>
        <input id={ids.tune} className="library__input" value={form.tune} onChange={set('tune')} autoComplete="off" />
        <label htmlFor={ids.where}>Where you saw it (book, page, app)</label>
        <input id={ids.where} className="library__input" value={form.where} onChange={set('where')} autoComplete="off" />
        <button type="submit" className="import__button">
          Save request on this device
        </button>
      </form>
      <p role="status" className="library__count">
        {message}
      </p>
      {saved.length > 0 ? (
        <>
          <h3 className="catalogue__heading">Your saved requests ({saved.length})</h3>
          <ul className="catalogue__list" role="list">
            {saved.map((r) => (
              <li key={r.id} className="catalogue__saved">
                <span>
                  {r.requestedTitle !== '' ? r.requestedTitle : 'No title'}
                  {r.requestedNumber !== null ? `, No. ${r.requestedNumber}` : ''} (not sent)
                </span>
                <button
                  type="button"
                  className="import__button"
                  aria-label={`Remove the saved request for ${r.requestedTitle !== '' ? r.requestedTitle : `number ${r.requestedNumber ?? ''}`}`}
                  onClick={() => setSaved(removeRequest(r.id))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <label htmlFor={ids.copy}>Request text to copy</label>
          <textarea id={ids.copy} className="library__input catalogue__text" readOnly rows={6} value={text} />
          <p>
            <button
              type="button"
              className="import__button"
              onClick={() => {
                const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard
                if (clip === undefined) {
                  setMessage('Copying is not available here. Select the text above and copy it.')
                  return
                }
                clip.writeText(text).then(
                  () => setMessage('Copied. Paste it into the feedback form.'),
                  () => setMessage('Copying was blocked. Select the text above and copy it.'),
                )
              }}
            >
              Copy request text
            </button>{' '}
            <a href={REQUEST_FORM_URL} target="_blank" rel="noopener noreferrer">
              Open the feedback form
            </a>{' '}
            <span className="guide__hint">(opens a website; needs internet)</span>
          </p>
        </>
      ) : null}
    </details>
  )
}

function HymnCatalogue({ beginLoad, importFailure = null, currentLabel = null }: HymnCatalogueProps): ReactElement {
  const inputId = useId()
  const helpId = useId()
  const editionId = useId()
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [edition, setEdition] = useState('')
  const [shown, setShown] = useState(CATALOGUE_PAGE_SIZE)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [failure, setFailure] = useState<{ hymnId: string; message: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadHymnCatalogue().then((r: CatalogueLoad) => {
      if (cancelled) return
      setLoaded(r.ok ? { state: 'ready', catalogue: r.catalogue, library: r.library } : { state: 'failed', message: r.message })
    })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const catalogue = loaded.state === 'ready' ? loaded.catalogue : null
  const results = useMemo(() => (catalogue === null ? [] : searchHymns(catalogue, query, { editionId: edition })), [catalogue, query, edition])

  // Only the press that set the busy state may clear it (a superseded press ending later must not).
  const lastPress = useRef(0)

  function open(result: SearchResult, entry: LibraryEntry): void {
    lastPress.current += 1
    const mine = lastPress.current
    const isMine = (): boolean => lastPress.current === mine
    setBusyId(result.hymn.id)
    setFailure(null)
    const pressed = beginLoad()
    fetchScoreFile(entry).then(
      (file) => {
        // A refused file leaves the previous score on screen; the app reports it (D-106).
        pressed.load(file, entry.id).then(
          () => {
            if (isMine()) setBusyId(null)
          },
          () => {
            if (isMine()) setBusyId(null)
          },
        )
      },
      (error: unknown) => {
        if (isMine()) setBusyId(null)
        if (!pressed.isCurrent()) return // something newer started; do not report over it
        setFailure({ hymnId: result.hymn.id, message: error instanceof Error ? error.message : 'Could not load this score.' })
      },
    )
  }

  return (
    <div className="library catalogue">
      <p className="guide__note">
        Preview. The numbers and editions below are <strong>demonstration data</strong>, not a real hymnbook. The hymns are the ones in the Music Practice
        Library. Searching happens on this device.
      </p>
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
      {loaded.state === 'ready' ? (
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
            aria-describedby={helpId}
            onChange={(event) => {
              setQuery(event.target.value)
              setShown(CATALOGUE_PAGE_SIZE)
            }}
          />
          <p id={helpId} className="guide__hint">
            Search by title, first line, number, tune, metre (such as 8.7.8.7), topic or language. A number alone lists the matches in every edition.
          </p>
          <label htmlFor={editionId} className="library__label">
            Edition
          </label>
          <select
            id={editionId}
            className="library__input"
            value={edition}
            onChange={(event) => {
              setEdition(event.target.value)
              setShown(CATALOGUE_PAGE_SIZE)
            }}
          >
            <option value="">All editions</option>
            {loaded.catalogue.editions.map((e) => (
              <option key={e.id} value={e.id}>
                {e.shortName}
                {e.demo === true ? ' (demonstration)' : ''}
              </option>
            ))}
          </select>
        </>
      ) : null}
      <p role="status" className="library__count">
        {loaded.state === 'loading' ? 'Loading the hymn catalogue…' : loaded.state === 'ready' ? countText(results.length) : ''}
      </p>
      {loaded.state === 'ready' && results.length === 0 ? (
        <p className="library__empty">No hymns match “{query.trim()}”. Try a title, a number or a tune name.</p>
      ) : null}
      {importFailure !== null ? (
        <div role="alert" className="library__error" data-testid="hymn-import-failure">
          <p>
            “{importFailure.fileLabel}” was not loaded. {importFailure.message}
          </p>
          <p>{importFailure.guidance}</p>
          <p>
            {currentLabel !== null ? `The score still loaded is “${currentLabel}”. It was not changed.` : 'No score is loaded.'}
          </p>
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
              catalogue={loaded.catalogue}
              library={loaded.library}
              busy={busyId === result.hymn.id}
              failure={failure !== null && failure.hymnId === result.hymn.id ? failure.message : null}
              onOpen={(entry) => open(result, entry)}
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
      <RequestForm />
    </div>
  )
}

export default HymnCatalogue
