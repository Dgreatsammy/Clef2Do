import type { ReactElement } from 'react'
import type { SavedScoresApi } from '../../state/useSavedScores.ts'

export const SAVED_PRIVACY_TEXT =
  'Imported scores are kept only in this browser’s storage on this device. You can remove them here, and clearing site data also removes them.'

interface SavedScoresProps {
  saved: SavedScoresApi
  busy: boolean
  onOpen: (id: string) => void
}

function sizeText(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** The "Saved scores on this device" list (D-100). Nothing opens by itself: each score opens from its button. */
function SavedScores({ saved, busy, onOpen }: SavedScoresProps): ReactElement | null {
  const { availability, entries, unreadable, problem } = saved
  if (availability === 'checking') return null
  if (availability === 'unavailable') {
    return (
      <p className="import__hint saved__note">Saving scores on this device is not available in this browser. Scores still open as usual.</p>
    )
  }
  if (entries.length === 0 && unreadable.length === 0) return null
  return (
    <div className="saved">
      <h3 id="saved-scores-title">Saved scores on this device</h3>
      <p className="import__hint">{SAVED_PRIVACY_TEXT}</p>
      <ul className="saved__list" role="list" aria-labelledby="saved-scores-title">
        {entries.map((entry) => (
          <li key={entry.id} className="saved__item">
            <span className="saved__name">
              {entry.name} <span className="import__folder-size">({sizeText(entry.size)})</span>
            </span>
            <button
              type="button"
              className="import__button"
              aria-label={`Open saved score ${entry.name}`}
              aria-disabled={busy ? 'true' : undefined}
              onClick={() => {
                if (!busy) onOpen(entry.id)
              }}
            >
              Open
            </button>
            <button
              type="button"
              className="import__button"
              aria-label={`Remove saved score ${entry.name}`}
              onClick={() => void saved.remove(entry.id)}
            >
              Remove
            </button>
          </li>
        ))}
        {unreadable.map((entry) => (
          <li key={entry.id} className="saved__item">
            <span className="saved__name">
              A saved score {entry.name !== null ? `(${entry.name}) ` : ''}could not be read.
            </span>
            <button
              type="button"
              className="import__button"
              aria-label={`Remove unreadable saved score${entry.name !== null ? ` ${entry.name}` : ''}`}
              onClick={() => void saved.remove(entry.id)}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      {problem !== null ? (
        <p role="alert" className="saved__problem">
          {problem.text}{' '}
          <button type="button" className="import__button" onClick={() => void saved.remove(problem.id)}>
            Remove it
          </button>
        </p>
      ) : null}
      <button type="button" className="import__button" aria-label="Remove all saved scores" onClick={() => void saved.removeAll()}>
        Remove all
      </button>
    </div>
  )
}

export default SavedScores
