import { describe, it, expect } from 'vitest'
import { refusalMessage } from './refusalMessage'

const FALLBACK = 'The fallback'
const NAME = 'PKY-3, PKY-10: each refusal about passkeys is told in words: $reason'

const expectTold = ({ reason, text }: { reason: string, text: string }): void => {
  expect(refusalMessage(reason, FALLBACK)).toBe(text)
}

describe('the words for a refusal about passkeys', () => {
  it.each([
    { reason: 'passkeys/sign-in-again', text: 'Sign in again to change your passkeys.' },
    { reason: 'passkeys/last-passkey', text: 'Your only passkey cannot be removed. Add another one first.' },
    { reason: 'passkeys/not-found', text: 'That passkey is already gone. Reload to see the current ones.' },
    { reason: 'passkeys/busy', text: 'Somebody else changed the passkeys at the same time. Try again.' },
    { reason: 'passkeys/declared', text: 'That person is declared in genoa.config. Make the link with genoa passkey-link.' },
    { reason: 'passkeys/damaged: not JSON', text: 'The stored passkeys are damaged. An operator has to run genoa passkey-reset.' }
  ])(NAME, expectTold)

  it.fails.each([
    { reason: 'passkeys/unavailable', text: 'Passkeys are unavailable right now. Try again later.' },
    { reason: 'passkeys/not-configured', text: 'Passkeys are not switched on in genoa.config.' },
    { reason: 'passkeys/unknown-person: passkey:ada', text: 'That account no longer exists. Reload to see the current ones.' }
  ])(NAME, expectTold)
})
