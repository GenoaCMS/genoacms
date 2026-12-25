const SEPARATOR = ':'
const AGENT_PROVIDER = 'agent'

interface PrincipalKey {
  provider: string
  subject: string
}

/** ACCESS.RESOLUTION-1: the key of a person, scoped by the provider that issued the subject. */
const formatHumanPrincipal = (provider: string, subject: string): string =>
  `${provider}${SEPARATOR}${subject}`

/** ACCESS.RESOLUTION-1: splits on the first separator only, as a provider key holds none and an upstream subject may. */
function parsePrincipalKey (key: string): PrincipalKey | undefined {
  const separator = key.indexOf(SEPARATOR)
  if (separator < 0) return undefined
  return { provider: key.slice(0, separator), subject: key.slice(separator + SEPARATOR.length) }
}

/** ACCESS.MANIFEST-1, ACCESS.DECLARATION-1: a non-empty provider that is not `agent`, and a non-empty subject. */
function isValidHumanPrincipalKey (key: string): boolean {
  const parsed = parsePrincipalKey(key)
  if (parsed === undefined) return false
  return parsed.provider.length > 0 && parsed.provider !== AGENT_PROVIDER && parsed.subject.length > 0
}

export { formatHumanPrincipal, parsePrincipalKey, isValidHumanPrincipalKey }

export type { PrincipalKey }
