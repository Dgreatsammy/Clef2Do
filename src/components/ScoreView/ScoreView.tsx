import { useId, useMemo } from 'react'
import type { ReactElement } from 'react'
import type { BeatPosition } from '../../audio/types.ts'
import type { ScoreView as ScoreViewModel } from '../../presentation/scoreViewModel.ts'
import { MINOR_COMPACT_NOTICE, STANDARD_ONLY_NOTICE_KINDS, countUnsupportedDurations, countUnsupportedPitches, unsupportedNotice, unsupportedPitchNotice } from '../../presentation/compactNotation.ts'
import type { NotationStyle } from '../../presentation/compactNotation.ts'
import MeasureBlock from './MeasureBlock.tsx'
import ScoreSummary from './ScoreSummary.tsx'

interface ScoreViewProps {
  view: ScoreViewModel
  /** The beat cell being played; highlighted in every part. Null when not playing. */
  position?: BeatPosition | null
  /** Display style only. Switching it does not rebuild or re-import the score. */
  notation?: NotationStyle
}

function ScoreView({ view, position = null, notation = 'standard' }: ScoreViewProps): ReactElement {
  const titleId = useId()
  // Counted once per view, not at every playback beat.
  const unsupported = useMemo(() => (notation === 'compact' ? countUnsupportedDurations(view) : 0), [view, notation])
  const unsupportedPitches = useMemo(() => (notation === 'compact' ? countUnsupportedPitches(view) : 0), [view, notation])
  // The shared notices describe the standard style. The compact style has its own conversion (D-054), so the
  // notices about letter names for minor and chromatic notes are left out there; the list itself is not changed.
  const summaryView = useMemo(
    () => (notation === 'compact' ? { ...view, notices: view.notices.filter((n) => !STANDARD_ONLY_NOTICE_KINDS.includes(n.kind)) } : view),
    [view, notation],
  )
  const hasMinor = notation === 'compact' && view.notices.some((n) => n.kind === 'minor')
  return (
    <section
      className={notation === 'compact' ? 'score score--compact' : 'score'}
      data-notation={notation}
      aria-labelledby={titleId}
    >
      <ScoreSummary view={summaryView} titleId={titleId} />
      {unsupported > 0 ? (
        <p className="notice compact-notice" role="note">
          {unsupportedNotice(unsupported)}
        </p>
      ) : null}
      {unsupportedPitches > 0 ? (
        <p className="notice compact-notice compact-notice--pitch" role="note">
          {unsupportedPitchNotice(unsupportedPitches)}
        </p>
      ) : null}
      {hasMinor ? (
        <p className="notice compact-notice compact-notice--minor" role="note">
          {MINOR_COMPACT_NOTICE}
        </p>
      ) : null}
      <h3 className="sr-only">Measures</h3>
      <ol className="measures" role="list">
        {view.measures.map((measure, index) => (
          <MeasureBlock
            key={`${index}-${measure.number}`}
            measure={measure}
            notation={notation}
            activeBeat={position !== null && position.measureIndex === index ? position.beatIndex : null}
          />
        ))}
      </ol>
    </section>
  )
}

export default ScoreView
