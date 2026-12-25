import { suite, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import fc from 'fast-check'
import { isChallenge, isRejection } from '@genoacms/contracts/authentication'

const THROTTLED = 'authentication/throttled'
const CREDENTIALS_REJECTED = Object.freeze({ rejected: 'credentials' })
const CODE_REJECTIONS = Object.freeze([CREDENTIALS_REJECTED, Object.freeze({ rejected: 'credentials', retry: true })])
const PASSWORD_TYPES = ['password']
const EMAIL_TYPES = ['email', 'username']
const CODE_TYPES = ['code']
const SECRET_TYPES = [...PASSWORD_TYPES, ...CODE_TYPES]
const PROOF_TYPES = [...SECRET_TYPES, 'text']
/** A real provider answers each call over the network (CONTRACT.CONFORMANCE-4). */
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
 * Every near miss of a text at its first, middle and last position, and with whitespace around it (CONTRACT.CONFORMANCE-4).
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
 * Transforms of a password: reversed, doubled, cut at either end, and followed by NUL or by another password (CONTRACT.CONFORMANCE-4).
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
 * Variants of a subject that look like it, or normalize to it: an invisible prefix, a combining mark, a fullwidth letter (CONTRACT.CONFORMANCE-4).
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
 * Emails a lenient provider would read as the given one: a tag, a suffix, a dot more or less in the local part, and lookalikes of it (CONTRACT.CONFORMANCE-4).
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

/**
 * The right code with its first character replaced, so that it keeps its shape (CONTRACT.CONFORMANCE-4).
 *
 * @param {string} code
 */
const wrongCodeOf = code => editAt([...code], 0, first => [/\d/.test(first) ? String((Number(first) + 5) % 10) : '0'])

/** @param {unknown} error */
const isThrottled = error => error instanceof Error && error.message.startsWith(THROTTLED)

/**
 * True when a wrong input got one of its expected answers, false when the adapter refused to answer (CONTRACT.SIGNIN-3).
 *
 * @param {() => Promise<unknown>} call
 * @param {readonly unknown[]} expected
 */
async function answersOrThrottles (call, expected) {
  try {
    expect(expected).toContainEqual(await call())
    return true
  } catch (error) {
    if (isThrottled(error)) return false
    throw error
  }
}

/**
 * A call to a right input passes its check, or is throttled inside a property (CONTRACT.CONFORMANCE-4).
 *
 * @param {() => Promise<unknown>} call
 * @param {(answer: unknown) => void} check
 */
async function answersAllowedOrThrottles (call, check) {
  let answer
  try {
    answer = await call()
  } catch (error) {
    if (isThrottled(error)) return
    throw error
  }
  check(answer)
}

/** The wrong sign-ins of one test: at least one must be rejected rather than throttled (CONTRACT.CONFORMANCE-4). */
function rejections () {
  let tried = 0
  let answered = 0
  return {
    /** @param {() => Promise<unknown>} call @param {readonly unknown[]} [expected] */
    async expectRejected (call, expected = [CREDENTIALS_REJECTED]) {
      tried++
      if (await answersOrThrottles(call, expected)) answered++
    },
    expectSomeAnswered () {
      if (tried > 0) expect(answered, 'every wrong input was throttled').toBeGreaterThan(0)
    }
  }
}

/**
 * An answer copied with every own property it has, so that a strict comparison sees an extra one (CONTRACT.CONFORMANCE-4).
 *
 * @param {unknown} answer
 */
function ownPropertiesOf (answer) {
  if (typeof answer !== 'object' || answer === null) return answer
  return Object.fromEntries(Reflect.ownKeys(answer).map(key => [key, Reflect.get(answer, key)]))
}

/** @typedef {import('./index.d.ts').AuthenticationFixtureStep} FixtureStep */
/** @typedef {import('./index.d.ts').AuthenticationFixtureIdentity} FixtureIdentity */
/** @typedef {{ identity: FixtureIdentity, disabled?: FixtureIdentity, severalSteps?: FixtureIdentity }} Fixture */
/** @typedef {import('@genoacms/contracts/authentication').Adapter} Adapter */

/** @param {FixtureIdentity} who */
const identityOf = ({ subject, email }) => ({ subject, email })

/** @param {FixtureIdentity} who */
const takesSeveralSteps = who => who.steps.length > 1

/** @param {FixtureStep} step */
const valuesOf = async step => typeof step.values === 'function' ? await step.values() : step.values

/**
 * @param {Adapter} adapter
 * @param {FixtureStep} step
 * @param {Record<string, string>} values
 * @param {unknown} [state]
 */
const submit = (adapter, step, values, state) =>
  adapter.respond(state === undefined ? { option: step.option, values } : { option: step.option, values, state })

/**
 * @param {readonly { id: string, step: { fields: readonly { name: string, type: string }[] } }[]} options
 * @param {string} id
 */
function offeredOption (options, id) {
  const offered = options.find(option => option.id === id)
  expect(offered, `the option ${id} is not offered`).toBeDefined()
  return offered
}

/**
 * @param {{ step: { fields: readonly { name: string, type: string }[] } }} option
 * @param {string[]} types
 */
const fieldNamesOf = (option, types) => option.step.fields.filter(({ type }) => types.includes(type)).map(({ name }) => name)

/**
 * The name of the first step's field of one of the types, when the first screen offers that step.
 *
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 * @param {string[]} types
 */
const firstFieldOf = (adapter, who, types) => fieldNamesOf(offeredOption(adapter.signIn, who.steps[0].option), types)[0]

/**
 * True only when the first screen offers the step and it has no such field: a missing step fails its tests instead.
 *
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 * @param {string[]} types
 */
function lacksField (adapter, who, types) {
  const offered = adapter.signIn.find(option => option.id === who.steps[0].option)
  return offered !== undefined && fieldNamesOf(offered, types).length === 0
}

/** @param {unknown} answer */
function expectNextStep (answer) {
  expect(isRejection(answer), 'a right step is not rejected').toBe(false)
  expect(answer).toHaveProperty('options')
}

/**
 * Takes the steps before the one at `index`, and answers what that step is offered with.
 *
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 * @param {number} index
 */
async function walkTo (adapter, who, index) {
  let shown = { options: adapter.signIn, state: undefined }
  for (const step of who.steps.slice(0, index)) {
    const answer = await submit(adapter, step, await valuesOf(step), shown.state)
    expectNextStep(answer)
    shown = answer
  }
  return shown
}

/**
 * Takes every step, and answers what the last one answers.
 *
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 */
async function signIn (adapter, who) {
  let answer
  for (const step of who.steps) {
    answer = await submit(adapter, step, await valuesOf(step), answer?.state)
  }
  return answer
}

/**
 * Takes the steps until one answers no challenge, and says whether a secret was entered by then (CONTRACT.SIGNIN-2).
 *
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 */
async function stepsUntilAnswered (adapter, who) {
  let answer = { options: adapter.signIn, state: undefined }
  let proved = false
  for (const step of who.steps) {
    proved ||= fieldNamesOf(offeredOption(answer.options, step.option), PROOF_TYPES).length > 0
    answer = await submit(adapter, step, await valuesOf(step), answer.state)
    if (!isChallenge(answer)) break
  }
  return { answer, proved }
}

/**
 * The values a step enters into a field whose value no `state` may hold.
 *
 * @param {Adapter['signIn']} options
 * @param {FixtureStep} step
 * @param {Record<string, string>} values
 */
const secretsOf = (options, step, values) => fieldNamesOf(offeredOption(options, step.option), SECRET_TYPES).map(name => values[name])

/**
 * Every step but the last offers the next one, and no state holds a password or a code (CONTRACT.CONFORMANCE-4).
 *
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 */
async function expectEachStepToOfferTheNext (adapter, who) {
  const states = []
  const secrets = []
  let shown = { options: adapter.signIn, state: undefined }
  for (const [index, step] of who.steps.slice(0, -1).entries()) {
    const values = await valuesOf(step)
    secrets.push(...secretsOf(shown.options, step, values))
    const answer = await submit(adapter, step, values, shown.state)
    expect(isChallenge(answer), 'a step but the last answers a challenge').toBe(true)
    offeredOption(answer.options, who.steps[index + 1].option)
    states.push(answer.state)
    shown = answer
  }
  secrets.push(...secretsOf(shown.options, who.steps.at(-1), await valuesOf(who.steps.at(-1))))
  for (const state of states) {
    for (const secret of secrets) expect(state).not.toContain(secret)
  }
}

/**
 * Answers one step wrongly, on a challenge of its own.
 *
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 * @param {number} index
 * @param {string} name the code field
 * @param {(right: string) => string} wrong
 */
async function submitWrongCode (adapter, who, index, name, wrong) {
  const step = who.steps[index]
  const { state } = await walkTo(adapter, who, index)
  const values = await valuesOf(step)
  return await submit(adapter, step, { ...values, [name]: wrong(values[name]) }, state)
}

/**
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 * @param {ReturnType<typeof rejections>} refused
 */
async function expectWrongCodesRejected (adapter, who, refused) {
  for (const [index, step] of who.steps.entries()) {
    const { options } = await walkTo(adapter, who, index)
    for (const name of fieldNamesOf(offeredOption(options, step.option), CODE_TYPES)) {
      for (const wrong of [wrongCodeOf, () => '']) {
        await refused.expectRejected(() => submitWrongCode(adapter, who, index, name, wrong), index === 0 ? [CREDENTIALS_REJECTED] : CODE_REJECTIONS)
      }
    }
  }
}

/** @typedef {{ call: () => Promise<unknown>, check: (answer: unknown) => void } | { wrong: () => Promise<unknown> }} Call */

const oneOf = (/** @type {unknown[]} */ ...allowed) => (/** @type {unknown} */ answer) => { expect(allowed).toContainEqual(answer) }

/**
 * The right last step of several is given once in the whole run, so a sequence repeats the first one only (CONTRACT.CONFORMANCE-4).
 *
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 * @returns {Call}
 */
function rightSignInOf (adapter, who) {
  const [first] = who.steps
  const call = async () => await submit(adapter, first, await valuesOf(first))
  return { call, check: takesSeveralSteps(who) ? expectNextStep : oneOf(identityOf(who)) }
}

/**
 * @param {Adapter} adapter
 * @param {FixtureIdentity} who
 * @returns {Call[]}
 */
function wrongSignInOf (adapter, who) {
  if (lacksField(adapter, who, PASSWORD_TYPES)) return []
  const [first] = who.steps
  return [{
    wrong: async () => {
      const name = firstFieldOf(adapter, who, PASSWORD_TYPES)
      const values = await valuesOf(first)
      return await submit(adapter, first, { ...values, [name]: `${values[name]}-wrong` })
    }
  }]
}

/**
 * The calls a generated sequence draws from, each with its allowed answers (CONTRACT.CONFORMANCE-4).
 *
 * @param {Adapter} adapter
 * @param {Fixture} fixture
 * @returns {Call[]}
 */
function callsAbout (adapter, { identity, disabled, severalSteps }) {
  const lookUp = (/** @type {FixtureIdentity} */ who, /** @type {unknown} */ right) => ({ call: () => adapter.getIdentity(who.subject), check: oneOf(right) })
  const disabledSignIn = (/** @type {FixtureIdentity} */ who) => takesSeveralSteps(who)
    ? []
    : [{ call: () => signIn(adapter, who), check: oneOf({ rejected: 'disabled' }, CREDENTIALS_REJECTED) }]
  return [
    rightSignInOf(adapter, identity),
    lookUp(identity, identityOf(identity)),
    ...wrongSignInOf(adapter, identity),
    ...(disabled === undefined
      ? []
      : [...disabledSignIn(disabled), lookUp(disabled, null), ...wrongSignInOf(adapter, disabled)]),
    ...(severalSteps === undefined
      ? []
      : [rightSignInOf(adapter, severalSteps), lookUp(severalSteps, identityOf(severalSteps)), ...wrongSignInOf(adapter, severalSteps)])
  ]
}

/** @param {Call[]} sequence */
async function answersEveryCall (sequence) {
  for (const step of sequence) {
    if ('wrong' in step) await answersOrThrottles(step.wrong, [CREDENTIALS_REJECTED])
    else await answersAllowedOrThrottles(step.call, step.check)
  }
}

/**
 * Registers the authentication conformance suite with vitest (CONTRACT.CONFORMANCE-4).
 *
 * The fixture's identities exist before the suite runs: the contract cannot create them.
 *
 * @param {Adapter} adapter
 * @param {Fixture} fixture
 * @param {{ runs?: number }} [options] how many generated cases each property runs
 */
function runAuthenticationConformance (adapter, fixture, { runs = 50 } = {}) {
  const { identity, disabled, severalSteps } = fixture
  suite('authentication conformance', () => {
    const unknownEmail = `conformance-unknown-${randomUUID()}@example.invalid`
    const unknownSubject = `conformance-unknown-${randomUUID()}`
    const known = [identity, disabled, severalSteps].filter(who => who !== undefined)
    const completable = [identity, severalSteps].filter(who => who !== undefined)
    const isUnknownSubject = (/** @type {string} */ subject) => subject !== '' && subject !== identity.subject && subject !== severalSteps?.subject
    const property = { numRuns: runs }
    const hasPasswordStep = !lacksField(adapter, identity, PASSWORD_TYPES)
    const hasEmailStep = !lacksField(adapter, identity, EMAIL_TYPES)

    /** @param {FixtureIdentity} who @param {string[]} types */
    const enteredFirst = async (who, types) => (await valuesOf(who.steps[0]))[firstFieldOf(adapter, who, types)]

    async function knownPasswords () {
      const holders = known.filter(who => !lacksField(adapter, who, PASSWORD_TYPES))
      return await Promise.all(holders.map(who => enteredFirst(who, PASSWORD_TYPES)))
    }

    async function knownEmails () {
      const holders = known.filter(who => !lacksField(adapter, who, EMAIL_TYPES))
      const entered = await Promise.all(holders.map(who => enteredFirst(who, EMAIL_TYPES)))
      return [...entered, ...known.map(({ email }) => email)].map(email => email.toLowerCase())
    }

    /**
     * The first step of the identity with other values.
     *
     * @param {FixtureIdentity} who
     * @param {Record<string, string>} changed
     */
    const submitFirst = async (who, changed) => await submit(adapter, who.steps[0], { ...await valuesOf(who.steps[0]), ...changed })

    /** @param {FixtureIdentity} who */
    async function wrongPasswordsAreRejected (who) {
      const name = firstFieldOf(adapter, who, PASSWORD_TYPES)
      const right = await enteredFirst(who, PASSWORD_TYPES)
      const others = (await knownPasswords()).filter(other => other !== right)
      const refused = rejections()
      const expectRejected = async (/** @type {string} */ password) => await refused.expectRejected(() => submitFirst(who, { [name]: password }))
      for (const password of [`${right}-wrong`, '', ...nearMissesOf(right), ...transformsOf(right, others), ...others].filter(wrong => wrong !== right)) {
        await expectRejected(password)
      }
      await fc.assert(fc.asyncProperty(fc.oneof(fc.string(), nearMiss(right)).filter(wrong => wrong !== right), expectRejected), property)
      refused.expectSomeAnswered()
    }

    async function unknownEmailsAreRejected () {
      const emailName = firstFieldOf(adapter, identity, EMAIL_TYPES)
      const passwordName = firstFieldOf(adapter, identity, PASSWORD_TYPES)
      const right = await enteredFirst(identity, EMAIL_TYPES)
      const taken = await knownEmails()
      const isUnknown = (/** @type {string} */ email) => !taken.includes(email.toLowerCase())
      const passwords = [...await knownPasswords(), 'wrong']
      const refused = rejections()
      const expectRejected = async (/** @type {string} */ email, /** @type {string} */ password) =>
        await refused.expectRejected(() => submitFirst(identity, { [emailName]: email, [passwordName]: password }))
      for (const email of [unknownEmail, ...nearMissesOf(right), ...emailVariantsOf(right)].filter(isUnknown)) {
        for (const password of passwords) await expectRejected(email, password)
      }
      await fc.assert(fc.asyncProperty(
        fc.oneof(fc.emailAddress(), nearMiss(right)).filter(isUnknown),
        fc.oneof(fc.constantFrom(...passwords), fc.string()),
        expectRejected
      ), property)
      refused.expectSomeAnswered()
    }

    async function unknownEmailIsAnsweredAsKnown () {
      const name = firstFieldOf(adapter, identity, EMAIL_TYPES)
      const answered = await submitFirst(identity, {})
      const unknown = await submitFirst(identity, { [name]: unknownEmail })
      if (isRejection(answered)) {
        expect(unknown).toEqual(answered)
        return
      }
      expect(isChallenge(unknown), 'an unknown email is offered a challenge too').toBe(true)
      expect(unknown.options).toEqual(answered.options)
    }

    it('CONTRACT.SIGNIN-2: the first screen follows the contract and offers the fixture\'s first steps', async () => {
      expect(isChallenge({ options: adapter.signIn, state: '' })).toBe(true)
      expect(adapter.signIn.map(({ step }) => step.kind), 'a first screen offers forms only').not.toContain('webauthn')
      for (const who of known) {
        const [first] = who.steps
        const offered = offeredOption(adapter.signIn, first.option)
        if (typeof first.values !== 'function') {
          expect(offered.step.fields.map(({ name }) => name).sort()).toEqual(Object.keys(first.values).sort())
        }
      }
    }, TEST_TIMEOUT)

    it('CONTRACT.SIGNIN-2: the steps of the identity return exactly it', async () => {
      expect(ownPropertiesOf(await signIn(adapter, identity))).toStrictEqual(identityOf(identity))
    }, TEST_TIMEOUT)

    it.skipIf(!completable.some(takesSeveralSteps))('CONTRACT.SIGNIN-2: every step but the last offers the next one', async () => {
      for (const who of completable.filter(takesSeveralSteps)) await expectEachStepToOfferTheNext(adapter, who)
    }, TEST_TIMEOUT)

    it.skipIf(!completable.some(who => takesSeveralSteps(who) || !lacksField(adapter, who, CODE_TYPES)))('CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials', async () => {
      const refused = rejections()
      for (const who of completable) await expectWrongCodesRejected(adapter, who, refused)
      refused.expectSomeAnswered()
    }, TEST_TIMEOUT)

    it.skipIf(severalSteps === undefined)('CONTRACT.SIGNIN-2: the steps of the identity in several steps return exactly it', async () => {
      expect(ownPropertiesOf(await signIn(adapter, severalSteps))).toStrictEqual(identityOf(severalSteps))
    }, TEST_TIMEOUT)

    it.skipIf(!hasPasswordStep)('CONTRACT.SIGNIN-2: a wrong password is rejected for credentials', async () => {
      await wrongPasswordsAreRejected(identity)
    }, TEST_TIMEOUT)

    it.skipIf(!hasPasswordStep || !hasEmailStep)('CONTRACT.SIGNIN-2: an unknown email is rejected for credentials', async () => {
      await unknownEmailsAreRejected()
    }, TEST_TIMEOUT)

    it.skipIf(hasPasswordStep || !hasEmailStep)('CONTRACT.SIGNIN-2: an unknown email is answered as a known one', async () => {
      await unknownEmailIsAnsweredAsKnown()
    }, TEST_TIMEOUT)

    it.skipIf(disabled === undefined)('CONTRACT.SIGNIN-2: the steps of a disabled identity never sign it in', async () => {
      const { answer, proved } = await stepsUntilAnswered(adapter, disabled)
      expect(isRejection(answer), 'no step of a disabled identity signs it in').toBe(true)
      expect(proved ? ['disabled', 'credentials'] : ['credentials']).toContain(answer.rejected)
    }, TEST_TIMEOUT)

    it.skipIf(disabled === undefined || lacksField(adapter, disabled, PASSWORD_TYPES))('CONTRACT.SIGNIN-2: a disabled identity\'s wrong password is rejected for credentials', async () => {
      await wrongPasswordsAreRejected(disabled)
    }, TEST_TIMEOUT)

    it.skipIf(severalSteps === undefined || lacksField(adapter, severalSteps, PASSWORD_TYPES))('CONTRACT.SIGNIN-2: a second-factor identity\'s wrong password is rejected for credentials', async () => {
      await wrongPasswordsAreRejected(severalSteps)
    }, TEST_TIMEOUT)

    it('CONTRACT.SIGNIN-4: getIdentity returns the fixture\'s identity', async () => {
      for (const who of completable) expect(ownPropertiesOf(await adapter.getIdentity(who.subject))).toStrictEqual(identityOf(who))
    }, TEST_TIMEOUT)

    it('CONTRACT.SIGNIN-4: getIdentity returns null for an unknown subject', async () => {
      const subjects = [unknownSubject, swapCase(identity.subject), ...nearMissesOf(identity.subject), ...lookalikesOf(identity.subject), ...known.map(({ email }) => email)]
      for (const subject of subjects.filter(isUnknownSubject)) {
        await answersOrThrottles(() => adapter.getIdentity(subject), [null])
      }
      await fc.assert(fc.asyncProperty(
        fc.oneof(fc.string({ minLength: 1 }), nearMiss(identity.subject)).filter(isUnknownSubject),
        async subject => { await answersOrThrottles(() => adapter.getIdentity(subject), [null]) }
      ), property)
    }, TEST_TIMEOUT)

    it.skipIf(disabled === undefined)('CONTRACT.SIGNIN-4: getIdentity returns null for a disabled subject', async () => {
      expect(await adapter.getIdentity(disabled.subject)).toBeNull()
    }, TEST_TIMEOUT)

    it('CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls', async () => {
      const calls = callsAbout(adapter, fixture)
      await fc.assert(fc.asyncProperty(fc.array(fc.constantFrom(...calls), { minLength: 1, maxLength: 12 }), answersEveryCall), property)
    }, TEST_TIMEOUT)
  })
}

export { runAuthenticationConformance }
