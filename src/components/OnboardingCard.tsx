import { useId } from 'react'
import type { ReactElement } from 'react'

interface OnboardingCardProps {
  onDismiss: () => void
}

/** A short, non-modal first-visit guide (D-106). It sits in the page, takes no focus and can be dismissed and reopened. */
function OnboardingCard({ onDismiss }: OnboardingCardProps): ReactElement {
  // The guide can be mounted on two pages at once (Home and the kept Practise page), so its id is unique per copy.
  const titleId = useId()
  return (
    <section className="onboarding no-print" aria-labelledby={titleId} data-testid="onboarding">
      <h2 id={titleId} tabIndex={-1}>Quick start</h2>
      <ol className="onboarding__steps">
        <li>
          <strong>Add a score.</strong> Upload a MusicXML or MXL file on the Practise page, or pick one in{' '}
          <a href="#/find">Find a Score</a>.
        </li>
        <li>
          <strong>Choose your part.</strong> Under My part, pick Soprano, Alto, Tenor or Bass. Only your part plays.
        </li>
        <li>
          <strong>Press Play.</strong> The tonic sol-fa follows the music. Use Stop and Tempo to practise slowly.
        </li>
      </ol>
      <p className="onboarding__actions">
        <button type="button" className="import__button" onClick={onDismiss}>
          Got it, hide this
        </button>{' '}
        <a href="#/help">More in Help</a>
      </p>
    </section>
  )
}

export default OnboardingCard
