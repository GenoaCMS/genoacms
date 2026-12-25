import { describe, it, expect } from 'vitest'
import descriptor from './descriptor.js'

const validate = descriptor.validate as (options: unknown) => string[]

const base = { region: 'eu-central-1', role: 'arn:aws:iam::123456789012:role/genoacms', artifactBucket: 'artifacts' }

const ROLE = 'role must be an IAM role ARN'
const FUNCTION_NAME = "functionName must be 1 to 64 letters, digits, '-' or '_'"
const RUNTIME = "runtime must be a Node.js Lambda runtime such as 'nodejs24.x'"
const MEMORY = 'memory must be an integer from 128 to 10240'
const TIMEOUT = 'timeoutSeconds must be an integer from 1 to 900'
const ORIGIN = "origin must be an absolute http(s) origin such as 'https://cms.example.com'"

describe('the Lambda deployment descriptor', () => {
  it('AWS.DEPLOYMENT-1: loads adapter-node lazily and points it at the output directory', async () => {
    expect(await descriptor.svelteKitAdapter()).toBe(await import('@sveltejs/adapter-node'))
    expect(descriptor.svelteKitOptions?.({} as never, { outDir: 'o' })).toEqual({ out: 'o' })
    expect((await descriptor.procedure()).default).toBe((await import('./procedure.js')).default)
    expect(descriptor.secretOptions).toEqual({ credentials: 'json' })
  })

  it('AWS.DEPLOYMENT-1: origin returns the origin option', () => {
    const origin = (descriptor as unknown as { origin: (options: object) => string | undefined }).origin
    expect(origin({ ...base, origin: 'https://cms.example.com' })).toBe('https://cms.example.com')
    expect(origin(base)).toBeUndefined()
  })

  it('AWS.SHARED-2, AWS.SHARED-3, AWS.DEPLOYMENT-2: requires region, role and artifactBucket, and refuses accountId', () => {
    const reasons = validate({ accountId: '1' })
    expect(reasons).toContain("unknown option 'accountId'")
    expect(reasons).toContain('region is required and must be a non-empty string')
    expect(reasons).toContain('role is required and must be a non-empty string')
    expect(reasons).toContain('artifactBucket is required and must be a non-empty string')
  })

  it('AWS.DEPLOYMENT-3: refuses each invalid setting with its reason, in order', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ role: 'x' }, ROLE],
      [{ functionName: 'a b' }, FUNCTION_NAME],
      [{ functionName: 'a'.repeat(65) }, FUNCTION_NAME],
      [{ memory: 127 }, MEMORY],
      [{ memory: 10241 }, MEMORY],
      [{ memory: 1.5 }, MEMORY],
      [{ timeoutSeconds: 0 }, TIMEOUT],
      [{ timeoutSeconds: 901 }, TIMEOUT],
      [{ origin: 'https://a.example/path' }, ORIGIN]
    ]
    for (const [invalid, reason] of cases) {
      expect(validate({ ...base, ...invalid })).toEqual([reason])
    }
    const allInvalid = { origin: 'https://a.example/path', timeoutSeconds: 0, memory: 127, functionName: 'a b', region: base.region, artifactBucket: base.artifactBucket, role: 'x' }
    expect(validate(allInvalid)).toEqual([ROLE, FUNCTION_NAME, MEMORY, TIMEOUT, ORIGIN])
  })

  it('AWS.DEPLOYMENT-2, AWS.DEPLOYMENT-3: accepts any Node.js Lambda runtime', () => {
    for (const runtime of ['nodejs24.x', 'nodejs22.x', 'nodejs26.x']) {
      expect(validate({ ...base, runtime })).toEqual([])
    }
  })

  it('AWS.DEPLOYMENT-2, AWS.DEPLOYMENT-3: refuses a runtime that is not a Node.js Lambda runtime', () => {
    for (const runtime of ['nodejs24', 'nodejs.x', 'nodejs24.x ', ' nodejs24.x', 'nodejs24xx', 'python3.12', '', 24, null]) {
      expect(validate({ ...base, runtime })).toEqual([RUNTIME])
    }
  })

  it('AWS.DEPLOYMENT-3: orders the runtime reason between functionName and memory', () => {
    expect(validate({ ...base, memory: 127, runtime: 'nodejs24', functionName: 'a b' })).toEqual([FUNCTION_NAME, RUNTIME, MEMORY])
  })

  it('AWS.DEPLOYMENT-3: refuses an empty functionName, memory, timeoutSeconds or origin', () => {
    expect(validate({ ...base, functionName: '' })).toEqual([FUNCTION_NAME])
    expect(validate({ ...base, memory: '' })).toEqual([MEMORY])
    expect(validate({ ...base, timeoutSeconds: '' })).toEqual([TIMEOUT])
    expect(validate({ ...base, origin: '' })).toEqual([ORIGIN])
  })

  it('AWS.SHARED-3, AWS.DEPLOYMENT-3: gives one reason for a role that is missing, empty or not a string', () => {
    for (const role of [undefined, '', 5]) {
      expect(validate({ ...base, role })).toEqual(['role is required and must be a non-empty string'])
    }
  })

  it('AWS.DEPLOYMENT-3: accepts the boundaries', () => {
    const boundaries = [
      { memory: 128 },
      { memory: 10240 },
      { timeoutSeconds: 1 },
      { timeoutSeconds: 900 },
      { functionName: 'a'.repeat(64) },
      { origin: 'http://localhost:5173' }
    ]
    for (const boundary of boundaries) {
      expect(validate({ ...base, ...boundary })).toEqual([])
    }
  })

  it('AWS.SHARED-2: gives one reason per unknown key', () => {
    const reasons = validate({ ...base, zeta: 1, alpha: 2 })
    expect([...reasons].sort()).toEqual(["unknown option 'alpha'", "unknown option 'zeta'"])
  })

  it('AWS.DEPLOYMENT-3: refuses a role that does not match the IAM role ARN pattern', () => {
    const roles = [
      'arn:aws:iam::123456789012:genoacms',
      'arn:aws:iam::123456789012:role/',
      'xarn:aws:iam::123456789012:role/genoacms',
      ' arn:aws:iam::123456789012:role/genoacms',
      'arn:aws:iam::12345678901:role/genoacms',
      'arn:aws:iam::1234567890123:role/genoacms',
      'arn:aws:iam:eu-central-1:123456789012:role/genoacms',
      'arn:aws:sts::123456789012:role/genoacms',
      'arn:azure:iam::123456789012:role/genoacms'
    ]
    for (const role of roles) {
      expect(validate({ ...base, role })).toEqual([ROLE])
    }
  })

  it('AWS.DEPLOYMENT-3: accepts role ARNs of every partition', () => {
    for (const role of ['arn:aws-cn:iam::123456789012:role/genoacms', 'arn:aws-us-gov:iam::123456789012:role/path/genoacms']) {
      expect(validate({ ...base, role })).toEqual([])
    }
  })

  it('AWS.DEPLOYMENT-3: refuses a functionName with other characters, and invalid origins', () => {
    for (const functionName of ['a.b', 'a/b', 'ä']) {
      expect(validate({ ...base, functionName })).toEqual([FUNCTION_NAME])
    }
    for (const origin of ['https://', 'http://', 'https://a .example', 'https://a.example ', ' https://a.example', 'ftp://a.example', 'https://a.example/', '//a.example']) {
      expect(validate({ ...base, origin })).toEqual([ORIGIN])
    }
  })

  it('AWS.DEPLOYMENT-3: refuses null settings, each with its one reason', () => {
    expect(validate({ ...base, functionName: null })).toEqual([FUNCTION_NAME])
    expect(validate({ ...base, memory: null })).toEqual([MEMORY])
    expect(validate({ ...base, timeoutSeconds: null })).toEqual([TIMEOUT])
    expect(validate({ ...base, origin: null })).toEqual([ORIGIN])
    expect(validate({ ...base, role: null })).toEqual(['role is required and must be a non-empty string'])
  })
})
