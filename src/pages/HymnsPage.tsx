import type { ReactElement } from 'react'
import type { LibraryLoad } from '../components/ScoreImport/MusicLibrary.tsx'
import HymnCatalogue from '../components/ScoreImport/HymnCatalogue.tsx'
import type { LibraryImportFailure } from '../components/ScoreImport/MusicLibrary.tsx'

interface HymnsPageProps {
  beginLoad: () => LibraryLoad
  currentLabel: string | null
  importFailure: LibraryImportFailure | null
}

/** The rights-aware hymn catalogue (preview). Its content and rights gates are unchanged by the move (D-106). */
function HymnsPage({ beginLoad, currentLabel, importFailure }: HymnsPageProps): ReactElement {
  return (
    <>
      <h1 tabIndex={-1} className="page__title">Hymns</h1>
      <p className="page__lead">Search hymns by title, number or tune. Only hymns with a verified score can be opened.</p>
      <HymnCatalogue beginLoad={beginLoad} currentLabel={currentLabel} importFailure={importFailure} />
    </>
  )
}

export default HymnsPage
