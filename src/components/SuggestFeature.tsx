import { useEffect, useState } from 'react'
import type { MouseEvent, ReactElement } from 'react'

export const SUGGEST_FEATURE_URL = 'https://tally.so/r/4a7O8r'
export const SUGGEST_OFFLINE_TEXT =
  "You're offline. Reconnect to the internet to send a suggestion or feedback. Nothing has been sent."

// A plain external link. Nothing is fetched until the user follows it (the form is on tally.so).
function SuggestFeature(): ReactElement {
  const [offlineNotice, setOfflineNotice] = useState(false)

  useEffect(() => {
    const on = (): void => setOfflineNotice(false)
    window.addEventListener('online', on)
    return () => window.removeEventListener('online', on)
  }, [])

  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (navigator.onLine) {
      setOfflineNotice(false)
      return
    }
    event.preventDefault()
    setOfflineNotice(true)
  }

  return (
    <section className="suggest no-print" aria-labelledby="suggest-heading">
      <h2 id="suggest-heading" className="suggest__title">
        Feature Requests &amp; Feedback
      </h2>
      <p className="suggest__text">
        Have an idea, found a problem or want to share your experience? Help us make Solfa Studio better.
      </p>
      <a
        className="pb-button suggest__link"
        href={SUGGEST_FEATURE_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onClick}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false">
          <path d="M12 2a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2z" />
          <rect x="9" y="19.5" width="6" height="2" rx="1" />
        </svg>
        <span>Feature Requests &amp; Feedback</span>
        <span className="sr-only"> (opens a website in a new tab; needs internet)</span>
      </a>
      <p className="suggest__status" role="status" aria-live="polite">
        {offlineNotice ? SUGGEST_OFFLINE_TEXT : ''}
      </p>
    </section>
  )
}

export default SuggestFeature
