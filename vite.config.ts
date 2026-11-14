import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { serviceWorkerPlugin } from './build/serviceWorkerPlugin.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), serviceWorkerPlugin()],
  test: {
    // Default is node; DOM-dependent test files opt in per file with
    // a `// @vitest-environment happy-dom` header comment (D-026).
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
