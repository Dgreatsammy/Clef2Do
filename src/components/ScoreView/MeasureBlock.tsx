import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import type { ViewMeasure } from '../../presentation/scoreViewModel.ts'
import BeatCell from './BeatCell.tsx'

interface MeasureBlockProps {
  measure: ViewMeasure
  /** Beat index sounding in this measure during playback, or null. */
  activeBeat: number | null
}

// memo: ScoreView passes the active beat only to the measure that contains it (null to the rest),
// so a beat change re-renders at most two measures.
const MeasureBlock = memo(function MeasureBlock({ measure, activeBeat }: MeasureBlockProps): ReactElement {
  const blockRef = useRef<HTMLLIElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [overflows, setOverflows] = useState(false)

  // A wide measure scrolls sideways. It only becomes a keyboard tab stop when it actually
  // overflows, so a long score does not add one tab stop per measure.
  useLayoutEffect(() => {
    const element = scrollRef.current
    if (element === null) return undefined
    const check = (): void => setOverflows(element.scrollWidth > element.clientWidth)
    // No setState in the effect body: ResizeObserver fires once on observe, and the fallback measures on resize.
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', check)
      return () => window.removeEventListener('resize', check)
    }
    const observer = new ResizeObserver(check)
    observer.observe(element)
    return () => observer.disconnect()
  }, [measure])

  // Follow playback: bring the sounding cell into view only if it is outside the viewport, with a
  // single scrollIntoView call. It does not move focus. No smooth scrolling when the user prefers
  // reduced motion.
  useEffect(() => {
    if (activeBeat === null) return
    const cell = blockRef.current?.querySelector('[aria-current="true"]')
    if (cell === null || cell === undefined || typeof cell.scrollIntoView !== 'function') return
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    cell.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [activeBeat])

  return (
    <li className="measure" ref={blockRef}>
      <div
        ref={scrollRef}
        className="measure__scroll"
        role="group"
        aria-label={overflows ? `${measure.ariaLabel}, scrollable` : measure.ariaLabel}
        tabIndex={overflows ? 0 : undefined}
      >
        <p className="measure__number" aria-hidden="true">
          {measure.number}
        </p>
        {measure.rows.map((row) => {
          // React passes custom properties through unchanged; a number gets no "px".
          const style = { '--beats': row.cells.length } as CSSProperties
          return (
            <div
              key={row.partId}
              data-part-id={row.partId}
              role="group"
              aria-label={row.fullName}
              className={row.voice === null ? 'row' : `row row--${row.voice.toLowerCase()}`}
            >
              <span className="row__label" aria-hidden="true" title={row.fullName}>
                {row.label}
              </span>
              <ul className="row__cells" role="list" style={style}>
                {row.cells.map((cell) => (
                  <BeatCell key={cell.beatIndex} cell={cell} active={cell.beatIndex === activeBeat} />
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </li>
  )
})

export default MeasureBlock
