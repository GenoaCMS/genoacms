import { describe, it, expect } from 'vitest'
import descriptor from './descriptor.js'

const validate = descriptor.validate as (options: unknown) => string[]
const REGION_REQUIRED = 'region is required and must be a non-empty string'

describe('the DynamoDB database descriptor', () => {
  it('AWS.SHARED-2, AWS.DATABASE-1: the database descriptor names its runtime, decodes credentials as JSON and refuses unknown keys', () => {
    expect(descriptor.kind).toBe('database')
    expect(descriptor.runtime).toBe('@genoacms/adapter-aws/database/runtime')
    expect(descriptor.secretOptions).toEqual({ credentials: 'json' })
    expect(validate({ region: 'eu-central-1', bucket: 'x' })).toEqual(["unknown option 'bucket'"])
  })

  it('AWS.SHARED-3, AWS.DATABASE-1: the database descriptor requires region', () => {
    for (const options of [{}, { region: '' }, { region: 1 }]) {
      expect(validate(options)).toEqual([REGION_REQUIRED])
    }
  })

  it('AWS.SHARED-2: gives one reason per unknown key', () => {
    const reasons = validate({ region: 'eu-central-1', zeta: 1, alpha: 2 })
    expect([...reasons].sort()).toEqual(["unknown option 'alpha'", "unknown option 'zeta'"])
  })
})
