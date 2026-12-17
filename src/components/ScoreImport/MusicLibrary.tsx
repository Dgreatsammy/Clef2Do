import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchScoreFile, loadCatalogue } from '../../library/libraryClient.ts'
import type { LibraryEntry } from '../../library/libraryTypes.ts'
import { searchCatalogue } from '../../library/search.ts'

export const PAGE_SIZE = 8
const INTERNET_NOTE = '(opens a website; needs internet)'

/** A library load that reached the importer and was refused, so the file itself is the problem (D-106). */
export interface LibraryImportFailure {
  libraryId: string
  fileLabel: string
  message: string
  guidance: string
}

/** A library load whose ticket was taken when the user pressed the button, before the file was fetched (D-106). */
export interface LibraryLoad {
  /** False once the user or a link started something newer; the press is then stale and must change nothing. */
  isCurrent: () => boolean
  /** Imports the fetched file. Resolves false, doing nothing, if the press is stale. */
  load: (file: File, libraryId: string) => Promise<boolean>
}

interface MusicLibraryProps {
  /**
   * Called when the user presses "Load into Clef2Do". It imports the file as before (not saved on this device,
   * D-100) and resolves true when the score is now on screen. Showing the Practise page is the caller's job.
   */
  beginLoad: () => LibraryLoad
  /** The name of the score on screen, or null. A load replaces it, so the page says so. */
  currentLabel?: string | null
  /** Set when the last library load was refused by the importer. The score on screen is still the previous one. */
  importFailure?: LibraryImportFailure | null
}

type Loaded =
  | { state: 'loading' }
  | { state: 'ready'; entries: LibraryEntry[] }
  | { state: 'failed'; message: string }

function countText(n: number): string {
  return n === 1 ? '1 score found' : `${n} scores found`
}

function SourceDetails({ entry }: { entry: LibraryEntry }): ReactElement {
  const { source } = entry
  return (
    <li className="library__source">
      <h3 className="library__title">{entry.title}</h3>
      <dl className="library__facts">
        <dt>Credits in the file</dt>
        <dd>{entry.composer}</dd>
        {entry.lyricist !== null ? (
          <>
            <dt>Words</dt>
            <dd>{entry.lyricist}</dd>
          </>
        ) : null}
        <dt>Source</dt>
        <dd>{source.name}</dd>
        <dt>Licence</dt>
        <dd>
          <a href={source.licenceUrl} target="_blank" rel="noopener noreferrer">
            {source.licence}
          </a>
        </dd>
        <dt>Attribution</dt>
        <dd>{source.attribution}</dd>
        <dt>Commit</dt>
        <dd>{source.commit}</dd>
        <dt>Path</dt>
        <dd>{source.path}</dd>
      </dl>
      <p>
        <a href={source.permalink} target="_blank" rel="noopener noreferrer">
          View original file
        </a>{' '}
        <span className="guide__hint">{INTERNET_NOTE}</span>
      </p>
    </li>
  )
}

function MusicLibrary({ beginLoad, currentLabel = null, importFailure = null }: MusicLibraryProps): ReactElement {
  const inputId = useId()
  const helpId = useId()
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [action, setAction] = useState('')
  const [failure, setFailure] = useState<{ id: string; message: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    loadCatalogue().then(
      (catalogue) => {
        if (!cancelled) setLoaded({ state: 'ready', entries: catalogue.entries })
      },
      (error: unknown) => {
        if (!cancelled) setLoaded({ state: 'failed', message: error instanceof Error ? error.message : 'Could not load the music library.' })
      },
    )
    return () => {
      cancelled = true
    }
  }, [attempt])

  const entries = loaded.state === 'ready' ? loaded.entries : null
  const results = useMemo(() => (entries === null ? [] : searchCatalogue(entries, query)), [entries, query])

  // Only the press that set the busy state may clear it: a superseded press ending later leaves the current one's
  // Loading indicator and action text alone.
  const lastPress = useRef(0)

  function choose(entry: LibraryEntry): void {
    lastPress.current += 1
    const mine = lastPress.current
    const isMine = (): boolean => lastPress.current === mine
    setBusyId(entry.id)
    setFailure(null)
    setAction(`Loading ${entry.title}…`)
    const pressed = beginLoad()
    fetchScoreFile(entry).then(
      (file) => {
        // The importer decides: a refused file leaves the previous score on screen and is reported by the app.
        pressed.load(file, entry.id).then(
          (ok) => {
            if (!isMine()) return
            setBusyId(null)
            setAction(ok ? `Loaded ${entry.title}.` : '')
          },
          () => {
            if (!isMine()) return
            setBusyId(null)
            setAction('')
          },
        )
      },
      (error: unknown) => {
        if (isMine()) {
          setBusyId(null)
          setAction('')
        }
        if (!pressed.isCurrent()) return // something newer started; do not report over it
        setFailure({ id: entry.id, message: error instanceof Error ? error.message : 'Could not load this score.' })
      },
    )
  }

  if (loaded.state === 'ready' && loaded.entries.length === 0) {
    return (
      <div className="library">
        <p className="library__empty">
          No scores are in the library right now. Use “Browse files” on the Practise page to open a MusicXML or MXL file from your device.
        </p>
      </div>
    )
  }

  const failedEntry =
    importFailure === null || entries === null ? undefined : entries.find((candidate) => candidate.id === importFailure.libraryId)

  return (
    <div className="library">
      <label htmlFor={inputId} className="library__label">
        Search the Music Practice Library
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
          setShown(PAGE_SIZE)
        }}
      />
      <p id={helpId} className="guide__hint">
        Search by title, alternative title, composer, words, tune name or category. Searching happens on this device.
      </p>
      {currentLabel !== null ? (
        <p className="library__hint" data-testid="replace-hint">
          Loading a score replaces the one on screen (“{currentLabel}”). Nothing is loaded until you press a button.
        </p>
      ) : null}
      {loaded.state === 'failed' ? (
        <div role="alert" className="library__error">
          <p>{loaded.message}</p>
          <button type="button" className="import__button" onClick={() => {
              setLoaded({ state: 'loading' })
              setAttempt((n) => n + 1)
            }}>
            Try again
          </button>
        </div>
      ) : null}
      {importFailure !== null ? (
        <div role="alert" className="library__error" data-testid="library-import-failure">
          <p>
            “{importFailure.fileLabel}” was not loaded. {importFailure.message}
          </p>
          <p>{importFailure.guidance}</p>
          <p>
            {currentLabel !== null
              ? `The score still loaded is “${currentLabel}”. It was not changed.`
              : 'No score is loaded.'}
          </p>
          {failedEntry !== undefined ? (
            <button
              type="button"
              className="import__button"
              disabled={busyId !== null}
              onClick={() => choose(failedEntry)}
            >
              Try again
            </button>
          ) : null}
        </div>
      ) : null}
      <p role="status" className="library__count">
        {loaded.state === 'loading' ? 'Loading the library…' : loaded.state === 'ready' ? countText(results.length) : ''}
      </p>
      <p role="status" className="library__action">
        {action}
      </p>
      {loaded.state === 'ready' && results.length === 0 ? (
        <p className="library__empty">No scores match “{query.trim()}”. Try a shorter word, or a composer or category.</p>
      ) : null}
      <h2 className="sr-only">Scores in the library</h2>
      <ul className="library__results" role="list">
        {results.slice(0, shown).map((entry) => (
          <li key={entry.id} className="library__card">
            <h3 className="library__title">{entry.title}</h3>
            <button
              type="button"
              className="import__button library__load"
              aria-label={`Load ${entry.title} into Clef2Do`}
              disabled={busyId === entry.id}
              onClick={() => choose(entry)}
            >
              {busyId === entry.id ? 'Loading…' : 'Load into Clef2Do'}
            </button>
            {failure !== null && failure.id === entry.id ? (
              <p role="alert" className="library__error">
                {failure.message}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      {results.length > shown ? (
        <button type="button" className="import__button" onClick={() => setShown((n) => n + PAGE_SIZE)}>
          Show more ({results.length - shown} left)
        </button>
      ) : null}
      {entries !== null ? (
        <details className="library__sources">
          <summary>Sources and licences</summary>
          <h2 className="sr-only">Sources and licences of the library scores</h2>
          <p>
            The library holds a small set of hymns and carols that are in the public domain or shared under CC0 or CC BY
            3.0, which allow copying and sharing. Each one was checked to open and play in Clef2Do. Some are simple
            piano arrangements, not four-part choir scores. Scores are fetched only when you choose them and work
            offline after that.
          </p>
          <ul className="library__sources-list" role="list">
            {entries.map((entry) => (
              <SourceDetails key={entry.id} entry={entry} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

export default MusicLibrary
