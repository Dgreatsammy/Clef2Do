import type { ReactElement } from 'react'

export const HOME_PURPOSE =
  'Clef2Do turns a MusicXML score into tonic sol-fa and plays it back, so you can learn your choir part, one part at a time.'

/** What the importer reads today (src/import/readFile.ts). Nothing here claims PDF or photo reading. */
export const HOME_FORMATS: readonly string[] = ['MusicXML (.musicxml, .xml)', 'MXL, compressed MusicXML (.mxl)']
export const HOME_PLANNED = 'PDF and photo reading is planned.'

/** The short front page (D-106). No score list, no catalogue and no long help: those have their own pages. */
function HomePage(): ReactElement {
  return (
    <>
      <h1 tabIndex={-1} className="page__title page__title--home">
        <span className="app__logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" focusable="false">
            <ellipse cx="8" cy="18" rx="4" ry="3" transform="rotate(-20 8 18)" />
            <rect x="10.8" y="3" width="2" height="14.5" />
            <path d="M12.8 3c.8 4.2 6.2 4.4 6.2 10.2 0-2.6-2.4-4.4-6.2-5z" />
          </svg>
        </span>
        Clef2Do
      </h1>
      <p className="home__purpose">{HOME_PURPOSE}</p>
      <p>
        <a className="home__cta" href="#/practise">
          Start practising
        </a>
        <span className="home__cta-note">Upload a MusicXML file, or try a sample.</span>
      </p>
      <section className="home__formats" aria-labelledby="home-formats">
        <h2 id="home-formats">Files you can open</h2>
        <ul>
          {HOME_FORMATS.map((format) => (
            <li key={format}>{format}</li>
          ))}
        </ul>
        <p className="home__planned">
          {HOME_PLANNED}
        </p>
      </section>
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
    </>
  )
}

export default HomePage
