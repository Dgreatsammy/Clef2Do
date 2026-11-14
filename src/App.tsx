import { useCallback, useReducer, useRef } from 'react'
import type { ReactElement } from 'react'
import ImportPanel from './components/ScoreImport/ImportPanel.tsx'
import PlaybackControls from './components/PlaybackControls/PlaybackControls.tsx'
import type { EngineModule } from './audio/types.ts'
import ScoreView from './components/ScoreView/ScoreView.tsx'
import { loadSampleScore, runImportPipeline } from './import/pipeline.ts'
import type { PipelineResult } from './import/pipeline.ts'
import type { ImportSource } from './state/importState.ts'
import { initialPlaybackState, playbackReducer } from './state/playbackState.ts'
import { importReducer, initialImportState } from './state/importState.ts'
import { solfaForScore } from './music/solfa/convert.ts'
import type { Score } from './music/types.ts'
import { DEFAULT_CONVENTIONS } from './presentation/conventions.ts'
import { buildScoreView } from './presentation/scoreViewModel.ts'
import './App.css'

// The audio engine is loaded only when Play is first pressed (D-013).
function loadEngine(): Promise<EngineModule> {
  return import('./audio/engine.ts')
}

function App(): ReactElement {
  const [state, dispatch] = useReducer(importReducer, initialImportState)
  const [playback, playbackDispatch] = useReducer(playbackReducer, initialPlaybackState)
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
    <div className={state.score !== null ? 'app app--has-transport' : 'app'}>
      <header className="app__header">
        <h1>
          <span className="app__logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" focusable="false">
              <ellipse cx="8" cy="18" rx="4" ry="3" transform="rotate(-20 8 18)" />
              <rect x="10.8" y="3" width="2" height="14.5" />
              <path d="M12.8 3c.8 4.2 6.2 4.4 6.2 10.2 0-2.6-2.4-4.4-6.2-5z" />
            </svg>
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
        {state.score !== null && state.view !== null ? (
          <PlaybackControls
            score={state.score}
            view={state.view}
            state={playback}
            dispatch={playbackDispatch}
            loadEngine={loadEngine}
          />
        ) : null}
        {state.view !== null ? <ScoreView view={state.view} position={playback.position} /> : null}
      </main>

      <footer className="app__footer">
        <p>Works in your browser. Designed for private, on-device score practice.</p>
      </footer>
    </div>
  )
}

export default App
