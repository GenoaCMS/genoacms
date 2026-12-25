import { passwordSignIn } from '@genoacms/contracts/authentication'
import { memoryAuthentication } from '../memory.js'

const identity = { subject: 's-ada', email: 'a.da@example.com', password: 'lovelace' }
const disabled = { subject: 's-bob', email: 'bob@example.com', password: 'babbage', disabled: true }
const secondFactor = { subject: 's-cy', email: 'cy@example.com', password: 'colossus', code: '123456' }
const byMail = { subject: 's-mia', email: 'mia@example.com', code: '246810' }
const disabledByMail = { subject: 's-mo', email: 'mo@example.com', code: '135790', disabled: true }

const passwordStep = ({ email, password }) => ({ option: 'password', values: { email, password } })
const emailStep = ({ email }) => ({ option: 'email', values: { email } })
const codeStep = ({ code }) => ({ option: 'code', values: async () => ({ code }) })
const signingIn = ({ subject, email }, ...steps) => ({ subject, email, steps })

const fixture = {
  identity: signingIn(identity, passwordStep(identity)),
  disabled: signingIn(disabled, passwordStep(disabled)),
  severalSteps: signingIn(secondFactor, passwordStep(secondFactor), codeStep(secondFactor))
}
const mailFixture = {
  identity: signingIn(byMail, emailStep(byMail), codeStep(byMail)),
  disabled: signingIn(disabledByMail, emailStep(disabledByMail), codeStep(disabledByMail))
}
const atOnce = { subject: 's-kay', email: 'kay@example.com', password: 'mcnulty', code: '864209' }
const atOnceFixture = {
  identity: signingIn(atOnce, { option: 'all', values: { email: atOnce.email, password: atOnce.password, code: atOnce.code } })
}
const correct = () => memoryAuthentication([identity, disabled, secondFactor])
const correctByMail = () => memoryAuthentication([byMail, disabledByMail], { firstScreen: 'email' })
const identityOf = ({ subject, email }) => ({ subject, email })
const rightCredentials = (email, password) => [identity, disabled, secondFactor].some(who => who.email === email && who.password === password)
/** An extra property whose value is `undefined`, which a lenient comparison does not see. */
const withExtraProperty = (answer) => answer !== null && 'subject' in answer ? { ...answer, token: undefined } : answer

const authenticateOf = (adapter) => (email, password) => adapter.respond({ option: 'password', values: { email, password } })

/** The adapter with its check of an email and a password changed. */
function withPassword (change, base = correct()) {
  const { respond } = passwordSignIn(change(authenticateOf(base)))
  return { ...base, respond: async (submission) => await (submission.option === 'password' ? respond : base.respond)(submission) }
}

/** The adapter with its answer to a code changed. */
function withCode (change, base = correct()) {
  return { ...base, respond: async (submission) => submission.option === 'code' ? await change(base.respond, submission) : await base.respond(submission) }
}

/** The adapter with each of its challenges changed. */
function withChallenge (change) {
  const base = correct()
  return {
    ...base,
    respond: async (submission) => {
      const answer = await base.respond(submission)
      return 'options' in answer ? change(answer) : answer
    }
  }
}

/** The adapter that writes a secret into each state, and still accepts that state. */
function keepingInState (secretOf) {
  const base = correct()
  return {
    ...base,
    respond: async ({ state, ...submission }) => {
      const answer = await base.respond(state === undefined ? submission : { ...submission, state: state.split('#')[0] })
      return 'options' in answer ? { ...answer, state: `${answer.state}#${secretOf(submission)}` } : answer
    }
  }
}

/** The adapter that asks for the email, the password and the code on its first screen. */
function askingAtOnce (answerWrongCode = () => ({ rejected: 'credentials' })) {
  const field = (name, type) => ({ name, label: name, type })
  return {
    signIn: [{ id: 'all', label: 'All', step: { kind: 'form', fields: [field('email', 'email'), field('password', 'password'), field('code', 'code')] } }],
    respond: async ({ values }) => {
      if (values.email !== atOnce.email || values.password !== atOnce.password) return { rejected: 'credentials' }
      return values.code === atOnce.code ? identityOf(atOnce) : answerWrongCode()
    },
    getIdentity: async (subject) => subject === atOnce.subject ? identityOf(atOnce) : null
  }
}

const relabelled = (changes) => (answer) => ({ ...answer, options: answer.options.map(option => ({ ...option, ...changes })) })

const withRightCode = (submission) => ({ ...submission, values: { code: secondFactor.code } })

/** Accepts each right code once, and answers a wrong one without a retry. */
function usingCodesOnce () {
  const used = new Set()
  return withCode(async (respond, submission) => {
    const answer = await respond(submission)
    if (!('subject' in answer)) return { rejected: answer.rejected }
    if (used.has(answer.subject)) return { rejected: 'credentials' }
    used.add(answer.subject)
    return answer
  })
}

async function throttledUnlessRight (email, password) {
  if (!rightCredentials(email, password)) throw new Error('authentication/throttled')
  return await authenticateOf(correct())(email, password)
}

/** Answers every second right password of `who` with `credentials`. */
function alternating (who) {
  let asked = 0
  return withPassword(right => async (email, password) => {
    const answer = await right(email, password)
    if (email !== who.email || password !== who.password) return answer
    return asked++ % 2 === 0 ? answer : { rejected: 'credentials' }
  })
}

/** Throttles an email once it has been tried with a wrong password `attempts` times. */
function locking (attempts) {
  const failures = new Map()
  return withPassword(right => async (email, password) => {
    if ((failures.get(email) ?? 0) >= attempts) throw new Error('authentication/throttled')
    if (!rightCredentials(email, password)) failures.set(email, (failures.get(email) ?? 0) + 1)
    return await right(email, password)
  })
}

const passkeyOption = { id: 'passkey', label: 'Use a passkey', step: { kind: 'webauthn', request: { challenge: 'Y2hhbGxlbmdl' } } }

/** One adapter per suite test, each violating exactly that test's assertion (CONTRACT.CONFORMANCE-4). */
const MUTANTS = {
  'any password signs in': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'
    ],
    adapter: () => withPassword(right => async (email, password) => email === identity.email ? identityOf(identity) : right(email, password))
  },
  'the fixture cannot sign in': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials',
      'CONTRACT.SIGNIN-2: every step but the last offers the next one',
      'CONTRACT.SIGNIN-2: the steps of the identity in several steps return exactly it',
      'CONTRACT.SIGNIN-2: the steps of the identity return exactly it'
    ],
    adapter: () => withPassword(() => async () => ({ rejected: 'credentials' }))
  },
  'an unknown email answers null': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => [identity.email, disabled.email, secondFactor.email].includes(email) ? right(email, password) : null)
  },
  'a disabled identity signs in': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: the steps of a disabled identity never sign it in'
    ],
    adapter: () => withPassword(right => async (email, password) => email === disabled.email && password === disabled.password ? identityOf(disabled) : right(email, password))
  },
  'the identity carries another email': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: the steps of the identity return exactly it'
    ],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password === identity.password ? { subject: identity.subject, email: '' } : right(email, password))
  },
  'the empty password signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password === '' ? identityOf(identity) : right(email, password))
  },
  'disabled is answered before the password': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: a disabled identity\'s wrong password is rejected for credentials'
    ],
    adapter: () => withPassword(right => async (email, password) => email === disabled.email ? { rejected: 'disabled' } : right(email, password))
  },
  'a password compared without case': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password.toLowerCase() === identity.password.toLowerCase() ? identityOf(identity) : right(email, password))
  },
  'disabled is answered to the empty password': {
    tests: ['CONTRACT.SIGNIN-2: a disabled identity\'s wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === disabled.email && password === '' ? { rejected: 'disabled' } : right(email, password))
  },
  'getIdentity answers the fixture\'s email': {
    tests: ['CONTRACT.SIGNIN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => subject === identity.email ? identityOf(identity) : correct().getIdentity(subject) })
  },
  'the fixture signs in only once': {
    tests: ['CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls'],
    adapter: () => {
      let signedIn = false
      return withPassword(right => async (email, password) => {
        const result = await right(email, password)
        if (!('subject' in result)) return result
        if (signedIn) return { rejected: 'credentials' }
        signedIn = true
        return result
      })
    }
  },
  'a disabled subject is found from the second time': {
    tests: ['CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls'],
    adapter: () => {
      let asked = false
      return { ...correct(), getIdentity: async (subject) => { if (subject !== disabled.subject) return correct().getIdentity(subject); const found = asked; asked = true; return found ? identityOf(disabled) : null } }
    }
  },
  'a trailing space is ignored': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password.trimEnd() === identity.password ? identityOf(identity) : right(email, password))
  },
  'an unknown email signs in with another password': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => ![identity.email, disabled.email, secondFactor.email].includes(email) && password !== identity.password ? identityOf(identity) : right(email, password))
  },
  'getIdentity accepts a suffix': {
    tests: ['CONTRACT.SIGNIN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => subject.startsWith(identity.subject) ? identityOf(identity) : correct().getIdentity(subject) })
  },
  'the other identity\'s password signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password === disabled.password ? identityOf(identity) : right(email, password))
  },
  'getIdentity returns a stale email': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-4: getIdentity returns the fixture\'s identity'
    ],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => subject === identity.subject ? { subject, email: 'stale@example.com' } : correct().getIdentity(subject) })
  },
  'the fixture cannot be looked up': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-4: getIdentity returns the fixture\'s identity'
    ],
    adapter: () => ({ ...correct(), getIdentity: async () => null })
  },
  'an unknown subject is found': {
    tests: ['CONTRACT.SIGNIN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => [identity.subject, disabled.subject, secondFactor.subject].includes(subject) ? correct().getIdentity(subject) : { subject, email: 'x@example.com' } })
  },
  'a disabled subject is found': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-4: getIdentity returns null for a disabled subject'
    ],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => subject === disabled.subject ? identityOf(disabled) : correct().getIdentity(subject) })
  },
  'a wrong password after a lookup is disabled': {
    tests: ['CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls'],
    adapter: () => {
      let lookedUp = false
      const base = correct()
      const noting = { ...base, getIdentity: async (subject) => { lookedUp = true; return base.getIdentity(subject) } }
      return withPassword(right => async (email, password) => {
        const known = [identity, disabled].find(who => who.email === email)
        return lookedUp && known !== undefined && password !== known.password ? { rejected: 'disabled' } : right(email, password)
      }, noting)
    }
  },
  'the reversed password signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password === [...identity.password].reverse().join('') ? identityOf(identity) : right(email, password))
  },
  'the doubled password signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password === identity.password.repeat(2) ? identityOf(identity) : right(email, password))
  },
  'the password cut at the start signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password === identity.password.slice(1) ? identityOf(identity) : right(email, password))
  },
  'the password cut at the end signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password === identity.password.slice(0, -1) ? identityOf(identity) : right(email, password))
  },
  'the password followed by NUL signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password === `${identity.password}\0` ? identityOf(identity) : right(email, password))
  },
  'the password followed by the other one signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password === identity.password + disabled.password ? identityOf(identity) : right(email, password))
  },
  'a combining mark finds the subject': {
    tests: ['CONTRACT.SIGNIN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => correct().getIdentity(subject.replaceAll('\u0301', '')) })
  },
  'an invisible prefix finds the subject': {
    tests: ['CONTRACT.SIGNIN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => correct().getIdentity(subject.replace(/^\u200b/, '')) })
  },
  'a fullwidth subject is found': {
    tests: ['CONTRACT.SIGNIN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => correct().getIdentity(subject.normalize('NFKC')) })
  },
  'a tag after + in the email is ignored': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => right(email.replace(/\+[^@]*(?=@)/, ''), password))
  },
  'a suffix after # in the email is ignored': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => right(email.replace(/#[^@]*/, ''), password))
  },
  'dots in the local part are ignored': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is rejected for credentials'],
    adapter: () => {
      const stripLocalDots = (email) => email.replace(/\.(?=[^@]*@)/g, '')
      return withPassword(right => async (email, password) => right(stripLocalDots(email) === stripLocalDots(identity.email) ? identity.email : email, password))
    }
  },
  'a fullwidth email is found': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => right(email.normalize('NFKC'), password))
  },
  'a combining mark in the email is ignored': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => right(email.replaceAll('́', ''), password))
  },
  'an invisible prefix in the email is ignored': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is rejected for credentials'],
    adapter: () => withPassword(right => async (email, password) => right(email.replace(/^​/, ''), password))
  },
  'a trailing newline is ignored': {
    tests: ['CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'],
    options: { runs: 0 },
    adapter: () => withPassword(right => async (email, password) => email === identity.email && password.replace(/\n+$/, '') === identity.password ? identityOf(identity) : right(email, password))
  },
  'a second-factor identity signs in': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials',
      'CONTRACT.SIGNIN-2: every step but the last offers the next one',
      'CONTRACT.SIGNIN-2: the steps of the identity in several steps return exactly it'
    ],
    adapter: () => withPassword(right => async (email, password) => email === secondFactor.email && password === secondFactor.password ? identityOf(secondFactor) : right(email, password))
  },
  'a second-factor identity answers disabled': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials',
      'CONTRACT.SIGNIN-2: every step but the last offers the next one',
      'CONTRACT.SIGNIN-2: the steps of the identity in several steps return exactly it'
    ],
    adapter: () => withPassword(right => async (email, password) => email === secondFactor.email && password === secondFactor.password ? { rejected: 'disabled' } : right(email, password))
  },
  'the second factor is asked for before the password': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: a second-factor identity\'s wrong password is rejected for credentials',
      'CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials',
      'CONTRACT.SIGNIN-2: every step but the last offers the next one',
      'CONTRACT.SIGNIN-2: the steps of the identity in several steps return exactly it'
    ],
    adapter: () => withPassword(right => async (email, password) => email === secondFactor.email ? { rejected: 'second-factor-required' } : right(email, password))
  },
  'every wrong input throttles': {
    tests: [
      'CONTRACT.SIGNIN-2: a disabled identity\'s wrong password is rejected for credentials',
      'CONTRACT.SIGNIN-2: a second-factor identity\'s wrong password is rejected for credentials',
      'CONTRACT.SIGNIN-2: a wrong password is rejected for credentials',
      'CONTRACT.SIGNIN-2: an unknown email is rejected for credentials'
    ],
    adapter: () => withPassword(() => throttledUnlessRight)
  },
  'a non-prefixed throttled error is thrown': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: a wrong password is rejected for credentials'
    ],
    adapter: () => withPassword(right => async (email, password) => { if (email === identity.email && password !== identity.password) throw new Error('x authentication/throttled'); return await right(email, password) })
  },
  'the identity carries an extra property': {
    tests: ['CONTRACT.SIGNIN-2: the steps of the identity return exactly it'],
    adapter: () => withPassword(right => async (email, password) => withExtraProperty(await right(email, password)))
  },
  'the identity carries a non-enumerable extra property': {
    tests: ['CONTRACT.SIGNIN-2: the steps of the identity return exactly it'],
    adapter: () => withPassword(right => async (email, password) => {
      const answer = await right(email, password)
      return answer !== null && 'subject' in answer ? Object.defineProperty({ ...answer }, 'token', { value: 'leaked', enumerable: false }) : answer
    })
  },
  'an option id is repeated': {
    tests: ['CONTRACT.SIGNIN-2: the first screen follows the contract and offers the fixture\'s first steps'],
    adapter: () => ({ ...correct(), signIn: [...correct().signIn, ...correct().signIn] })
  },
  'the first screen offers a webauthn step': {
    tests: ['CONTRACT.SIGNIN-2: the first screen follows the contract and offers the fixture\'s first steps'],
    adapter: () => ({ ...correct(), signIn: [...correct().signIn, passkeyOption] })
  },
  'the first screen lacks the fixture\'s option': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-2: a disabled identity\'s wrong password is rejected for credentials',
      'CONTRACT.SIGNIN-2: a second-factor identity\'s wrong password is rejected for credentials',
      'CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials',
      'CONTRACT.SIGNIN-2: a wrong password is rejected for credentials',
      'CONTRACT.SIGNIN-2: an unknown email is rejected for credentials',
      'CONTRACT.SIGNIN-2: every step but the last offers the next one',
      'CONTRACT.SIGNIN-2: the first screen follows the contract and offers the fixture\'s first steps',
      'CONTRACT.SIGNIN-2: the steps of a disabled identity never sign it in'
    ],
    adapter: () => ({ ...correct(), signIn: correct().signIn.map(option => ({ ...option, id: 'other' })) })
  },
  'a challenge option has an empty label': {
    tests: ['CONTRACT.SIGNIN-2: every step but the last offers the next one'],
    adapter: () => withChallenge(relabelled({ label: '' }))
  },
  'a challenge does not offer the next step': {
    tests: [
      'CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials',
      'CONTRACT.SIGNIN-2: every step but the last offers the next one'
    ],
    adapter: () => withChallenge(relabelled({ id: 'backup' }))
  },
  'the state holds the password': {
    tests: ['CONTRACT.SIGNIN-2: every step but the last offers the next one'],
    adapter: () => keepingInState(({ values }) => values.password)
  },
  'the state holds the right code': {
    tests: ['CONTRACT.SIGNIN-2: every step but the last offers the next one'],
    adapter: () => keepingInState(() => secondFactor.code)
  },
  'any code signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials'],
    adapter: () => withCode((respond, submission) => respond(withRightCode(submission)))
  },
  'the empty code signs in': {
    tests: ['CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials'],
    adapter: () => withCode((respond, submission) => respond(submission.values.code === '' ? withRightCode(submission) : submission))
  },
  'the empty code throws': {
    tests: ['CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials'],
    adapter: () => withCode(async (respond, submission) => {
      if (submission.values.code === '') throw new Error('authentication/unavailable')
      return await respond(submission)
    })
  },
  'a wrong code answers disabled': {
    tests: ['CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials'],
    adapter: () => withCode(async (respond, submission) => {
      const answer = await respond(submission)
      return 'subject' in answer ? answer : { rejected: 'disabled' }
    })
  },
  'a code on the first screen is ignored': {
    tests: ['CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials'],
    fixture: atOnceFixture,
    adapter: () => askingAtOnce(() => identityOf(atOnce))
  },
  'a wrong code on the first screen can be retried': {
    tests: ['CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials'],
    fixture: atOnceFixture,
    adapter: () => askingAtOnce(() => ({ rejected: 'credentials', retry: true }))
  },
  'disabled is answered to the email alone': {
    tests: ['CONTRACT.SIGNIN-2: the steps of a disabled identity never sign it in'],
    fixture: mailFixture,
    adapter: () => {
      const base = correctByMail()
      return {
        ...base,
        respond: async (submission) => submission.values.email === disabledByMail.email ? { rejected: 'disabled' } : await base.respond(submission)
      }
    }
  },
  'an identity in several steps cannot be looked up': {
    tests: [
      'CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-4: the right answers do not change across calls',
      'CONTRACT.SIGNIN-4: getIdentity returns the fixture\'s identity'
    ],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => subject === secondFactor.subject ? null : correct().getIdentity(subject) })
  },
  'the right code is rejected': {
    tests: ['CONTRACT.SIGNIN-2: the steps of the identity in several steps return exactly it'],
    adapter: () => withCode(async () => ({ rejected: 'credentials' }))
  },
  'an unknown email is rejected on the first screen': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is answered as a known one'],
    fixture: mailFixture,
    adapter: () => {
      const base = correctByMail()
      return {
        ...base,
        respond: async (submission) => submission.option === 'email' && ![byMail.email, disabledByMail.email].includes(submission.values.email)
          ? { rejected: 'credentials' }
          : await base.respond(submission)
      }
    }
  },
  'an unknown email is offered another option': {
    tests: ['CONTRACT.SIGNIN-2: an unknown email is answered as a known one'],
    fixture: mailFixture,
    adapter: () => {
      const base = correctByMail()
      return {
        ...base,
        respond: async (submission) => {
          const answer = await base.respond(submission)
          return submission.option === 'email' && ![byMail.email, disabledByMail.email].includes(submission.values.email)
            ? relabelled({ id: 'register' })(answer)
            : answer
        }
      }
    }
  },
  'the looked up identity carries an extra property': {
    tests: ['CONTRACT.SIGNIN-4: getIdentity returns the fixture\'s identity'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => withExtraProperty(await correct().getIdentity(subject)) })
  }
}

/** Adapters that conform, each answering in a way CONTRACT.CONFORMANCE-4 allows and a strict reading might refuse. */
const CONFORMING = {
  'the code is asked for on the first screen': {
    fixture: atOnceFixture,
    adapter: () => askingAtOnce()
  },
  'getIdentity throttles': {
    adapter: () => ({
      ...correct(),
      getIdentity: async (subject) => {
        if ([identity.subject, disabled.subject, secondFactor.subject].includes(subject)) return correct().getIdentity(subject)
        throw new Error('authentication/throttled')
      }
    })
  },
  'a disabled identity alternates between disabled and credentials': {
    adapter: () => alternating(disabled)
  },
  'each right code is accepted once, and a wrong one is not retried': {
    adapter: usingCodesOnce
  },
  'an account locks after three wrong passwords': {
    adapter: () => locking(3)
  },
  'emails match ignoring case': {
    adapter: () => withPassword(right => async (email, password) => await right(email.toLowerCase(), password))
  }
}

export { MUTANTS, CONFORMING, fixture, correct, mailFixture, correctByMail }
