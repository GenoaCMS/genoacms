import { defineRuntime } from '@genoacms/contracts'

/** @typedef {import('./descriptor.d.ts').SteppedUser} SteppedUser */
/** @typedef {import('@genoacms/contracts/authentication').Submission} Submission */

const fieldOf = (name, label, type) => ({ name, label, type })
const optionOf = (id, label, ...fields) => ({ id, label, step: { kind: 'form', fields } })

const EMAIL_FIELD = fieldOf('email', 'Email', 'email')
const PASSWORD_OPTION = optionOf('password', 'Password and code', EMAIL_FIELD, fieldOf('password', 'Password', 'password'))
const MAIL_OPTION = optionOf('mail', 'Code by mail', EMAIL_FIELD)
const CODE_OPTION = optionOf('code', 'Code', fieldOf('code', 'Code', 'code'))
const BACKUP_OPTION = optionOf('backup', 'Backup code', fieldOf('backup', 'Backup code', 'text'))

const CREDENTIALS_REJECTED = Object.freeze({ rejected: 'credentials' })
const CODE_REJECTED = Object.freeze({ rejected: 'credentials', retry: true })

/** @param {SteppedUser} user */
const identityOf = ({ subject, email }) => ({ subject, email })

/** @param {SteppedUser | undefined} user */
const stateOf = (user) => `code:${user?.subject ?? ''}`

/** @param {SteppedUser[]} users */
function stepsOf (users) {
  const byEmail = (/** @type {string} */ email) => users.find(user => user.email === email)
  const byState = (/** @type {string | undefined} */ state) => users.find(user => stateOf(user) === state)

  /** @param {Submission} submission */
  function withPassword ({ values }) {
    const user = byEmail(values.email)
    if (user === undefined || user.password !== values.password) return CREDENTIALS_REJECTED
    return { options: [CODE_OPTION, BACKUP_OPTION], state: stateOf(user) }
  }

  /** No mail is sent: the test knows the code. @param {Submission} submission */
  const withMail = ({ values }) => ({ options: [CODE_OPTION], state: stateOf(byEmail(values.email)) })

  /** @param {Submission} submission */
  function withCode ({ values, state }) {
    const user = byState(state)
    return user !== undefined && user.code === values.code ? identityOf(user) : CODE_REJECTED
  }

  /** @param {Submission} submission */
  function withBackupCode ({ values, state }) {
    const user = byState(state)
    return user !== undefined && user.backup === values.backup ? identityOf(user) : CREDENTIALS_REJECTED
  }

  return new Map([
    [PASSWORD_OPTION.id, withPassword],
    [MAIL_OPTION.id, withMail],
    [CODE_OPTION.id, withCode],
    [BACKUP_OPTION.id, withBackupCode]
  ])
}

export default defineRuntime({
  create ({ users }) {
    if (!Array.isArray(users)) throw new Error('authentication/missing-users')
    const steps = stepsOf(users)

    return {
      signIn: [PASSWORD_OPTION, MAIL_OPTION],
      /** @type {import('@genoacms/contracts/authentication').Adapter['respond']} */
      async respond (submission) {
        const step = steps.get(submission.option)
        if (step === undefined) throw new Error(`authentication/unknown-option: ${submission.option}`)
        return step(submission)
      },
      /** @type {import('@genoacms/contracts/authentication').Adapter['getIdentity']} */
      async getIdentity (subject) {
        const user = users.find(entry => entry.subject === subject)
        return user === undefined ? null : identityOf(user)
      }
    }
  }
})
