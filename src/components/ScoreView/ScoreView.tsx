import { useId } from 'react'
import type { ReactElement } from 'react'
import type { BeatPosition } from '../../audio/types.ts'
import type { ScoreView as ScoreViewModel } from '../../presentation/scoreViewModel.ts'
import MeasureBlock from './MeasureBlock.tsx'
import ScoreSummary from './ScoreSummary.tsx'

interface ScoreViewProps {
  view: ScoreViewModel
  /** The beat cell being played; highlighted in every part. Null when not playing. */
  position?: BeatPosition | null
}

function ScoreView({ view, position = null }: ScoreViewProps): ReactElement {
  const titleId = useId()
  return (
    <section className="score" aria-labelledby={titleId}>
      <ScoreSummary view={view} titleId={titleId} />
      <h3 className="sr-only">Measures</h3>
      <ol className="measures" role="list">
        {view.measures.map((measure, index) => (
          <MeasureBlock
            key={`${index}-${measure.number}`}
            measure={measure}
            activeBeat={position !== null && position.measureIndex === index ? position.beatIndex : null}
          />
        ))}
      </ol>
    </section>
  )
}

export default ScoreView
