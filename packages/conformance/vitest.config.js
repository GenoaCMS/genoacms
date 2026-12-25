import { defineConfig } from 'vitest/config'

/** Vitest runs the runtime tests and the `.test-d.ts` type tests of `test/` (CONTRACT.CONFORMANCE-1). */
export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    typecheck: {
      enabled: true,
      include: ['test/**/*.test-d.ts'],
      tsconfig: 'tsconfig.test-d.json'
    }
  }
})
