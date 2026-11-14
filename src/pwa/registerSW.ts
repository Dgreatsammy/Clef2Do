// Service worker registration (D-038, offline-share Req 1.4). Production builds only.
// This is the one place that reads `import.meta.env`.

/** True when the worker should be used: a production build in a browser that supports it. */
export function serviceWorkerEnabled(): boolean {
  return import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}

let started = false
// StrictMode mounts effects twice: the latest listener wins and a pending update is replayed to it.
let listener: ((activate: () => void) => void) | null = null
let pending: (() => void) | null = null

function activateOnRequest(worker: ServiceWorker): () => void {
  return () => {
    let reloaded = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return
      reloaded = true
      window.location.reload()
    })
    worker.postMessage({ type: 'SKIP_WAITING' })
  }
}

/**
 * Registers the worker once (safe under StrictMode). When an updated worker is waiting,
 * `onUpdateReady` receives a function that activates it and reloads the page. Never throws.
 */
export function registerServiceWorker(onUpdateReady: (activate: () => void) => void): void {
  if (!serviceWorkerEnabled()) return
  listener = onUpdateReady
  if (pending !== null) onUpdateReady(pending)
  if (started) return
  started = true
  const announce = (worker: ServiceWorker): void => {
    pending = activateOnRequest(worker)
    listener?.(pending)
  }
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`)
    .then((registration) => {
      // A waiting worker only counts as an update when an older version is in control.
      if (registration.waiting !== null && navigator.serviceWorker.controller !== null) announce(registration.waiting)
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing
        if (installing === null) return
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller !== null) announce(installing)
        })
      })
    })
    .catch(() => {
      console.warn('Offline support is not available in this browser session.')
    })
}
