// Service worker registration (D-038, offline-share Req 1.4). Production builds only.
// This is the one place that reads `import.meta.env`.

/** The browser and build facts registration depends on; injectable for tests. */
export interface RegistrationEnvironment {
  prod: boolean
  baseUrl: string
  /** Undefined when the browser has no service worker support. */
  serviceWorker: ServiceWorkerContainer | undefined
  reload: () => void
}

function defaultEnvironment(): RegistrationEnvironment {
  return {
    prod: import.meta.env.PROD,
    baseUrl: import.meta.env.BASE_URL,
    serviceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
    reload: () => window.location.reload(),
  }
}

function isEnabled(env: RegistrationEnvironment): boolean {
  return env.prod && env.serviceWorker !== undefined
}

/** True when the worker should be used: a production build in a browser that supports it. */
export function serviceWorkerEnabled(): boolean {
  return isEnabled(defaultEnvironment())
}

/** Creates a registrar with its own once-only state. `registerServiceWorker` uses the default environment. */
export function createRegistrar(getEnvironment: () => RegistrationEnvironment) {
  let started = false
  // StrictMode mounts effects twice: the latest listener wins and a pending update is replayed to it.
  let listener: ((activate: () => void) => void) | null = null
  let pending: (() => void) | null = null

  return function register(onUpdateReady: (activate: () => void) => void): void {
    const env = getEnvironment()
    const container = env.serviceWorker
    if (!env.prod || container === undefined) return
    listener = onUpdateReady
    if (pending !== null) onUpdateReady(pending)
    if (started) return
    started = true
    const announce = (worker: ServiceWorker): void => {
      pending = () => {
        let reloaded = false
        container.addEventListener('controllerchange', () => {
          if (reloaded) return
          reloaded = true
          env.reload()
        })
        worker.postMessage({ type: 'SKIP_WAITING' })
      }
      listener?.(pending)
    }
    container
      .register(`${env.baseUrl}sw.js`)
      .then((registration) => {
        // A waiting worker only counts as an update when an older version is in control.
        if (registration.waiting !== null && container.controller !== null) announce(registration.waiting)
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing
          if (installing === null) return
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && container.controller !== null) announce(installing)
          })
        })
      })
      .catch(() => {
        console.warn('Offline support is not available in this browser session.')
      })
  }
}

/**
 * Registers the worker once (safe under StrictMode). When an updated worker is waiting,
 * `onUpdateReady` receives a function that activates it and reloads the page. Never throws.
 */
export const registerServiceWorker = createRegistrar(defaultEnvironment)
