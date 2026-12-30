import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Dispatch, ReactElement } from 'react'
// engine.ts and synthesiser.ts are reached solely through loadEngine (D-013); only types are imported here.
import { createAudioContext } from '../../audio/context.ts'
import { buildTimeline } from '../../audio/timeline.ts'
import { defaultTempoOf } from '../../audio/tempoMap.ts'
import type { EngineModule, PlaybackEngine } from '../../audio/types.ts'
import type { Score } from '../../music/types.ts'
import type { PartRange } from '../../audio/recordedChoir/range.ts'
import type { ScoreView } from '../../presentation/scoreViewModel.ts'
import { announcedPercent, getRecordedStatus, CC_BY_4_URL, isLowMemoryDevice, RECORDED_BANK_BYTES, RECORDED_CHOIR_CREDIT_TEXT, RECORDED_LOW_MEMORY_NOTE, readDeviceMemory, RECORDED_MEMORY_MESSAGE, RecordedChoirError, RecordedMemoryError, subscribeRecordedStatus, VOCALSET_URL } from '../../audio/recordedChoir/status.ts'
import { CHOIR_VOWEL_IDS, CHOIR_VOWEL_LABELS, hasVowelChoice, INSTRUMENT_LABELS, isChoirInstrument, isChoirVowel, isInstrumentId, isRecordedChoir, selectableInstruments, useChoirVowel, useInstrument } from '../../state/instrumentPreference.ts'
import { useFollowDynamics } from '../../state/dynamicsPreference.ts'
import { MAX_TEMPO, MIN_TEMPO } from '../../state/playbackState.ts'
import type { PlaybackAction, PlaybackState } from '../../state/playbackState.ts'
import PartMixer from './PartMixer.tsx'
import FloatingToolbar from './FloatingToolbar.tsx'

interface PlaybackControlsProps {
  /** The score to sound; the transposed score when a key shift is active. */
  score: Score
  /**
   * The score as imported. A different `sourceScore` resets tempo, loop and mix (Req 5.3); a new
   * `score` with the same `sourceScore` (a key change) only stops playback and loads the new pitches.
   */
  sourceScore: Score
  view: ScoreView
  state: PlaybackState
  dispatch: Dispatch<PlaybackAction>
  /** "My part" chosen by a practice link for this `sourceScore`, applied by the reset (D-039). */
  initialMyPart: number | null
  /** Dynamic import of the audio engine; called when Play is first pressed. */
  loadEngine: () => Promise<EngineModule>
  /** Opens the import panel's file chooser (D-059). The floating toolbar shows Import only through this. */
  onImport?: () => void
  /** True while an import is running. */
  importBusy?: boolean
  /** True while the Practise page is not on screen (D-106). Playback pauses, so no sound plays behind hidden controls. */
  suspended?: boolean
}

const LOAD_FAILED_MESSAGE =
  'Playback could not be loaded. Check your connection and try again. The score is still available.'
const PLAY_FAILED_MESSAGE = 'Playback could not start. The score is still available.'
const RESUME_TIMEOUT_MESSAGE = 'Tap Play again to start audio.'
/** How long Play waits for the AudioContext to resume before asking the user to tap again. */
const RESUME_TIMEOUT_MS = 3000

/** True when `resume` settled successfully within `ms`; false on timeout or rejection. */
function settledWithin(resume: Promise<void>, ms: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timer = window.setTimeout(() => resolve(false), ms)
    resume.then(
      () => {
        window.clearTimeout(timer)
        resolve(true)
      },
      () => {
        window.clearTimeout(timer)
        resolve(false)
      },
    )
  })
}

function PlaybackControls({ score, sourceScore, view, state, dispatch, initialMyPart, loadEngine, onImport, importBusy = false, suspended = false }: PlaybackControlsProps): ReactElement {
  const ids = useId()
  const tempoId = `${ids}-tempo`
  const startId = `${ids}-start`
  const endId = `${ids}-end`
  const instrumentId = `${ids}-instrument`
  const vowelId = `${ids}-vowel`
  const [instrument, chooseInstrument] = useInstrument()
  const [vowel, chooseVowel] = useChoirVowel()
  const [followDynamics, chooseFollowDynamics] = useFollowDynamics()
  const dynamicsId = `${ids}-dynamics`

  const engineRef = useRef<PlaybackEngine | null>(null)
  /** Created synchronously in the first Play click (iOS user gesture) and handed to the engine. */
  const contextRef = useRef<AudioContext | null>(null)
  /** Bumped by Pause and Stop, so a Play that is still waiting knows it was cancelled. */
  const cancelRef = useRef(0)
  const mountedRef = useRef(false)
  /** Bumped when a new score loads, so a Play that was waiting for the engine can tell it is stale. */
  const generationRef = useRef(0)
  const latestRef = useRef(state)
  const instrumentRef = useRef(instrument)
  const vowelRef = useRef(vowel)
  const followRef = useRef(followDynamics)

  const timeline = useMemo(() => buildTimeline(score), [score])
  /** The score's own first tempo, which the tempo control starts at (D-111); 80 when the score states none. */
  const scoreTempo = defaultTempoOf(timeline.tempoMap)
  const tempoChanges = (timeline.tempoMap?.length ?? 0) > 1
  const partCount = score.parts.length
  const voices = useMemo(() => score.parts.map((part) => part.voice), [score])
  const [voiceLoadFailed, setVoiceLoadFailed] = useState(false)
  const recordedStatus = useSyncExternalStore(subscribeRecordedStatus, getRecordedStatus)
  const measureCount = timeline.measureStartBeats.length

  useEffect(() => {
    latestRef.current = state
  })
  useEffect(() => {
    instrumentRef.current = instrument
    // The vowel is sent only for Choir Voice, so the other instruments see exactly the calls they always did.
    if (isChoirInstrument(instrument)) engineRef.current?.setVowel(vowelRef.current)
    engineRef.current?.setInstrument(instrument)
  }, [instrument])
  // Choosing Choir Voice fetches its chunk at once (a separate file, D-105), so it is cached for offline use
  // and ready by the first Play. If the fetch fails the selection stays Choir Voice, that Play uses Synth, and
  // the next Play tries the fetch again (see checkChoirChunk, called from startPlayback, and the engine).
  const checkChoirChunk = useCallback((): (() => void) => {
    let current = true
    const chunk = import('../../audio/choirVoice.ts')
    chunk.then(
      () => {
        if (current && mountedRef.current) setVoiceLoadFailed(false)
      },
      () => {
        if (current && mountedRef.current) setVoiceLoadFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [])
  useEffect(() => {
    if (!isChoirInstrument(instrument)) return
    return checkChoirChunk()
  }, [instrument, checkChoirChunk])
  // Choosing ACAPELLA downloads its recordings at once (about 8 MB, first time only) and keeps them for offline
  // use. Its own status line below shows the progress or the failure; it never falls back to another instrument.
  const loadRecorded = useCallback((): void => {
    void import('../../audio/recordedChoir/loader.ts').then((module) => module.loadRecordedSource()).catch(() => undefined)
  }, [])
  // The Try again button: drops whatever failed and starts over from the cached (or downloaded) recordings.
  const recordedStatusRef = useRef<HTMLDivElement>(null)
  const recordedErrorRef = useRef<string | null>(null)
  const retryRecorded = useCallback((): void => {
    // The failure a Play put on screen (it may be older than the status line's, after several retries). When the retry works, that
    // banner goes at once; it would otherwise stay until the next Play.
    const shown = recordedErrorRef.current
    // The button is about to unmount: keep keyboard and screen-reader focus on the status line, which stays and announces the progress.
    recordedStatusRef.current?.focus()
    void import('../../audio/recordedChoir/loader.ts')
      .then((module) => module.retryRecordedSource())
      .then(() => {
        if (mountedRef.current && shown !== null) dispatch({ type: 'errorCleared', message: shown })
      })
      .catch(() => undefined)
  }, [dispatch])
  useEffect(() => {
    if (!isRecordedChoir(instrument)) return
    loadRecorded()
    // Leaving ACAPELLA (another instrument, or leaving the page) cancels a load in flight and releases the worker and the decoded bank
    // (about 13 MB). The recordings stay in Cache Storage, so choosing ACAPELLA again is quick.
    return () => {
      void import('../../audio/recordedChoir/loader.ts').then((module) => module.releaseRecordedSource()).catch(() => undefined)
    }
  }, [instrument, loadRecorded])
  // Notes the recorded singers never sang within 1.5 semitones are still played (the approved baseline shifts them), and the
  // player is told so per part. Counted from the score and the bank header once the recordings are loaded: no audio work.
  const recordedLoaded = recordedStatus.phase === 'ready' || recordedStatus.phase === 'preparing' || recordedStatus.phase === 'catching-up'
  const [recordedRanges, setRecordedRanges] = useState<{ timeline: typeof timeline; parts: PartRange[] } | null>(null)
  useEffect(() => {
    if (!isRecordedChoir(instrument) || !recordedLoaded) return
    let current = true
    void Promise.all([import('../../audio/recordedChoir/range.ts'), import('../../audio/recordedChoir/loader.ts')])
      .then(([range, loader]) => {
        const source = loader.getRecordedSource()
        if (current && mountedRef.current && source !== null) setRecordedRanges({ timeline, parts: range.rangeReport(timeline, voices, source.info.singerMidis) })
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [instrument, recordedLoaded, timeline, voices])
  const outOfRange = recordedRanges !== null && recordedRanges.timeline === timeline ? recordedRanges.parts.filter((p) => p.beyond > 0) : []
  useEffect(() => {
    followRef.current = followDynamics
    engineRef.current?.setFollowDynamics(followDynamics)
  }, [followDynamics])
  useEffect(() => {
    vowelRef.current = vowel
    if (isChoirInstrument(instrumentRef.current)) engineRef.current?.setVowel(vowel)
  }, [vowel])

  // Create and dispose with the component (StrictMode runs this twice; the engine is created later).
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (engineRef.current !== null) engineRef.current.dispose()
      else void contextRef.current?.close().catch(() => undefined)
      engineRef.current = null
      contextRef.current = null
    }
  }, [])

  // A new score resets playback state and stops any playback of the old one (Req 5.3).
  useEffect(() => {
    dispatch({ type: 'reset', partCount, measureCount, myPart: initialMyPart, tempo: scoreTempo })
  }, [sourceScore, partCount, measureCount, initialMyPart, scoreTempo, dispatch])

  // A new timeline (new score, or the same score in another key) stops playback of the old one and
  // loads the new one. Tempo, loop and mix are kept on a key change.
  useEffect(() => {
    generationRef.current += 1
    cancelRef.current += 1
    dispatch({ type: 'stopped' })
    engineRef.current?.load(timeline, partCount, voices)
    return () => {
      engineRef.current?.stop()
    }
  }, [timeline, partCount, voices, dispatch])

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
    const cancelled = cancelRef.current
    const alive = (): boolean => mountedRef.current && generationRef.current === token && cancelRef.current === cancelled

    // Everything up to the first await runs inside the click, which iOS Safari requires: create
    // the AudioContext on the first Play and call resume() without waiting for it.
    let audio = contextRef.current
    if (audio === null) {
      try {
        audio = createAudioContext()
      } catch (error: unknown) {
        dispatch({ type: 'failed', message: error instanceof Error ? error.message : PLAY_FAILED_MESSAGE })
        return
      }
      contextRef.current = audio
    }
    // Wrapped at once so a rejection is never unhandled while the engine is still loading.
    let resumed: Promise<boolean> | null = null
    if (audio.state !== 'running') {
      let resume: Promise<void>
      try {
        resume = audio.resume()
      } catch {
        resume = Promise.reject(new Error('resume failed'))
      }
      resumed = settledWithin(resume, RESUME_TIMEOUT_MS)
    }
    if (engineRef.current === null || resumed !== null) dispatch({ type: 'engineLoading' })
    // A Play with Choir Voice selected retries the chunk fetch if it failed (the engine does the same).
    if (isChoirInstrument(instrumentRef.current)) checkChoirChunk()

    let engine = engineRef.current
    if (engine === null) {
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
        created = loaded.createEngine(audio)
      } catch (error: unknown) {
        if (alive()) dispatch({ type: 'failed', message: error instanceof Error ? error.message : PLAY_FAILED_MESSAGE })
        return
      }
      created.onBeat((position) => dispatch({ type: 'position', position }))
      created.onEnd(() => dispatch({ type: 'stopped' }))
      created.load(timeline, partCount, voices)
      const current = latestRef.current
      created.setTempo(current.tempo)
      created.setLoop(
        current.loop.enabled ? { startMeasure: current.loop.startMeasure, endMeasure: current.loop.endMeasure } : null,
      )
      created.setMix(current.parts, current.myPart)
      // The engine follows dynamics until told otherwise, which is the default, so only an opted-out visit says so.
      if (!followRef.current) created.setFollowDynamics(false)
      if (isChoirInstrument(instrumentRef.current)) created.setVowel(vowelRef.current)
      created.setInstrument(instrumentRef.current)
      engineRef.current = created
      engine = created
    }

    if (resumed !== null) {
      const running = await resumed
      if (!alive()) return
      if (!running) {
        // Play is enabled again (status 'error' is not 'loading-engine').
        dispatch({ type: 'failed', message: RESUME_TIMEOUT_MESSAGE })
        return
      }
    }

    let started: boolean
    try {
      started = await engine.play()
    } catch (error: unknown) {
      // Recorded Choir says exactly why it cannot play (it never plays another instrument instead).
      if (error instanceof RecordedMemoryError) {
        // The panel below already shows (and announces) this message with Try again: a second alert in state.error would be read twice.
        if (alive()) dispatch({ type: 'stopped' })
        return
      }
      if (error instanceof RecordedChoirError) recordedErrorRef.current = error.message
      if (alive()) dispatch({ type: 'failed', message: error instanceof RecordedChoirError ? error.message : PLAY_FAILED_MESSAGE })
      return
    }
    if (!alive()) {
      engine.stop()
      return
    }
    // The start was cancelled while it waited (another instrument was chosen): nothing is playing, so the page says so.
    if (started === false) {
      dispatch({ type: 'stopped' })
      return
    }
    dispatch({ type: 'playing' })
  }, [dispatch, loadEngine, timeline, partCount, voices, checkChoirChunk])

  // Pause keeps the engine's position; the next Play resumes from it (no position is passed).
  const pause = (): void => {
    cancelRef.current += 1
    engineRef.current?.pause()
    dispatch({ type: 'paused' })
  }

  const onPlayPause = (): void => {
    if (state.status === 'playing') {
      pause()
      return
    }
    void startPlayback()
  }

  const onStop = (): void => {
    cancelRef.current += 1
    engineRef.current?.stop()
    dispatch({ type: 'stopped' })
  }

  // Leaving the Practise page pauses playback (a Play still waiting for the engine is cancelled). The position is
  // kept, so Play on return continues from there.
  useEffect(() => {
    if (!suspended) return
    const status = latestRef.current.status
    if (status === 'playing') {
      cancelRef.current += 1
      engineRef.current?.pause()
      dispatch({ type: 'paused' })
    } else if (status === 'loading-engine') {
      cancelRef.current += 1
      dispatch({ type: 'stopped' })
    }
  }, [suspended, dispatch])

  const loading = state.status === 'loading-engine'
  const active = state.status === 'playing' || state.status === 'paused'
  const names = view.summary.parts.map((p) => p.controlName)

  const measureOptions = view.measures.map((measure, index) => (
    <option key={index} value={index}>
      {`Measure ${measure.number}`}
    </option>
  ))

  return (
    <>
      {onImport !== undefined ? (
        <FloatingToolbar
          status={state.status}
          importBusy={importBusy}
          onPlay={() => void startPlayback()}
          onPause={pause}
          onStop={onStop}
          onImport={onImport}
        />
      ) : null}
      <div className="transport" role="group" aria-label="Transport">
        <button type="button" className="pb-button pb-button--primary" onClick={onPlayPause} disabled={loading}>
          {loading ? 'Loading…' : state.status === 'playing' ? 'Pause' : 'Play'}
        </button>
        <button type="button" className="pb-button" onClick={onStop} disabled={!active && !loading}>
          Stop
        </button>
        <div className="transport__tempo">
          <label htmlFor={tempoId}>Tempo (beats per minute)</label>
          <div className="transport__tempo-input">
            <input
              id={tempoId}
              type="range"
              min={MIN_TEMPO}
              max={MAX_TEMPO}
              step={1}
              value={state.tempo}
              aria-valuetext={`${state.tempo} beats per minute`}
              {...(tempoChanges ? { 'aria-describedby': `${tempoId}-note` } : {})}
              onChange={(event) => dispatch({ type: 'setTempo', bpm: Number(event.currentTarget.value) })}
            />
            {/* Not a live region: the slider's own value text is read when it is focused. */}
            <output htmlFor={tempoId} aria-live="off">
              {state.tempo} BPM
            </output>
          </div>
          {tempoChanges ? (
            <p className="transport__tempo-note" id={`${tempoId}-note`}>
              The score changes tempo. This sets the opening tempo; the changes keep their proportion.
            </p>
          ) : null}
        </div>
      </div>

      <section className="playback" aria-labelledby={`${ids}-title`}>
        <h2 id={`${ids}-title`}>Playback</h2>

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

        {timeline.dynamics === true ? (
          <div className="playback__dynamics">
            <label className="pb-choice">
              <input type="checkbox" id={dynamicsId} checked={followDynamics} onChange={(event) => chooseFollowDynamics(event.currentTarget.checked)} />
              Follow written dynamics
            </label>
          </div>
        ) : null}

        <div className="pb-select">
          <label htmlFor={instrumentId}>Instrument</label>
          <select
            id={instrumentId}
            value={instrument}
            onChange={(event) => {
              const value = event.currentTarget.value
              if (isInstrumentId(value)) chooseInstrument(value)
            }}
          >
            {selectableInstruments().map((id) => (
              <option key={id} value={id}>
                {INSTRUMENT_LABELS[id]}
              </option>
            ))}
          </select>
        </div>

        {hasVowelChoice(instrument) ? (
          <div className="pb-select">
            <label htmlFor={vowelId}>Choir vowel</label>
            <select
              id={vowelId}
              value={vowel}
              onChange={(event) => {
                const value = event.currentTarget.value
                if (isChoirVowel(value)) chooseVowel(value)
              }}
            >
              {CHOIR_VOWEL_IDS.map((id) => (
                <option key={id} value={id}>
                  {CHOIR_VOWEL_LABELS[id]}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {isRecordedChoir(instrument) ? (
          <>
            <p className="playback__credit">
              {RECORDED_CHOIR_CREDIT_TEXT}{' '}
              <a href={VOCALSET_URL} target="_blank" rel="noopener noreferrer">
                VocalSet
              </a>
              {' · '}
              <a href={CC_BY_4_URL} target="_blank" rel="noopener noreferrer">
                CC BY 4.0
              </a>
            </p>
            {isLowMemoryDevice(readDeviceMemory()) ? (
              <p className="playback__credit" data-testid="recorded-low-memory-note">
                {RECORDED_LOW_MEMORY_NOTE}
              </p>
            ) : null}
            <RecordedProgress status={recordedStatus} liveRef={recordedStatusRef} />
            {outOfRange.length > 0 ? (
              <p className="playback__credit" data-testid="recorded-range-notice">
                Outside the recorded range (more than 1.5 semitones from any note the singers recorded; these notes are played
                pitch-shifted, so they sound less natural):{' '}
                {outOfRange
                  .map((p) => `${score.parts[p.partIndex]?.name ?? `Part ${p.partIndex + 1}`} ${p.beyond} of ${p.notes} notes (up to about ${p.maxDistance.toFixed(1)} semitones)`)
                  .join('; ')}
                .
              </p>
            ) : null}
            {recordedStatus.phase === 'failed' ? (
              <p className="playback__error" role="alert">
                {recordedStatus.message}
                {recordedStatus.message === RECORDED_MEMORY_MESSAGE ? ' ' : ' Nothing will play until it loads; no other instrument is used in its place. '}
                <button type="button" className="pb-button" onClick={retryRecorded}>
                  Try again
                </button>
              </p>
            ) : null}
          </>
        ) : null}
        {isChoirInstrument(instrument) && voiceLoadFailed ? (
          <p className="playback__error" role="status">
            Choir Voice could not be loaded (it needs to be downloaded once). Playing with Synth this time; it will try again next time you press Play.
          </p>
        ) : null}

        <PartMixer
          names={names}
          incomplete={view.summary.parts.map((p) => p.playbackIncomplete)}
          parts={state.parts} myPart={state.myPart} dispatch={dispatch} />

        {state.error !== null ? (
          <p className="playback__error" role="alert">
            {state.error}
          </p>
        ) : null}
      </section>
    </>
  )
}

/**
 * One persistent live region: it is in the page before its text changes, so changes are announced. The exact percentage is shown
 * but hidden from assistive technology (aria-hidden); the announced text is the coarse one and changes only at the milestones.
 */
function RecordedProgress({ status, liveRef }: { status: ReturnType<typeof getRecordedStatus>; liveRef: React.RefObject<HTMLDivElement | null> }): ReactElement {
  const exact = Math.round(status.progress * 100)
  const coarse = announcedPercent(status.progress)
  let shown: string | null = null
  let spoken: string | null = null
  if (status.phase === 'loading') {
    shown = status.local
      ? `Loading the recordings from this device: ${exact}%`
      : `Downloading the recordings: ${exact}% (about ${Math.round(RECORDED_BANK_BYTES / 1e6)} MB, first time only; they are then kept on this device for offline use).`
    spoken = status.local ? `Loading the recordings from this device: ${coarse}%` : `Downloading the recordings: ${coarse}%`
  } else if (status.phase === 'preparing') {
    shown = `Preparing the choir: ${exact}%`
    spoken = `Preparing the choir: ${coarse}%`
  } else if (status.phase === 'catching-up') {
    // A wait inside a hymn that has sounded: no percentage and no "Preparing". The region is polite and atomic, so it is read once.
    shown = 'Waiting for the choir to catch up…'
  } else if (status.phase === 'ready') {
    shown = 'ACAPELLA is ready.'
  }
  return (
    <div ref={liveRef} className="playback__credit playback__live" role="status" aria-live="polite" aria-atomic="true" tabIndex={-1}>
      {shown === null ? null : spoken === null ? (
        shown
      ) : (
        <>
          <span aria-hidden="true">{shown}</span>
          <span className="sr-only">{spoken}</span>
        </>
      )}
    </div>
  )
}

export default PlaybackControls
