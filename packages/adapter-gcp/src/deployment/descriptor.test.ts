import { describe, it, expect, vi } from 'vitest'
import descriptor from './descriptor.js'

const factory = vi.fn()
vi.mock('@genoacms/sveltekit-adapter-cloud-run-functions', () => ({ default: factory }))

describe('the GCP deployment descriptor', () => {
  it('GCP.DEPLOYMENT-1: is a deployment target with credentials decoded as JSON', () => {
    expect(descriptor.kind).toBe('deployment')
    expect(descriptor.secretOptions).toEqual({ credentials: 'json' })
  })

  it('GCP.DEPLOYMENT-1: loads the cloud-run SvelteKit adapter and points it at the artifact directory', async () => {
    expect((await descriptor.svelteKitAdapter()).default).toBe(factory)
    expect(descriptor.svelteKitOptions?.({ projectId: 'p', region: 'r' }, { outDir: '/x' })).toEqual({ out: '/x' })
  })

  it('GCP.DEPLOYMENT-1: loads its procedure lazily', async () => {
    expect(typeof (await descriptor.procedure()).default).toBe('function')
  })

  it('GCP.DEPLOYMENT-1: origin returns the origin option', () => {
    const origin = (descriptor as unknown as { origin: (options: object) => string | undefined }).origin
    expect(origin({ projectId: 'p', region: 'r', origin: 'https://cms.example.com' })).toBe('https://cms.example.com')
    expect(origin({ projectId: 'p', region: 'r' })).toBeUndefined()
  })

  it('GCP.DEPLOYMENT-2: accepts every function setting and reports an invalid one', () => {
    const validate = descriptor.validate as (options: unknown) => string[]
    const settings = { runtime: 'nodejs24', memory: '1Gi', timeoutSeconds: 60, minInstances: 0, maxInstances: 2, ingress: 'all', serviceAccount: 'cms@p.iam.gserviceaccount.com', allowUnauthenticated: true }
    expect(validate({ projectId: 'p', region: 'r', ...settings })).toEqual([])
    expect(validate({ projectId: 'p', region: 'r', memory: '512MB' })).toEqual(["memory must be a size such as '512Mi' or '1Gi'"])
  })

  it('GCP.DEPLOYMENT-2, GCP.DEPLOYMENT-3, GCP.DEPLOYMENT-4: validates runtime strictly as nodejs<digits>', () => {
    const validate = descriptor.validate as (options: unknown) => string[]
    for (const bad of ['nodejs24.x', 'nodejs24 ', 'nodejs24-beta', 'xnodejs24', ' nodejs24', 'nodejs', 24, null, '']) {
      expect(validate({ projectId: 'p', region: 'r', runtime: bad }), String(bad))
        .toEqual(["runtime must be a Node.js runtime such as 'nodejs24'"])
    }
  })

  it('GCP.DEPLOYMENT-2, GCP.DEPLOYMENT-4: accepts allowUnauthenticated as a boolean only', () => {
    const validate = descriptor.validate as (options: unknown) => string[]
    expect(validate({ projectId: 'p', region: 'r', allowUnauthenticated: false })).toEqual([])
    expect(validate({ projectId: 'p', region: 'r', allowUnauthenticated: 'false' })).toEqual(['allowUnauthenticated must be a boolean'])
  })

  it('GCP.SHARED-2, GCP.SHARED-3, GCP.DEPLOYMENT-2: requires a project id and a region, and refuses unknown keys', () => {
    const validate = descriptor.validate as (options: unknown) => string[]
    expect(validate({ projectId: 'p', region: 'europe-west3', functionName: 'f' })).toEqual([])
    expect(validate({ projectId: 'p', region: 'r', concurrency: 80 })).toEqual(["unknown option 'concurrency'"])
    expect(validate({ projectId: 'p' })).toHaveLength(1)
    expect(validate({ region: 'r', projectId: '' })).toHaveLength(1)
    expect(validate({})).toContain('projectId is required and must be a non-empty string')
  })
})
