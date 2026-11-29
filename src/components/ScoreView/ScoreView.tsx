import { useEffect, useId, useMemo, useRef } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { BeatPosition } from '../../audio/types.ts'
import type { ScoreView as ScoreViewModel } from '../../presentation/scoreViewModel.ts'
import { MINOR_COMPACT_NOTICE, LETTER_NAME_NOTICE_KINDS, countUnsupportedDurations, countUnsupportedPitches, unsupportedNotice, unsupportedPitchNotice } from '../../presentation/compactNotation.ts'
import { groupIntoSystems, systemOverflows } from './systems.ts'
import MeasureBlock from './MeasureBlock.tsx'
import ScoreSummary from './ScoreSummary.tsx'

interface ScoreViewProps {
  view: ScoreViewModel
  /** The beat cell being played; highlighted in every part. Null when not playing. */
  position?: BeatPosition | null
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
  /** True in the sol-fa-only view: measures sit in systems of four (D-095). The combined view keeps the flat list. */
  systems?: boolean
}

function ScoreView({ view, position = null, staff = null, showMeasures = true, focus = null, onMeasureSelect, follow = true, systems: grouped = false }: ScoreViewProps): ReactElement {
  const titleId = useId()
  const sectionRef = useRef<HTMLElement | null>(null)
  // A pick made in one view brings the same measure of the other view into sight (nearest, no focus move).
  useEffect(() => {
    if (focus === null) return
    const selector = focus.from === 'staff' ? `.measures .measure[data-measure-index="${focus.index}"]` : `.staff-measure[data-measure-index="${focus.index}"]`
    const target = sectionRef.current?.querySelector(selector)
    if (target === null || target === undefined || typeof target.scrollIntoView !== 'function') return
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [focus])
  // Counted once per view, not at every playback beat.
  const unsupported = useMemo(() => countUnsupportedDurations(view), [view])
  const unsupportedPitches = useMemo(() => countUnsupportedPitches(view), [view])
  // The sol-fa has its own conversion (D-054), so the shared notices about letter names for minor and chromatic
  // notes are left out; the list itself is not changed.
  const summaryView = useMemo(
    () => ({ ...view, notices: view.notices.filter((n) => !LETTER_NAME_NOTICE_KINDS.includes(n.kind)) }),
    [view],
  )
  // D-095: four measures to a system, fixed by measure index.
  const systems = useMemo(() => (grouped ? groupIntoSystems(view.measures.length) : []), [grouped, view.measures.length])
  // A system that scrolls sideways keeps the row labels in every measure (D-095). Set on the DOM, not in state, so a
  // resize does not re-render the score.
  useEffect(() => {
    const root = sectionRef.current
    if (!grouped || !showMeasures || root === null || typeof ResizeObserver === 'undefined') return
    const update = (): void => {
      const rem = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16
      for (const system of root.querySelectorAll<HTMLElement>('.system')) {
        const labelled = system.hasAttribute('data-overflow')
        const count = system.children.length
        if (systemOverflows(system.scrollWidth, system.clientWidth, count, labelled, rem)) {
          system.setAttribute('data-overflow', '')
          // Safari does not focus a scroll container, so the sideways scroll needs an explicit tab stop.
          const start = Number(system.getAttribute('data-system-start'))
          const first = view.measures[start]?.number
          const last = view.measures[start + count - 1]?.number
          system.setAttribute('tabindex', '0')
          system.setAttribute('aria-label', `Measures ${first ?? ''} to ${last ?? ''}, scrolls sideways`)
        } else {
          system.removeAttribute('data-overflow')
          system.removeAttribute('tabindex')
          system.removeAttribute('aria-label')
        }
      }
    }
    update()
    const observer = new ResizeObserver(update)
    for (const system of root.querySelectorAll('.system')) observer.observe(system)
    return () => observer.disconnect()
  }, [systems, grouped, showMeasures, view.measures])
  const hasMinor = view.notices.some((n) => n.kind === 'minor')
  return (
    <section
      ref={sectionRef}
      className="score score--compact"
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
          {grouped ? (
            <div className="measures measures--systems">
              {systems.map((indices) => (
                <ol key={indices[0]} className="system" role="list" data-system-start={indices[0]}>
                  {indices.map((index) => {
                    const measure = view.measures[index]
                    if (measure === undefined) return null
                    return (
                      <MeasureBlock
                        key={`${index}-${measure.number}`}
                        measure={measure}
                        activeBeat={position !== null && position.measureIndex === index ? position.beatIndex : null}
                        {...(onMeasureSelect === undefined ? {} : { index, onSelect: onMeasureSelect, focused: focus?.index === index })}
                        follow={follow}
                        sized
                      />
                    )
                  })}
                </ol>
              ))}
            </div>
          ) : (
            <ol className="measures" role="list">
              {view.measures.map((measure, index) => (
                <MeasureBlock
                  key={`${index}-${measure.number}`}
                  measure={measure}
                  activeBeat={position !== null && position.measureIndex === index ? position.beatIndex : null}
                  {...(onMeasureSelect === undefined ? {} : { index, onSelect: onMeasureSelect, focused: focus?.index === index })}
                  follow={follow}
                />
              ))}
            </ol>
          )}
        </>
      ) : null}
    </section>
  )
}

export default ScoreView
