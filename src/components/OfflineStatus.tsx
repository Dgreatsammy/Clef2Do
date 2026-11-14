import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { registerServiceWorker, serviceWorkerEnabled } from '../pwa/registerSW.ts'

interface UpdateAction {
  activate: () => void
}

const OFFLINE_TEXT = "You're offline. Files from this device and the samples still work."

function OfflineStatus(): ReactElement {
  const [online, setOnline] = useState(() => navigator.onLine)
  const [ready, setReady] = useState(false)
  const [update, setUpdate] = useState<UpdateAction | null>(null)

  useEffect(() => {
    const on = (): void => setOnline(true)
    const off = (): void => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  useEffect(() => {
    if (!serviceWorkerEnabled()) return
    let active = true
    registerServiceWorker((activate) => {
      if (active) setUpdate({ activate })
    })
    navigator.serviceWorker.ready.then(
      () => {
        if (active) setReady(true)
      },
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [])

  const message = !online ? OFFLINE_TEXT : ready ? 'Ready to work offline' : ''
  return (
    <div className="offline-status no-print">
      <p className="offline-status__text" role="status" aria-live="polite">
        {message}
      </p>
      {update !== null ? (
        <p className="offline-status__update" role="status" aria-live="polite">
          A new version is ready. Reload to update.{' '}
          <button type="button" className="pb-button" onClick={update.activate}>
            Reload
          </button>
        </p>
      ) : null}
    </div>
  )
}

export default OfflineStatus
