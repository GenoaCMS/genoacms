import { defineConfig } from 'vitest/config'

/** Vitest runs the runtime tests and the `.test-d.ts` type tests of `src/`; `pnpm run check` runs `tsc` over the latter (CONTRACT.F-33, CONTRACT.F-67). */
export default defineConfig({
  test: {
    include: ['src/**/*.test.js'],
    typecheck: {
      enabled: true,
      include: ['src/**/*.test-d.ts'],
      tsconfig: 'tsconfig.test-d.json'
    }
  }
})
