import type { CSSProperties, ReactElement } from 'react'
import type { ViewMeasure } from '../../presentation/scoreViewModel.ts'
import BeatCell from './BeatCell.tsx'

interface MeasureBlockProps {
  measure: ViewMeasure
}

function MeasureBlock({ measure }: MeasureBlockProps): ReactElement {
  return (
    <li className="measure">
      <div role="group" aria-label={measure.ariaLabel}>
        <p className="measure__number" aria-hidden="true">
          {measure.number}
        </p>
        {measure.rows.map((row) => {
          const style: CSSProperties = { '--beats': row.cells.length }
          return (
            <div
              key={row.partId}
              role="group"
              aria-label={row.fullName}
              className={row.voice === null ? 'row' : `row row--${row.voice.toLowerCase()}`}
            >
              <span className="row__label" aria-hidden="true" title={row.fullName}>
                {row.label}
              </span>
              <ul className="row__cells" style={style}>
                {row.cells.map((cell) => (
                  <BeatCell key={cell.beatIndex} cell={cell} />
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </li>
  )
}

export default MeasureBlock
