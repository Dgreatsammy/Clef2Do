import { Fragment } from 'react'
import type { ReactElement } from 'react'
import type { ViewCell } from '../../presentation/scoreViewModel.ts'

interface BeatCellProps {
  cell: ViewCell
}

function BeatCell({ cell }: BeatCellProps): ReactElement {
  const className = `beat beat--${cell.kind}`

  if (cell.kind === 'held') {
    return (
      <li className={className}>
        <span className="sr-only">held</span>
      </li>
    )
  }
  if (cell.kind === 'rest') {
    return (
      <li className={className}>
        <span className="sr-only">rest</span>
      </li>
    )
  }
  if (cell.kind === 'empty') {
    return (
      <li className={className}>
        <span className="sr-only">no note</span>
      </li>
    )
  }

  return (
    <li className={className}>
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
}

export default BeatCell
