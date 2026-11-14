import type { ReactElement } from 'react'
import type { ImportFailure } from '../../state/importState.ts'

interface ImportErrorProps {
  error: ImportFailure
  hasScore: boolean
}

function ImportError({ error, hasScore }: ImportErrorProps): ReactElement {
  return (
    <div className="import__error" role="alert">
      <p className="import__error-title">This file could not be imported.</p>
      <p>{error.message}</p>
      <p className="import__error-next">
        <strong>Next step:</strong> {error.guidance}
      </p>
      {hasScore ? <p>The score you imported earlier is still shown below.</p> : null}
    </div>
  )
}

export default ImportError
