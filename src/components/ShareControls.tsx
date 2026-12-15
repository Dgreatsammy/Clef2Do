import { useId, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { loadSampleXml } from '../import/pipeline.ts'
import type { ImportSource } from '../state/importState.ts'
import {
  buildLibraryLink,
  buildPracticeLink,
  LIBRARY_PART_OMITTED_NOTE,
  linkCopiedMessage,
  manualCopyMessage,
} from '../share/practiceLink.ts'
import { shareExtension } from '../share/shareExtension.ts'
import { browserShareDeps, shareOrDownload } from '../share/shareScore.ts'

interface ShareControlsProps {
  /** The source of the score on screen. */
  source: ImportSource
  /** Current key shift in semitones. */
  shift: number
  /** Voice name of "my part", or null for all parts or an unidentified voice. */
  part: string | null
  /** True when a "my part" is chosen but cannot be named in a link (it has no SATB voice). */
  partOmitted: boolean
}

const SAMPLE_MIME = 'application/vnd.recordare.musicxml+xml'

function ShareControls({ source, shift, part, partOmitted }: ShareControlsProps): ReactElement {
  const ids = useId()
  const linkId = `${ids}-link`
  const [message, setMessage] = useState('')
  const [manualLink, setManualLink] = useState<string | null>(null)
  const busy = useRef(false)
  const extension = shareExtension(source)
  const sampleName = source.kind === 'sample' ? source.sampleName : undefined
  // Only a score from the music library has a link besides a sample; a file the user chose has none (D-101).
  const libraryId = source.kind === 'file' ? source.libraryId : undefined
  const hasLink = sampleName !== undefined || libraryId !== undefined
  const omittedNote = libraryId === undefined ? undefined : LIBRARY_PART_OMITTED_NOTE

  const share = async (): Promise<void> => {
    if (busy.current) return
    busy.current = true
    try {
      let file: File | null = null
      if (source.file !== undefined) file = source.file
      else if (sampleName !== undefined) {
        const xml = await loadSampleXml(sampleName)
        if (xml !== null) file = new File([xml], `${sampleName}.musicxml`, { type: SAMPLE_MIME })
      }
      if (file === null) {
        setMessage('This score could not be prepared for sharing.')
        return
      }
      const outcome = await shareOrDownload(file, browserShareDeps())
      setMessage(outcome === 'shared' ? 'Score shared.' : outcome === 'downloaded' ? 'Score file downloaded.' : '')
    } catch {
      setMessage('Sharing did not work. Please try again.')
    } finally {
      busy.current = false
    }
  }

  const copyLink = async (): Promise<void> => {
    const base = window.location.origin + window.location.pathname
    const url =
      libraryId !== undefined
        ? buildLibraryLink(base, { library: libraryId, shift, part })
        : sampleName !== undefined
          ? buildPracticeLink(base, { sample: sampleName, shift, part })
          : null
    if (url === null) return
    try {
      await navigator.clipboard.writeText(url)
      setManualLink(null)
      setMessage(linkCopiedMessage(partOmitted, omittedNote))
    } catch {
      setManualLink(url)
      setMessage(manualCopyMessage(partOmitted, omittedNote))
    }
  }

  return (
    <div className="tool share-controls no-print">
      <button type="button" className="pb-button" onClick={() => void share()}>
        {`Share score (${extension ?? 'MusicXML'})`}
      </button>
      {hasLink ? (
        <button type="button" className="pb-button" onClick={() => void copyLink()}>
          Copy link
        </button>
      ) : null}
      <p className="tool__hint">
        Shares the score file itself.
        {hasLink ? ` The link opens this ${libraryId === undefined ? 'sample' : 'library score'} with your key and part.` : ''}
      </p>
      <p className="share-controls__message" role="status" aria-live="polite">
        {message}
      </p>
      {manualLink !== null ? (
        <div className="tool__field">
          <label htmlFor={linkId}>Link</label>
          <input
            id={linkId}
            type="text"
            readOnly
            value={manualLink}
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : null}
    </div>
  )
}

export default ShareControls
