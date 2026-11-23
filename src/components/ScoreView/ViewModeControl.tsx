import { useId } from 'react'
import type { ReactElement } from 'react'
import type { ViewMode } from '../../state/viewModePreference.ts'

interface ViewModeControlProps {
  value: ViewMode
  onChange: (mode: ViewMode) => void
}

const OPTIONS: { mode: ViewMode; label: string }[] = [
  { mode: 'solfa', label: 'Sol-fa' },
  { mode: 'both', label: 'Staff and sol-fa' },
  { mode: 'staff', label: 'Staff' },
]

function ViewModeControl({ value, onChange }: ViewModeControlProps): ReactElement {
  const name = useId()
  return (
    <fieldset className="tool notation-control view-mode-control no-print">
      <legend>View</legend>
      {OPTIONS.map((option) => (
        <label key={option.mode} className="notation-control__option">
          <input
            type="radio"
            name={name}
            value={option.mode}
            checked={value === option.mode}
            onChange={() => onChange(option.mode)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  )
}

export default ViewModeControl
