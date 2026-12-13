import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { beaconPlugin } from './build/beaconPlugin.ts'
import { serviceWorkerPlugin } from './build/serviceWorkerPlugin.ts'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

/** Short commit id for the footer build marker: Workers Builds, then Pages, then local git, else "dev". */
function buildCommit(): string {
  const fromEnv = process.env.WORKERS_CI_COMMIT_SHA || process.env.CF_PAGES_COMMIT_SHA
  if (fromEnv && /^[0-9a-f]{7,40}$/i.test(fromEnv)) return fromEnv.slice(0, 7).toLowerCase()
  try {
    const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (/^[0-9a-f]{7,40}$/i.test(sha)) return sha.toLowerCase()
  } catch {
    // No git or not a checkout (for example a source archive).
  }
  return 'dev'
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), beaconPlugin(), serviceWorkerPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __BUILD_COMMIT__: JSON.stringify(buildCommit()),
  },
  test: {
    // Default is node; DOM-dependent test files opt in per file with
    // a `// @vitest-environment happy-dom` header comment (D-026).
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
