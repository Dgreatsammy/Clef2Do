import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import type { PlaybackState } from '../../state/playbackState.ts'

interface FloatingToolbarProps {
  status: PlaybackState['status']
  /** True while an import is running; Import is then unavailable, as in the import panel. */
  importBusy: boolean
  onPlay: () => void
  onPause: () => void
  onStop: () => void
  /** Opens the existing import panel's file chooser. Absent when no panel is registered. */
  onImport: () => void
}

/** Availability of each action, from the one playback status held by App (D-059). */
function toolbarAvailability(
  status: PlaybackState['status'],
  importBusy: boolean,
): { play: boolean; pause: boolean; stop: boolean; import: boolean } {
  return {
    play: status === 'idle' || status === 'paused' || status === 'error',
    pause: status === 'playing',
    // The same rule as the Stop button of the inline transport.
    stop: status === 'playing' || status === 'paused' || status === 'loading-engine',
    import: !importBusy,
  }
}

/**
 * True when focus is in a control that opens a keyboard or a picker on a phone (text-like inputs,
 * selects) or in the tempo slider, which the user drags with the bar above it.
 */
function isKeyboardTarget(element: Element | null): boolean {
  if (element === null) return false
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true
  if (element instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'file', 'submit', 'reset', 'image', 'color'].includes(element.type)
  }
  return false
}

/** Hides the bar (on narrow screens, by CSS) while a virtual keyboard or picker is likely to be open. */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const update = (): void => {
      const viewport = window.visualViewport
      const shrunk = viewport !== null && viewport !== undefined && viewport.height < window.innerHeight * 0.75
      setOpen(isKeyboardTarget(document.activeElement) || shrunk)
    }
    const onFocusOut = (): void => {
      // activeElement is not yet the next element during focusout.
      window.setTimeout(update, 0)
    }
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', onFocusOut)
    window.visualViewport?.addEventListener('resize', update)
    return () => {
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', onFocusOut)
      window.visualViewport?.removeEventListener('resize', update)
    }
  }, [])
  return open
}

const svg = { viewBox: '0 0 24 24', width: 22, height: 22, fill: 'currentColor', 'aria-hidden': true, focusable: false } as const

const ICONS = {
  play: <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />,
  pause: (
    <>
      <rect x="6" y="5" width="4.2" height="14" rx="1" />
      <rect x="13.8" y="5" width="4.2" height="14" rx="1" />
    </>
  ),
  stop: <rect x="6" y="6" width="12" height="12" rx="1.5" />,
  loading: (
    <>
      <circle cx="5.5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="18.5" cy="12" r="2" />
    </>
  ),
  // A tray with an arrow into it: open a file.
  import: <path d="M11 3h2v9.2l3.1-3.1 1.4 1.4L12 16l-5.5-5.5 1.4-1.4L11 12.2zM4 15h2v3h12v-3h2v5H4z" />,
} satisfies Record<string, ReactNode>

interface ToolbarButtonProps {
  name: string
  title: string
  icon: ReactNode
  available: boolean
  primary?: boolean
  busy?: boolean
  tabStop: boolean
  onFocus: () => void
  onClick: () => void
}

function ToolbarButton(props: ToolbarButtonProps): ReactElement {
  const { name, title, icon, available, primary = false, busy = false, tabStop, onFocus, onClick } = props
  return (
    <button
      type="button"
      className={primary && available ? 'float-toolbar__button float-toolbar__button--primary' : 'float-toolbar__button'}
      aria-label={name}
      title={title}
      // aria-disabled, not disabled: an unavailable button stays focusable, so arrow keys and focus
      // never skip or lose the control when the playback state changes under the user.
      aria-disabled={available ? undefined : 'true'}
      aria-busy={busy ? 'true' : undefined}
      tabIndex={tabStop ? 0 : -1}
      onFocus={onFocus}
      onClick={available ? onClick : undefined}
    >
      <svg {...svg}>{icon}</svg>
    </button>
  )
}

function FloatingToolbar({ status, importBusy, onPlay, onPause, onStop, onImport }: FloatingToolbarProps): ReactElement {
  const available = toolbarAvailability(status, importBusy)
  const keyboardOpen = useKeyboardOpen()
  const loading = status === 'loading-engine'
  const [current, setCurrent] = useState(0)
  const bar = useRef<HTMLDivElement>(null)

  // ARIA toolbar pattern: one tab stop, arrow keys, Home and End move between the buttons.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const buttons = Array.from(bar.current?.querySelectorAll('button') ?? [])
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (index < 0) return
    const count = buttons.length
    const moves: Record<string, number> = {
      ArrowRight: (index + 1) % count,
      ArrowDown: (index + 1) % count,
      ArrowLeft: (index + count - 1) % count,
      ArrowUp: (index + count - 1) % count,
      Home: 0,
      End: count - 1,
    }
    const next = moves[event.key]
    if (next === undefined) return
    event.preventDefault()
    buttons[next]?.focus()
  }

  const common = (index: number): { tabStop: boolean; onFocus: () => void } => ({
    tabStop: current === index,
    onFocus: () => setCurrent(index),
  })

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Practice controls"
      className={keyboardOpen ? 'float-toolbar float-toolbar--keyboard no-print' : 'float-toolbar no-print'}
      onKeyDown={onKeyDown}
    >
      <ToolbarButton
        name="Play"
        title={loading ? 'Loading playback…' : 'Play'}
        icon={loading ? ICONS.loading : ICONS.play}
        available={available.play}
        primary={status !== 'playing'}
        busy={loading}
        {...common(0)}
        onClick={onPlay}
      />
      <ToolbarButton
        name="Pause"
        title="Pause"
        icon={ICONS.pause}
        available={available.pause}
        primary
        {...common(1)}
        onClick={onPause}
      />
      <ToolbarButton name="Stop" title="Stop" icon={ICONS.stop} available={available.stop} {...common(2)} onClick={onStop} />
      <span className="float-toolbar__divider" aria-hidden="true" />
      <ToolbarButton
        name="Import a MusicXML file"
        title="Import a MusicXML file"
        icon={ICONS.import}
        available={available.import}
        {...common(3)}
        onClick={onImport}
      />
    </div>
  )
}

export default FloatingToolbar
