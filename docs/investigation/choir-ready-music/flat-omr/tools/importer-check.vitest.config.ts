// Vitest config for importer-check.test.ts only (kept out of the app's own config on purpose). Run from the repo root.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  server: { fs: { strict: false } },
  test: {
    environment: 'happy-dom',
    include: ['docs/investigation/choir-ready-music/flat-omr/tools/importer-check.test.ts'],
  },
})
