import { useCallback, useEffect, useId, useMemo, useRef } from 'react'
import type { Dispatch, ReactElement } from 'react'
// engine.ts and synthesiser.ts are reached solely through loadEngine (D-013); only types are imported here.
import { buildTimeline } from '../../audio/timeline.ts'
import type { EngineModule, PlaybackEngine } from '../../audio/types.ts'
import type { Score } from '../../music/types.ts'
import type { ScoreView } from '../../presentation/scoreViewModel.ts'
import { MAX_TEMPO, MIN_TEMPO } from '../../state/playbackState.ts'
import type { PlaybackAction, PlaybackState } from '../../state/playbackState.ts'
import PartMixer from './PartMixer.tsx'

interface PlaybackControlsProps {
  score: Score
  view: ScoreView
  state: PlaybackState
  dispatch: Dispatch<PlaybackAction>
  /** Dynamic import of the audio engine; called when Play is first pressed. */
  loadEngine: () => Promise<EngineModule>
}

const LOAD_FAILED_MESSAGE =
  'Playback could not be loaded. Check your connection and try again. The score is still available.'
const PLAY_FAILED_MESSAGE = 'Playback could not start. The score is still available.'

function PlaybackControls({ score, view, state, dispatch, loadEngine }: PlaybackControlsProps): ReactElement {
  const ids = useId()
  const tempoId = `${ids}-tempo`
  const startId = `${ids}-start`
  const endId = `${ids}-end`

  const engineRef = useRef<PlaybackEngine | null>(null)
  const mountedRef = useRef(false)
  /** Bumped when a new score loads, so a Play that was waiting for the engine can tell it is stale. */
  const generationRef = useRef(0)
  const latestRef = useRef(state)

  const timeline = useMemo(() => buildTimeline(score), [score])
  const partCount = score.parts.length
  const measureCount = timeline.measureStartBeats.length

  useEffect(() => {
    latestRef.current = state
  })

  // Create and dispose with the component (StrictMode runs this twice; the engine is created later).
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      engineRef.current?.dispose()
      engineRef.current = null
    }
  }, [])

  // A new score resets playback state and stops any playback of the old one (Req 5.3).
  useEffect(() => {
    generationRef.current += 1
    dispatch({ type: 'reset', partCount, measureCount })
    engineRef.current?.load(timeline, partCount)
    return () => {
      engineRef.current?.stop()
    }
  }, [timeline, partCount, measureCount, dispatch])

  const loopEnabled = state.loop.enabled
  const loopStart = state.loop.startMeasure
  const loopEnd = state.loop.endMeasure
  useEffect(() => {
    engineRef.current?.setTempo(state.tempo)
  }, [state.tempo])
  useEffect(() => {
    engineRef.current?.setLoop(loopEnabled ? { startMeasure: loopStart, endMeasure: loopEnd } : null)
  }, [loopEnabled, loopStart, loopEnd])
  useEffect(() => {
    engineRef.current?.setMix(state.parts, state.myPart)
  }, [state.parts, state.myPart])

  const startPlayback = useCallback(async (): Promise<void> => {
    const token = generationRef.current
    const alive = (): boolean => mountedRef.current && generationRef.current === token
    let engine = engineRef.current

    if (engine === null) {
      dispatch({ type: 'engineLoading' })
      let loaded: EngineModule
      try {
        loaded = await loadEngine()
      } catch {
        if (alive()) dispatch({ type: 'failed', message: LOAD_FAILED_MESSAGE })
        return
      }
      if (!alive()) return
      let created: PlaybackEngine
      try {
        created = loaded.createEngine()
      } catch (error: unknown) {
        dispatch({ type: 'failed', message: error instanceof Error ? error.message : PLAY_FAILED_MESSAGE })
        return
      }
      created.onBeat((position) => dispatch({ type: 'position', position }))
      created.onEnd(() => dispatch({ type: 'stopped' }))
      created.load(timeline, partCount)
      const current = latestRef.current
      created.setTempo(current.tempo)
      created.setLoop(
        current.loop.enabled ? { startMeasure: current.loop.startMeasure, endMeasure: current.loop.endMeasure } : null,
      )
      created.setMix(current.parts, current.myPart)
      engineRef.current = created
      engine = created
    }

    try {
      await engine.play()
    } catch {
      if (alive()) dispatch({ type: 'failed', message: PLAY_FAILED_MESSAGE })
      return
    }
    if (!alive()) {
      engine.stop()
      return
    }
    dispatch({ type: 'playing' })
  }, [dispatch, loadEngine, timeline, partCount])

  const onPlayPause = (): void => {
    if (state.status === 'playing') {
      engineRef.current?.pause()
      dispatch({ type: 'paused' })
      return
    }
    void startPlayback()
  }

  const onStop = (): void => {
    engineRef.current?.stop()
    dispatch({ type: 'stopped' })
  }

  const loading = state.status === 'loading-engine'
  const active = state.status === 'playing' || state.status === 'paused'
  const names = view.summary.parts.map((p) => p.name)

  const measureOptions = view.measures.map((measure, index) => (
    <option key={index} value={index}>
      {`Measure ${measure.number}`}
    </option>
  ))

  return (
    <section className="playback" aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`}>Playback</h2>

      <div className="playback__transport">
        <button type="button" className="pb-button pb-button--primary" onClick={onPlayPause} disabled={loading}>
          {loading ? 'Loading…' : state.status === 'playing' ? 'Pause' : 'Play'}
        </button>
        <button type="button" className="pb-button" onClick={onStop} disabled={!active}>
          Stop
        </button>
        <div className="playback__tempo">
          <label htmlFor={tempoId}>Tempo (beats per minute)</label>
          <div className="playback__tempo-input">
            <input
              id={tempoId}
              type="range"
              min={MIN_TEMPO}
              max={MAX_TEMPO}
              step={1}
              value={state.tempo}
              onChange={(event) => dispatch({ type: 'setTempo', bpm: Number(event.currentTarget.value) })}
            />
            <output htmlFor={tempoId}>{state.tempo} BPM</output>
          </div>
        </div>
      </div>

      <div className="playback__loop">
        <label className="pb-choice">
          <input
            type="checkbox"
            checked={state.loop.enabled}
            onChange={(event) => dispatch({ type: 'setLoopEnabled', enabled: event.currentTarget.checked })}
          />
          Loop
        </label>
        <div className="pb-select">
          <label htmlFor={startId}>Loop from</label>
          <select
            id={startId}
            value={state.loop.startMeasure}
            onChange={(event) => dispatch({ type: 'setLoopStart', measure: Number(event.currentTarget.value) })}
          >
            {measureOptions}
          </select>
        </div>
        <div className="pb-select">
          <label htmlFor={endId}>Loop to</label>
          <select
            id={endId}
            value={state.loop.endMeasure}
            onChange={(event) => dispatch({ type: 'setLoopEnd', measure: Number(event.currentTarget.value) })}
          >
            {measureOptions}
          </select>
        </div>
      </div>

      <PartMixer names={names} parts={state.parts} myPart={state.myPart} dispatch={dispatch} />

      {state.error !== null ? (
        <p className="playback__error" role="alert">
          {state.error}
        </p>
      ) : null}
    </section>
  )
}

export default PlaybackControls
