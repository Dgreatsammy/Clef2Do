import { useEffect, useRef } from 'react'
import type { ReactElement, ReactNode } from 'react'

interface ReplaceConfirmProps {
  testId: string
  children: ReactNode
  onLoad: () => void
  onCancel: () => void
}

// The one "Load / Cancel" question shown before a score is replaced: by a practice link pasted into an open tab, or
// by any load while an unrecoverable microphone melody is on screen (D-106). Focus moves to it when it appears.
function ReplaceConfirm({ testId, children, onLoad, onCancel }: ReplaceConfirmProps): ReactElement {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.focus()
  }, [])
  return (
    <div className="link-confirm no-print" data-testid={testId} ref={box} tabIndex={-1} role="group" aria-label="Replace the score on screen?">
      <p role="status">
        {children} Nothing changes until you press Load.
      </p>
      <button type="button" className="import__button" onClick={onLoad}>
        Load
      </button>{' '}
      <button type="button" className="import__button" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

export default ReplaceConfirm
