import type { ReactElement } from 'react'
import type { LibraryLoad } from '../components/ScoreImport/MusicLibrary.tsx'
import MusicLibrary from '../components/ScoreImport/MusicLibrary.tsx'
import type { LibraryImportFailure } from '../components/ScoreImport/MusicLibrary.tsx'

interface FindPageProps {
  beginLoad: () => LibraryLoad
  currentLabel: string | null
  importFailure: LibraryImportFailure | null
}

/** The bundled Music Practice Library (D-091). Opening this page loads nothing; only the button does. */
function FindPage({ beginLoad, currentLabel, importFailure }: FindPageProps): ReactElement {
  return (
    <>
      <h1 tabIndex={-1} className="page__title">Find a Score</h1>
      <p className="page__lead">Hymn and carol scores that come with Clef2Do. Press “Load into Clef2Do” to practise one.</p>
      <MusicLibrary beginLoad={beginLoad} currentLabel={currentLabel} importFailure={importFailure} />
    </>
  )
}

export default FindPage
