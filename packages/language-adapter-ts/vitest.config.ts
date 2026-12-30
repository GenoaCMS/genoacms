import { defineConfig } from 'vitest/config'

export default defineConfig({ test: { globalSetup: './testing/bundle.ts' } })
