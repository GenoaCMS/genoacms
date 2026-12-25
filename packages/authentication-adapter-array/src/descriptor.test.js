import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import descriptor from './descriptor.js'

describe('the array authentication descriptor', () => {
    it('names its runtime and decodes credentials as JSON', () => {
        expect(descriptor.kind).toBe('authentication')
        expect(descriptor.runtime).toBe('@genoacms/authentication-adapter-array/runtime')
        expect(descriptor.secretOptions).toEqual({ credentials: 'json' })
    })

    it('requires credentials and refuses unknown keys', () => {
        expect(descriptor.validate({ credentials: { $secret: 'ADMINS' } })).toEqual([])
        expect(descriptor.validate({})).toEqual(['credentials is required'])
        expect(descriptor.validate({ credentials: { $secret: 'ADMINS' }, users: [] })).toEqual(["unknown option 'users'"])
    })

    it('CONTRACT.SIGNIN-13: refuses every option other than credentials, and a missing credentials option', () => {
        const credentials = { $secret: 'ADMINS' }
        const extras = ['users', 'secret', 'Credentials', 'subject', 'email', 'password', ...Array.from({ length: 10 }, () => `opt_${randomUUID()}`)]
        for (const key of extras) {
            expect(descriptor.validate({ credentials, [key]: 'x' })).toEqual([`unknown option '${key}'`])
        }
        expect(descriptor.validate({ users: [] })).toEqual(["unknown option 'users'", 'credentials is required'])
        expect(descriptor.validate(undefined)).toEqual(['credentials is required'])
    })
})
