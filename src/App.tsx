import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import type { ReactElement } from 'react'
import ImportPanel from './components/ScoreImport/ImportPanel.tsx'
import PlaybackControls from './components/PlaybackControls/PlaybackControls.tsx'
import type { EngineModule } from './audio/types.ts'
import ScoreView from './components/ScoreView/ScoreView.tsx'
import TransposeControl from './components/ScoreView/TransposeControl.tsx'
import PrintControls from './components/Print/PrintControls.tsx'
import OfflineStatus from './components/OfflineStatus.tsx'
import ShareControls from './components/ShareControls.tsx'
import { SAMPLE_CATALOGUE } from './import/samples/catalogue.ts'
import { parsePracticeLink } from './share/practiceLink.ts'
import type { PracticeSettings } from './share/practiceLink.ts'
import { loadSampleScore, runImportPipeline } from './import/pipeline.ts'
import type { PipelineResult } from './import/pipeline.ts'
import type { ImportSource } from './state/importState.ts'
import { initialPlaybackState, playbackReducer } from './state/playbackState.ts'
import { importReducer, initialImportState } from './state/importState.ts'
import { initialTransposeState, shiftFor, transposeReducer } from './state/transposeState.ts'
import { availableShifts, firstKeyOf, transposeScore } from './music/transpose.ts'
import { solfaForScore } from './music/solfa/convert.ts'
import { SatbVoice } from './music/types.ts'
import type { Score } from './music/types.ts'
import { DEFAULT_CONVENTIONS } from './presentation/conventions.ts'
import { buildScoreView } from './presentation/scoreViewModel.ts'
import './App.css'
import './print/printStyles.css'

// The audio engine is loaded only when Play is first pressed (D-013).
function loadEngine(): Promise<EngineModule> {
  return import('./audio/engine.ts')
}

function App(): ReactElement {
  const [state, dispatch] = useReducer(importReducer, initialImportState)
  const [playback, playbackDispatch] = useReducer(playbackReducer, initialPlaybackState)
  const [transposeState, transposeDispatch] = useReducer(transposeReducer, initialTransposeState)
  const lastRequestId = useRef(0)
  // Settings from an opened practice link, applied once its sample has loaded (D-039).
  const pendingPractice = useRef<PracticeSettings | null>(null)
  const linkChecked = useRef(false)

  // The shift belongs to one imported score; a new import shows the original key (Req 2.4).
  const source = state.score
  const shiftOptions = useMemo(() => (source === null ? [] : availableShifts(source)), [source])
  const requested = shiftFor(transposeState, source)
  const shift = shiftOptions.some((option) => option.shift === requested && option.available) ? requested : 0
  const shown = useMemo(() => {
    if (source === null || shift === 0) return null
    const moved = transposeScore(source, shift)
    const original = firstKeyOf(source)
    if (moved === null || original === null) return null
    return { score: moved, view: buildScoreView(moved, solfaForScore(moved), DEFAULT_CONVENTIONS, { semitones: shift, original }) }
  }, [source, shift])
  const playScore = shown?.score ?? source
  const playView = shown?.view ?? state.view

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
      void run({ kind: 'file', label: file.name, file }, () => runImportPipeline(file))
    },
    [run],
  )

  const importSample = useCallback(
    (name: string, displayName: string): void => {
      void run({ kind: 'sample', label: displayName, sampleName: name }, () => loadSampleScore(name))
    },
    [run],
  )

  // A practice link (#sample=...&shift=...&part=...) loads that sample on start. Invalid values are ignored.
  useEffect(() => {
    if (linkChecked.current) return
    linkChecked.current = true
    const settings = parsePracticeLink(window.location.hash, {
      samples: SAMPLE_CATALOGUE.map((entry) => entry.name),
      partNames: Object.values(SatbVoice),
    })
    const entry = settings === null ? undefined : SAMPLE_CATALOGUE.find((candidate) => candidate.name === settings.sample)
    if (settings === null || entry === undefined) return
    pendingPractice.current = settings
    importSample(entry.name, entry.displayName)
  }, [importSample])

  // Runs after PlaybackControls has reset its state for the new score (child effects run first).
  const loadedSource = state.loadedSource
  useEffect(() => {
    const pending = pendingPractice.current
    if (pending === null || source === null || loadedSource?.sampleName !== pending.sample) return
    pendingPractice.current = null
    transposeDispatch({ type: 'set', score: source, shift: pending.shift })
    if (pending.part === null) return
    const index = source.parts.findIndex((part) => part.voice === pending.part)
    if (index >= 0) playbackDispatch({ type: 'setMyPart', part: index })
  }, [source, loadedSource])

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
        {source !== null && playScore !== null && playView !== null ? (
          <PlaybackControls
            score={playScore}
            sourceScore={source}
            view={playView}
            state={playback}
            dispatch={playbackDispatch}
            loadEngine={loadEngine}
          />
        ) : null}
        {source !== null && playView !== null ? (
          <>
            <section className="tools" aria-label="Key and printing">
              <TransposeControl
                options={shiftOptions}
                shift={shift}
                onChange={(next) => transposeDispatch({ type: 'set', score: source, shift: next })}
              />
              <PrintControls parts={playView.summary.parts} />
            </section>
            {loadedSource !== null ? (
              <section className="tools" aria-label="Share">
                <ShareControls
                  source={loadedSource}
                  shift={shift}
                  part={playback.myPart === null ? null : (source.parts[playback.myPart]?.voice ?? null)}
                />
              </section>
            ) : null}
            <ScoreView view={playView} position={playback.position} />
          </>
        ) : null}
      </main>

      <footer className="app__footer">
        <OfflineStatus />
        <p>Works in your browser. Designed for private, on-device score practice.</p>
      </footer>
    </div>
  )
}

export default App
