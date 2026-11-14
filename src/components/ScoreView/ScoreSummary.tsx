import type { ReactElement } from 'react'
import type { ScoreView } from '../../presentation/scoreViewModel.ts'

interface ScoreSummaryProps {
  view: ScoreView
  titleId: string
}

function ScoreSummary({ view, titleId }: ScoreSummaryProps): ReactElement {
  const { summary, notices } = view
  return (
    <div className="summary">
      <h2 id={titleId}>{summary.title}</h2>
      <dl className="summary__facts">
        <div>
          <dt>Measures</dt>
          <dd>{summary.measureCount}</dd>
        </div>
        {summary.timeSignature !== null ? (
          <div>
            <dt>Time</dt>
            <dd>{summary.timeSignature}</dd>
          </div>
        ) : null}
        {summary.key !== null ? (
          <div>
            <dt>Key</dt>
            <dd>{summary.key}</dd>
          </div>
        ) : null}
        <div>
          <dt>Parts</dt>
          <dd>{summary.parts.map((p) => p.name).join(', ')}</dd>
        </div>
      </dl>
      {notices.length > 0 ? (
        <ul className="notices" role="list">
          {notices.map((notice, index) => (
            <li key={index}>
              <div className={`notice notice--${notice.kind}`} role="note">
                {notice.text}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

export default ScoreSummary
