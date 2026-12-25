import { describe, it, expect } from 'vitest'
import { readGenoaEnvironment } from './environment.js'

describe('readGenoaEnvironment', () => {
  it('BUILD.RUN-1: uses GENOA_MODE when set and the fallback otherwise', () => {
    expect(readGenoaEnvironment('development', { GENOA_MODE: 'production' }).mode).toBe('production')
    expect(readGenoaEnvironment('production', {}).mode).toBe('production')
    expect(readGenoaEnvironment('development', {}).mode).toBe('development')
  })

  it('BUILD.RUN-1: passes the absolute paths and the target through, and falls back to the working directory', () => {
    expect(readGenoaEnvironment('development', { GENOA_PROJECT: '/p', GENOA_CONFIG: '/p/genoa.config.ts', GENOA_TARGET: 'gcp' }))
      .toEqual({ root: '/p', file: '/p/genoa.config.ts', target: 'gcp', mode: 'development' })
    expect(readGenoaEnvironment('development', {})).toEqual({ root: process.cwd(), mode: 'development' })
  })

  it('BUILD.RUN-1: GENOA_NO_INLINE and GENOA_SILENT_INLINE set forbidInline and silentInline when 1 and reject other non-empty values', () => {
    expect(readGenoaEnvironment('development', { GENOA_NO_INLINE: '1' }).forbidInline).toBe(true)
    expect(readGenoaEnvironment('development', {})).not.toHaveProperty('forbidInline')
    expect(readGenoaEnvironment('development', { GENOA_NO_INLINE: '' })).not.toHaveProperty('forbidInline')
    expect(readGenoaEnvironment('development', { GENOA_SILENT_INLINE: '1' }).silentInline).toBe(true)
    expect(readGenoaEnvironment('development', {})).not.toHaveProperty('silentInline')
    expect(readGenoaEnvironment('development', { GENOA_SILENT_INLINE: '' })).not.toHaveProperty('silentInline')
    for (const value of ['0', 'true', ' 1']) {
      expect(() => readGenoaEnvironment('development', { GENOA_NO_INLINE: value })).toThrow(/^genoa\/invalid-flag: GENOA_NO_INLINE must be 1 when set$/)
      expect(() => readGenoaEnvironment('development', { GENOA_SILENT_INLINE: value })).toThrow(/^genoa\/invalid-flag: GENOA_SILENT_INLINE must be 1 when set$/)
    }
  })

  it('BUILD.RUN-1: refuses relative paths and unknown modes', () => {
    expect(() => readGenoaEnvironment('development', { GENOA_PROJECT: 'relative' })).toThrow(/^genoa\/relative-path: GENOA_PROJECT/)
    expect(() => readGenoaEnvironment('development', { GENOA_CONFIG: './genoa.config.ts' })).toThrow(/^genoa\/relative-path: GENOA_CONFIG/)
    expect(() => readGenoaEnvironment('development', { GENOA_MODE: 'staging' })).toThrow(/^genoa\/invalid-mode/)
  })
})
