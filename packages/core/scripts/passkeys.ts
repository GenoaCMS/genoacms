/** What `genoa passkey-link` and `genoa passkey-reset` call. Loading it does nothing (CLI.COMMAND-23, CLI.COMMAND-24). */
export { describePerson, createSetupLink } from '../src/lib/script/passkeys/links.server'
export { resetPasskeys } from '../src/lib/script/passkeys/store.server'
