import { describe, it, expect } from 'vitest'
import runtime from './runtime.js'

const ctx = { name: 'array', resources: [] }
const ada = { subject: 's-ada', email: 'ada@example.com', password: 'lovelace' }
const signIn = (provider, email, password) => provider.respond({ option: 'password', values: { email, password } })

const PASSWORD_OPTION = {
    id: 'password',
    label: 'Email and password',
    step: {
        kind: 'form',
        fields: [
            { name: 'email', label: 'Email', type: 'email' },
            { name: 'password', label: 'Password', type: 'password' }
        ]
    }
}

describe('the array authentication runtime', () => {
    it('CONTRACT.SIGNIN-3: a value that is not a list is refused with an authentication/ error', () => {
        expect(() => runtime.create({ credentials: { ada } }, ctx)).toThrow(/^authentication\/missing-credentials$/)
    })

    it('CONTRACT.SIGNIN-3: entries without a subject are named by index, never by email', () => {
        const credentials = [ada, { email: 'one@x', password: 'x' }, { ...ada, subject: 's-two', email: 'two@x' }, { email: 'three@x', password: 'x' }]
        expect(() => runtime.create({ credentials }, ctx)).toThrow(/^authentication\/missing-subject: at index 1, 3$/)
    })

    it('CONTRACT.SIGNIN-3: an entry that is not an object, or whose subject is empty, has no subject', () => {
        const credentials = [ada, null, 'ada@example.com', 5, { ...ada, subject: '', email: 'four@x' }]
        expect(() => runtime.create({ credentials }, ctx)).toThrow(/^authentication\/missing-subject: at index 1, 2, 3, 4$/)
    })

    it('CONTRACT.SIGNIN-3: an entry without a subject or a password is reported for its subject first', () => {
        expect(() => runtime.create({ credentials: [ada, { email: 'one@x' }] }, ctx)).toThrow(/^authentication\/missing-subject: at index 1$/)
    })

    it('CONTRACT.SIGNIN-4: an empty password is a string, and is accepted', async () => {
        const provider = runtime.create({ credentials: [{ ...ada, password: '' }] }, ctx)
        expect(await signIn(provider, ada.email, '')).toEqual({ subject: ada.subject, email: ada.email })
    })

    it('CONTRACT.SIGNIN-3, CONTRACT.SIGNIN-4: an entry without a string password is refused', () => {
        const { password, ...withoutPassword } = ada
        expect(() => runtime.create({ credentials: [ada, { ...withoutPassword, subject: 's-1', email: 'one@x' }] }, ctx))
            .toThrow(/^authentication\/missing-password: at index 1$/)
        const nonStrings = [ada, { ...ada, subject: 's-1', email: 'one@x', password: 123 }, { ...ada, subject: 's-2', email: 'two@x', password: null }]
        expect(() => runtime.create({ credentials: nonStrings }, ctx)).toThrow(/^authentication\/missing-password: at index 1, 2$/)
    })

    it('CONTRACT.SIGNIN-2: authenticates a matching email and password to its subject', async () => {
        const provider = runtime.create({ credentials: [ada] }, ctx)
        expect(await signIn(provider, 'ada@example.com', 'lovelace')).toEqual({ subject: 's-ada', email: 'ada@example.com' })
    })

    it('CONTRACT.SIGNIN-2: rejects a wrong password and an unknown email for credentials', async () => {
        const provider = runtime.create({ credentials: [ada] }, ctx)
        expect(await signIn(provider, 'ada@example.com', 'wrong')).toEqual({ rejected: 'credentials' })
        expect(await signIn(provider, 'nobody@example.com', 'lovelace')).toEqual({ rejected: 'credentials' })
    })

    it('CONTRACT.SIGNIN-4: looks a subject up', async () => {
        const provider = runtime.create({ credentials: [ada] }, ctx)
        expect(await provider.getIdentity('s-ada')).toEqual({ subject: 's-ada', email: 'ada@example.com' })
        expect(await provider.getIdentity('nobody')).toBeNull()
    })

    it('CONTRACT.SIGNIN-4: an email is not a subject', async () => {
        const provider = runtime.create({ credentials: [ada] }, ctx)
        expect(await provider.getIdentity('ada@example.com')).toBeNull()
    })

    it('CONTRACT.SIGNIN-13, CONTRACT.SIGNIN-3: a subject that is not a string is refused by index', () => {
        const credentials = [ada, ...[1, true, {}, ['s-ada']].map((subject, index) => ({ ...ada, subject, email: `${index}@x` }))]
        expect(() => runtime.create({ credentials }, ctx)).toThrow(/^authentication\/missing-subject: at index 1, 2, 3, 4$/)
    })

    it('CONTRACT.SIGNIN-13, CONTRACT.SIGNIN-3: an entry whose email is missing, empty or not a string is refused by index', () => {
        const { email, ...withoutEmail } = ada
        const credentials = [ada, { ...withoutEmail, subject: 's-1' }, ...['', 7, null, ['a@x']].map((email, index) => ({ ...ada, subject: `s-${index + 2}`, email }))]
        expect(() => runtime.create({ credentials }, ctx)).toThrow(/^authentication\/missing-email: at index 1, 2, 3, 4, 5$/)
    })

    it('CONTRACT.SIGNIN-13: a hole in the list is an entry without a subject', () => {
        const credentials = [ada]
        credentials[2] = { ...ada, subject: 's-2', email: 'two@x' }
        expect(() => runtime.create({ credentials }, ctx)).toThrow(/^authentication\/missing-subject: at index 1$/)
    })

    it('CONTRACT.SIGNIN-13, CONTRACT.SIGNIN-3: a duplicate email is refused, naming indices only', () => {
        const credentials = [ada, { ...ada, subject: 's-1' }, { ...ada, subject: 's-2', email: 'two@x' }, { ...ada, subject: 's-3' }]
        expect(() => runtime.create({ credentials }, ctx)).toThrow(/^authentication\/duplicate-email: at index 1, 3$/)
    })

    it('CONTRACT.SIGNIN-13, CONTRACT.SIGNIN-3: a duplicate subject is refused, naming indices only', () => {
        const credentials = [ada, { ...ada, email: 'one@x' }, { ...ada, subject: 's-two', email: 'two@x' }, { ...ada, email: 'three@x' }]
        expect(() => runtime.create({ credentials }, ctx)).toThrow(/^authentication\/duplicate-subject: at index 1, 3$/)
    })

    it('CONTRACT.SIGNIN-13: emails that differ in case or surrounding whitespace are different entries', () => {
        const credentials = [ada, { ...ada, subject: 's-1', email: 'Ada@example.com' }, { ...ada, subject: 's-2', email: ' ada@example.com' }]
        expect(() => runtime.create({ credentials }, ctx)).not.toThrow()
    })

    it('CONTRACT.SIGNIN-13: email and password match exactly', async () => {
        const provider = runtime.create({ credentials: [{ ...ada, password: 'Lovelace' }] }, ctx)
        expect(await signIn(provider, ada.email, 'Lovelace')).toEqual({ subject: ada.subject, email: ada.email })
        for (const [email, password] of [['Ada@example.com', 'Lovelace'], [' ada@example.com', 'Lovelace'], ['ada@example.com ', 'Lovelace'], [ada.email, 'lovelace'], [ada.email, 'Lovelace ']]) {
            expect(await signIn(provider, email, password)).toEqual({ rejected: 'credentials' })
        }
    })

    it('CONTRACT.SIGNIN-13, CONTRACT.SIGNIN-14: signs in through the first screen of passwordSignIn', async () => {
        const provider = runtime.create({ credentials: [ada] }, ctx)

        expect(provider.signIn).toStrictEqual([PASSWORD_OPTION])
        expect(await provider.respond({ option: 'password', values: { email: ada.email, password: ada.password } }))
            .toStrictEqual({ subject: ada.subject, email: ada.email })
    })

    it('keeps two providers independent', async () => {
        const first = runtime.create({ credentials: [ada] }, ctx)
        const second = runtime.create({ credentials: [{ subject: 's-bob', email: 'bob@example.com', password: 'b' }] }, ctx)
        expect(await signIn(first, 'bob@example.com', 'b')).toEqual({ rejected: 'credentials' })
        expect(await signIn(second, 'bob@example.com', 'b')).toEqual({ subject: 's-bob', email: 'bob@example.com' })
    })
})
