// IDENTITY.STORE-1
const SURROUNDING_WHITE_SPACE = /^\p{White_Space}+|(?<!\p{White_Space})\p{White_Space}+$/gu

/** identities.md IDENTITY.STORE-1: surrounding Unicode `White_Space` removed, NFC, default lowercase. */
const normalizeEmail = (email: string): string =>
  email.replace(SURROUNDING_WHITE_SPACE, '').normalize('NFC').toLowerCase()

export { normalizeEmail }
