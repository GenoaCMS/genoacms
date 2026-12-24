import { parsedJSON } from '#lib/script/utils.js'

/** The browser's answer as `PasskeyForm` submits it, or `undefined`. */
const credentialOf = (member: FormDataEntryValue | null): unknown =>
  typeof member === 'string' ? parsedJSON(member) : undefined

export { credentialOf }
