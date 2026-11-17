import { Fragment, memo } from 'react'
import type { ReactElement } from 'react'
import { UNRESOLVED_LABEL, UNRESOLVED_TITLE } from '../../presentation/scoreViewModel.ts'
import type { ViewCell } from '../../presentation/scoreViewModel.ts'

interface BeatCellProps {
  cell: ViewCell
  /** True while playback is sounding this beat. */
  active: boolean
}

// memo: with stable `cell` objects and a boolean `active`, only the two cells that change at a beat re-render.
const BeatCell = memo(function BeatCell({ cell, active }: BeatCellProps): ReactElement {
  const className = active ? `beat beat--${cell.kind} beat--active` : `beat beat--${cell.kind}`
  const current = active ? 'true' : undefined

  if (cell.kind === 'held') {
    return (
      <li className={className} aria-current={current}>
        <span className="sr-only">held</span>
      </li>
    )
  }
  if (cell.kind === 'rest') {
    return (
      <li className={className} aria-current={current}>
        <span className="sr-only">rest</span>
      </li>
    )
  }
  if (cell.kind === 'unresolved') {
    // D-044: time the file does not establish for this voice. Visibly marked, never shown as a rest.
    return (
      <li className={className} aria-current={current} title={UNRESOLVED_TITLE}>
        <span className="beat__unresolved" aria-hidden="true">?</span>
        <span className="sr-only">{UNRESOLVED_LABEL}</span>
      </li>
    )
  }
  if (cell.kind === 'empty') {
    return (
      <li className={className} aria-current={current}>
        <span className="sr-only">no note</span>
      </li>
    )
  }

  return (
    <li className={className} aria-current={current}>
      {cell.items.map((item, index) => (
        <Fragment key={index}>
          {index > 0 && cell.separator !== '' ? (
            <span className="note__separator" aria-hidden="true">
              {cell.separator}
            </span>
          ) : null}
          {item.kind === 'rest' ? (
            <span className="note note--rest">
              <span className="sr-only">rest</span>
            </span>
          ) : item.kind === 'unresolved' ? (
            <span className="note note--unresolved" title={item.title}>
              <span className="beat__unresolved" aria-hidden="true">?</span>
              <span className="sr-only">{item.ariaLabel}</span>
            </span>
          ) : (
            <span className={item.letter ? 'note note--letter' : 'note'} title={item.title}>
              <span className="note__text" aria-hidden="true">
                {item.text}
                {item.octave !== null ? <sub>{item.octave}</sub> : null}
              </span>
              <span className="sr-only">{item.ariaLabel}</span>
              {item.tied ? (
                <span className="note__tied" aria-hidden="true">
                  tied
                </span>
              ) : null}
              <span className="note__lyric" aria-hidden="true">
                {item.lyric}
              </span>
            </span>
          )}
        </Fragment>
      ))}
    </li>
  )
})

export default BeatCell
