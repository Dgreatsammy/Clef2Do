import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { createAudioContext } from '../../audio/context.ts'
import {
  DURATION_CHOICES, MAX_MIDI, MAX_BPM, MIN_BPM, MIN_MIDI, addNoteAfter, durationLabel, estimateTempo, midiName,
  quantise, removeNote, setPitch, setSteps, shiftPitch, transposeAll,
} from '../../transcribe/melody.ts'
import type { Melody } from '../../transcribe/melody.ts'
import { melodyTimeline } from '../../transcribe/playback.ts'
import { RecorderError, decodeRecording, startRecorder } from '../../transcribe/recorder.ts'
import type { ActiveRecorder, DecodedAudio } from '../../transcribe/recorder.ts'
import { DEFAULT_SENSITIVITY, analyse } from '../../transcribe/segment.ts'
import type { NoteEvent } from '../../transcribe/segment.ts'
import { melodyToMusicXml } from '../../transcribe/toMusicXml.ts'
import type { EngineModule, PlaybackEngine } from '../../audio/types.ts'

/** Longest recording; analysis time and memory grow with length. */
export const MAX_RECORDING_SECONDS = 60

export interface RecorderDeps {
  start: (onFailure: (error: Error) => void) => Promise<ActiveRecorder>
  decode: (blob: Blob) => Promise<DecodedAudio>
  loadEngine: () => Promise<EngineModule>
}

const defaultDeps: RecorderDeps = {
  start: (onFailure) => startRecorder(undefined, onFailure),
  decode: decodeRecording,
  loadEngine: () => import('../../audio/engine.ts'),
}

interface MelodyRecorderProps {
  /** Receives the transcription as a MusicXML file; the app imports it like any other file. */
  onUseMelody: (file: File) => void
  deps?: RecorderDeps
}

type Phase = 'idle' | 'requesting' | 'recording' | 'analysing' | 'ready'

const PITCHES: number[] = []
for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi++) PITCHES.push(midi)

function messageOf(error: unknown): string {
  return error instanceof RecorderError || error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function MelodyRecorder({ onUseMelody, deps = defaultDeps }: MelodyRecorderProps): ReactElement {
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [sensitivity, setSensitivity] = useState(Math.round(DEFAULT_SENSITIVITY * 100))
  const [tempo, setTempo] = useState(80)
  const [melody, setMelody] = useState<Melody | null>(null)
  const [silent, setSilent] = useState(false)
  const [previewing, setPreviewing] = useState(false)

  const recorderRef = useRef<ActiveRecorder | null>(null)
  const audioRef = useRef<DecodedAudio | null>(null)
  const eventsRef = useRef<NoteEvent[]>([])
  const engineRef = useRef<PlaybackEngine | null>(null)
  const mountedRef = useRef(true)
  const urlRef = useRef<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const stopTimer = useCallback((): void => {
    if (timerRef.current !== null) clearInterval(timerRef.current)
    timerRef.current = null
  }, [])

  const stopPreview = useCallback((): void => {
    engineRef.current?.stop()
    engineRef.current?.dispose()
    engineRef.current = null
    if (mountedRef.current) setPreviewing(false)
  }, [])

  const clearUrl = useCallback((): void => {
    if (urlRef.current !== null && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      // Leaving the page area releases the microphone and any audio.
      recorderRef.current?.cancel()
      recorderRef.current = null
      if (timerRef.current !== null) clearInterval(timerRef.current)
      engineRef.current?.dispose()
      engineRef.current = null
      clearUrl()
    }
  }, [clearUrl])

  const detect = useCallback(
    (bpm: number, level: number): void => {
      const audio = audioRef.current
      if (audio === null) return
      const result = analyse(audio.samples, audio.sampleRate, { sensitivity: level / 100 })
      eventsRef.current = result.events
      setSilent(result.events.length === 0)
      setMelody(quantise(result.events, bpm))
    },
    [],
  )

  const stop = useCallback(async (): Promise<void> => {
    const active = recorderRef.current
    if (active === null) return
    recorderRef.current = null
    stopTimer()
    setPhase('analysing')
    try {
      const recording = await active.stop()
      if (!mountedRef.current) return
      clearUrl()
      if (typeof URL.createObjectURL === 'function') {
        urlRef.current = URL.createObjectURL(recording.blob)
        setAudioUrl(urlRef.current)
      }
      const decoded = await deps.decode(recording.blob)
      if (!mountedRef.current) return
      audioRef.current = decoded
      // Let the "Finding notes" state paint before the analysis blocks the thread.
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      if (!mountedRef.current) return
      const result = analyse(decoded.samples, decoded.sampleRate, { sensitivity: sensitivity / 100 })
      const guess = estimateTempo(result.events)
      eventsRef.current = result.events
      setTempo(guess)
      setSilent(result.events.length === 0)
      setMelody(quantise(result.events, guess))
      setPhase('ready')
    } catch (failure: unknown) {
      if (!mountedRef.current) return
      setError(messageOf(failure))
      setPhase(audioRef.current === null ? 'idle' : 'ready')
    }
  }, [clearUrl, deps, sensitivity, stopTimer])

  const start = useCallback(async (): Promise<void> => {
    if (phase === 'requesting' || phase === 'recording' || phase === 'analysing') return
    stopPreview()
    setError(null)
    setPhase('requesting')
    try {
      const active = await deps.start((unattended) => {
        // The recorder failed or stopped by itself before Stop: show the real reason now.
        if (!mountedRef.current) return
        recorderRef.current = null
        stopTimer()
        setError(messageOf(unattended))
        setPhase(audioRef.current === null ? 'idle' : 'ready')
      })
      if (!mountedRef.current) {
        active.cancel()
        return
      }
      recorderRef.current = active
      setSeconds(0)
      setPhase('recording')
      const began = Date.now()
      timerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - began) / 1000)
        setSeconds(elapsed)
        if (elapsed >= MAX_RECORDING_SECONDS) void stop()
      }, 250)
    } catch (failure: unknown) {
      if (!mountedRef.current) return
      setError(messageOf(failure))
      setPhase(audioRef.current === null ? 'idle' : 'ready')
    }
  }, [deps, phase, stop, stopPreview, stopTimer])

  const discard = useCallback((): void => {
    stopPreview()
    audioRef.current = null
    eventsRef.current = []
    clearUrl()
    setAudioUrl(null)
    setMelody(null)
    setSilent(false)
    setError(null)
    setPhase('idle')
  }, [clearUrl, stopPreview])

  const change = (next: (current: Melody) => Melody): void => {
    stopPreview()
    setMelody((current) => (current === null ? current : next(current)))
  }

  const play = useCallback(async (): Promise<void> => {
    if (melody === null) return
    stopPreview()
    // Created inside the click so iOS Safari allows the sound.
    let context: AudioContext
    try {
      context = createAudioContext()
      void context.resume().catch(() => undefined)
    } catch (failure: unknown) {
      setError(messageOf(failure))
      return
    }
    setPreviewing(true)
    try {
      const loaded = await deps.loadEngine()
      if (!mountedRef.current) {
        void context.close().catch(() => undefined)
        return
      }
      const engine = loaded.createEngine(context)
      engineRef.current = engine
      engine.load(melodyTimeline(melody), 1)
      engine.setTempo(melody.bpm)
      engine.onEnd(() => {
        if (engineRef.current === engine) stopPreview()
      })
      await engine.play()
    } catch {
      void context.close().catch(() => undefined)
      engineRef.current = null
      setPreviewing(false)
      setError('The melody could not be played. Playback may not be supported in this browser.')
    }
  }, [deps, melody, stopPreview])

  const xml = useMemo(() => (melody === null ? null : melodyToMusicXml(melody, { title: 'Sung melody' })), [melody])

  const openInScore = (): void => {
    if (xml === null) return
    stopPreview()
    onUseMelody(new File([xml], 'sung-melody.musicxml', { type: 'application/xml' }))
  }

  const download = (): void => {
    if (xml === null || typeof URL.createObjectURL !== 'function') return
    const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'sung-melody.musicxml'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const busy = phase === 'requesting' || phase === 'recording' || phase === 'analysing'
  const statusText =
    phase === 'requesting'
      ? 'Waiting for microphone permission. Allow it in the browser prompt.'
      : phase === 'recording'
        ? `Recording... ${String(seconds)} s of ${String(MAX_RECORDING_SECONDS)} s`
        : phase === 'analysing'
          ? 'Finding the notes...'
          : phase === 'ready'
            ? silent
              ? 'Recording finished. No notes were found.'
              : 'Recording finished. Check the notes below.'
            : 'Not recording.'

  return (
    <section className="melody no-print" aria-label="Sing or hum a melody">
      <h2>Sing or hum a melody</h2>
      <p className="import__hint">
        Sing or hum one note at a time, without accompaniment. The recording stays on this device: it is never uploaded,
        and works offline. The browser asks permission when you press Start Recording.
      </p>
      <div className="melody__controls">
        <button type="button" className="pb-button pb-button--primary" onClick={() => void start()} disabled={busy}>
          Start Recording
        </button>
        <button type="button" className="pb-button" onClick={() => void stop()} disabled={phase !== 'recording'}>
          Stop Recording
        </button>
        <span className={`melody__state melody__state--${phase}`} role="status" aria-live="polite">
          {phase === 'recording' ? <span className="melody__dot" aria-hidden="true" /> : null}
          {statusText}
        </span>
      </div>
      {error !== null ? (
        <div className="import__error" role="alert">
          <p className="import__error-title">Recording problem</p>
          <p>{error}</p>
        </div>
      ) : null}

      {audioUrl !== null && phase !== 'recording' ? (
        <div className="melody__recording">
          <p className="melody__label">Your recording</p>
          <audio controls src={audioUrl} aria-label="Play back your recording" />
        </div>
      ) : null}

      {phase === 'ready' && melody !== null ? (
        <div className="melody__result">
          <div className="melody__settings">
            <label className="tool__field">
              Sensitivity
              <input
                type="range" min={0} max={100} step={5} value={sensitivity}
                onChange={(event) => setSensitivity(Number(event.currentTarget.value))}
              />
              <output>{sensitivity}</output>
            </label>
            <label className="tool__field">
              Tempo (beats per minute)
              <input
                type="number" min={MIN_BPM} max={MAX_BPM} value={tempo} className="melody__number"
                onChange={(event) => setTempo(Number(event.currentTarget.value))}
              />
            </label>
            <button
              type="button" className="pb-button"
              onClick={() => {
                const bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(tempo) || MIN_BPM))
                setTempo(bpm)
                stopPreview()
                detect(bpm, sensitivity)
              }}
            >
              Find notes again
            </button>
            <p className="tool__hint">
              Higher sensitivity finds quieter or less clear notes but may add false ones. Finding notes again replaces
              any edits you made.
            </p>
          </div>

          {melody.notes.length === 0 ? (
            <p className="melody__empty">
              No notes were found. Try a higher sensitivity, sing louder or closer to the microphone, or record again.
            </p>
          ) : (
            <ol className="melody__notes" aria-label="Detected notes">
              {melody.notes.map((note, index) => {
                const n = index + 1
                return (
                  <li key={note.id} className="melody__note">
                    <span className="melody__index">{n}.</span>
                    <label className="melody__field">
                      <span className="melody__field-name">{note.midi === null ? 'Rest' : 'Pitch'}</span>
                      <select
                        aria-label={`Pitch of note ${String(n)}`}
                        value={note.midi === null ? 'rest' : String(note.midi)}
                        onChange={(event) => {
                          const value = event.currentTarget.value
                          change((m) => setPitch(m, note.id, value === 'rest' ? null : Number(value)))
                        }}
                      >
                        <option value="rest">Rest</option>
                        {PITCHES.map((midi) => (
                          <option key={midi} value={midi}>{midiName(midi)}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button" className="pb-button melody__step" aria-label={`Lower note ${String(n)} by a semitone`}
                      disabled={note.midi === null} onClick={() => change((m) => shiftPitch(m, note.id, -1))}
                    >
                      &minus;
                    </button>
                    <button
                      type="button" className="pb-button melody__step" aria-label={`Raise note ${String(n)} by a semitone`}
                      disabled={note.midi === null} onClick={() => change((m) => shiftPitch(m, note.id, 1))}
                    >
                      +
                    </button>
                    <label className="melody__field">
                      <span className="melody__field-name">Length</span>
                      <select
                        aria-label={`Length of note ${String(n)}`}
                        value={String(note.steps)}
                        onChange={(event) => {
                          const value = Number(event.currentTarget.value)
                          change((m) => setSteps(m, note.id, value))
                        }}
                      >
                        {DURATION_CHOICES.some((c) => c.steps === note.steps) ? null : (
                          <option value={note.steps}>{durationLabel(note.steps)}</option>
                        )}
                        {DURATION_CHOICES.map((c) => (
                          <option key={c.steps} value={c.steps}>{c.label}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button" className="pb-button" aria-label={`Add a note after note ${String(n)}`}
                      onClick={() => change((m) => addNoteAfter(m, note.id))}
                    >
                      Add after
                    </button>
                    <button
                      type="button" className="pb-button" aria-label={`Delete note ${String(n)}`}
                      onClick={() => change((m) => removeNote(m, note.id))}
                    >
                      Delete
                    </button>
                  </li>
                )
              })}
            </ol>
          )}

          <div className="melody__actions">
            {melody.notes.length === 0 ? (
              <button type="button" className="pb-button" onClick={() => change((m) => addNoteAfter(m, null))}>
                Add a note
              </button>
            ) : null}
            <button type="button" className="pb-button" onClick={() => change((m) => transposeAll(m, -12))}>
              All notes down an octave
            </button>
            <button type="button" className="pb-button" onClick={() => change((m) => transposeAll(m, 12))}>
              All notes up an octave
            </button>
            {previewing ? (
              <button type="button" className="pb-button" onClick={stopPreview}>Stop melody</button>
            ) : (
              <button
                type="button" className="pb-button" disabled={melody.notes.every((x) => x.midi === null)}
                onClick={() => void play()}
              >
                Play melody
              </button>
            )}
            <button
              type="button" className="pb-button pb-button--primary" disabled={melody.notes.length === 0} onClick={openInScore}
            >
              Open in score
            </button>
            <button type="button" className="pb-button" disabled={melody.notes.length === 0} onClick={download}>
              Download MusicXML
            </button>
            <button type="button" className="pb-button" onClick={discard}>Discard recording</button>
          </div>
          <p className="tool__hint">
            Tempo {melody.bpm} bpm, 4/4. Notes are rounded to the nearest sixteenth. Open in score shows the melody in sol-fa
            with the normal playback controls.
          </p>
        </div>
      ) : null}
    </section>
  )
}

export default MelodyRecorder
