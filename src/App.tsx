import { useCallback, useReducer, useRef } from 'react'
import type { ReactElement } from 'react'
import ImportPanel from './components/ScoreImport/ImportPanel.tsx'
import ScoreView from './components/ScoreView/ScoreView.tsx'
import { loadSampleScore, runImportPipeline } from './import/pipeline.ts'
import type { PipelineResult } from './import/pipeline.ts'
import type { ImportSource } from './state/importState.ts'
import { importReducer, initialImportState } from './state/importState.ts'
import { solfaForScore } from './music/solfa/convert.ts'
import type { Score } from './music/types.ts'
import { DEFAULT_CONVENTIONS } from './presentation/conventions.ts'
import { buildScoreView } from './presentation/scoreViewModel.ts'
import './App.css'

function App(): ReactElement {
  const [state, dispatch] = useReducer(importReducer, initialImportState)
  const lastRequestId = useRef(0)

  const run = useCallback(
    async (source: ImportSource, start: () => Promise<PipelineResult<Score>>): Promise<void> => {
      lastRequestId.current += 1
      const requestId = lastRequestId.current
      dispatch({ type: 'start', requestId, source })
      try {
        const result = await start()
        if (result.ok) {
          const score = result.value
          const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS)
          dispatch({ type: 'success', requestId, score, view })
        } else {
          dispatch({
            type: 'failure',
            requestId,
            error: { code: result.error.code, message: result.error.message },
          })
        }
      } catch {
        dispatch({
          type: 'failure',
          requestId,
          error: { code: 'INTERNAL_ERROR', message: 'Something went wrong while showing this score.' },
        })
      }
    },
    [],
  )

  const importFile = useCallback(
    (file: File): void => {
      void run({ kind: 'file', label: file.name }, () => runImportPipeline(file))
    },
    [run],
  )

  const importSample = useCallback(
    (name: string, displayName: string): void => {
      void run({ kind: 'sample', label: displayName }, () => loadSampleScore(name))
    },
    [run],
  )

  return (
    <div className="app">
      <header className="app__header">
        <h1>
          <span className="app__logo" aria-hidden="true">
            ♪
          </span>
          Solfa Studio
        </h1>
        <p className="app__tagline">Sol-fa practice for choir singers, one part at a time.</p>
      </header>

      <main className="app__main">
        <ImportPanel
          status={state.status}
          source={state.source}
          error={state.error}
          hasScore={state.view !== null}
          onImportFile={importFile}
          onImportSample={importSample}
        />
        {state.view !== null ? <ScoreView view={state.view} /> : null}
      </main>

      <footer className="app__footer">
        <p>Works in your browser. Designed for private, on-device score practice.</p>
      </footer>
    </div>
  )
}

export default App
