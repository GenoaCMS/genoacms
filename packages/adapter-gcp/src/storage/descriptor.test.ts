import { describe, it, expect } from 'vitest'
import descriptor from './descriptor.js'

describe('the GCP storage descriptor', () => {
  it('GCP.STORAGE-1: names its runtime and decodes credentials as JSON', () => {
    expect(descriptor.kind).toBe('storage')
    expect(descriptor.runtime).toBe('@genoacms/adapter-gcp/storage/runtime')
    expect(descriptor.secretOptions).toEqual({ credentials: 'json' })
  })

  it('GCP.SHARED-2, GCP.SHARED-3, GCP.STORAGE-1: accepts a project id and refuses unknown keys, a missing project id and an empty one', () => {
    const validate = descriptor.validate as (options: unknown) => string[]
    expect(validate({ projectId: 'p' })).toEqual([])
    expect(validate({ projectId: 'p', region: 'x' })).toEqual(["unknown option 'region'"])
    expect(validate({})).toHaveLength(1)
    expect(validate({})).toEqual(['projectId is required and must be a non-empty string'])
    expect(validate({ projectId: '' })).toHaveLength(1)
  })

  it('GCP.SHARED-3: refuses a projectId that is not a string', () => {
    const validate = descriptor.validate as (options: unknown) => string[]
    expect(validate({ projectId: 5 })).toEqual(['projectId is required and must be a non-empty string'])
  })
})
