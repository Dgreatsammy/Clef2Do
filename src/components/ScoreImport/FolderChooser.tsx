import { useRef, useState } from 'react'
import type { ChangeEvent, ReactElement } from 'react'
import { folderSupport, scanDirectoryHandle, scanFileList } from '../../import/folderScan.ts'
import type { DirectoryLike, FolderScan } from '../../import/folderScan.ts'

interface FolderChooserProps {
  busy: boolean
  onImportFile: (file: File) => void
  /** Injected by tests; the app uses the real window. */
  win?: Window
}

function sizeText(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function summary(scan: FolderScan): string {
  const n = scan.files.length
  if (n === 0 && scan.omitted === 0) return 'No .mxl, .musicxml or .xml files were found in that folder.'
  const found = n === 1 ? '1 file found.' : `${n} files found.`
  const more =
    scan.omitted > 0 || scan.stoppedEarly
      ? ' Some files were left out because the folder is very large or the files are over 20 MB. Choose a smaller folder to see them.'
      : ''
  return `${found}${more}`
}

/**
 * "Choose a folder": shown only where the browser can do it. The user picks one folder, the app lists the
 * MusicXML files inside it, and the user picks one to import. The app sees only that folder (D-091).
 */
function FolderChooser({ busy, onImportFile, win }: FolderChooserProps): ReactElement | null {
  const support = folderSupport(win ?? window)
  const dirInput = useRef<HTMLInputElement>(null)
  const [scan, setScan] = useState<FolderScan | null>(null)
  const [message, setMessage] = useState('')
  const [scanning, setScanning] = useState(false)

  if (support === null) return null

  async function choose(): Promise<void> {
    if (busy || scanning) return
    if (support === 'input-directory') {
      dirInput.current?.click()
      return
    }
    const picker = (win ?? window) as unknown as {
      showDirectoryPicker: (options: { mode: 'read' }) => Promise<DirectoryLike>
    }
    try {
      const handle = await picker.showDirectoryPicker({ mode: 'read' })
      setScanning(true)
      setMessage('Looking through the folder…')
      const result = await scanDirectoryHandle(handle)
      setScan(result)
      setMessage(summary(result))
    } catch (error) {
      // Closing the picker is not an error.
      if (error instanceof Error && error.name === 'AbortError') return
      setScan(null)
      setMessage('Clef2Do could not open that folder. Try “Browse files” instead.')
    } finally {
      setScanning(false)
    }
  }

  function handleDirChange(event: ChangeEvent<HTMLInputElement>): void {
    const input = event.currentTarget
    const list = Array.from(input.files ?? [])
    input.value = ''
    if (list.length === 0) return
    const result = scanFileList(list)
    setScan(result)
    setMessage(summary(result))
  }

  return (
    <div className="import__folder">
      <button
        type="button"
        className="import__button"
        aria-disabled={busy || scanning ? 'true' : undefined}
        onClick={() => void choose()}
      >
        Choose a folder
      </button>
      {support === 'input-directory' ? (
        <input
          ref={dirInput}
          className="import__folder-input"
          type="file"
          tabIndex={-1}
          aria-hidden="true"
          // Not a standard attribute, but every browser that offers folder choice reads it.
          {...({ webkitdirectory: '' } as Record<string, string>)}
          onChange={handleDirChange}
        />
      ) : null}
      <p className="import__hint">
        Clef2Do sees only the folder you choose, and only to list music files in it. Nothing is uploaded. Any .xml file is listed, but one that is not MusicXML will fail to import.
      </p>
      <p className="import__hint" role="status">
        {message}
      </p>
      {scan !== null && scan.files.length > 0 ? (
        <ul className="import__folder-list" role="list">
          {scan.files.map((entry) => (
            <li key={entry.path}>
              <button
                type="button"
                className="import__button import__folder-item"
                aria-disabled={busy ? 'true' : undefined}
                onClick={() => {
                  if (!busy) onImportFile(entry.file)
                }}
              >
                {entry.path} <span className="import__folder-size">({sizeText(entry.file.size)})</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

export default FolderChooser
