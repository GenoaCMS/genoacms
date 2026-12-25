import { describe, it, expect, vi, beforeEach } from 'vitest'

const readGenoaEnvironment = vi.fn()
const resolveKitTarget = vi.fn()
const genoaPlugin = vi.fn(() => ({ name: 'genoacms' }))
const sveltekit = vi.fn(async () => [])
const tailwind = vi.fn(() => ({ name: 'tailwindcss' }))

vi.mock('@genoacms/config/load', () => ({ readGenoaEnvironment, resolveKitTarget }))
vi.mock('@genoacms/config/vite', () => ({ genoa: genoaPlugin }))
vi.mock('@sveltejs/kit/vite', () => ({ sveltekit }))
vi.mock('@sveltejs/vite-plugin-svelte', () => ({ vitePreprocess: vi.fn(() => ({})) }))
vi.mock('@tailwindcss/vite', () => ({ default: tailwind }))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
})

describe('core vite.config.ts', () => {
  it('BUILD.RUN-2, CONFIG.LOADER-14: forwards forbidInline and silentInline from readGenoaEnvironment to resolveKitTarget', async () => {
    readGenoaEnvironment.mockReturnValue({
      root: '/project',
      file: '/project/genoa.config/production.ts',
      target: 'gcp',
      mode: 'production',
      forbidInline: true,
      silentInline: true
    })
    resolveKitTarget.mockResolvedValue({ adapter: { name: 'fake' }, origin: 'https://cms.example' })

    await import('../vite.config')

    expect(readGenoaEnvironment).toHaveBeenCalledWith('development')
    expect(resolveKitTarget).toHaveBeenCalledWith({
      root: '/project',
      file: '/project/genoa.config/production.ts',
      target: 'gcp',
      mode: 'production',
      forbidInline: true,
      silentInline: true
    })
    expect(sveltekit).toHaveBeenCalledWith(expect.objectContaining({
      paths: { origin: 'https://cms.example' }
    }))
  })
})
