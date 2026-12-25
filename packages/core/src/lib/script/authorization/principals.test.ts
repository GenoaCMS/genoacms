import { describe, it, expect } from 'vitest'
import { formatHumanPrincipal, isValidHumanPrincipalKey, parsePrincipalKey } from './principals'

describe('provider-scoped principal keys', () => {
  it('ACCESS.RESOLUTION-1, ACCESS.MANIFEST-1: formatHumanPrincipal and isValidHumanPrincipalKey accept <provider>:<subject> and reject agent: or bare subjects', () => {
    expect(isValidHumanPrincipalKey('array:u1')).toBe(true)
    expect(isValidHumanPrincipalKey('idp:sub:with:colon')).toBe(true)
    expect(isValidHumanPrincipalKey('agent:bot')).toBe(false)
    expect(isValidHumanPrincipalKey(':u1')).toBe(false)
    expect(isValidHumanPrincipalKey('array:')).toBe(false)
    expect(isValidHumanPrincipalKey('u1')).toBe(false)
  })

  it('ACCESS.RESOLUTION-1: formats a key that parses back to the provider and the subject', () => {
    expect(formatHumanPrincipal('array', 'u1')).toBe('array:u1')
    expect(parsePrincipalKey(formatHumanPrincipal('array', 'u1'))).toEqual({ provider: 'array', subject: 'u1' })
  })

  it('ACCESS.RESOLUTION-1: parsePrincipalKey splits on the first colon only', () => {
    expect(parsePrincipalKey('idp:sub:with:colon')).toEqual({ provider: 'idp', subject: 'sub:with:colon' })
    expect(parsePrincipalKey('u1')).toBeUndefined()
  })
})
