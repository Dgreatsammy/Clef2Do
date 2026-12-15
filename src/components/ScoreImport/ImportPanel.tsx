import { useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, MouseEvent, ReactElement } from 'react'
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts'
import { liveStatusText } from '../../state/importState.ts'
import type { ImportSource, ImportState } from '../../state/importState.ts'
import ImportErrorBox from './ImportErrorBox.tsx'
import FindMusicGuide from './FindMusicGuide.tsx'
import { ACCEPT } from './importAccept.ts'
import FolderChooser from './FolderChooser.tsx'
import SavedScores, { SAVED_PRIVACY_TEXT } from './SavedScores.tsx'
import type { SavedScoresApi } from '../../state/useSavedScores.ts'
import { IMPORT_LABEL, SUPPORTED_EXTENSIONS } from './musicSources.ts'

const SUPPORTED_LIST = SUPPORTED_EXTENSIONS.join(', ').replace(/, ([^,]*)$/, ' or $1')

interface ImportPanelProps {
  status: ImportState['status']
  source: ImportState['source']
  error: ImportState['error']
  hasScore: boolean
  /** The source of the score now on screen (not the one that failed). */
  shownSource?: ImportSource | null
  onImportFile: (file: File) => void
  /** Library loads. They are not kept on this device (D-100). Defaults to onImportFile when absent. */
  onImportLibraryFile?: (file: File, libraryId: string) => void
  onImportSample: (name: string, displayName: string) => void
  /** Saved scores on this device (D-100). Absent in tests that do not use them. */
  saved?: SavedScoresApi
  onOpenSaved?: (id: string) => void
  /** Hands the owner a function that opens this panel's file chooser (the floating toolbar, D-059). */
  onRegisterOpenImport?: (open: (() => void) | null) => void
}

function ImportPanel(props: ImportPanelProps): ReactElement {
  const { status, source, error, hasScore, shownSource = null, onImportFile, onImportLibraryFile, onImportSample, onRegisterOpenImport, saved, onOpenSaved } = props
  const inputId = useId()
  const [dragging, setDragging] = useState(false)
  const [dropNote, setDropNote] = useState('')
  // dragenter/dragleave fire for every child element, so count them instead of trusting
  // relatedTarget (which is null in Safari).
  const dragDepth = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const browseButton = useRef<HTMLButtonElement>(null)
  const guideRef = useRef<HTMLDetailsElement>(null)
  const statusRef = useRef<HTMLDivElement>(null)
  // Open for a first-time visitor with no score; closed once a score is loaded from a file or sample.
  // A score loaded from the library keeps it open (D-088), so the user can keep searching. After the
  // user opens or closes it themselves, it is never changed automatically again in this visit.
  const [guideOpen, setGuideOpen] = useState(!hasScore)
  const guideTouched = useRef(false)
  useEffect(() => {
    if (hasScore && !guideTouched.current) setGuideOpen(false)
  }, [hasScore])
  const busy = status === 'loading'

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

  function goToImport(): void {
    const button = browseButton.current
    if (button === null) return
    button.scrollIntoView?.({ block: 'center' })
    button.focus()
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

  function openGuide(): void {
    guideTouched.current = true
    setGuideOpen(true)
    guideRef.current?.scrollIntoView?.({ block: 'start' })
  }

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
        <p>{liveStatusText(status, source)}</p>
        {dropNote !== '' ? <p>{dropNote}</p> : null}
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
          onOpenGuide={openGuide}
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

      <FindMusicGuide
        open={guideOpen}
        detailsRef={guideRef}
        onToggle={setGuideOpen}
        onUserToggle={() => {
          guideTouched.current = true
        }}
        onGoToImport={goToImport}
        loadedSource={shownSource}
        onImportFile={(file, libraryId) => {
          guideTouched.current = true
          if (libraryId !== undefined && onImportLibraryFile !== undefined) onImportLibraryFile(file, libraryId)
          else onImportFile(file)
        }}
      />
    </section>
  )
}

export default ImportPanel
