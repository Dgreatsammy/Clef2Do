import { useState } from 'react'
import type { ReactElement } from 'react'
import { IMPORT_FORMATS, clearImportStats, readImportStats } from '../state/importStats.ts'
import type { ImportStats as Stats } from '../state/importStats.ts'

export const IMPORT_STATS_NOTICE = 'These numbers stay on this device. They are never sent anywhere.'

// Read-only view of the local import counts (D-097). Counts are read when the panel is opened.
function ImportStats(): ReactElement {
  const [stats, setStats] = useState<Stats | null>(null)

  const failures = stats === null ? [] : Object.entries(stats.byFailure).sort((a, b) => b[1] - a[1])

  return (
    <details
      className="import-stats no-print"
      onToggle={(event) => {
        if (event.currentTarget.open) setStats(readImportStats())
      }}
    >
      <summary>Import statistics on this device</summary>
      <p className="import-stats__notice">{IMPORT_STATS_NOTICE}</p>
      {stats !== null && (
        <>
          <p>
            Files tried: {stats.totals.attempted}. Opened: {stats.totals.succeeded}. Failed: {stats.totals.failed}.
          </p>
          <ul className="import-stats__list">
            {IMPORT_FORMATS.filter((f) => stats.byFormat[f].attempted > 0).map((f) => (
              <li key={f}>
                {f}: {stats.byFormat[f].attempted} tried, {stats.byFormat[f].succeeded} opened, {stats.byFormat[f].failed} failed
              </li>
            ))}
            {failures.map(([code, n]) => (
              <li key={code}>
                {code}: {n}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="pb-button"
            aria-label="Clear import statistics"
            onClick={() => {
              clearImportStats()
              setStats(readImportStats())
            }}
          >
            Clear
          </button>
        </>
      )}
    </details>
  )
}

export default ImportStats
