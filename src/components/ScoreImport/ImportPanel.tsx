import { useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, MouseEvent, ReactElement } from 'react'
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts'
import { liveStatusText } from '../../state/importState.ts'
import type { ImportSource, ImportState } from '../../state/importState.ts'
import ImportErrorBox from './ImportErrorBox.tsx'
import { ACCEPT } from './importAccept.ts'
import FolderChooser from './FolderChooser.tsx'
import SavedScores, { SAVED_PRIVACY_TEXT } from './SavedScores.tsx'
import type { SavedScoresApi } from '../../state/useSavedScores.ts'
import { IMPORT_LABEL, SUPPORTED_EXTENSIONS } from './musicSources.ts'

/** A step such as "Reading the parts (3 of 12)…" split into the phase, its count and the rest. */
const COUNTED_STEP = /^(.*?)( \(\d+ of \d+\))(.*)$/

const SUPPORTED_LIST = SUPPORTED_EXTENSIONS.join(', ').replace(/, ([^,]*)$/, ' or $1')

interface ImportPanelProps {
  status: ImportState['status']
  source: ImportState['source']
  error: ImportState['error']
  hasScore: boolean
  /** The step a long import is on, shown beside "Loading…"; null when there is none. */
  progress?: string | null
  /** Plain-language notes about how the score now on screen was read (an unreadable text encoding). */
  warnings?: string[] | undefined
  /** The source of the score now on screen (not the one that failed). */
  shownSource?: ImportSource | null
  onImportFile: (file: File) => void
  onImportSample: (name: string, displayName: string) => void
  /** Saved scores on this device (D-100). Absent in tests that do not use them. */
  saved?: SavedScoresApi
  onOpenSaved?: (id: string) => void
  /** Hands the owner a function that opens this panel's file chooser (the floating toolbar, D-059). */
  onRegisterOpenImport?: (open: (() => void) | null) => void
}

function ImportPanel(props: ImportPanelProps): ReactElement {
  const { status, source, error, hasScore, progress = null, warnings, shownSource = null, onImportFile, onImportSample, onRegisterOpenImport, saved, onOpenSaved } = props
  const inputId = useId()
  const [dragging, setDragging] = useState(false)
  const [dropNote, setDropNote] = useState('')
  // dragenter/dragleave fire for every child element, so count them instead of trusting
  // relatedTarget (which is null in Safari).
  const dragDepth = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const browseButton = useRef<HTMLButtonElement>(null)
  const statusRef = useRef<HTMLDivElement>(null)
  const busy = status === 'loading'
  const counted = busy && progress !== null ? COUNTED_STEP.exec(progress) : null

  // Controls use aria-disabled, not disabled, so keyboard focus is not lost while loading.
  function handleInputClick(event: MouseEvent<HTMLInputElement>): void {
    if (busy) event.preventDefault()
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    // Read the files synchronously, then reset so the same file can be chosen again.
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (file === undefined || busy) return
    setDropNote('')
    onImportFile(file)
    // A file chosen from the floating toolbar may be imported while the status is scrolled out of
    // view; bring it (and the error box below it) back so the progress or error message is seen.
    const status = statusRef.current
    const rect = status?.getBoundingClientRect()
    if (rect !== undefined && (rect.bottom < 0 || rect.top > window.innerHeight * 0.6)) {
      status?.scrollIntoView?.({ block: 'start' })
    }
  }

  // Opens the one existing file input from the toolbar click, so the native chooser is allowed.
  // No second input and no second import path: the chosen file reaches handleChange.
  const busyRef = useRef(busy)
  useEffect(() => {
    busyRef.current = busy
  })
  useEffect(() => {
    if (onRegisterOpenImport === undefined) return
    onRegisterOpenImport(() => {
      const input = fileInput.current
      if (input === null || busyRef.current) return
      try {
        input.click()
      } catch {
        browseButton.current?.scrollIntoView?.({ block: 'center' })
        browseButton.current?.focus()
      }
    })
    return () => onRegisterOpenImport(null)
  }, [onRegisterOpenImport])

  function handleSampleClick(name: string, displayName: string): void {
    if (busy) return
    setDropNote('')
    onImportSample(name, displayName)
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    dragDepth.current += 1
    if (!busy) setDragging(true)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    if (!busy) setDragging(true)
  }

  function handleDragLeave(): void {
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    const files = Array.from(event.dataTransfer.files)
    const first = files[0]
    if (busy) {
      setDropNote('An import is already in progress.')
      return
    }
    if (first === undefined) {
      setDropNote('No file was dropped. Drop a MusicXML file here.')
      return
    }
    setDropNote(
      files.length > 1 ? `Only one file is imported at a time, so only ${first.name} was imported.` : '',
    )
    onImportFile(first)
  }

  return (
    <section className="import" aria-labelledby="import-title">
      <h2 id="import-title">Import a score</h2>

      <div
        className={dragging ? 'import__zone import__zone--active' : 'import__zone'}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <button
          type="button"
          className="import__browse"
          ref={browseButton}
          aria-describedby={inputId}
          aria-disabled={busy ? 'true' : undefined}
          onClick={() => {
            if (!busy) fileInput.current?.click()
          }}
        >
          {IMPORT_LABEL}
        </button>
        <p id={inputId} className="import__label">
          Choose a MusicXML file ({SUPPORTED_LIST}) from this device.
        </p>
        <input
          ref={fileInput}
          className="import__file"
          type="file"
          accept={ACCEPT}
          tabIndex={-1}
          aria-hidden="true"
          onClick={handleInputClick}
          onChange={handleChange}
        />
        <FolderChooser busy={busy} onImportFile={onImportFile} />
        <p className="import__hint">Or drop one file here. Your file stays on this device.</p>
        {saved !== undefined ? <p className="import__hint">{SAVED_PRIVACY_TEXT}</p> : null}
      </div>

      <div className="import__samples">
        <h3>Try a sample</h3>
        <ul className="import__sample-list" role="list">
          {SAMPLE_CATALOGUE.map((entry) => (
            <li key={entry.name}>
              <button
                type="button"
                className="import__button"
                aria-disabled={busy ? 'true' : undefined}
                onClick={() => handleSampleClick(entry.name, entry.displayName)}
              >
                {entry.displayName}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {saved !== undefined && onOpenSaved !== undefined ? <SavedScores saved={saved} busy={busy} onOpen={onOpenSaved} /> : null}

      <div ref={statusRef} className="import__status" aria-live="polite">
        {counted === null ? (
          <p>{liveStatusText(status, source, progress)}</p>
        ) : (
          // The count changes with every part: it is shown, but hidden from the live region, so a screen reader hears the phase once.
          <p>
            {liveStatusText(status, source, counted[1])}
            <span aria-hidden="true">{counted[2]}</span>
            {counted[3]}
          </p>
        )}
        {busy ? <progress className="import__progress" aria-label="Importing the score" /> : null}
        {dropNote !== '' ? <p>{dropNote}</p> : null}
        {status === 'loaded' && warnings !== undefined
          ? warnings.map((text) => (
              <p key={text} className="import__warning" data-testid="import-warning">
                {text}
              </p>
            ))
          : null}
        {saved?.notice?.kind === 'saved' ? (
          <p className="saved__notice">
            Saved on this device.{' '}
            <button
              type="button"
              className="saved__link"
              aria-label={`Remove saved score ${saved.notice.name}`}
              onClick={() => {
                if (saved.notice?.kind === 'saved') void saved.remove(saved.notice.id)
              }}
            >
              Remove
            </button>
          </p>
        ) : null}
        {saved?.notice?.kind === 'failed' ? <p className="saved__notice">{saved.notice.text}</p> : null}
      </div>

      {error !== null && status === 'error' ? (
        <ImportErrorBox
          error={error}
          sourceKind={source?.kind ?? 'file'}
          hasScore={hasScore}
          failed={source}
          shown={shownSource}
          onRetry={onImportFile}
        />
      ) : null}
      {error !== null && status === 'error' && saved !== undefined && source?.savedId !== undefined ? (
        <p className="import__hint">
          This file was opened from the saved list.{' '}
          <button
            type="button"
            className="import__button"
            aria-label={`Remove saved score ${source.label}`}
            onClick={() => {
              if (source.savedId !== undefined) void saved.remove(source.savedId)
            }}
          >
            Remove it from this device
          </button>
        </p>
      ) : null}

      <p className="import__hint no-print">
        No file yet? <a href="#/find">Find a Score</a>, browse <a href="#/hymns">Hymns</a>, or read <a href="#/help">Help</a>.
      </p>
    </section>
  )
}

export default ImportPanel
