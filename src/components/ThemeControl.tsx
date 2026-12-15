import { useId } from 'react'
import type { ReactElement } from 'react'
import { THEME_IDS, THEME_LABELS } from '../state/themePreference.ts'
import type { ThemeId } from '../state/themePreference.ts'

interface ThemeControlProps {
  value: ThemeId
  onChange: (theme: ThemeId) => void
}

// Appearance settings (D-064). Light or dark still follows the device; this only picks the colour set.
function ThemeControl({ value, onChange }: ThemeControlProps): ReactElement {
  const name = useId()
  const selectId = useId()
  return (
    <>
    <section className="tools tools--appearance no-print" aria-label="Appearance">
      <fieldset className="tool notation-control theme-control">
        <legend>Theme</legend>
        {THEME_IDS.map((id) => (
          <label key={id} className="notation-control__option theme-control__option">
            <input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} />
            {THEME_LABELS[id]}
          </label>
        ))}
      </fieldset>
    </section>
    {/* Phone form (CSS shows it only at the phone breakpoint, and hides the radio group there). Same list, same setter. */}
    <div className="theme-select no-print">
      <span id={selectId} className="theme-select__label">Theme</span>
      <select aria-labelledby={selectId} className="theme-select__select" value={value} onChange={(e) => onChange(e.target.value as ThemeId)}>
        {THEME_IDS.map((id) => (
          <option key={id} value={id}>{THEME_LABELS[id]}</option>
        ))}
      </select>
    </div>
    </>
  )
}

export default ThemeControl
