import type { ReactElement } from 'react'
import MusicLibrary from '../components/ScoreImport/MusicLibrary.tsx'
import type { LibraryImportFailure } from '../components/ScoreImport/MusicLibrary.tsx'

interface FindPageProps {
  onLoad: (file: File, libraryId: string) => Promise<boolean>
  currentLabel: string | null
  importFailure: LibraryImportFailure | null
}

/** The bundled Music Practice Library (D-091). Opening this page loads nothing; only the button does. */
function FindPage({ onLoad, currentLabel, importFailure }: FindPageProps): ReactElement {
  return (
    <>
      <h1 tabIndex={-1} className="page__title">Find a Score</h1>
      <p className="page__lead">Scores that come with Clef2Do. Press “Load into Clef2Do” to practise one.</p>
      <MusicLibrary onLoad={onLoad} currentLabel={currentLabel} importFailure={importFailure} />
    </>
  )
}

export default FindPage
