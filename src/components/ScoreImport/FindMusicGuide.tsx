import { useState } from 'react'
import type { ReactElement, Ref } from 'react'
import { IMPORT_LABEL, IMPORT_STEPS, SUPPORTED_EXTENSIONS } from './musicSources.ts'
import MusicLibrary from './MusicLibrary.tsx'

export const GUIDE_TITLE = 'Find music to practise'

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
            MusicXML is a file format that stores music as notation: the notes, rhythms, measures and separate parts.
            Clef2Do reads it to show your part and play it back. A compressed version ends in <strong>.mxl</strong>.
          </p>
          <p>
            A PDF or a photo of sheet music is only a picture, so Clef2Do cannot read it. You need the MusicXML or MXL
            file. If you have the score in MuseScore, choose <strong>File → Export → MusicXML</strong>.
          </p>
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
            MusicXML and cannot be imported. The “{IMPORT_LABEL}” button is at the top of this section.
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
