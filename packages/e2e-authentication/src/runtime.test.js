import { describe } from 'vitest'
import { runAuthenticationConformance } from '@genoacms/conformance'
import runtime from './runtime.js'

const ADA = { subject: 's-ada', email: 'ada@example.com', password: 'lovelace', code: '123456', backup: 'engine-notes' }
const BOB = { subject: 's-bob', email: 'bob@example.com', password: 'babbage', code: '654321', backup: 'difference-notes' }
const ctx = { name: 'stepped', resources: [] }

const passwordStep = ({ email, password }) => ({ option: 'password', values: { email, password } })
const mailStep = ({ email }) => ({ option: 'mail', values: { email } })
const codeStep = ({ code }) => ({ option: 'code', values: { code } })
const backupStep = ({ backup }) => ({ option: 'backup', values: { backup } })
const signingIn = ({ subject, email }, ...steps) => ({ subject, email, steps })

const FIXTURES = {
  'the password screen': { identity: signingIn(ADA, passwordStep(ADA), codeStep(ADA)), severalSteps: signingIn(BOB, passwordStep(BOB), backupStep(BOB)) },
  'the mail screen': { identity: signingIn(ADA, mailStep(ADA), codeStep(ADA)), severalSteps: signingIn(BOB, mailStep(BOB), codeStep(BOB)) }
}

describe('CONTRACT.SIGNIN-2: the test adapter passes the conformance suite with each first screen', () => {
  for (const [screen, fixture] of Object.entries(FIXTURES)) {
    describe(screen, () => {
      runAuthenticationConformance(runtime.create({ users: [ADA, BOB] }, ctx), fixture)
    })
  }
})
