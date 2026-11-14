import type { ReactElement } from 'react'
import { errorTitle } from '../../state/importState.ts'
import type { ImportFailure, ImportSource } from '../../state/importState.ts'

interface ImportErrorBoxProps {
  error: ImportFailure
  sourceKind: ImportSource['kind']
  hasScore: boolean
}

function ImportErrorBox({ error, sourceKind, hasScore }: ImportErrorBoxProps): ReactElement {
  return (
    <div className="import__error" role="alert">
      <p className="import__error-title">{errorTitle(sourceKind)}</p>
      <p>{error.message}</p>
      <p className="import__error-next">
        <strong>Next step:</strong> {error.guidance}
      </p>
      {hasScore ? <p>The previous score is still shown.</p> : null}
    </div>
  )
}

export default ImportErrorBox
