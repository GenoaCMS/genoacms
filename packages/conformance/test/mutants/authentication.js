import { memoryAuthentication } from '../memory.js'

const identity = { subject: 's-ada', email: 'a.da@example.com', password: 'lovelace' }
const disabled = { subject: 's-bob', email: 'bob@example.com', password: 'babbage' }
const secondFactor = { subject: 's-cy', email: 'cy@example.com', password: 'colossus' }
const fixture = { identity, disabled, secondFactor }
const correct = () => memoryAuthentication([identity, { ...disabled, disabled: true }, { ...secondFactor, secondFactor: true }])
const identityOf = ({ subject, email }) => ({ subject, email })
const rightCredentials = (email, password) => [identity, disabled, secondFactor].some(who => who.email === email && who.password === password)
/** An extra property whose value is `undefined`, which a lenient comparison does not see. */
const withExtraProperty = (answer) => answer !== null && 'subject' in answer ? { ...answer, token: undefined } : answer

async function throttledUnlessRight (email, password) {
  if (!rightCredentials(email, password)) throw new Error('authentication/throttled')
  return await correct().authenticate(email, password)
}

/** Answers every second right password of `who` with `credentials`. */
function alternating (who) {
  let asked = 0
  return {
    ...correct(),
    authenticate: async (email, password) => {
      const answer = await correct().authenticate(email, password)
      if (email !== who.email || password !== who.password) return answer
      return asked++ % 2 === 0 ? answer : { rejected: 'credentials' }
    }
  }
}

/** Throttles an email once it has been tried with a wrong password `attempts` times. */
function locking (attempts) {
  const failures = new Map()
  return {
    ...correct(),
    authenticate: async (email, password) => {
      if ((failures.get(email) ?? 0) >= attempts) throw new Error('authentication/throttled')
      if (!rightCredentials(email, password)) failures.set(email, (failures.get(email) ?? 0) + 1)
      return await correct().authenticate(email, password)
    }
  }
}

/** One adapter per suite test, each violating exactly that test's assertion (CONF-4). */
const MUTANTS = {
  'any password signs in': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'the fixture cannot sign in': {
    tests: ['AUTHN-2: the fixture\'s credentials return its identity', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), authenticate: async () => ({ rejected: 'credentials' }) })
  },
  'an unknown email answers null': {
    tests: ['AUTHN-2: an unknown email is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => [identity.email, disabled.email, secondFactor.email].includes(email) ? correct().authenticate(email, password) : null })
  },
  'a disabled identity signs in': {
    tests: ['AUTHN-2: a disabled identity\'s correct password is rejected', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === disabled.email && password === disabled.password ? identityOf(disabled) : correct().authenticate(email, password) })
  },
  'the identity carries another email': {
    tests: ['AUTHN-2: the fixture\'s credentials return its identity', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password === identity.password ? { subject: identity.subject, email: '' } : correct().authenticate(email, password) })
  },
  'the empty password signs in': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password === '' ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'disabled is answered before the password': {
    tests: ['AUTHN-2: a disabled identity\'s wrong password is rejected for credentials', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === disabled.email ? { rejected: 'disabled' } : correct().authenticate(email, password) })
  },
  'a password compared without case': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password.toLowerCase() === identity.password.toLowerCase() ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'disabled is answered to the empty password': {
    tests: ['AUTHN-2: a disabled identity\'s wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === disabled.email && password === '' ? { rejected: 'disabled' } : correct().authenticate(email, password) })
  },
  'getIdentity answers the fixture\'s email': {
    tests: ['AUTHN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => subject === identity.email ? identityOf(identity) : correct().getIdentity(subject) })
  },
  'the fixture signs in only once': {
    tests: ['AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => {
      let signedIn = false
      return {
        ...correct(),
        authenticate: async (email, password) => {
          const result = await correct().authenticate(email, password)
          if (!('subject' in result)) return result
          if (signedIn) return { rejected: 'credentials' }
          signedIn = true
          return result
        }
      }
    }
  },
  'a disabled subject is found from the second time': {
    tests: ['AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => {
      let asked = false
      return { ...correct(), getIdentity: async (subject) => { if (subject !== disabled.subject) return correct().getIdentity(subject); const found = asked; asked = true; return found ? identityOf(disabled) : null } }
    }
  },
  'a trailing space is ignored': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password.trimEnd() === identity.password ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'an unknown email signs in with another password': {
    tests: ['AUTHN-2: an unknown email is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => ![identity.email, disabled.email, secondFactor.email].includes(email) && password !== identity.password ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'getIdentity accepts a suffix': {
    tests: ['AUTHN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => subject.startsWith(identity.subject) ? identityOf(identity) : correct().getIdentity(subject) })
  },
  'the other identity\'s password signs in': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password === disabled.password ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'getIdentity returns a stale email': {
    tests: ['AUTHN-4: getIdentity returns the fixture\'s identity', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => subject === identity.subject ? { subject, email: 'stale@example.com' } : correct().getIdentity(subject) })
  },
  'the fixture cannot be looked up': {
    tests: ['AUTHN-4: getIdentity returns the fixture\'s identity', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), getIdentity: async () => null })
  },
  'an unknown subject is found': {
    tests: ['AUTHN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => [identity.subject, disabled.subject, secondFactor.subject].includes(subject) ? correct().getIdentity(subject) : { subject, email: 'x@example.com' } })
  },
  'a disabled subject is found': {
    tests: ['AUTHN-4: getIdentity returns null for a disabled subject', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => subject === disabled.subject ? identityOf(disabled) : correct().getIdentity(subject) })
  },
  'a wrong password after a lookup is disabled': {
    tests: ['AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => {
      let lookedUp = false
      return {
        ...correct(),
        getIdentity: async (subject) => { lookedUp = true; return correct().getIdentity(subject) },
        authenticate: async (email, password) => {
          const known = [identity, disabled].find(who => who.email === email)
          return lookedUp && known !== undefined && password !== known.password ? { rejected: 'disabled' } : correct().authenticate(email, password)
        }
      }
    }
  },
  'the reversed password signs in': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password === [...identity.password].reverse().join('') ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'the doubled password signs in': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password === identity.password.repeat(2) ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'the password cut at the start signs in': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password === identity.password.slice(1) ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'the password cut at the end signs in': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password === identity.password.slice(0, -1) ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'the password followed by NUL signs in': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password === `${identity.password}\0` ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'the password followed by the other one signs in': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password === identity.password + disabled.password ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'a combining mark finds the subject': {
    tests: ['AUTHN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => correct().getIdentity(subject.replaceAll('\u0301', '')) })
  },
  'an invisible prefix finds the subject': {
    tests: ['AUTHN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => correct().getIdentity(subject.replace(/^\u200b/, '')) })
  },
  'a fullwidth subject is found': {
    tests: ['AUTHN-4: getIdentity returns null for an unknown subject'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => correct().getIdentity(subject.normalize('NFKC')) })
  },
  'a tag after + in the email is ignored': {
    tests: ['AUTHN-2: an unknown email is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => correct().authenticate(email.replace(/\+[^@]*(?=@)/, ''), password) })
  },
  'a suffix after # in the email is ignored': {
    tests: ['AUTHN-2: an unknown email is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => correct().authenticate(email.replace(/#[^@]*/, ''), password) })
  },
  'dots in the local part are ignored': {
    tests: ['AUTHN-2: an unknown email is rejected for credentials'],
    adapter: () => {
      const stripLocalDots = (email) => email.replace(/\.(?=[^@]*@)/g, '')
      return { ...correct(), authenticate: async (email, password) => correct().authenticate(stripLocalDots(email) === stripLocalDots(identity.email) ? identity.email : email, password) }
    }
  },
  'a fullwidth email is found': {
    tests: ['AUTHN-2: an unknown email is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => correct().authenticate(email.normalize('NFKC'), password) })
  },
  'a combining mark in the email is ignored': {
    tests: ['AUTHN-2: an unknown email is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => correct().authenticate(email.replaceAll('́', ''), password) })
  },
  'an invisible prefix in the email is ignored': {
    tests: ['AUTHN-2: an unknown email is rejected for credentials'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => correct().authenticate(email.replace(/^​/, ''), password) })
  },
  'a trailing newline is ignored': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials'],
    options: { runs: 0 },
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === identity.email && password.replace(/\n+$/, '') === identity.password ? identityOf(identity) : correct().authenticate(email, password) })
  },
  'a second-factor identity signs in': {
    tests: ['AUTHN-2: a second-factor identity\'s correct password is rejected', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === secondFactor.email && password === secondFactor.password ? identityOf(secondFactor) : correct().authenticate(email, password) })
  },
  'a second-factor identity answers disabled': {
    tests: ['AUTHN-2: a second-factor identity\'s correct password is rejected', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === secondFactor.email && password === secondFactor.password ? { rejected: 'disabled' } : correct().authenticate(email, password) })
  },
  'the second factor is asked for before the password': {
    tests: ['AUTHN-2: a second-factor identity\'s wrong password is rejected for credentials', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => email === secondFactor.email ? { rejected: 'second-factor-required' } : correct().authenticate(email, password) })
  },
  'every wrong input throttles': {
    tests: [
      'AUTHN-2: a wrong password is rejected for credentials',
      'AUTHN-2: an unknown email is rejected for credentials',
      'AUTHN-2: a disabled identity\'s wrong password is rejected for credentials',
      'AUTHN-2: a second-factor identity\'s wrong password is rejected for credentials'
    ],
    adapter: () => ({ ...correct(), authenticate: throttledUnlessRight })
  },
  'a non-prefixed throttled error is thrown': {
    tests: ['AUTHN-2: a wrong password is rejected for credentials', 'AUTHN-2, AUTHN-4: the right answers do not change across calls'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => { if (email === identity.email && password !== identity.password) throw new Error('x authentication/throttled'); return await correct().authenticate(email, password) } })
  },
  'the identity carries an extra property': {
    tests: ['AUTHN-2: the fixture\'s credentials return its identity'],
    adapter: () => ({ ...correct(), authenticate: async (email, password) => withExtraProperty(await correct().authenticate(email, password)) })
  },
  'the identity carries a non-enumerable extra property': {
    tests: ['AUTHN-2: the fixture\'s credentials return its identity'],
    adapter: () => ({
      ...correct(),
      authenticate: async (email, password) => {
        const answer = await correct().authenticate(email, password)
        return answer !== null && 'subject' in answer ? Object.defineProperty({ ...answer }, 'token', { value: 'leaked', enumerable: false }) : answer
      }
    })
  },
  'the looked up identity carries an extra property': {
    tests: ['AUTHN-4: getIdentity returns the fixture\'s identity'],
    adapter: () => ({ ...correct(), getIdentity: async (subject) => withExtraProperty(await correct().getIdentity(subject)) })
  }
}

/** Adapters that conform, each answering in a way CONF-4 allows and a strict reading might refuse. */
const CONFORMING = {
  'getIdentity throttles': {
    adapter: () => ({
      ...correct(),
      getIdentity: async (subject) => {
        if ([identity.subject, disabled.subject].includes(subject)) return correct().getIdentity(subject)
        throw new Error('authentication/throttled')
      }
    })
  },
  'a disabled identity alternates between disabled and credentials': {
    adapter: () => alternating(disabled)
  },
  'a second-factor identity alternates between second-factor-required and credentials': {
    adapter: () => alternating(secondFactor)
  },
  'an account locks after three wrong passwords': {
    adapter: () => locking(3)
  },
  'emails match ignoring case': {
    adapter: () => ({
      ...correct(),
      authenticate: async (email, password) => await correct().authenticate(email.toLowerCase(), password)
    })
  }
}

export { MUTANTS, CONFORMING, fixture, correct }
