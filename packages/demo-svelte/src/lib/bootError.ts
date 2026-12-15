import { bootRefusal } from '@genoacms/demo-support/refusal'

/** What `handleError` answers on either side for a failed start; other errors keep SvelteKit's own. */
export const bootError = ({ kind, error }: { kind: string, error: unknown }): { message: string, detail?: string } | undefined => {
  if (kind !== 'unknown') return
  const { reason, detail } = bootRefusal(error)
  return { message: reason, detail }
}
