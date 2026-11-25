import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import type { ViewMeasure, ViewRow } from '../../presentation/scoreViewModel.ts'
import { compactColumnWidths } from '../../presentation/compactNotation.ts'
import { DEFAULT_NOTATION_STYLE } from '../../presentation/compactNotation.ts'
import type { NotationStyle } from '../../presentation/compactNotation.ts'
import { followScrollPaused } from './followScroll.ts'
import BeatCell, { FermataGlyph } from './BeatCell.tsx'
import { markAlText, barSides, endingTitle, markDestinationText, markTitle, orderedMarks } from '../../presentation/markings.ts'

interface MeasureBlockProps {
  measure: ViewMeasure
  /** Beat index sounding in this measure during playback, or null. */
  activeBeat: number | null
  notation?: NotationStyle
  /** Position of the measure in the score; carried as data-measure-index so the staff view can match it. */
  index?: number
  /** True when the user picked this measure (in either view). */
  focused?: boolean
  onSelect?: (measureIndex: number) => void
  /** False when the staff view follows playback instead (view mode "both"); the sol-fa view then stays put. */
  follow?: boolean
}

// memo: ScoreView passes the active beat only to the measure that contains it (null to the rest),
// so a beat change re-renders at most two measures.
const MeasureBlock = memo(function MeasureBlock({ measure, activeBeat, notation = DEFAULT_NOTATION_STYLE, index, focused = false, onSelect, follow = true }: MeasureBlockProps): ReactElement {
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
  }, [measure, notation])

  // Follow playback: bring the sounding cell into view only if it is outside the viewport, with a
  // single scrollIntoView call. It does not move focus. No smooth scrolling when the user prefers
  // reduced motion.
  useEffect(() => {
    if (activeBeat === null || !follow) return
    // Every row of the measure has a sounding cell. Follow the lowest one when all of them fit in the
    // viewport, so the floating toolbar and transport bar (scroll-margin on .beat) never cover a
    // sounding cell of a lower part (D-059); a measure taller than the screen follows its first row.
    const cells = blockRef.current?.querySelectorAll('[aria-current="true"]')
    const first = cells?.item(0)
    const last = cells?.item(cells.length - 1)
    let cell = first
    if (first !== null && first !== undefined && last !== null && last !== undefined && typeof last.getBoundingClientRect === 'function') {
      const span = last.getBoundingClientRect().bottom - first.getBoundingClientRect().top
      if (span <= window.innerHeight * 0.5) cell = last
    }
    if (cell === null || cell === undefined || typeof cell.scrollIntoView !== 'function') return
    const box = typeof cell.getBoundingClientRect === 'function' ? cell.getBoundingClientRect() : null
    const inView = box !== null && box.top >= 0 && box.bottom <= window.innerHeight
    if (followScrollPaused(inView)) return
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    cell.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [activeBeat, follow])

  // Compact style: one column width per beat, shared by every part, so beats stay aligned between rows.
  const columns = useMemo(() => {
    if (notation !== 'compact') return null
    const tracks = compactColumnWidths(measure.rows.map((row) => row.cells)).map(
      (ch) => ({ min: `max(var(--col-floor, 2rem), calc(var(--col-scale, 1) * (${ch}ch + 0.75rem)))`, ch }),
    )
    return {
      template: tracks.map((t) => `minmax(${t.min}, ${t.ch}fr)`).join(' '),
      // Same flex-basis for every part, so a wide measure gives all parts the same width.
      rowMin: `calc(${tracks.map((t) => t.min).join(' + ')})`,
    }
  }, [measure, notation])

  // Compact style only (D-055): classes and attributes that draw the barlines and reserve the fermata strips.
  const compact = notation === 'compact'
  const marking = compact && measure.bars !== undefined ? barSides(measure) : null
  const className = compact
    ? `measure${measure.fermataAbove === true ? ' measure--fermata-above' : ''}${measure.fermataBelow === true ? ' measure--fermata-below' : ''}`
    : 'measure'
  const marks = compact ? orderedMarks(measure) : []
  const hasLabels = compact && (marks.length > 0 || (marking?.chips.length ?? 0) > 0)
  return (
    <li
      className={className}
      ref={blockRef}
      data-measure-index={index}
      data-focused={focused ? 'true' : undefined}
      aria-current={focused ? 'location' : undefined}
      onClick={onSelect === undefined || index === undefined ? undefined : () => onSelect(index)}
      tabIndex={onSelect === undefined || index === undefined ? undefined : 0}
      onKeyDown={
        onSelect === undefined || index === undefined
          ? undefined
          : (e) => {
              // Only when the measure itself has focus, so keys inside the scrolling row keep working.
              if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
              e.preventDefault()
              onSelect(index)
            }
      }
      {...(marking === null ? {} : { 'data-bar-left': marking.left, 'data-bar-right': marking.right })}
    >
      {compact && measure.endingSpan !== undefined ? (
        <p className={`measure__volta measure__volta--${measure.endingSpan.position}`} title={endingTitle(measure.endingSpan.label)}>
          {measure.endingSpan.position === 'start' || measure.endingSpan.position === 'only' ? (
            <span className="measure__volta-label">{measure.endingSpan.label}</span>
          ) : null}
          <span className="sr-only">{`${endingTitle(measure.endingSpan.label)}, ${measure.endingSpan.position === 'start' || measure.endingSpan.position === 'only' ? 'starts here' : 'continues'}`}</span>
        </p>
      ) : null}
      {hasLabels ? (
        <p className="measure__marks">
          {marking?.chips.map((chip) => (
            <span key={chip.key} className={`mark mark--bar mark--${chip.side}`} title={chip.title}>
              {chip.fermata !== undefined ? <FermataGlyph side={chip.fermata} /> : null}
              <span aria-hidden={chip.fermata !== undefined ? 'true' : undefined}>{chip.text}</span>
              <span className="sr-only">{chip.title}</span>
            </span>
          ))}
          {marks.map((mark, i) => (
            <span key={`${mark.kind}-${i}`} className={`mark mark--${mark.kind} mark--${mark.position}`} title={markTitle(mark)}>
              {mark.kind === 'segno' || mark.kind === 'coda' ? <MarkGlyph kind={mark.kind} /> : <span className="mark__text">{mark.text}</span>}
              {mark.destination !== undefined ? <Destination text={markDestinationText(mark)} /> : null}
              {mark.al !== undefined ? <Destination text={markAlText(mark)} /> : null}
              <span className="sr-only">{markTitle(mark)}</span>
            </span>
          ))}
        </p>
      ) : null}
      <div
        ref={scrollRef}
        className="measure__scroll"
        role="group"
        aria-label={overflows ? `${measure.ariaLabel}, scrollable` : measure.ariaLabel}
        tabIndex={overflows ? 0 : undefined}
        style={compact ? undefined : ({ '--beats': Math.max(1, ...measure.rows.map((row) => row.cells.length)) } as unknown as CSSProperties)}
      >
        <p className="measure__number" aria-hidden="true">
          {measure.number}
        </p>
        {measure.rows.map((row) => {
          // React passes custom properties through unchanged; a number gets no "px".
          const style = (
            columns === null
              ? { '--beats': row.cells.length }
              : { '--beats': row.cells.length, '--row-min': columns.rowMin, gridTemplateColumns: columns.template }
          ) as unknown as CSSProperties
          return (
            <div
              key={row.partId}
              data-part-id={row.partId}
              role="group"
              aria-label={row.fullName}
              className={rowClass(row)}
              data-staff-voice={row.sharedStaff === undefined ? undefined : `${row.sharedStaff.position}/${row.sharedStaff.voices}`}
            >
              <span className="row__label" aria-hidden="true" title={row.fullName}>
                {row.label}
              </span>
              <ul className="row__cells" role="list" style={style}>
                {row.cells.map((cell) => (
                  <BeatCell
                    key={cell.beatIndex}
                    cell={cell}
                    active={cell.beatIndex === activeBeat}
                    notation={notation}
                  />
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </li>
  )
})

/** A voice of a shared staff (D-060) continues the staff above it, so it is drawn as another line of the same staff. */
function rowClass(row: ViewRow): string {
  const classes = ['row']
  if (row.voice !== null) classes.push(`row--${row.voice.toLowerCase()}`)
  if (row.sharedStaff !== undefined && row.sharedStaff.position > 1) classes.push('row--same-staff')
  return classes.join(' ')
}

/** A destination label. The arrow is drawn as SVG so it never depends on a font; the words follow it. */
function Destination({ text }: { text: string }): ReactElement {
  const arrow = text.startsWith('→ ')
  return (
    <span className="mark__dest">
      {arrow ? (
        <svg className="mark__arrow" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
          <path d="M1 6 H10 M6.5 2.5 L10 6 L6.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
      {arrow ? text.slice(2) : text}
    </span>
  )
}

/** Segno and coda drawn as small inline SVG (no fonts or images). */
function MarkGlyph({ kind }: { kind: 'segno' | 'coda' }): ReactElement {
  return kind === 'segno' ? (
    <svg className="mark__glyph" viewBox="0 0 20 24" width="16" height="19" aria-hidden="true" focusable="false">
      <path d="M14 4 C14 0 6 0 6 5 C6 10 14 12 14 18 C14 24 5 23 5 19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M2 21 L18 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="3" cy="8" r="1.6" fill="currentColor" />
      <circle cx="17" cy="15" r="1.6" fill="currentColor" />
    </svg>
  ) : (
    <svg className="mark__glyph" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 1 V23 M1 12 H23" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export default MeasureBlock
