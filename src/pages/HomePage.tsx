import { useId } from 'react'
import type { ReactElement } from 'react'
import OnboardingCard from '../components/OnboardingCard.tsx'
import { HOME_FORMATS, HOME_PLANNED, HOME_PRIVACY, HOME_PURPOSE } from './homeContent.ts'

interface HomePageProps {
  /** True while the first-visit guide has not been dismissed. */
  guideAvailable: boolean
  /** True when the user has opened the guide on Home. */
  guideOpen: boolean
  onToggleGuide: () => void
  onDismissGuide: () => void
}

/** The short front page (D-106). No score list, no catalogue and no long help: those have their own pages. */
function HomePage({ guideAvailable, guideOpen, onToggleGuide, onDismissGuide }: HomePageProps): ReactElement {
  const guideId = useId()
  return (
    <>
      <h1 tabIndex={-1} className="page__title page__title--home">
        Clef2Do
      </h1>
      <p className="home__purpose">{HOME_PURPOSE}</p>
      <p className="home__action">
        <a className="home__cta" href="#/practise">
          Start practising
        </a>
        <span className="home__cta-note">
          Upload a MusicXML file, or try a sample. {HOME_PRIVACY}
        </span>
      </p>
      <p className="home__formats">
        {HOME_FORMATS} <span className="home__planned">{HOME_PLANNED}</span>
      </p>
      <ul className="home__links" role="list">
        <li>
          <a className="home__link" href="#/find">
            <strong>Find a Score</strong>
            <span>Practice scores that come with Clef2Do.</span>
          </a>
        </li>
        <li>
          <a className="home__link" href="#/hymns">
            <strong>Hymns</strong>
            <span>Search the hymn catalogue.</span>
          </a>
        </li>
        <li>
          <a className="home__link" href="#/help">
            <strong>Help</strong>
            <span>How to upload, read sol-fa and practise.</span>
          </a>
        </li>
      </ul>
      {guideAvailable ? (
        <div className="home__guide">
          <button
            type="button"
            className="import__button"
            aria-expanded={guideOpen}
            aria-controls={guideId}
            onClick={onToggleGuide}
          >
            {guideOpen ? 'Hide quick start' : 'Quick start'}
          </button>
          {guideOpen ? (
            <div id={guideId}>
              <OnboardingCard onDismiss={onDismissGuide} />
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

export default HomePage
