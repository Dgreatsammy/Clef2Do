import type { ReactElement } from 'react'
import { AUDIVERIS_RELEASES_URL, conversionHelpFor, errorTitle } from '../../state/importState.ts'
import type { ImportFailure, ImportSource } from '../../state/importState.ts'

interface ImportErrorBoxProps {
  error: ImportFailure
  sourceKind: ImportSource['kind']
  hasScore: boolean
}

function ImportErrorBox({ error, sourceKind, hasScore }: ImportErrorBoxProps): ReactElement {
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
          {help.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
          <p>
            <a href={AUDIVERIS_RELEASES_URL} target="_blank" rel="noopener noreferrer">
              Get Audiveris from its official download page
            </a>{' '}
            (opens in a new tab).
          </p>
        </>
      ) : null}
      {hasScore ? <p>The previous score is still shown.</p> : null}
    </div>
  )
}

export default ImportErrorBox
