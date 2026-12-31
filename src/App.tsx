import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactElement } from 'react'
import ImportPanel from './components/ScoreImport/ImportPanel.tsx'
import PlaybackControls from './components/PlaybackControls/PlaybackControls.tsx'
import type { EngineModule } from './audio/types.ts'
import ScoreView from './components/ScoreView/ScoreView.tsx'
import { PAGE_SHOWN_EVENT } from './components/ScoreView/systems.ts'
import TransposeControl from './components/ScoreView/TransposeControl.tsx'
import ViewModeControl from './components/ScoreView/ViewModeControl.tsx'
import ThemeControl from './components/ThemeControl.tsx'
import ThemeDecoration from './components/ThemeDecoration.tsx'
import PrintControls from './components/Print/PrintControls.tsx'
import OfflineStatus from './components/OfflineStatus.tsx'
import BackToTop from './components/BackToTop.tsx'
import SuggestFeature from './components/SuggestFeature.tsx'
import ShareControls from './components/ShareControls.tsx'
import SiteNav from './components/SiteNav.tsx'
import OnboardingCard from './components/OnboardingCard.tsx'
import HomePage from './pages/HomePage.tsx'
import type { LibraryLoad } from './components/ScoreImport/MusicLibrary.tsx'
import FindPage from './pages/FindPage.tsx'
import HymnsPage from './pages/HymnsPage.tsx'
import ReplaceConfirm from './components/ScoreImport/ReplaceConfirm.tsx'
import HelpPage from './pages/HelpPage.tsx'
import { routeFor } from './routing/routes.ts'
import type { Page } from './routing/routes.ts'
import { useRoute } from './routing/useRoute.ts'
import { useOnboarding } from './state/onboardingPreference.ts'
import { SAMPLE_CATALOGUE } from './import/samples/catalogue.ts'
import type { AnyPracticeLink } from './share/practiceLink.ts'
import {
  findLinkedPart,
  libraryLinkPart,
  LINK_UNKNOWN_PART_NOTICE,
  isUnknownSampleLink,
  LINK_UNKNOWN_SCORE_NOTICE,
  parseAnyPracticeLink,
  practiceLinkPart,
} from './share/practiceLink.ts'
import { fetchScoreFile, LibraryError, loadCatalogue, LOAD_FAILED_MESSAGE } from './library/libraryClient.ts'
import { loadSampleScore, runImportPipeline } from './import/pipeline.ts'
import { isLargeScore, yieldToUi } from './import/progress.ts'
import { getImportProgress, setImportProgress, subscribeImportProgress } from './state/importProgress.ts'
import type { ImportProgress } from './import/progress.ts'
import type { PipelineResult } from './import/pipeline.ts'
import type { ImportSource } from './state/importState.ts'
import { useViewMode } from './state/viewModePreference.ts'
import { useTheme } from './state/themePreference.ts'
import { initialPlaybackState, playbackReducer } from './state/playbackState.ts'
import { importReducer, initialImportState } from './state/importState.ts'
import { recordFileImport } from './state/importStats.ts'
import { useSavedScores } from './state/useSavedScores.ts'
import ImportStats from './components/ImportStats.tsx'
import { BUILD_MARKER } from './buildInfo.ts'
import { initialTransposeState, shiftFor, transposeReducer } from './state/transposeState.ts'
import { availableShifts, firstKeyOf, transposeScore } from './music/transpose.ts'
import { solfaForScore } from './music/solfa/convert.ts'
import { SatbVoice } from './music/types.ts'
import type { Score } from './music/types.ts'
import { DEFAULT_CONVENTIONS } from './presentation/conventions.ts'
import { buildScoreView } from './presentation/scoreViewModel.ts'
import './App.css'
import './site.css'
import './print/printStyles.css'

// The transcriber (and its audio analysis code) loads only when the section is opened.
const MelodyRecorder = lazy(() => import('./components/MelodyRecorder/MelodyRecorder.tsx'))

// The staff renderer loads only when a view mode that shows it is chosen (D-071).
const StaffView = lazy(() => import('./components/StaffView/StaffView.tsx'))

// The audio engine is loaded only when Play is first pressed (D-013).
function loadEngine(): Promise<EngineModule> {
  return import('./audio/engine.ts')
}

// A question waiting for Load or Cancel. A 'link' question is for a practice link pasted into an open tab; a 'replace'
// question is for a load that would replace an unrecoverable microphone melody, asked on the page it was raised on.
interface Ask {
  /** Unique per question, so a new question is a new element (fresh focus, no reused buttons). */
  id: number
  kind: 'link' | 'replace'
  ticket: number
  page: Page
  /** The microphone melody is still loading, not yet on screen. */
  loading: boolean
  onLoad: () => void
  onCancel: () => void
}

function App(): ReactElement {
  const [state, dispatch] = useReducer(importReducer, initialImportState)
  const [playback, playbackDispatch] = useReducer(playbackReducer, initialPlaybackState)
  const [transposeState, transposeDispatch] = useReducer(transposeReducer, initialTransposeState)
  const [viewMode, setViewMode] = useViewMode()
  // The measure picked in either view (belongs to one imported score); the other view scrolls to it.
  const [pick, setPick] = useState<{ score: Score; index: number; from: 'staff' | 'solfa' } | null>(null)
  const [theme, setTheme] = useTheme()
  const [recorderOpen, setRecorderOpen] = useState(false)
  // The step a long import is on (for example "Reading the parts (3 of 12)…"), shown beside "Loading…"; null for a quick one.
  const importProgress = useSyncExternalStore(subscribeImportProgress, getImportProgress)
  const [page, navigate] = useRoute()
  const onboarding = useOnboarding()
  // On Home the first-visit guide starts collapsed behind a Quick start button, to keep the front page short.
  const [homeGuide, setHomeGuide] = useState(false)
  // The Practise page stays mounted once it has been shown, so leaving it keeps its panels and scroll (D-106).
  const [practiseSeen, setPractiseSeen] = useState(page === 'practise')
  if (page === 'practise' && !practiseSeen) setPractiseSeen(true)
  const pageRef = useRef(page)
  const practiseScroll = useRef(0)
  const firstPage = useRef(true)
  const lastRequestId = useRef(0)
  // Counts every applied practice link and every user-started load. A link that was waiting for the network
  // checks it afterwards and stops quietly if anything newer has started, so the newest request always wins.
  const linkSeq = useRef(0)
  // The one "Load / Cancel" question before a score is replaced (D-106 (11)). It belongs to the ticket current when it
  // was asked; any newer ticket removes it (and settles what was waiting on it), so a stale Load can never apply.
  const [ask, setAsk] = useState<Ask | null>(null)
  const askRef = useRef<Ask | null>(null)
  const askId = useRef(0)
  const closeAsk = useCallback((): Ask | null => {
    const closing = askRef.current
    askRef.current = null
    setAsk(null)
    return closing
  }, [])
  const showAsk = useCallback(
    (draft: Omit<Ask, 'id'>): void => {
      closeAsk()?.onCancel()
      askId.current += 1
      const next: Ask = { ...draft, id: askId.current }
      askRef.current = next
      setAsk(next)
    },
    [closeAsk],
  )
  // Pressed Load or Cancel on one particular question. A question that was removed or replaced does nothing.
  const answerAsk = useCallback(
    (answered: Ask, ok: boolean): void => {
      if (askRef.current !== answered) return
      closeAsk()
      if (ok && linkSeq.current === answered.ticket) answered.onLoad()
      else answered.onCancel()
    },
    [closeAsk],
  )
  // Every load the user or a link starts takes a new ticket, which supersedes older ones and withdraws a question.
  const takeTicket = useCallback((): number => {
    linkSeq.current += 1
    const ticket = linkSeq.current
    // Deferred, so a start-up link does not set state inside an effect; a question raised after this ticket stays.
    queueMicrotask(() => {
      if (askRef.current !== null && askRef.current.ticket < ticket) closeAsk()?.onCancel()
    })
    return ticket
  }, [closeAsk])
  const linkChecked = useRef(false)
  // The practice-link hash handled last. A hashchange to the same hash with no route in between is the same link.
  const lastLinkHash = useRef('')
  // A short, non-blocking line about a practice link that could not be followed completely (D-101).
  // It belongs to the import count at the time it was set, so the next import hides it.
  const [linkNotice, setLinkNotice] = useState<{ text: string; requestId: number } | null>(null)
  // The import panel registers its file chooser opener here; the floating toolbar calls it (D-059).
  const openImport = useRef<(() => void) | null>(null)
  const registerOpenImport = useCallback((open: (() => void) | null): void => {
    openImport.current = open
  }, [])
  const onToolbarImport = useCallback((): void => openImport.current?.(), [])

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

  // Saved scores on this device (D-100).
  const saved = useSavedScores()
  const { saveImported, open: openSavedFile, markOpened, clearNotice } = saved

  const run = useCallback(
    async (source: ImportSource, start: (report: ImportProgress) => Promise<PipelineResult<Score>>): Promise<boolean> => {
      lastRequestId.current += 1
      const requestId = lastRequestId.current
      clearNotice() // a "Saved" or "Not saved" line belongs to the import before this one
      dispatch({ type: 'start', requestId, source })
      setImportProgress(null)
      // A step of a long import is shown only while this is still the import that is running.
      const report: ImportProgress = (text) => {
        if (lastRequestId.current === requestId) setImportProgress(text)
      }
      try {
        const result = await start(report)
        if (result.ok) {
          const score = result.value
          // A big score takes a moment to turn into its view: say so first and let the page repaint.
          if (isLargeScore(score)) {
            report('Preparing the score view…')
            await yieldToUi()
          }
          const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS)
          if (lastRequestId.current === requestId) setImportProgress(null)
          dispatch({ type: 'success', requestId, score, view, ...(result.warnings === undefined ? {} : { warnings: result.warnings }) })
          if (source.kind === 'file') recordFileImport(source.label, null)
          // A newer import took over while this one ran: the reducer dropped this result, so callers must not act on it.
          return lastRequestId.current === requestId
        } else {
          if (source.kind === 'file') recordFileImport(source.label, result.error.code)
          if (lastRequestId.current === requestId) setImportProgress(null)
          dispatch({
            type: 'failure',
            requestId,
            error: { code: result.error.code, message: result.error.message },
          })
          return false
        }
      } catch {
        if (source.kind === 'file') recordFileImport(source.label, 'INTERNAL_ERROR')
        if (lastRequestId.current === requestId) setImportProgress(null)
        dispatch({
          type: 'failure',
          requestId,
          error: { code: 'INTERNAL_ERROR', message: 'Something went wrong while showing this score.' },
        })
        return false
      }
    },
    [clearNotice],
  )

  // A load the user started. It supersedes any practice link still waiting for the network.
  const runUser = useCallback(
    (source: ImportSource, start: (report: ImportProgress) => Promise<PipelineResult<Score>>): Promise<boolean> => {
      takeTicket()
      return run(source, start)
    },
    [run, takeTicket],
  )

  // The melody from the microphone exists only on screen; once replaced it cannot be recovered (D-106).
  // A microphone melody that exists only on screen or is still loading counts as unrecoverable work. A recording still
  // being processed inside the recorder does not: the recorder keeps it, and Cancel leaves it there to use again.
  const micAtRisk = useRef(false)
  const micLoading = useRef(false)
  // Runs a load that would replace the score on screen, after asking if that score is an unrecoverable melody (D-106).
  // The question takes no ticket of its own: Cancel changes nothing, not even a load that is still being fetched.
  const guardReplace = useCallback(
    (go: () => void): void => {
      if (!micAtRisk.current) {
        go()
        return
      }
      showAsk({ kind: 'replace', ticket: linkSeq.current, page: pageRef.current, loading: micLoading.current, onLoad: go, onCancel: () => undefined })
    },
    [showAsk],
  )
  const importFile = useCallback(
    (file: File): void => {
      guardReplace(() => {
        void runUser({ kind: 'file', label: file.name, file, origin: 'microphone' }, (report) => runImportPipeline(file, { onProgress: report }))
      })
    },
    [runUser, guardReplace],
  )

  // A library score loaded from Find a Score or Hymns: the same import as a file, plus its catalogue id so a practice
  // link can name it. It is not saved on this device (D-100, D-101). The score on screen is replaced only when this
  // import passes validation; then Practise opens. A failure leaves the page and the previous score as they were.
  const loadLibraryFileNow = useCallback(
    async (file: File, libraryId: string): Promise<boolean> => {
      const startPage = pageRef.current
      const ok = await runUser({ kind: 'file', label: file.name, file, libraryId }, (report) => runImportPipeline(file, { onProgress: report }))
      // Only if this import is the one on screen and the user is still on the page they pressed the button on.
      if (ok && (startPage === 'find' || startPage === 'hymns') && pageRef.current === startPage) navigate('practise')
      return ok
    },
    [runUser, navigate],
  )
  // The ticket is taken when the user presses Load on Find or Hymns, before the file is fetched. Whatever the user or a
  // link starts while the fetch is pending supersedes the press: the returned function then does nothing (D-106).
  const beginLibraryLoad = useCallback((): LibraryLoad => {
    const ticket = takeTicket()
    const isCurrent = (): boolean => linkSeq.current === ticket
    const load = (file: File, libraryId: string): Promise<boolean> => {
      if (!isCurrent()) return Promise.resolve(false)
      if (!micAtRisk.current) return loadLibraryFileNow(file, libraryId)
      return new Promise<boolean>((resolve) => {
        showAsk({
          kind: 'replace',
          ticket,
          page: pageRef.current,
          loading: micLoading.current,
          onLoad: () => {
            if (!isCurrent()) resolve(false)
            else void loadLibraryFileNow(file, libraryId).then(resolve, () => resolve(false))
          },
          onCancel: () => resolve(false),
        })
      })
    }
    return { isCurrent, load }
  }, [takeTicket, loadLibraryFileNow, showAsk])

  // Files chosen by the user (picker, drop, folder list) are kept on this device after they import (D-100).
  // The microphone melody and library or sample loads are not: library scores reopen offline from the
  // service-worker cache. Library loads use beginLibraryLoad, which runs the same import and the same D-097 counts.
  const importPickedFile = useCallback(
    (file: File): void => {
      guardReplace(() => {
        void runUser({ kind: 'file', label: file.name, file }, (report) => runImportPipeline(file, { onProgress: report })).then((ok) => {
          if (ok) void saveImported(file)
        })
      })
    },
    [runUser, saveImported, guardReplace],
  )

  // A saved score goes through the same import path as a fresh file; only the bytes come from storage.
  const openSaved = useCallback(
    (id: string): void => {
      guardReplace(() => {
        clearNotice()
        const seq = takeTicket()
        void openSavedFile(id).then((found) => {
          if (found === null || linkSeq.current !== seq) return // something newer started while the file was read
          const { file, meta } = found
          void runUser({ kind: 'file', label: file.name, file, savedId: id }, (report) => runImportPipeline(file, { onProgress: report })).then((ok) => {
            if (ok) markOpened(meta)
          })
        })
      })
    },
    [guardReplace, runUser, openSavedFile, markOpened, clearNotice, takeTicket],
  )

  const loadSample = useCallback(
    (name: string, displayName: string, practice?: ImportSource['practice']): Promise<boolean> =>
      run(
        practice === undefined
          ? { kind: 'sample', label: displayName, sampleName: name }
          : { kind: 'sample', label: displayName, sampleName: name, practice },
        () => loadSampleScore(name),
      ),
    [run],
  )

  // A sample click is a new import; it carries no practice-link settings.
  const importSample = useCallback(
    (name: string, displayName: string): void => {
      guardReplace(() => {
        takeTicket()
        void loadSample(name, displayName)
      })
    },
    [loadSample, takeTicket, guardReplace],
  )

  // A practice link loads a sample (#sample=...) or a library score (#library=...), with a key and a part.
  // A link can only name a sample or a catalogue entry, never a local score (D-039, D-101). Invalid values are
  // ignored; an unknown library id or part shows a short notice and the app opens normally.
  const applyLink = useCallback(
    (link: AnyPracticeLink): void => {
      const seq = takeTicket()
      if (link.kind === 'sample') {
        const entry = SAMPLE_CATALOGUE.find((candidate) => candidate.name === link.sample)
        if (entry === undefined) return
        // The settings travel with this import only, so a later or failed import cannot pick them up.
        void loadSample(entry.name, entry.displayName, { shift: link.shift, part: link.part })
        return
      }
      void (async () => {
        try {
          const entry = (await loadCatalogue()).entries.find((candidate) => candidate.id === link.library)
          if (linkSeq.current !== seq) return // a newer link or a load by the user took over: do nothing
          if (entry === undefined) {
            setLinkNotice({ text: LINK_UNKNOWN_SCORE_NOTICE, requestId: lastRequestId.current })
            return
          }
          const file = await fetchScoreFile(entry)
          if (linkSeq.current !== seq) return
          await run(
            { kind: 'file', label: file.name, file, libraryId: entry.id, practice: { shift: link.shift, part: link.part } },
            (report) => runImportPipeline(file, { onProgress: report }),
          )
        } catch (error) {
          if (linkSeq.current !== seq) return
          setLinkNotice({ text: error instanceof LibraryError ? error.message : LOAD_FAILED_MESSAGE, requestId: lastRequestId.current })
        }
      })()
    },
    [loadSample, run, takeTicket],
  )
  const linkContext = useMemo(
    () => ({ samples: SAMPLE_CATALOGUE.map((entry) => entry.name), partNames: Object.values(SatbVoice) as string[] }),
    [],
  )

  // On start the link in the address bar is applied once (the ref also stops a StrictMode second run).
  useEffect(() => {
    if (linkChecked.current) return
    linkChecked.current = true
    const link = parseAnyPracticeLink(window.location.hash, linkContext)
    if (link !== null) {
      lastLinkHash.current = window.location.hash
      // No question here: a fresh page has no score, so no microphone melody can exist yet (D-106 (11)).
      applyLink(link)
    } else if (isUnknownSampleLink(window.location.hash, linkContext)) {
      setLinkNotice({ text: LINK_UNKNOWN_SCORE_NOTICE, requestId: lastRequestId.current })
    }
  }, [applyLink, linkContext])

  // A practice link pasted into a tab that is already open arrives as a hashchange. Route hashes (#/...), which
  // include every hash the app writes itself, are not links and are ignored here. With a score on screen the link
  // asks first; with none it applies directly.
  // An import still loading counts as a score: applying a link now would silently drop it.
  const hasScoreRef = useRef(false)
  const hasScore = state.score !== null || state.status === 'loading'
  useEffect(() => {
    hasScoreRef.current = hasScore
  }, [hasScore])
  const loadedOriginNow = state.loadedSource?.origin
  const loadingMicNow = state.status === 'loading' && state.source?.origin === 'microphone'
  useEffect(() => {
    micLoading.current = loadingMicNow
    micAtRisk.current = loadedOriginNow === 'microphone' || loadingMicNow
  }, [loadedOriginNow, loadingMicNow])
  useEffect(() => {
    const onHashChange = (): void => {
      const hash = window.location.hash
      if (hash.startsWith('#/')) {
        lastLinkHash.current = ''
        return
      }
      if (hash === lastLinkHash.current) return
      const link = parseAnyPracticeLink(hash, linkContext)
      if (link === null) {
        if (isUnknownSampleLink(hash, linkContext)) {
          lastLinkHash.current = hash
          setLinkNotice({ text: LINK_UNKNOWN_SCORE_NOTICE, requestId: lastRequestId.current })
        }
        return
      }
      lastLinkHash.current = hash
      if (hasScoreRef.current) {
        // One question for a link, whether or not the score on screen is a microphone melody (its text says so).
        showAsk({ kind: 'link', ticket: linkSeq.current, page: 'practise', loading: micLoading.current, onLoad: () => applyLink(link), onCancel: () => undefined })
      } else {
        closeAsk()?.onCancel()
        applyLink(link)
      }
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [applyLink, linkContext, showAsk, closeAsk])

  // Practice-link settings belong to the import that carried them (D-039). "My part" is applied by the
  // playback reset itself, so a repeated reset (StrictMode) cannot lose it; the shift is set once per
  // loaded score, and setting the same shift again is harmless.
  const loadedSource = state.loadedSource
  const practice = loadedSource?.practice
  const initialMyPart = useMemo(() => {
    if (source === null || practice === undefined || practice.part === null) return null
    // A library link may name a source part, which must match exactly one part; a sample link names a voice.
    const index =
      loadedSource?.libraryId === undefined
        ? source.parts.findIndex((part) => part.voice === practice.part)
        : findLinkedPart(source.parts, practice.part)
    return index >= 0 ? index : null
  }, [source, practice, loadedSource])
  // A library link whose part is not in the score (or not unique) shows a notice and plays all parts.
  const partNotice =
    source !== null && practice !== undefined && practice.part !== null && loadedSource?.libraryId !== undefined && initialMyPart === null
      ? LINK_UNKNOWN_PART_NOTICE
      : null
  useEffect(() => {
    if (source === null || practice === undefined) return
    transposeDispatch({ type: 'set', score: source, shift: practice.shift })
  }, [source, practice])

  const shownNotice = linkNotice !== null && linkNotice.requestId === state.requestId ? linkNotice.text : partNotice

  const focus = pick !== null && pick.score === source ? { index: pick.index, from: pick.from } : null
  const pickFromStaff = useCallback((index: number): void => {
    setPick((current) => (source === null ? current : { score: source, index, from: 'staff' }))
  }, [source])
  const pickFromSolfa = useCallback((index: number): void => {
    setPick((current) => (source === null ? current : { score: source, index, from: 'solfa' }))
  }, [source])
  const showStaff = viewMode !== 'solfa' && playScore !== null
  // With both views on screen only the staff view follows playback (it is the first one on the page), so two scrolls never compete.
  const staffFollows = viewMode !== 'solfa'

  const chosenPart = source === null || playback.myPart === null ? null : (source.parts[playback.myPart] ?? null)
  const linkPart =
    loadedSource?.libraryId !== undefined && source !== null
      ? libraryLinkPart(source.parts, playback.myPart)
      : practiceLinkPart(chosenPart)

  const loadedLabel = loadedSource?.label ?? null
  // A library load that the importer refused. The Find a Score and Hymns pages show it; the previous score stays loaded.
  const libraryFailure =
    state.status === 'error' && state.error !== null && state.source?.libraryId !== undefined
      ? {
          libraryId: state.source.libraryId,
          fileLabel: state.source.label,
          message: state.error.message,
          guidance: state.error.guidance,
        }
      : null

  // Route changes: title, focus and scroll (D-106). The first page keeps the browser's own focus and scroll.
  useEffect(() => {
    pageRef.current = page
    document.title = routeFor(page).title
    // An unanswered "replace the melody?" question belongs to the page it was asked on.
    if (askRef.current?.kind === 'replace' && askRef.current.page !== page) closeAsk()?.onCancel()
  }, [page, closeAsk])
  useEffect(() => {
    if (page !== 'practise') return
    const remember = (): void => {
      const practiseEl = document.querySelector('[data-page="practise"]')
      if (practiseEl !== null && !practiseEl.hasAttribute('hidden')) practiseScroll.current = window.scrollY
    }
    window.addEventListener('scroll', remember, { passive: true })
    return () => window.removeEventListener('scroll', remember)
  }, [page])
  useLayoutEffect(() => {
    if (firstPage.current) {
      firstPage.current = false
      return
    }
    const heading = document.querySelector<HTMLElement>(`[data-page="${page}"] h1`)
    if (page === 'practise') {
      // Refit the score first (it was hidden), then restore the scroll; once more after React has flushed the refit.
      window.dispatchEvent(new Event(PAGE_SHOWN_EVENT))
      window.scrollTo(0, practiseScroll.current)
      queueMicrotask(() => window.scrollTo(0, practiseScroll.current))
      heading?.focus({ preventScroll: true })
    } else {
      window.scrollTo(0, 0)
      heading?.focus({ preventScroll: true })
    }
  }, [page])

  // Quick start always ends with the guide in view: the page shows it, then its heading is scrolled to and focused,
  // so the button does something visible even when the guide is already open.
  const guideWanted = useRef(false)
  const [guideTick, setGuideTick] = useState(0)
  const quickStart = useCallback((): void => {
    onboarding.reopen()
    setHomeGuide(true)
    guideWanted.current = true
    setGuideTick((tick) => tick + 1)
    // The guide shows on Home, Practise and Help only.
    if (pageRef.current === 'find' || pageRef.current === 'hymns') navigate('home')
  }, [onboarding, navigate])
  useEffect(() => {
    if (!guideWanted.current) return
    const heading = document.querySelector<HTMLElement>(`[data-page="${page}"] [data-testid="onboarding"] h2`)
    if (heading === null) return // the page is about to change, or shows no guide: try again after the next render
    guideWanted.current = false
    heading.scrollIntoView?.({ block: 'start' })
    heading.focus({ preventScroll: true })
  }, [guideTick, page, homeGuide, onboarding.open])

  const onPractise = page === 'practise'
  const renderAsk = (where: Page): ReactElement | null => {
    if (ask === null || (ask.kind === 'link' ? where !== 'practise' : ask.page !== where)) return null
    const microphone = loadedOriginNow === 'microphone' || ask.loading
    const melodyNote = ask.loading
      ? 'A melody from the microphone is still loading. It is not saved anywhere, so it cannot be brought back once it is replaced.'
      : 'The score on screen is a melody from the microphone. It is not saved anywhere, so it cannot be brought back once it is replaced.'
    return (
      <ReplaceConfirm
        key={ask.id}
        testId={ask.kind === 'link' ? 'link-confirm' : 'replace-confirm'}
        onLoad={() => answerAsk(ask, true)}
        onCancel={() => answerAsk(ask, false)}
      >
        {ask.kind === 'link'
          ? `${
              loadedLabel === null
                ? state.status === 'loading'
                  ? 'This practice link would replace the score that is loading.'
                  : 'This practice link would open a score.'
                : `This practice link would replace the score on screen (“${loadedLabel}”).`
            }${microphone ? ` ${melodyNote}` : ''}`
          : melodyNote}
      </ReplaceConfirm>
    )
  }

  return (
    <div className={state.score !== null && onPractise ? 'app app--has-transport' : 'app'}>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          // A normal in-page link would change the hash, which is the route.
          event.preventDefault()
          document.getElementById('main')?.focus()
        }}
      >
        Skip to main content
      </a>
      <header className="app__header">
        <a className="app__brand" href="#/" aria-label="Clef2Do home">
          <span className="app__logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" focusable="false">
              <ellipse cx="8" cy="18" rx="4" ry="3" transform="rotate(-20 8 18)" />
              <rect x="10.8" y="3" width="2" height="14.5" />
              <path d="M12.8 3c.8 4.2 6.2 4.4 6.2 10.2 0-2.6-2.4-4.4-6.2-5z" />
            </svg>
          </span>
          Clef2Do
        </a>
        <SiteNav page={page} onQuickStart={quickStart} />
        <ThemeDecoration theme={theme} />
      </header>

      <main id="main" className="app__main" tabIndex={-1}>
        {page === 'home' ? (
          <div className="page page--home" data-page="home">
            <HomePage
              guideAvailable={onboarding.open}
              guideOpen={onboarding.open && homeGuide}
              onToggleGuide={() => setHomeGuide((open) => !open)}
              onDismissGuide={() => {
                setHomeGuide(false)
                onboarding.dismiss()
              }}
            />
          </div>
        ) : null}

        {practiseSeen ? (
          <div className="page" data-page="practise" hidden={!onPractise}>
            <h1 tabIndex={-1} className="page__title">Practise</h1>
            {onboarding.open ? <OnboardingCard onDismiss={onboarding.dismiss} /> : null}
            <ImportPanel
              status={state.status}
              source={state.source}
              error={state.error}
              hasScore={state.view !== null}
              progress={importProgress}
              warnings={state.warnings}
              shownSource={state.loadedSource}
              onImportFile={importPickedFile}
              onImportSample={importSample}
              saved={saved}
              onOpenSaved={openSaved}
              onRegisterOpenImport={registerOpenImport}
            />
            {loadedLabel !== null ? (
              <p className="current-score no-print" data-testid="current-score">
                Currently loaded: <strong>{loadedLabel}</strong>
              </p>
            ) : null}
            {renderAsk('practise')}
            {shownNotice !== null ? (
              <p className="import__hint link-notice no-print" role="status">
                {shownNotice}
              </p>
            ) : null}
            <section className="melody-entry no-print" aria-label="Melody from microphone">
              <button
                type="button"
                className="import__button"
                aria-expanded={recorderOpen}
                aria-controls="melody-recorder"
                onClick={() => setRecorderOpen((open) => !open)}
              >
                {recorderOpen ? 'Hide microphone recorder' : 'Sing or hum a melody'}
              </button>
              {recorderOpen ? (
                <div id="melody-recorder">
                  <Suspense fallback={<p className="import__hint" role="status">Loading the recorder...</p>}>
                    <MelodyRecorder onUseMelody={importFile} />
                  </Suspense>
                </div>
              ) : null}
            </section>
            {source !== null && playScore !== null && playView !== null ? (
              <PlaybackControls
                score={playScore}
                sourceScore={source}
                view={playView}
                state={playback}
                dispatch={playbackDispatch}
                initialMyPart={initialMyPart}
                loadEngine={loadEngine}
                onImport={onToolbarImport}
                importBusy={state.status === 'loading'}
                suspended={!onPractise}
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
                  <ViewModeControl value={viewMode} onChange={setViewMode} />
                  <PrintControls parts={playView.summary.parts} />
                </section>
                <ScoreView
                  view={playView}
                  position={playback.position}
                  showMeasures={viewMode !== 'staff'}
                  follow={viewMode === 'solfa' && onPractise}
                  followSideways={viewMode === 'both' && onPractise}
                  systems={viewMode === 'solfa'}
                  {...(viewMode === 'solfa' ? {} : { focus, onMeasureSelect: pickFromSolfa })}
                  staff={
                    showStaff ? (
                      // data-part-id: printing a single part leaves this section out (triggerPrint hides what does not match).
                      <section className="staff-section" aria-label="Staff notation" data-part-id="staff-notation">
                        <Suspense fallback={<p className="import__hint" role="status">Loading the staff view...</p>}>
                          <StaffView
                            score={playScore}
                            clefScore={source}
                            position={playback.position}
                            focusedMeasure={focus === null ? null : focus.index}
                            onMeasureSelect={pickFromStaff}
                            follow={staffFollows && onPractise}
                          />
                        </Suspense>
                      </section>
                    ) : null
                  }
                />
                {loadedSource !== null ? (
                  <section className="tools" aria-label="Share">
                    <ShareControls
                      source={loadedSource}
                      shift={shift}
                      part={linkPart.part}
                      partOmitted={linkPart.omitted}
                    />
                  </section>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}

        {page === 'find' ? (
          <div className="page" data-page="find">
            {renderAsk('find')}
            <FindPage beginLoad={beginLibraryLoad} currentLabel={loadedLabel} importFailure={libraryFailure} />
          </div>
        ) : null}

        {page === 'hymns' ? (
          <div className="page" data-page="hymns">
            {renderAsk('hymns')}
            <HymnsPage beginLoad={beginLibraryLoad} currentLabel={loadedLabel} importFailure={libraryFailure} />
          </div>
        ) : null}

        {page === 'help' ? (
          <div className="page" data-page="help">
            <HelpPage
              onboardingOpen={onboarding.open}
              onDismissOnboarding={onboarding.dismiss}
              onReopenOnboarding={onboarding.reopen}
            />
          </div>
        ) : null}
      </main>

      <footer className="app__footer">
        <ThemeControl value={theme} onChange={setTheme} />
        <SuggestFeature />
        <OfflineStatus />
        <p>Works in your browser. Designed for private, on-device score practice. Clef2Do, formerly Solfa Studio.</p>
        <ImportStats />
        <p className="app__build" data-testid="build-marker">{BUILD_MARKER}</p>
      </footer>
      <BackToTop />
    </div>
  )
}

export default App
