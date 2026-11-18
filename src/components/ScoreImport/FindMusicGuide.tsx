import type { ReactElement, Ref } from 'react'
import {
  IMPORT_LABEL,
  IMPORT_STEPS,
  SCORE_SOURCES,
  STARTER_SCORES,
  SUPPORTED_EXTENSIONS,
  starterDownloadUrl,
  starterFileName,
  starterViewUrl,
} from './musicSources.ts'

export const GUIDE_TITLE = 'Find music to practise'
export const INTERNET_HINT = '(opens a website; needs internet)'

interface FindMusicGuideProps {
  open: boolean
  detailsRef?: Ref<HTMLDetailsElement>
  onToggle: (open: boolean) => void
  /** Called when the user themselves opens or closes the guide. */
  onUserToggle: () => void
  onGoToImport: () => void
}

function ExternalLink({ href, children }: { href: string; children: string }): ReactElement {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}

function FindMusicGuide(props: FindMusicGuideProps): ReactElement {
  const { open, detailsRef, onToggle, onUserToggle, onGoToImport } = props
  const extensions = SUPPORTED_EXTENSIONS.join(', ')
  return (
    <details
      className="guide no-print"
      ref={detailsRef}
      open={open}
      onToggle={(event) => onToggle(event.currentTarget.open)}
    >
      <summary className="guide__summary" onClick={onUserToggle}>
        {GUIDE_TITLE}
      </summary>
      <div className="guide__body">
        <section aria-labelledby="guide-what">
          <h3 id="guide-what">What is MusicXML?</h3>
          <p>
            MusicXML is a file format that stores music as structured notation: the notes, rhythms, measures and
            separate parts. Solfa Studio reads these to show your part and play it back.
          </p>
          <p>
            A PDF is a picture of the page, made for viewing or printing. It is not the same as MusicXML, so Solfa
            Studio cannot read it. You can download MusicXML scores from music collections online, or export them from
            notation software.
          </p>
        </section>

        <section aria-labelledby="guide-where">
          <h3 id="guide-where">Where to get scores</h3>
          <p className="guide__note">Websites need internet. Practising in Solfa Studio does not.</p>
          <ul className="guide__list" role="list">
            {SCORE_SOURCES.map((source) => (
              <li key={source.id} className="guide__item" data-verified={source.verified ? 'yes' : 'no'}>
                <h4>{source.name}</h4>
                <p>{source.what}</p>
                <p>
                  <strong>What to download:</strong> {source.download}
                </p>
                <p>
                  <strong>Licence:</strong> {source.licence}
                </p>
                <p className="guide__status">{source.status}</p>
                <p>
                  <ExternalLink href={source.url}>{source.linkText}</ExternalLink>{' '}
                  <span className="guide__hint">{INTERNET_HINT}</span>
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="guide-starters">
          <h3 id="guide-starters">Starter scores</h3>
          <p>
            Short songs for one voice with piano, all CC0 (free to use). Each one has been downloaded and opened in
            Solfa Studio. They show different time signatures. No checked CC0 hymn or SATB set is listed yet. For
            SATB, try the built-in samples Alleluia and Evening Song under “Try a sample”.
          </p>
          <ul className="guide__list" role="list">
            {STARTER_SCORES.map((score) => (
              <li key={score.id} className="guide__item guide__starter">
                <h4>{score.title}</h4>
                <p>
                  {score.composer}. {score.collection}. {score.time}, {score.measures} measures. Voice and piano, CC0.
                </p>
                <p className="guide__links">
                  <a href={starterDownloadUrl(score)} download={starterFileName(score)} target="_blank" rel="noopener noreferrer">
                    {`Download ${score.title} (${starterFileName(score)})`}
                  </a>
                  <a href={starterViewUrl(score)} target="_blank" rel="noopener noreferrer">
                    {`View ${score.title} on GitHub`}
                  </a>
                </p>
                <p className="guide__hint">Both links {INTERNET_HINT}.</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="guide-how">
          <h3 id="guide-how">How to import</h3>
          <ol className="guide__steps">
            {IMPORT_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p>
            Solfa Studio accepts files ending in <strong>{extensions}</strong>. PDF, MIDI and LilyPond files are not
            MusicXML and cannot be imported. The “{IMPORT_LABEL}” control is at the top of this section.
          </p>
          <p>Your file stays on this device. The built-in samples work without internet.</p>
          <button type="button" className="import__button" onClick={onGoToImport}>
            Go to import
          </button>
        </section>
      </div>
    </details>
  )
}

export default FindMusicGuide
