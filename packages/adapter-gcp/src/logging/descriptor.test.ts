import { describe, it, expect } from 'vitest'
import descriptor from './descriptor.js'

const validate = descriptor.validate as (options: unknown) => string[]
const LOG_NAME_REASON = "logName must be 1 to 512 characters of letters, digits, '_', '-', '.' and '/'"

describe('the Cloud Logging descriptor', () => {
  it('GCP.LOGGING-1: the logging descriptor', () => {
    expect(descriptor.kind).toBe('logging')
    expect(descriptor.runtime).toBe('@genoacms/adapter-gcp/logging/runtime')
    expect(descriptor.secretOptions).toEqual({ credentials: 'json' })
  })

  it('GCP.LOGGING-1, GCP.SHARED-2, GCP.SHARED-3: logging options are validated', () => {
    expect(validate({ projectId: 'p' })).toEqual([])
    expect(validate({ projectId: 'p', extra: 1 })).toEqual(["unknown option 'extra'"])
    expect(validate({})).toEqual(['projectId is required and must be a non-empty string'])
    expect(validate({ projectId: 'p', retentionDays: 30 })).toEqual(["unknown option 'retentionDays'"])
  })

  it('GCP.LOGGING-1: credentials is accepted', () => {
    expect(validate({ projectId: 'p', credentials: { client_email: 'e', private_key: 'k' } })).toEqual([])
  })

  it('GCP.LOGGING-1: logName is checked', () => {
    for (const logName of ['', 'a b', 'a#b', 'a'.repeat(513), 7]) expect(validate({ projectId: 'p', logName })).toEqual([LOG_NAME_REASON])
    expect(validate({ projectId: 'p', logName: 'genoacms/audit.prod-1_x' })).toEqual([])
    expect(validate({ projectId: 'p', logName: 'a'.repeat(512) })).toEqual([])
  })
})
