import { isLabel } from '@genoacms/config'

/** PASSKEYS.KEY-1. The name without the whitespace at its ends, or `undefined` when it breaks its rule. */
const deviceNameOf = (name: unknown): string | undefined => {
  const trimmed = typeof name === 'string' ? name.trim() : undefined
  return isLabel(trimmed) ? trimmed : undefined
}

export { deviceNameOf }
