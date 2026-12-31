import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { BeatPosition } from '../../audio/types.ts'
import type { ScoreView as ScoreViewModel } from '../../presentation/scoreViewModel.ts'
import { MINOR_COMPACT_NOTICE, LETTER_NAME_NOTICE_KINDS, countUnsupportedDurations, countUnsupportedPitches, unsupportedNotice, unsupportedPitchNotice } from '../../presentation/compactNotation.ts'
import { PAGE_SHOWN_EVENT, PHONE_QUERY, fitSystemSizes, groupBySizes, groupIntoSystems, systemOverflows } from './systems.ts'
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
  /** True in the combined view: the sol-fa view follows sideways only, the staff view does the rest. */
  followSideways?: boolean
  /** True in the sol-fa-only view: measures sit in systems of four (D-095). The combined view keeps the flat list. */
  systems?: boolean
}

function ScoreView({ view, position = null, staff = null, showMeasures = true, focus = null, onMeasureSelect, follow = true, followSideways = false, systems: grouped = false }: ScoreViewProps): ReactElement {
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
  // D-095: four measures to a system, fixed by measure index. On phones (D-095 amendment) a system holds as many
  // consecutive measures, at most four, as fit its width; `phoneSizes` is null everywhere else.
  const [phoneSizes, setPhoneSizes] = useState<number[] | null>(null)
  const systems = useMemo(() => {
    if (!grouped) return []
    const count = view.measures.length
    if (phoneSizes !== null && phoneSizes.reduce((a, b) => a + b, 0) === count) return groupBySizes(phoneSizes)
    return groupIntoSystems(count)
  }, [grouped, view.measures.length, phoneSizes])
  // Measures the natural width of every measure (the container's data-measuring switches off flex-grow) and re-cuts the
  // systems before paint. Notation is untouched: same measures, same order, same content.
  //
  // Print always uses the fixed groups of four by index, phones included (D-095): beforeprint, the print media query
  // changing, and the app's own print button (triggerPrint dispatches beforeprint) all reset the cut synchronously,
  // before the browser lays the page out; afterprint, the media query leaving print, or the next pointer/key press
  // (for a print that never reports its end) refit.
  //
  // Hysteresis: our own re-cut can change the container width (a classic scrollbar appears or goes away). A width
  // change of under 20px within 100ms of our last re-cut is therefore ignored, so the cut cannot oscillate. Real
  // resizes (rotation, window drag) are larger or later, and refits from fonts or print do not pass this filter.
  useLayoutEffect(() => {
    const root = sectionRef.current
    const container = root?.querySelector<HTMLElement>('.measures--systems') ?? null
    if (!grouped || !showMeasures || container === null || typeof ResizeObserver === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const phone = window.matchMedia(PHONE_QUERY)
    const printQuery = window.matchMedia('print')
    let printing = false
    let disposed = false
    let lastWidth = -1
    let lastCutAt = Number.NEGATIVE_INFINITY
    const refit = (): void => {
      if (printing || printQuery.matches || !phone.matches) {
        setPhoneSizes(null)
        return
      }
      // A page that is not shown (display: none, D-106) reports no size. Measuring it would cut one measure per
      // system, so the earlier cut stays until the page is shown again and reports a real width.
      if (container.clientWidth === 0) return
      container.setAttribute('data-measuring', '')
      const widths = [...container.querySelectorAll<HTMLElement>('.system > .measure')].map((li) => li.getBoundingClientRect().width)
      const firstSystem = container.querySelector('.system')
      const gap = firstSystem === null ? 0 : Number.parseFloat(window.getComputedStyle(firstSystem).columnGap) || 0
      container.removeAttribute('data-measuring')
      lastWidth = container.clientWidth
      const next = fitSystemSizes(widths, lastWidth, gap)
      setPhoneSizes((prev) => {
        if (prev !== null && prev.length === next.length && prev.every((n, i) => n === next[i])) return prev
        lastCutAt = performance.now()
        return next
      })
    }
    const onResize = (): void => {
      if (container.clientWidth === 0) return
      if (!printing && Math.abs(container.clientWidth - lastWidth) < 20 && performance.now() - lastCutAt < 100) return
      refit()
    }
    // The one exit: always clears `printing` and refits (refit itself bails out for non-phones).
    const finishPrint = (): void => {
      window.removeEventListener('pointerdown', leavePrint, true)
      window.removeEventListener('keydown', leavePrint, true)
      printing = false
      refit()
    }
    // afterprint and the key/pointer fallback. While the print query still matches, the browser has not left print
    // layout, so defer to the query's change event (which always finishes) instead of clearing `printing` early.
    const leavePrint = (): void => {
      if (!printing || printQuery.matches) return
      finishPrint()
    }
    const enterPrint = (): void => {
      if (!printing) {
        window.addEventListener('pointerdown', leavePrint, true)
        window.addEventListener('keydown', leavePrint, true)
      }
      printing = true
      flushSync(() => setPhoneSizes(null))
    }
    const onPrintQuery = (): void => {
      if (printQuery.matches) enterPrint()
      else finishPrint()
    }
    refit()
    const observer = new ResizeObserver(onResize)
    observer.observe(container)
    // The app announces that the Practise page is visible again, before it restores the scroll position.
    const onPageShown = (): void => {
      if (!printing) refit()
    }
    window.addEventListener(PAGE_SHOWN_EVENT, onPageShown)
    window.addEventListener('beforeprint', enterPrint)
    window.addEventListener('afterprint', leavePrint)
    printQuery.addEventListener('change', onPrintQuery)
    void document.fonts?.ready.then(() => {
      if (!disposed && !printing) refit()
    })
    return () => {
      disposed = true
      observer.disconnect()
      window.removeEventListener(PAGE_SHOWN_EVENT, onPageShown)
      window.removeEventListener('beforeprint', enterPrint)
      window.removeEventListener('afterprint', leavePrint)
      window.removeEventListener('pointerdown', leavePrint, true)
      window.removeEventListener('keydown', leavePrint, true)
      printQuery.removeEventListener('change', onPrintQuery)
    }
  }, [grouped, showMeasures, view.measures])
  // A system that scrolls sideways keeps the row labels in every measure (D-095). Set on the DOM, not in state, so a
  // resize does not re-render the score.
  useEffect(() => {
    const root = sectionRef.current
    if (!grouped || !showMeasures || root === null || typeof ResizeObserver === 'undefined') return
    const phone = typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null
    const clear = (system: HTMLElement): void => {
      system.removeAttribute('data-overflow')
      system.removeAttribute('tabindex')
      system.removeAttribute('aria-label')
    }
    const update = (): void => {
      const rem = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16
      const onPhone = phone?.matches === true
      for (const system of root.querySelectorAll<HTMLElement>('.system')) {
        // On phones every measure always has its labels, so the measured width already includes them.
        const labelled = !onPhone && system.hasAttribute('data-overflow')
        const count = system.children.length
        if (systemOverflows(system.scrollWidth, system.clientWidth, count, labelled, rem)) {
          system.setAttribute('data-overflow', '')
          // Safari does not focus a scroll container, so the sideways scroll needs an explicit tab stop.
          const start = Number(system.getAttribute('data-system-start'))
          const first = view.measures[start]?.number
          const last = view.measures[start + count - 1]?.number
          system.setAttribute('tabindex', '0')
          system.setAttribute('aria-label', count === 1 ? `Measure ${first ?? ''}, scrolls sideways` : `Measures ${first ?? ''} to ${last ?? ''}, scrolls sideways`)
        } else {
          clear(system)
        }
      }
    }
    // A re-cut keeps some system elements with new content (same key), so their old marks are dropped before measuring
    // instead of being trusted. Nothing paints between this and update().
    for (const system of root.querySelectorAll<HTMLElement>('.system')) clear(system)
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
                        followSideways={followSideways}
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
                        followSideways={followSideways}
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
