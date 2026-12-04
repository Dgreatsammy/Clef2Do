import { useId, useState } from 'react'
import type { ReactElement } from 'react'
import { printScore } from '../../print/triggerPrint.ts'
import type { ViewPart } from '../../presentation/scoreViewModel.ts'

interface PrintControlsProps {
  parts: ViewPart[]
}

const ALL_PARTS = 'all'

function PrintControls({ parts }: PrintControlsProps): ReactElement {
  const ids = useId()
  const selectId = `${ids}-part`
  const hintId = `${ids}-hint`
  const [choice, setChoice] = useState(ALL_PARTS)
  // A new score may have other parts; an unknown choice falls back to all parts.
  const chosen = parts.find((part) => part.id === choice)
  const what = chosen === undefined ? 'all parts' : `the ${chosen.name} part only`

  return (
    <div className="tool print-controls no-print">
      <div className="tool__field">
        <label htmlFor={selectId}>Print</label>
        <select
          id={selectId}
          value={chosen === undefined ? ALL_PARTS : chosen.id}
          aria-describedby={hintId}
          onChange={(event) => setChoice(event.currentTarget.value)}
        >
          <option value={ALL_PARTS}>All parts</option>
          {parts.map((part) => (
            <option key={part.id} value={part.id}>
              {`${part.name} only`}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="pb-button"
        onClick={() => printScore(chosen === undefined ? null : chosen.id)}
      >
        Print / Save as PDF
      </button>
      <p id={hintId} className="tool__hint">
        Prints the title, key, time signature and {what}, in black and white.
      </p>
    </div>
  )
}

export default PrintControls
