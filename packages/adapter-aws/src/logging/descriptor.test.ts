import { describe, it, expect } from 'vitest'
import descriptor from './descriptor.js'

const validate = descriptor.validate as (options: unknown) => string[]
const VALID = { region: 'eu-central-1', logGroup: '/genoacms' }
const LOG_GROUP_INVALID = "logGroup must be 1 to 512 characters of letters, digits, '.', '-', '_', '/' and '#'"
const PERIODS = [1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653]
const RETENTION_INVALID = `retentionDays must be one of the periods CloudWatch Logs accepts: ${PERIODS.join(', ')}`

describe('the CloudWatch Logs logging descriptor', () => {
  it('AWS.LOGGING-1: the logging descriptor', () => {
    expect(descriptor.kind).toBe('logging')
    expect(descriptor.runtime).toBe('@genoacms/adapter-aws/logging/runtime')
    expect(descriptor.secretOptions).toEqual({ credentials: 'json' })
  })

  it('AWS.LOGGING-1, AWS.SHARED-2, AWS.SHARED-3: logging options are validated', () => {
    expect(validate(VALID)).toEqual([])
    expect(validate({ ...VALID, bucket: 'x' })).toEqual(["unknown option 'bucket'"])
    expect(validate({ logGroup: '/genoacms' })).toEqual(['region is required and must be a non-empty string'])
    expect(validate({ region: 'eu-central-1' })).toEqual(['logGroup is required and must be a non-empty string'])
  })

  it('AWS.LOGGING-1: credentials is accepted', () => {
    expect(validate({ ...VALID, credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' } })).toEqual([])
  })

  it('AWS.LOGGING-1: logGroup is checked', () => {
    expect(validate({ ...VALID, logGroup: 'a b' })).toEqual([LOG_GROUP_INVALID])
    expect(validate({ ...VALID, logGroup: 'a'.repeat(513) })).toEqual([LOG_GROUP_INVALID])
    expect(validate({ ...VALID, logGroup: 'a@b' })).toEqual([LOG_GROUP_INVALID])
    expect(validate({ ...VALID, logGroup: 'a'.repeat(512) })).toEqual([])
    expect(validate({ ...VALID, logGroup: '/genoacms/logging#1' })).toEqual([])
  })

  it('AWS.LOGGING-1, CONTRACT.LOGGING-4: retentionDays is one of the periods CloudWatch accepts', () => {
    for (const retentionDays of PERIODS) expect(validate({ ...VALID, retentionDays })).toEqual([])
    for (const retentionDays of [0, 2, 36500, 30.5, '30', null]) {
      expect(validate({ ...VALID, retentionDays })).toEqual([RETENTION_INVALID])
    }
  })
})
