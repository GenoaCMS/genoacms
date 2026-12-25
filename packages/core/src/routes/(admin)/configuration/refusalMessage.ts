/**
 * A refusal reason, in words an administrator can act on.
 *
 * The service reports identifiers so a caller can branch on them; a person needs to be told what to
 * do instead. Anything unrecognized is passed through verbatim rather than flattened to "something
 * went wrong" — a reason nobody has translated yet is still more use than none.
 */
const explanations: Record<string, string> = {
  'administration/locked-by-configuration':
    'This instance sets authorization.lockRoles. Change roles in genoa.config and redeploy.',
  'role/declared-in-configuration':
    'That role is declared in genoa.config. Change it there, not here.',
  'user/declared-in-configuration':
    'That assignment is declared in genoa.config. Change it there, not here.',
  'role/already-exists': 'A role with that name already exists.',
  'user/invalid-principal-key':
    'An account is keyed <provider>:<subject>, with a provider of this instance and a subject that is not empty.',
  'manifest/conflict':
    'Someone else changed this first. Reload to see the current state, then try again.',
  'passkeys/sign-in-again': 'Sign in again to change your passkeys.',
  'passkeys/last-passkey': 'Your only passkey cannot be removed. Add another one first.',
  'passkeys/not-found': 'That passkey is already gone. Reload to see the current ones.',
  'passkeys/busy': 'Somebody else changed the passkeys at the same time. Try again.',
  'passkeys/declared': 'That person is declared in genoa.config. Make the link with genoa passkey-link.',
  'passkeys/unavailable': 'Passkeys are unavailable right now. Try again later.',
  'passkeys/not-configured': 'Passkeys are not switched on in genoa.config.'
}

// ACCESS.CHANGE-1
const UNREADABLE = 'The stored roles and accounts cannot be read right now. Try again in a moment.'
const DAMAGED = 'The stored roles and accounts are damaged, and nothing was changed. An operator finds the reason in the log.'

/**
 * Reasons that name what they refer to, matched on their prefix.
 *
 * A key id or a role name belongs in the message — "that key" is no help when a screen lists six of
 * them — so these carry their subject and are rewritten rather than looked up whole.
 */
const prefixed: Array<[string, (detail: string) => string]> = [
  ['manifest/unreadable', () => UNREADABLE],
  ['manifest/not-json', () => DAMAGED],
  ['manifest/unverified', () => DAMAGED],
  ['manifest/invalid', () => DAMAGED],
  ['passkeys/damaged', () => 'The stored passkeys are damaged. An operator has to run genoa passkey-reset.'],
  ['passkeys/unknown-person', () => 'That account no longer exists. Reload to see the current ones.'],
  ['key/unknown', detail => `No key ${detail} is in the registry. Reload to see the current keys.`],
  ['key/already-revoked', detail => `Key ${detail} was already revoked.`],
  ['registry/unusable', () =>
    'The key registry does not verify and was left untouched. This needs an operator, not a retry.'],
  ['registry/cannot-revoke-current', () =>
    'That key is the one currently signing. Rotate first, then revoke it.']
]

function refusalMessage (reason: unknown, fallback: string): string {
  if (typeof reason !== 'string' || reason.length === 0) return fallback
  if (reason in explanations) return explanations[reason]

  for (const [prefix, explain] of prefixed) {
    if (reason.startsWith(prefix)) return explain(reason.slice(prefix.length).replace(/^:\s*/, '').trim())
  }
  // Reasons that name the offending entries, such as `role/in-use: held by s-1`.
  if (reason.startsWith('role/in-use')) {
    return `${reason.replace('role/in-use: held by', 'Still held by')}. Remove it from those accounts first.`
  }
  return reason
}

export { refusalMessage }
