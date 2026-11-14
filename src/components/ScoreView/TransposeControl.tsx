import { useId } from 'react'
import type { ReactElement } from 'react'
import type { ShiftOption } from '../../music/transpose.ts'
import { shiftLabel } from '../../presentation/scoreViewModel.ts'

interface TransposeControlProps {
  options: ShiftOption[]
  shift: number
  onChange: (shift: number) => void
}

function TransposeControl({ options, shift, onChange }: TransposeControlProps): ReactElement {
  const selectId = `${useId()}-key`
  const offered = options.filter((option) => option.available && option.key !== null)
  return (
    <div className="tool transpose-control no-print">
      <div className="tool__field">
        <label htmlFor={selectId}>Key</label>
        <select
          id={selectId}
          value={shift}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
        >
          {offered.map((option) => (
            <option key={option.shift} value={option.shift}>
              {option.key === null
                ? String(option.shift)
                : option.shift === 0
                  ? `${shiftLabel(0, option.key)} (original)`
                  : shiftLabel(option.shift, option.key)}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="pb-button"
        aria-disabled={shift === 0}
        onClick={() => {
          // aria-disabled (not disabled) keeps keyboard focus on the button after it resets the key.
          if (shift !== 0) onChange(0)
        }}
      >
        Original key
      </button>
    </div>
  )
}

export default TransposeControl
