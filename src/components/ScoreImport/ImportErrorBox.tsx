import type { ReactElement } from 'react'
import { AUDIVERIS_RELEASES_URL, conversionHelpFor, errorTitle, failedSourceNotice, previousScoreNotice } from '../../state/importState.ts'
import type { ImportFailure, ImportSource } from '../../state/importState.ts'

interface ImportErrorBoxProps {
  error: ImportFailure
  sourceKind: ImportSource['kind']
  hasScore: boolean
  /** The file or sample that failed, and the one whose score is still on screen; both are named so they cannot be mixed up. */
  failed?: ImportSource | null
  shown?: ImportSource | null
  /** Imports the failed file again. Offered only for a file the user chose from this device. */
  onRetry?: (file: File) => void
}

function ImportErrorBox({ error, sourceKind, hasScore, failed = null, shown = null, onRetry }: ImportErrorBoxProps): ReactElement {
  const help = conversionHelpFor(error.code)
  return (
    <div className="import__error" role="alert">
      <p className="import__error-title">{errorTitle(sourceKind)}</p>
      <p>{error.message}</p>
      <p className="import__error-next">
        <strong>Next step:</strong> {error.guidance}
      </p>
      {help !== null ? (
        <>
          <ol className="import__error-steps">
            {help.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {help.notes.length > 0 ? (
            <details className="import__error-more">
              <summary>Read more</summary>
              {help.notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </details>
          ) : null}
          <p>
            <a href={AUDIVERIS_RELEASES_URL} target="_blank" rel="noopener noreferrer">
              Get Audiveris from its official download page
            </a>{' '}
            (opens in a new tab).
          </p>
        </>
      ) : null}
      {error.code === 'FILE_PDF_NOT_SUPPORTED' || error.code === 'FILE_UNSUPPORTED_EXTENSION' ? (
        <p>
          <a href="#/help">Open Help</a> to see where to get MusicXML files and how to convert a PDF.
        </p>
      ) : null}
      {onRetry !== undefined && failed?.file !== undefined && failed.libraryId === undefined && failed.savedId === undefined ? (
        <p>
          <button type="button" className="import__button" onClick={() => onRetry(failed.file as File)}>
            Try this file again
          </button>{' '}
          Or choose another file with “Browse files”.
        </p>
      ) : null}
      {hasScore ? (
        <p data-testid="previous-score-notice">{previousScoreNotice(failed, shown) ?? 'The previous score is still shown.'}</p>
      ) : failedSourceNotice(failed) !== null ? (
        <p data-testid="failed-file-notice">{failedSourceNotice(failed)}</p>
      ) : null}
    </div>
  )
}

export default ImportErrorBox
