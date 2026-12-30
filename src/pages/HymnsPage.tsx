import type { ReactElement } from 'react'
import type { LibraryLoad } from '../components/ScoreImport/MusicLibrary.tsx'
import HymnCatalogue from '../components/ScoreImport/HymnCatalogue.tsx'
import type { LibraryImportFailure } from '../components/ScoreImport/MusicLibrary.tsx'

interface HymnsPageProps {
  beginLoad: () => LibraryLoad
  currentLabel: string | null
  importFailure: LibraryImportFailure | null
}

/** The searchable, rights-aware hymn catalogue (CATALOGUE.md). It grows as verified material is added. */
function HymnsPage({ beginLoad, currentLabel, importFailure }: HymnsPageProps): ReactElement {
  return (
    <>
      <h1 tabIndex={-1} className="page__title">Hymns</h1>
      <p className="page__lead">Search hymns by number, title, tune, metre or topic. Only hymns with a score whose rights are checked can be opened.</p>
      <HymnCatalogue beginLoad={beginLoad} currentLabel={currentLabel} importFailure={importFailure} />
    </>
  )
}

export default HymnsPage
