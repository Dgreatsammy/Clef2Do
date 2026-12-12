import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './themes.css'
import App from './App.tsx'
import { applyTheme, readTheme } from './state/themePreference.ts'

// Set before the first render so a saved theme does not flash the standard colours.
applyTheme(readTheme())

// Optional page-view analytics (D-097). Without a build-time token this branch is removed from the bundle,
// so the default build contains no beacon code and makes no request.
const beaconToken: string | undefined = import.meta.env.VITE_CF_BEACON_TOKEN
if (beaconToken) {
  void import('./analytics.ts').then((m) => m.installBeacon(beaconToken)).catch(() => undefined)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
