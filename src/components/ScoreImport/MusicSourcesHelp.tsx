import type { ReactElement } from 'react'
import { AUDIVERIS_RELEASES_URL, PDF_CONVERSION_NOTES, PDF_CONVERSION_STEPS } from '../../state/importState.ts'
import { IMPORT_LABEL, OTHER_PLACES, OTHER_PLACES_NOTE, SUPPORTED_EXTENSIONS } from './musicSources.ts'

export const INTERNET_HINT = '(opens a website; needs internet)'

/**
 * The "Find music to practise" guide text (D-056, D-091) as plain sections for the Help page: what MusicXML is,
 * how to convert a PDF or photo today, and where to look for MusicXML files. The library and the hymn catalogue
 * have their own pages (D-106).
 */
function MusicSourcesHelp(): ReactElement {
  const extensions = SUPPORTED_EXTENSIONS.join(', ')
  return (
    <div className="guide__body">
      <section aria-labelledby="guide-what">
        <h3 id="guide-what">What is MusicXML?</h3>
        <p>
          MusicXML is a file format that stores music as notation: the notes, rhythms, measures and separate parts.
          Clef2Do reads it to show your part and play it back. A compressed version ends in <strong>.mxl</strong>.
        </p>
        <p>
          A PDF or a photo of sheet music is only a picture, so Clef2Do cannot read it yet. You need the MusicXML or MXL
          file. If you have the score in MuseScore, choose <strong>File → Export → MusicXML</strong>. Clef2Do accepts
          files ending in <strong>{extensions}</strong>. PDF, MIDI and LilyPond files cannot be imported.
        </p>
      </section>

      <section aria-labelledby="guide-convert">
        <h3 id="guide-convert">Turning a PDF or a photo into MusicXML</h3>
        <p>
          Reading a PDF or a photo inside Clef2Do is not available yet. Today, use desktop software on your computer,
          such as MuseScore or Audiveris, then import the MusicXML file it makes.
        </p>
        <ol className="guide__steps">
          {PDF_CONVERSION_STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {PDF_CONVERSION_NOTES.map((note) => (
          <p key={note}>{note}</p>
        ))}
        <p>
          <a href={AUDIVERIS_RELEASES_URL} target="_blank" rel="noopener noreferrer">
            Get Audiveris from its official download page
          </a>{' '}
          <span className="guide__hint">{INTERNET_HINT}</span>
        </p>
      </section>

      <section aria-labelledby="guide-other">
        <h3 id="guide-other">Other places to find MusicXML</h3>
        <p className="guide__note">{OTHER_PLACES_NOTE}</p>
        <ul className="guide__list" role="list">
          {OTHER_PLACES.map((place) => (
            <li key={place.id} className="guide__item">
              <a href={place.url} target="_blank" rel="noopener noreferrer">
                {place.name}
              </a>{' '}
              <span className="guide__hint">{INTERNET_HINT}</span>
              <p>{place.note}</p>
            </li>
          ))}
        </ul>
        <p>
          Your file stays on this device. Choose “{IMPORT_LABEL}” on the Practise page to open it.
        </p>
      </section>
    </div>
  )
}

export default MusicSourcesHelp
