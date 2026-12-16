import type { ReactElement } from 'react'
import HymnCatalogue from '../components/ScoreImport/HymnCatalogue.tsx'
import type { LibraryImportFailure } from '../components/ScoreImport/MusicLibrary.tsx'

interface HymnsPageProps {
  onLoad: (file: File, libraryId: string) => Promise<boolean>
  currentLabel: string | null
  importFailure: LibraryImportFailure | null
}

/** The rights-aware hymn catalogue (preview). Its content and rights gates are unchanged by the move (D-106). */
function HymnsPage({ onLoad, currentLabel, importFailure }: HymnsPageProps): ReactElement {
  return (
    <>
      <h1 tabIndex={-1} className="page__title">Hymns</h1>
      <p className="page__lead">Search hymns by title, number or tune. Only hymns with a verified score can be opened.</p>
      <HymnCatalogue onLoad={onLoad} currentLabel={currentLabel} importFailure={importFailure} />
    </>
  )
}

export default HymnsPage
