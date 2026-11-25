import { useEffect, useId, useMemo, useRef } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { BeatPosition } from '../../audio/types.ts'
import type { ScoreView as ScoreViewModel } from '../../presentation/scoreViewModel.ts'
import { MINOR_COMPACT_NOTICE, STANDARD_ONLY_NOTICE_KINDS, countUnsupportedDurations, countUnsupportedPitches, unsupportedNotice, unsupportedPitchNotice } from '../../presentation/compactNotation.ts'
import { DEFAULT_NOTATION_STYLE } from '../../presentation/compactNotation.ts'
import type { NotationStyle } from '../../presentation/compactNotation.ts'
import MeasureBlock from './MeasureBlock.tsx'
import ScoreSummary from './ScoreSummary.tsx'

interface ScoreViewProps {
  view: ScoreViewModel
  /** The beat cell being played; highlighted in every part. Null when not playing. */
  position?: BeatPosition | null
  /** Display style only. Switching it does not rebuild or re-import the score. */
  notation?: NotationStyle
  /** Staff section shown between the summary and the sol-fa measures (view modes "both" and "staff", D-071). */
  staff?: ReactNode
  /** False hides the sol-fa measures (view mode "staff"). The summary and notices stay. */
  showMeasures?: boolean
  /** The measure the user picked, and which view the pick came from. The other view scrolls to it. */
  focus?: { index: number; from: 'staff' | 'solfa' } | null
  /** Passing this links the views: a click on a sol-fa measure reports its index. */
  onMeasureSelect?: (measureIndex: number) => void
  /** False when the staff view follows playback instead of the sol-fa view. */
  follow?: boolean
}

function ScoreView({ view, position = null, notation = DEFAULT_NOTATION_STYLE, staff = null, showMeasures = true, focus = null, onMeasureSelect, follow = true }: ScoreViewProps): ReactElement {
  const titleId = useId()
  const sectionRef = useRef<HTMLElement | null>(null)
  // A pick made in one view brings the same measure of the other view into sight (nearest, no focus move).
  useEffect(() => {
    if (focus === null) return
    const selector = focus.from === 'staff' ? `.measures > [data-measure-index="${focus.index}"]` : `.staff-measure[data-measure-index="${focus.index}"]`
    const target = sectionRef.current?.querySelector(selector)
    if (target === null || target === undefined || typeof target.scrollIntoView !== 'function') return
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [focus])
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
      ref={sectionRef}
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
      {staff}
      {showMeasures ? (
        <>
          <h3 className="sr-only">Measures</h3>
          <ol className="measures" role="list">
            {view.measures.map((measure, index) => (
              <MeasureBlock
                key={`${index}-${measure.number}`}
                measure={measure}
                notation={notation}
                activeBeat={position !== null && position.measureIndex === index ? position.beatIndex : null}
                {...(onMeasureSelect === undefined ? {} : { index, onSelect: onMeasureSelect, focused: focus?.index === index })}
                follow={follow}
              />
            ))}
          </ol>
        </>
      ) : null}
    </section>
  )
}

export default ScoreView
