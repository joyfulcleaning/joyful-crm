import { defineConfig } from 'vitest/config'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Runs from tests/ (its own package, so test tooling never touches the app's
// lockfile) against the app's source one level up.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..').split(path.sep).join('/')

export default defineConfig({
  root: repoRoot,
  resolve: {
    alias: [{ find: /^@\//, replacement: repoRoot + '/' }],
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    env: {
      NEXTAUTH_SECRET: 'test-secret-not-used-anywhere-else',
      NEXTAUTH_URL: 'http://localhost:3000',
    },
  },
})
