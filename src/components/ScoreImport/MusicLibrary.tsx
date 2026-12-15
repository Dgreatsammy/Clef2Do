import { useEffect, useId, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchScoreFile, loadCatalogue } from '../../library/libraryClient.ts'
import type { LibraryEntry } from '../../library/libraryTypes.ts'
import { searchCatalogue } from '../../library/search.ts'
import type { ImportSource } from '../../state/importState.ts'

export const PAGE_SIZE = 8
const INTERNET_NOTE = '(opens a website; needs internet)'

interface MusicLibraryProps {
  onImportFile: (file: File, libraryId?: string) => void
  /** True while the results are folded into the "Loaded: ..." line, so the guide can stay short. */
  onCompactChange?: (compact: boolean) => void
  /**
   * The source of the score now on screen. A library failure is about the score shown when it
   * happened; once a different score loads (from a sample, a file or the library) the failure is obsolete.
   */
  loadedSource?: ImportSource | null
}

type Loaded =
  | { state: 'loading' }
  | { state: 'ready'; entries: LibraryEntry[] }
  | { state: 'failed'; message: string }

function countText(n: number): string {
  return n === 1 ? '1 score found' : `${n} scores found`
}

function ScoreDetails({ entry }: { entry: LibraryEntry }): ReactElement {
  const { source } = entry
  return (
    <details className="library__details">
      <summary>About this score</summary>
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
    </details>
  )
}

function MusicLibrary({ onImportFile, onCompactChange, loadedSource = null }: MusicLibraryProps): ReactElement {
  const inputId = useId()
  const helpId = useId()
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [action, setAction] = useState('')
  const [failure, setFailure] = useState<{ id: string; message: string; during: ImportSource | null } | null>(null)
  // After a library score loads, the results fold into one line so the score and the playback
  // controls stay close to the top. The search box stays; typing or "Show results" unfolds them.
  const [loadedTitle, setLoadedTitle] = useState<string | null>(null)
  const [folded, setFolded] = useState(false)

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

  useEffect(() => {
    onCompactChange?.(folded)
    return () => onCompactChange?.(false)
  }, [folded, onCompactChange])

  // The failure message is relevant only while the score on screen is the one that was shown when it failed.
  const visibleFailure = failure !== null && failure.during === loadedSource ? failure : null
  const entries = loaded.state === 'ready' ? loaded.entries : null
  const results = useMemo(() => (entries === null ? [] : searchCatalogue(entries, query)), [entries, query])

  function choose(entry: LibraryEntry): void {
    setBusyId(entry.id)
    setFailure(null)
    setAction(`Loading ${entry.title}…`)
    fetchScoreFile(entry).then(
      (file) => {
        setBusyId(null)
        setAction(`Loaded ${entry.title}.`)
        setLoadedTitle(entry.title)
        setFolded(true)
        onImportFile(file, entry.id)
      },
      (error: unknown) => {
        setBusyId(null)
        setAction('')
        setFailure({ id: entry.id, message: error instanceof Error ? error.message : 'Could not load this score.', during: loadedSource })
      },
    )
  }

  if (loaded.state === 'ready' && loaded.entries.length === 0) {
    return (
      <div className="library">
        <p className="library__empty">
          No scores are in the library right now. Use “Browse files” above to open a MusicXML or MXL file from your device.
        </p>
      </div>
    )
  }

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
          setFolded(false)
        }}
      />
      <p id={helpId} className={folded ? 'guide__hint sr-only' : 'guide__hint'}>
        Search by title, alternative title, composer, words, tune name or category. Searching happens on this device.
      </p>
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
      <p role="status" className={folded ? 'library__count sr-only' : 'library__count'}>
        {loaded.state === 'loading' ? 'Loading the library…' : loaded.state === 'ready' ? countText(results.length) : ''}
      </p>
      <p role="status" className={folded ? 'library__action sr-only' : 'library__action'}>
        {action}
      </p>
      {folded && loadedTitle !== null ? (
        <p className="library__loaded">
          Loaded: {loadedTitle} ·{' '}
          <button type="button" className="import__button library__show" onClick={() => setFolded(false)}>
            Show results
          </button>
        </p>
      ) : null}
      {loaded.state === 'ready' && results.length === 0 && !folded ? (
        <p className="library__empty">No scores match “{query.trim()}”. Try a shorter word, or a composer or category.</p>
      ) : null}
      <ul className="library__results" role="list" hidden={folded}>
        {results.slice(0, shown).map((entry) => (
          <li key={entry.id} className="library__card">
            <h4 className="library__title">{entry.title}</h4>
            <p className="library__meta">{entry.composer}</p>
            <p className="library__meta">
              Key: {entry.key}. Format: {entry.format}. Category: {entry.category.join(', ')}.
            </p>
            <p className="library__meta">Source: {entry.source.name}, {entry.source.licence.replace(/ 1\.0$/, '')}</p>
            <button
              type="button"
              className="import__button library__load"
              aria-label={`Load ${entry.title} into Clef2Do`}
              disabled={busyId === entry.id}
              onClick={() => choose(entry)}
            >
              {busyId === entry.id ? 'Loading…' : 'Load into Clef2Do'}
            </button>
            {visibleFailure !== null && visibleFailure.id === entry.id ? (
              <p role="alert" className="library__error">
                {visibleFailure.message}
              </p>
            ) : null}
            <ScoreDetails entry={entry} />
          </li>
        ))}
      </ul>
      {results.length > shown && !folded ? (
        <button type="button" className="import__button" onClick={() => setShown((n) => n + PAGE_SIZE)}>
          Show more ({results.length - shown} left)
        </button>
      ) : null}
    </div>
  )
}

export default MusicLibrary
