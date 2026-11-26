import { useEffect, useId, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchScoreFile, loadCatalogue } from '../../library/libraryClient.ts'
import type { LibraryEntry } from '../../library/libraryTypes.ts'
import { searchCatalogue } from '../../library/search.ts'

export const PAGE_SIZE = 8
const INTERNET_NOTE = '(opens a website; needs internet)'

interface MusicLibraryProps {
  onImportFile: (file: File) => void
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
        <dt>Composer</dt>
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

function MusicLibrary({ onImportFile }: MusicLibraryProps): ReactElement {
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

  function choose(entry: LibraryEntry): void {
    setBusyId(entry.id)
    setFailure(null)
    setAction(`Loading ${entry.title}…`)
    fetchScoreFile(entry).then(
      (file) => {
        setBusyId(null)
        setAction(`Loaded ${entry.title}.`)
        onImportFile(file)
      },
      (error: unknown) => {
        setBusyId(null)
        setAction('')
        setFailure({ id: entry.id, message: error instanceof Error ? error.message : 'Could not load this score.' })
      },
    )
  }

  return (
    <div className="library">
      <label htmlFor={inputId} className="library__label">
        Search the music library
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
      <p role="status" className="library__count">
        {loaded.state === 'loading' ? 'Loading the library…' : loaded.state === 'ready' ? countText(results.length) : ''}
      </p>
      <p role="status" className="library__action">
        {action}
      </p>
      {loaded.state === 'ready' && results.length === 0 ? (
        <p className="library__empty">No scores match “{query.trim()}”. Try a shorter word, or a composer or category.</p>
      ) : null}
      <ul className="library__results" role="list">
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
            {failure !== null && failure.id === entry.id ? (
              <p role="alert" className="library__error">
                {failure.message}
              </p>
            ) : null}
            <ScoreDetails entry={entry} />
          </li>
        ))}
      </ul>
      {results.length > shown ? (
        <button type="button" className="import__button" onClick={() => setShown((n) => n + PAGE_SIZE)}>
          Show more ({results.length - shown} left)
        </button>
      ) : null}
    </div>
  )
}

export default MusicLibrary
