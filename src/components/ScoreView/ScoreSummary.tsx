import type { ReactElement } from 'react'
import type { ScoreView, ViewNotice } from '../../presentation/scoreViewModel.ts'

interface ScoreSummaryProps {
  view: ScoreView
  titleId: string
}

function NoticeList({ notices }: { notices: ViewNotice[] }): ReactElement {
  return (
    <ul className="notices" role="list">
      {notices.map((notice, index) => (
        <li key={index}>
          <div className={`notice notice--${notice.kind}`} role="note">
            {notice.text}
          </div>
        </li>
      ))}
    </ul>
  )
}

function ScoreSummary({ view, titleId }: ScoreSummaryProps): ReactElement {
  const { summary, notices } = view
  // Warnings affect what the user sees or hears and stay visible. The rest explains how the file was read (D-061).
  const warnings = notices.filter((n) => n.level === 'warning')
  const more = notices.filter((n) => n.level !== 'warning')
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
            <dd>{summary.timeStated ? summary.timeSignature : `${summary.timeSignature} assumed (the file states no time signature)`}</dd>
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
      {warnings.length > 0 ? <NoticeList notices={warnings} /> : null}
      {more.length > 0 ? (
        <details className="summary__more">
          <summary>Read more</summary>
          <NoticeList notices={more} />
        </details>
      ) : null}
    </div>
  )
}

export default ScoreSummary
