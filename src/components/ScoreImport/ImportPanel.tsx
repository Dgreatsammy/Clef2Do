import { useId, useState } from 'react'
import type { ChangeEvent, DragEvent, ReactElement } from 'react'
import { SAMPLE_CATALOGUE } from '../../import/samples/catalogue.ts'
import type { ImportState } from '../../state/importState.ts'
import ImportError from './ImportError.tsx'

const ACCEPT =
  '.mxl,.musicxml,.xml,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml,application/xml,text/xml'

interface ImportPanelProps {
  status: ImportState['status']
  source: ImportState['source']
  error: ImportState['error']
  hasScore: boolean
  onImportFile: (file: File) => void
  onImportSample: (name: string, displayName: string) => void
}

function statusText(props: ImportPanelProps): string {
  const label = props.source?.label ?? 'score'
  switch (props.status) {
    case 'loading':
      return `Loading ${label}…`
    case 'loaded':
      return `Loaded ${label}.`
    case 'error':
      return props.hasScore
        ? `Could not import ${label}. The previous score is still shown.`
        : `Could not import ${label}.`
    case 'idle':
      return 'Choose a file or a sample to begin.'
  }
}

function ImportPanel(props: ImportPanelProps): ReactElement {
  const { status, error, hasScore, onImportFile, onImportSample } = props
  const inputId = useId()
  const [dragging, setDragging] = useState(false)
  const [dropNote, setDropNote] = useState('')
  const busy = status === 'loading'

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    // Read the files synchronously, then reset so the same file can be chosen again.
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    setDropNote('')
    if (file !== undefined && !busy) onImportFile(file)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    if (!busy) setDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>): void {
    const next = event.nativeEvent.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    setDragging(false)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    setDragging(false)
    const files = Array.from(event.dataTransfer.files)
    const first = files[0]
    if (busy || first === undefined) return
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
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <label htmlFor={inputId} className="import__label">
          Choose a MusicXML file (.mxl, .musicxml or .xml)
        </label>
        <input
          id={inputId}
          className="import__file"
          type="file"
          accept={ACCEPT}
          disabled={busy}
          onChange={handleChange}
        />
        <p className="import__hint">Or drop one file here. Your file stays on this device.</p>
      </div>

      <div className="import__samples">
        <h3>Try a sample</h3>
        <ul className="import__sample-list">
          {SAMPLE_CATALOGUE.map((entry) => (
            <li key={entry.name}>
              <button
                type="button"
                className="import__button"
                disabled={busy}
                onClick={() => onImportSample(entry.name, entry.displayName)}
              >
                {entry.displayName}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="import__status" aria-live="polite">
        <p>{statusText(props)}</p>
        {dropNote !== '' ? <p>{dropNote}</p> : null}
      </div>

      {error !== null && status === 'error' ? <ImportError error={error} hasScore={hasScore} /> : null}
    </section>
  )
}

export default ImportPanel
