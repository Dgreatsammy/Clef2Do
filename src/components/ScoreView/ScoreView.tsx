import { useId } from 'react'
import type { ReactElement } from 'react'
import type { ScoreView as ScoreViewModel } from '../../presentation/scoreViewModel.ts'
import MeasureBlock from './MeasureBlock.tsx'
import ScoreSummary from './ScoreSummary.tsx'

interface ScoreViewProps {
  view: ScoreViewModel
}

function ScoreView({ view }: ScoreViewProps): ReactElement {
  const titleId = useId()
  return (
    <section className="score" aria-labelledby={titleId}>
      <ScoreSummary view={view} titleId={titleId} />
      <h3 className="sr-only">Measures</h3>
      <ol className="measures" role="list">
        {view.measures.map((measure, index) => (
          <MeasureBlock key={`${index}-${measure.number}`} measure={measure} />
        ))}
      </ol>
    </section>
  )
}

export default ScoreView
