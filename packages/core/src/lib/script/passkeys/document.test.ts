import { describe, it, expect } from 'vitest'

const modulePath = './document'
const documentModule = async () => await import(/* @vite-ignore */ modulePath)

type Members = Record<string, unknown>

const TOKEN_HASH = 'a1'.repeat(32)

const passkey = (id = 'cGFzc2tleS1vbmU'): Members => ({ id, publicKey: 'cHVibGljLWtleQ', name: 'Laptop', addedAt: 1_000 })

const link = (): Members => ({ tokenHash: TOKEN_HASH, expiresAt: 2_000 })

const fullPerson = (): Members => ({
  email: 'filip@example.com',
  passkeys: [passkey()],
  link: link(),
  endedAt: 3_000
})

const barePerson = (): Members => ({ passkeys: [] })

const payload = (): Members => ({ sequence: 4, endedAt: 0, people: { filip: fullPerson(), ada: barePerson() } })

const without = (holder: Members, name: string): Members =>
  Object.fromEntries(Object.entries(holder).filter(([member]) => member !== name))

const withDocument = (changed: Members): Members => ({ ...payload(), ...changed })

const withPeople = (people: Members): Members => withDocument({ people })

const withPerson = (person: unknown): Members => withPeople({ filip: person })

const withPersonMember = (changed: Members): Members => withPerson({ ...fullPerson(), ...changed })

const withPasskey = (changed: Members): Members => withPersonMember({ passkeys: [{ ...passkey(), ...changed }] })

const withLink = (changed: Members): Members => withPersonMember({ link: { ...link(), ...changed } })

const withSubject = (subject: string): Members =>
  withDocument({ people: JSON.parse(`{ ${JSON.stringify(subject)}: { "passkeys": [] } }`) })

interface Broken { name: string, broken: unknown }

const broken = (name: string, value: unknown): Broken => ({ name, broken: value })

const MISSING: Broken[] = [
  ...['sequence', 'endedAt', 'people'].map(name => broken(`a document without ${name}`, without(payload(), name))),
  broken('a person without passkeys', withPerson(without(fullPerson(), 'passkeys'))),
  ...['id', 'publicKey', 'name', 'addedAt'].map(name => broken(`a passkey without ${name}`, withPersonMember({ passkeys: [without(passkey(), name)] }))),
  ...['tokenHash', 'expiresAt'].map(name => broken(`a link without ${name}`, withPersonMember({ link: without(link(), name) })))
]

const UNKNOWN: Broken[] = [
  broken('an unknown member of a document', withDocument({ extra: 1 })),
  broken('an unknown member of a person', withPersonMember({ extra: 1 })),
  broken('an unknown member of a passkey', withPasskey({ extra: 1 })),
  broken('an unknown member of a link', withLink({ extra: 1 }))
]

const WRONG_TYPES: Broken[] = [
  broken('a payload that is null', null),
  broken('a payload that is a list', []),
  broken('a sequence that is a string', withDocument({ sequence: '4' })),
  broken('an endedAt of the document that is a string', withDocument({ endedAt: '0' })),
  broken('people that are a list', withDocument({ people: [] })),
  broken('a person that is null', withPerson(null)),
  broken('a person that is a list', withPerson([])),
  broken('an email that is a number', withPersonMember({ email: 5 })),
  broken('passkeys that are an object', withPersonMember({ passkeys: {} })),
  broken('a link that is null', withPersonMember({ link: null })),
  broken('an endedAt of a person that is a string', withPersonMember({ endedAt: '1' })),
  broken('a passkey that is a string', withPersonMember({ passkeys: ['cGFzc2tleQ'] })),
  broken('an id that is a number', withPasskey({ id: 5 })),
  broken('a publicKey that is a number', withPasskey({ publicKey: 5 })),
  broken('a name that is a number', withPasskey({ name: 5 })),
  broken('an addedAt that is a string', withPasskey({ addedAt: '1' })),
  broken('a tokenHash that is a number', withLink({ tokenHash: 5 })),
  broken('an expiresAt that is a string', withLink({ expiresAt: '1' }))
]

const TIMES: Array<[string, (time: number) => Members]> = [
  ['endedAt of the document', time => withDocument({ endedAt: time })],
  ['endedAt of a person', time => withPersonMember({ endedAt: time })],
  ['addedAt', time => withPasskey({ addedAt: time })],
  ['expiresAt', time => withLink({ expiresAt: time })]
]

const BAD_TIMES: Broken[] = TIMES.flatMap(([member, changed]) => [
  broken(`a fraction as ${member}`, changed(1.5)),
  broken(`a negative ${member}`, changed(-1)),
  broken(`a time above the safe integers as ${member}`, changed(Number.MAX_SAFE_INTEGER + 1))
])

const BAD_SEQUENCES: Broken[] = [
  broken('a sequence of 0', withDocument({ sequence: 0 })),
  broken('a sequence above the safe integers', withDocument({ sequence: Number.MAX_SAFE_INTEGER + 1 })),
  broken('a sequence that is a fraction', withDocument({ sequence: 1.5 }))
]

const BAD_BYTES: Broken[] = ['id', 'publicKey'].flatMap(member => [
  broken(`an empty ${member}`, withPasskey({ [member]: '' })),
  broken(`a padded ${member}`, withPasskey({ [member]: 'YWI=' })),
  broken(`a ${member} in the other base64`, withPasskey({ [member]: 'ab+/' }))
])

const DUPLICATES: Broken[] = [
  broken('the same id twice at one person', withPersonMember({ passkeys: [passkey(), passkey()] })),
  broken('the same id at two people', withPeople({ filip: fullPerson(), ada: { passkeys: [passkey()] } }))
]

const BAD_SUBJECTS: Broken[] = ['', '__proto__', 'constructor', 'prototype']
  .map(subject => broken(`the subject '${subject}'`, withSubject(subject)))

const BAD_HASHES: Broken[] = [
  broken('a tokenHash in upper case', withLink({ tokenHash: TOKEN_HASH.toUpperCase() })),
  broken('a tokenHash a digit too short', withLink({ tokenHash: TOKEN_HASH.slice(1) })),
  broken('a tokenHash a digit too long', withLink({ tokenHash: `${TOKEN_HASH}a` }))
]

const BAD_NAMES: Broken[] = [
  broken('an empty name', withPasskey({ name: '' })),
  broken('a name of 65 characters', withPasskey({ name: 'a'.repeat(65) })),
  broken('a name with a line break', withPasskey({ name: 'Lap\ntop' })),
  broken('a name with a space at its start', withPasskey({ name: ' Laptop' })),
  broken('a name with a space at its end', withPasskey({ name: 'Laptop ' }))
]

const BROKEN: Broken[] = [
  ...MISSING, ...UNKNOWN, ...WRONG_TYPES, ...BAD_TIMES, ...BAD_SEQUENCES,
  ...BAD_BYTES, ...DUPLICATES, ...BAD_SUBJECTS, ...BAD_HASHES, ...BAD_NAMES
]

describe('the passkey document', () => {
  it('PASSKEYS.KEY-1: a document with every member is read as it was written', async () => {
    const { parsePasskeyDocument } = await documentModule()

    expect(parsePasskeyDocument(payload())).toEqual({ ok: true, document: payload() })
  })

  it.each(BROKEN)('PASSKEYS.KEY-1: a payload that breaks one rule is refused: $name', async ({ broken: candidate }) => {
    const { parsePasskeyDocument } = await documentModule()

    expect(parsePasskeyDocument(candidate)).toEqual({ ok: false, reason: expect.stringMatching(/./) })
  })

  it('PASSKEYS.KEY-1: a name is counted in characters, not in bytes', async () => {
    const { parsePasskeyDocument } = await documentModule()

    expect(parsePasskeyDocument(withPasskey({ name: '😀'.repeat(64) }))).toMatchObject({ ok: true })
  })

  it('PASSKEYS.KEY-1: nobody is found under an inherited name', async () => {
    const { personOf } = await documentModule()
    const nobody = { sequence: 1, endedAt: 0, people: {} }

    expect(personOf(nobody, 'toString')).toBeUndefined()
    expect(personOf(nobody, '__proto__')).toBeUndefined()
  })
})
