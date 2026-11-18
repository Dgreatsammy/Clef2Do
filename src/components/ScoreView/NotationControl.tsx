import { useId } from 'react'
import type { ReactElement } from 'react'
import type { NotationStyle } from '../../presentation/compactNotation.ts'

interface NotationControlProps {
  value: NotationStyle
  onChange: (style: NotationStyle) => void
}

const OPTIONS: { style: NotationStyle; label: string }[] = [
  { style: 'standard', label: 'Standard notation' },
  { style: 'compact', label: 'Compact notation' },
]

function NotationControl({ value, onChange }: NotationControlProps): ReactElement {
  const name = useId()
  return (
    <fieldset className="tool notation-control no-print">
      <legend>Sol-fa style</legend>
      {OPTIONS.map((option) => (
        <label key={option.style} className="notation-control__option">
          <input
            type="radio"
            name={name}
            value={option.style}
            checked={value === option.style}
            onChange={() => onChange(option.style)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  )
}

export default NotationControl
