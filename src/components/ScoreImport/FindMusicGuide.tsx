import { useState } from 'react'
import type { ReactElement, Ref } from 'react'
import {
  IMPORT_LABEL,
  IMPORT_STEPS,
  SCORE_SOURCES,
  SUPPORTED_EXTENSIONS,
} from './musicSources.ts'
import MusicLibrary from './MusicLibrary.tsx'

export const GUIDE_TITLE = 'Find music to practise'
export const INTERNET_HINT = '(opens a website; needs internet)'

interface FindMusicGuideProps {
  open: boolean
  detailsRef?: Ref<HTMLDetailsElement>
  onToggle: (open: boolean) => void
  /** Called when the user themselves opens or closes the guide. */
  onUserToggle: () => void
  onGoToImport: () => void
  /** Receives a score chosen from the library, exactly as if the user had picked the file. */
  onImportFile: (file: File) => void
}

function ExternalLink({ href, children }: { href: string; children: string }): ReactElement {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}

function FindMusicGuide(props: FindMusicGuideProps): ReactElement {
  const { open, detailsRef, onToggle, onUserToggle, onGoToImport, onImportFile } = props
  const extensions = SUPPORTED_EXTENSIONS.join(', ')
  // After a library score loads, the long help sections fold away so the guide stays short.
  const [compact, setCompact] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const helpHidden = compact && !showHelp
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
        {compact ? (
          <button
            type="button"
            className="import__button guide__help-toggle"
            aria-expanded={showHelp}
            onClick={() => setShowHelp((v) => !v)}
          >
            {showHelp ? 'Hide the help sections' : 'Show the help sections'}
          </button>
        ) : null}
        <section aria-labelledby="guide-what" hidden={helpHidden}>
          <h3 id="guide-what">What is MusicXML?</h3>
          <p>
            MusicXML is a file format that stores music as structured notation: the notes, rhythms, measures and
            separate parts. Clef2Do reads these to show your part and play it back.
          </p>
          <p>
            A PDF is a picture of the page, made for viewing or printing. It is not the same as MusicXML, so Solfa
            Studio cannot read it. You can download MusicXML scores from music collections online, or export them from
            notation software.
          </p>
        </section>

        <section aria-labelledby="guide-where" hidden={helpHidden}>
          <h3 id="guide-where">Where to get scores</h3>
          <p className="guide__note">Websites need internet. Practising in Clef2Do does not.</p>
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

        <section aria-labelledby="guide-library">
          <h3 id="guide-library">Music Practice Library</h3>
          <p className="guide__note" hidden={compact}>
            Pick a score and Clef2Do loads it for you. The score is fetched only when you choose it, and it works
            offline after that.
          </p>
          {open ? <MusicLibrary onImportFile={onImportFile} onCompactChange={setCompact} /> : null}
        </section>

        <section aria-labelledby="guide-licences" hidden={helpHidden}>
          <h3 id="guide-licences">About the Music Practice Library and its licences</h3>
          <p>
            The Music Practice Library holds art songs from OpenScore Lieder, shared by the OpenScore project under the CC0 licence
            (free to use, copy and share). No congregational SATB hymn set with clear rights is included yet. For SATB,
            try the built-in samples Alleluia and Evening Song under “Try a sample”.
          </p>
          <p>
            Open “About this score” on any result for its composer, words, licence, attribution, exact source version
            and a link to the original file.
          </p>
        </section>

        <section aria-labelledby="guide-how" hidden={helpHidden}>
          <h3 id="guide-how">How to import</h3>
          <ol className="guide__steps">
            {IMPORT_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p>
            Clef2Do accepts files ending in <strong>{extensions}</strong>. PDF, MIDI and LilyPond files are not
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
