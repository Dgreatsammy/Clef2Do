import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    // Default is node; DOM-dependent test files opt in per file with
    // a `// @vitest-environment happy-dom` header comment (D-026).
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
