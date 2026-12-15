// React glue for saved scores (D-100). All storage work is in savedScores.ts, which never throws.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FULL_MESSAGE,
  listScores,
  loadScore,
  removeAllScores,
  removeScore,
  saveScore,
  touchScore,
} from './savedScores.ts'
import type { SavedScoreMeta, UnreadableEntry } from './savedScores.ts'

export type SaveNotice = { kind: 'saved'; id: string; name: string } | { kind: 'failed'; text: string }

export interface SavedScoresApi {
  /** 'checking' until the first read finishes; 'unavailable' when IndexedDB cannot be used. */
  availability: 'checking' | 'ready' | 'unavailable'
  entries: SavedScoreMeta[]
  unreadable: UnreadableEntry[]
  /** Set when a saved score could not be opened because its record is damaged or gone. */
  problem: { id: string; text: string } | null
  notice: SaveNotice | null
  /** Keeps a file that has just imported successfully. Never throws. */
  saveImported: (file: File) => Promise<void>
  /** Reads a saved score back as a File, or null (and sets `problem`). */
  open: (id: string) => Promise<{ file: File; meta: SavedScoreMeta } | null>
  markOpened: (meta: SavedScoreMeta) => void
  remove: (id: string) => Promise<void>
  removeAll: () => Promise<void>
  clearNotice: () => void
}

export function useSavedScores(): SavedScoresApi {
  const [availability, setAvailability] = useState<SavedScoresApi['availability']>('checking')
  const [entries, setEntries] = useState<SavedScoreMeta[]>([])
  const [unreadable, setUnreadable] = useState<UnreadableEntry[]>([])
  const [problem, setProblem] = useState<SavedScoresApi['problem']>(null)
  const [notice, setNotice] = useState<SaveNotice | null>(null)
  const alive = useRef(true)
  // Bumped whenever a new import starts (clearNotice) and for each save; a save only reports while it is the latest.
  const saveSeq = useRef(0)

  const apply = useCallback((result: Awaited<ReturnType<typeof listScores>>): void => {
    if (!alive.current) return
    if (result.status === 'unavailable') {
      setAvailability('unavailable')
      setEntries([])
      setUnreadable([])
      return
    }
    setAvailability('ready')
    setEntries(result.entries)
    setUnreadable(result.unreadable)
  }, [])

  const refresh = useCallback(async (): Promise<void> => {
    apply(await listScores())
  }, [apply])

  useEffect(() => {
    alive.current = true
    // Reading the list does not open anything (the first-load workflow is unchanged).
    void listScores().then(apply)
    return () => {
      alive.current = false
    }
  }, [apply])

  const saveImported = useCallback(
    async (file: File): Promise<void> => {
      const seq = ++saveSeq.current
      const result = await saveScore(file)
      if (!alive.current) return
      if (seq !== saveSeq.current) {
        // A newer import started, so this notice is stale. The list still changes.
        await refresh()
        return
      }
      if (result.status === 'saved') setNotice({ kind: 'saved', id: result.id, name: result.name })
      else if (result.status === 'full') setNotice({ kind: 'failed', text: FULL_MESSAGE })
      else if (result.status === 'too-large') setNotice({ kind: 'failed', text: 'Not saved: the file is over the 20 MB limit' })
      else if (result.status === 'error') setNotice({ kind: 'failed', text: 'Not saved: this browser would not store the file' })
      else setNotice(null)
      await refresh()
    },
    [refresh],
  )

  const open = useCallback(async (id: string) => {
    setProblem(null)
    const result = await loadScore(id)
    if (result.status === 'ok') return { file: result.file, meta: result.meta }
    if (alive.current) {
      const who = result.status === 'unreadable' && result.name !== null ? `“${result.name}”` : 'This saved score'
      setProblem({
        id,
        text:
          result.status === 'unavailable'
            ? 'Saved scores cannot be read in this browser.'
            : `${who} could not be read from this device. Remove it and import the file again.`,
      })
    }
    return null
  }, [])

  const markOpened = useCallback(
    (meta: SavedScoreMeta): void => {
      void touchScore(meta).then(() => refresh())
    },
    [refresh],
  )

  const remove = useCallback(
    async (id: string): Promise<void> => {
      await removeScore(id)
      if (!alive.current) return
      setNotice((current) => (current?.kind === 'saved' && current.id === id ? null : current))
      setProblem((current) => (current?.id === id ? null : current))
      await refresh()
    },
    [refresh],
  )

  const removeAll = useCallback(async (): Promise<void> => {
    await removeAllScores()
    if (!alive.current) return
    setNotice((current) => (current?.kind === 'saved' ? null : current))
    setProblem(null)
    await refresh()
  }, [refresh])

  const clearNotice = useCallback((): void => {
    saveSeq.current += 1
    setNotice(null)
    setProblem(null)
  }, [])

  return { availability, entries, unreadable, problem, notice, saveImported, open, markOpened, remove, removeAll, clearNotice }
}
