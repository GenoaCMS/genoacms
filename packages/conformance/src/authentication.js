import { suite, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import fc from 'fast-check'

const THROTTLED = 'authentication/throttled'
const CREDENTIALS_REJECTED = Object.freeze({ rejected: 'credentials' })
/** A real provider answers each call over the network (CONF-4). */
const TEST_TIMEOUT = 120_000

/** @param {string} text */
const swapCase = text => [...text].map(c => c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()).join('')

/**
 * @param {string[]} characters
 * @param {number} at
 * @param {(character: string) => string[]} edit
 */
const editAt = (characters, at, edit) => [...characters.slice(0, at), ...edit(characters[at] ?? ''), ...characters.slice(at + 1)].join('')

const shiftCodePoint = (/** @type {string} */ c) => [String.fromCodePoint(c.codePointAt(0) ^ 1)]
const flipCase = (/** @type {string} */ c) => [c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()]

/**
 * Every near miss of a text at its first, middle and last position, and with whitespace around it (CONF-4).
 *
 * @param {string} text
 */
function nearMissesOf (text) {
  const characters = [...text]
  const positions = [...new Set([0, Math.floor(characters.length / 2), Math.max(characters.length - 1, 0)])]
  const misses = [
    ...[...positions, characters.length].map(at => [...characters.slice(0, at), 'x', ...characters.slice(at)].join('')),
    ...positions.flatMap(at => [editAt(characters, at, () => []), editAt(characters, at, shiftCodePoint), editAt(characters, at, flipCase)]),
    ...[' ', '\t', '\n'].flatMap(space => [space + text, text + space, space + text + space])
  ]
  return [...new Set(misses)].filter(miss => miss !== text)
}

/**
 * Transforms of a password: reversed, doubled, cut at either end, and followed by NUL or by another password (CONF-4).
 *
 * @param {string} password
 * @param {string[]} others
 */
function transformsOf (password, others) {
  const characters = [...password]
  return [
    characters.toReversed().join(''),
    password.repeat(2),
    characters.slice(1).join(''),
    characters.slice(0, -1).join(''),
    `${password}\0`,
    ...others.map(other => password + other)
  ]
}

const FULLWIDTH_OFFSET = 0xFEE0

/**
 * Variants of a subject that look like it, or normalize to it: an invisible prefix, a combining mark, a fullwidth letter (CONF-4).
 *
 * @param {string} subject
 */
function lookalikesOf (subject) {
  const characters = [...subject]
  const letter = characters.findIndex(character => /[A-Za-z]/.test(character))
  return [
    `\u200b${subject}`,
    [characters[0] ?? '', '\u0301', ...characters.slice(1)].join(''),
    ...(letter === -1 ? [] : [editAt(characters, letter, character => [String.fromCodePoint(character.codePointAt(0) + FULLWIDTH_OFFSET)])])
  ]
}

/**
 * Emails a lenient provider would read as the given one: a tag, a suffix, a dot more or less in the local part, and lookalikes of it (CONF-4).
 *
 * @param {string} email
 */
function emailVariantsOf (email) {
  const at = email.includes('@') ? email.lastIndexOf('@') : email.length
  const local = email.slice(0, at)
  const domain = email.slice(at)
  const characters = [...local]
  const middle = Math.ceil(characters.length / 2)
  const locals = [
    `${local}+tag`,
    `${local}#suffix`,
    [...characters.slice(0, middle), '.', ...characters.slice(middle)].join(''),
    local.replaceAll('.', ''),
    ...lookalikesOf(local)
  ]
  return [...locals.map(variant => variant + domain), `${email}#suffix`].filter(variant => variant !== email)
}

/**
 * Generated near misses of a text: one character inserted, removed, replaced or with its case changed, or whitespace around it.
 *
 * @param {string} text
 */
function nearMiss (text) {
  const characters = [...text]
  const at = fc.nat({ max: Math.max(characters.length - 1, 0) })
  return fc.oneof(
    fc.tuple(fc.nat({ max: characters.length }), fc.string({ minLength: 1, maxLength: 1 }))
      .map(([index, inserted]) => [...characters.slice(0, index), inserted, ...characters.slice(index)].join('')),
    at.map(index => editAt(characters, index, () => [])),
    fc.tuple(at, fc.string({ minLength: 1, maxLength: 1 })).map(([index, replacement]) => editAt(characters, index, () => [replacement])),
    at.map(index => editAt(characters, index, flipCase)),
    fc.tuple(fc.constantFrom(' ', '\t', '\n'), fc.constantFrom('before', 'after', 'around'))
      .map(([space, where]) => (where === 'after' ? '' : space) + text + (where === 'before' ? '' : space))
  ).filter(miss => miss !== text)
}

/** @param {unknown} error */
const isThrottled = error => error instanceof Error && error.message.startsWith(THROTTLED)

/**
 * True when a wrong input got its expected answer, false when the adapter refused to answer (AUTHN-3).
 *
 * @param {() => Promise<unknown>} call
 * @param {unknown} expected
 */
async function answersOrThrottles (call, expected) {
  try {
    expect(await call()).toEqual(expected)
    return true
  } catch (error) {
    if (isThrottled(error)) return false
    throw error
  }
}

/**
 * A call to a right input answers one of its allowed values, or is throttled inside a property (CONF-4).
 *
 * @param {() => Promise<unknown>} call
 * @param {unknown[]} allowed
 */
async function answersAllowedOrThrottles (call, allowed) {
  let answer
  try {
    answer = await call()
  } catch (error) {
    if (isThrottled(error)) return
    throw error
  }
  expect(allowed).toContainEqual(answer)
}

/**
 * The wrong sign-ins of one test: at least one must be rejected rather than throttled (CONF-4).
 *
 * @param {import('@genoacms/contracts/authentication').Adapter} adapter
 */
function rejectionsOf (adapter) {
  let answered = 0
  return {
    /**
     * @param {string} email
     * @param {string} password
     */
    async expectRejected (email, password) {
      if (await answersOrThrottles(() => adapter.authenticate(email, password), CREDENTIALS_REJECTED)) answered++
    },
    expectSomeAnswered () {
      expect(answered, 'every wrong input was throttled').toBeGreaterThan(0)
    }
  }
}

/**
 * An answer copied with every own property it has, so that a strict comparison sees an extra one (CONF-4).
 *
 * @param {unknown} answer
 */
function ownPropertiesOf (answer) {
  if (typeof answer !== 'object' || answer === null) return answer
  return Object.fromEntries(Reflect.ownKeys(answer).map(key => [key, Reflect.get(answer, key)]))
}

/** @typedef {{ email: string, password: string, subject: string }} FixtureIdentity */
/** @typedef {{ identity: FixtureIdentity, disabled?: FixtureIdentity, secondFactor?: FixtureIdentity }} Fixture */
/** @typedef {{ call: () => Promise<unknown>, right: unknown[] } | { wrong: () => Promise<unknown> }} Step */

/** @param {FixtureIdentity} who */
const identityOf = ({ subject, email }) => ({ subject, email })

/**
 * The calls a generated sequence draws from, each with its allowed answers (CONF-4).
 *
 * @param {import('@genoacms/contracts/authentication').Adapter} adapter
 * @param {Fixture} fixture
 * @returns {Step[]}
 */
function stepsAbout (adapter, { identity, disabled, secondFactor }) {
  const signIn = (/** @type {FixtureIdentity} */ who) => () => adapter.authenticate(who.email, who.password)
  const lookUp = (/** @type {FixtureIdentity} */ who) => () => adapter.getIdentity(who.subject)
  const wrongSignIn = (/** @type {FixtureIdentity} */ who) => ({ wrong: () => adapter.authenticate(who.email, `${who.password}-wrong`) })
  return [
    { call: signIn(identity), right: [identityOf(identity)] },
    { call: lookUp(identity), right: [identityOf(identity)] },
    wrongSignIn(identity),
    ...(disabled === undefined
      ? []
      : [
          { call: signIn(disabled), right: [{ rejected: 'disabled' }, CREDENTIALS_REJECTED] },
          { call: lookUp(disabled), right: [null] },
          wrongSignIn(disabled)
        ]),
    ...(secondFactor === undefined
      ? []
      : [
          { call: signIn(secondFactor), right: [{ rejected: 'second-factor-required' }, CREDENTIALS_REJECTED] },
          wrongSignIn(secondFactor)
        ])
  ]
}

/** @param {Step[]} sequence */
async function answersEveryStep (sequence) {
  for (const step of sequence) {
    if ('wrong' in step) await answersOrThrottles(step.wrong, CREDENTIALS_REJECTED)
    else await answersAllowedOrThrottles(step.call, step.right)
  }
}

/**
 * Registers the authentication conformance suite with vitest (CONF-4).
 *
 * The fixture's identities exist before the suite runs: the contract cannot create them.
 *
 * @param {import('@genoacms/contracts/authentication').Adapter} adapter
 * @param {Fixture} fixture
 * @param {{ runs?: number }} [options] how many generated cases each property runs
 */
function runAuthenticationConformance (adapter, fixture, { runs = 50 } = {}) {
  const { identity, disabled, secondFactor } = fixture
  suite('authentication conformance', () => {
    const unknownEmail = `conformance-unknown-${randomUUID()}@example.invalid`
    const unknownSubject = `conformance-unknown-${randomUUID()}`
    const known = [identity, disabled, secondFactor].filter(who => who !== undefined)
    const isKnownEmail = (/** @type {string} */ email) => known.some(({ email: knownEmail }) => knownEmail.toLowerCase() === email.toLowerCase())
    const isUnknownSubject = (/** @type {string} */ subject) => subject !== '' && subject !== identity.subject && subject !== secondFactor?.subject
    const property = { numRuns: runs }

    /** @param {FixtureIdentity} who */
    async function wrongPasswordsAreRejected (who) {
      const others = known.filter(other => other !== who).map(({ password }) => password)
      const rejections = rejectionsOf(adapter)
      for (const password of [`${who.password}-wrong`, '', ...nearMissesOf(who.password), ...transformsOf(who.password, others), ...others].filter(wrong => wrong !== who.password)) {
        await rejections.expectRejected(who.email, password)
      }
      await fc.assert(fc.asyncProperty(fc.oneof(fc.string(), nearMiss(who.password)).filter(wrong => wrong !== who.password), async password => {
        await rejections.expectRejected(who.email, password)
      }), property)
      rejections.expectSomeAnswered()
    }

    async function unknownEmailsAreRejected () {
      const passwords = [...known.map(({ password }) => password), 'wrong']
      const emails = [unknownEmail, ...nearMissesOf(identity.email), ...emailVariantsOf(identity.email)].filter(email => !isKnownEmail(email))
      const rejections = rejectionsOf(adapter)
      for (const email of emails) {
        for (const password of passwords) await rejections.expectRejected(email, password)
      }
      await fc.assert(fc.asyncProperty(
        fc.oneof(fc.emailAddress(), nearMiss(identity.email)).filter(email => !isKnownEmail(email)),
        fc.oneof(fc.constantFrom(...passwords), fc.string()),
        async (email, password) => { await rejections.expectRejected(email, password) }
      ), property)
      rejections.expectSomeAnswered()
    }

    it('AUTHN-2: the fixture\'s credentials return its identity', async () => {
      expect(ownPropertiesOf(await adapter.authenticate(identity.email, identity.password))).toStrictEqual(identityOf(identity))
    }, TEST_TIMEOUT)

    it('AUTHN-2: a wrong password is rejected for credentials', async () => {
      await wrongPasswordsAreRejected(identity)
    }, TEST_TIMEOUT)

    it('AUTHN-2: an unknown email is rejected for credentials', async () => {
      await unknownEmailsAreRejected()
    }, TEST_TIMEOUT)

    it.skipIf(disabled === undefined)('AUTHN-2: a disabled identity\'s correct password is rejected', async () => {
      const result = await adapter.authenticate(disabled.email, disabled.password)
      expect([{ rejected: 'disabled' }, CREDENTIALS_REJECTED]).toContainEqual(result)
    }, TEST_TIMEOUT)

    it.skipIf(disabled === undefined)('AUTHN-2: a disabled identity\'s wrong password is rejected for credentials', async () => {
      await wrongPasswordsAreRejected(disabled)
    }, TEST_TIMEOUT)

    it.skipIf(secondFactor === undefined)('AUTHN-2: a second-factor identity\'s correct password is rejected', async () => {
      const result = await adapter.authenticate(secondFactor.email, secondFactor.password)
      expect([{ rejected: 'second-factor-required' }, CREDENTIALS_REJECTED]).toContainEqual(result)
    }, TEST_TIMEOUT)

    it.skipIf(secondFactor === undefined)('AUTHN-2: a second-factor identity\'s wrong password is rejected for credentials', async () => {
      await wrongPasswordsAreRejected(secondFactor)
    }, TEST_TIMEOUT)

    it('AUTHN-4: getIdentity returns the fixture\'s identity', async () => {
      expect(ownPropertiesOf(await adapter.getIdentity(identity.subject))).toStrictEqual(identityOf(identity))
    }, TEST_TIMEOUT)

    it('AUTHN-4: getIdentity returns null for an unknown subject', async () => {
      const subjects = [unknownSubject, swapCase(identity.subject), ...nearMissesOf(identity.subject), ...lookalikesOf(identity.subject), ...known.map(({ email }) => email)]
      for (const subject of subjects.filter(isUnknownSubject)) {
        await answersOrThrottles(() => adapter.getIdentity(subject), null)
      }
      await fc.assert(fc.asyncProperty(
        fc.oneof(fc.string({ minLength: 1 }), nearMiss(identity.subject)).filter(isUnknownSubject),
        async subject => { await answersOrThrottles(() => adapter.getIdentity(subject), null) }
      ), property)
    }, TEST_TIMEOUT)

    it.skipIf(disabled === undefined)('AUTHN-4: getIdentity returns null for a disabled subject', async () => {
      expect(await adapter.getIdentity(disabled.subject)).toBeNull()
    }, TEST_TIMEOUT)

    it('AUTHN-2, AUTHN-4: the right answers do not change across calls', async () => {
      const steps = stepsAbout(adapter, fixture)
      await fc.assert(fc.asyncProperty(fc.array(fc.constantFrom(...steps), { minLength: 1, maxLength: 12 }), answersEveryStep), property)
    }, TEST_TIMEOUT)
  })
}

export { runAuthenticationConformance }
