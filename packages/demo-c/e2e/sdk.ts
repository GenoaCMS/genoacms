import { readComposition } from '../../sdk/src/composition'
import { Verifier } from '../../sdk/src/verify/client'
import { ROOT_KEY, type Documents } from './signed'

interface Consumer { rootKey?: string, minimumRegistrySequence?: number }

async function sdkVerdict (documents: Documents, { rootKey = ROOT_KEY, minimumRegistrySequence }: Consumer = {}): Promise<string> {
  const verifier = new Verifier({
    rootPublicKey: new Uint8Array(Buffer.from(rootKey, 'base64')),
    source: { read: async path => documents[path] },
    platforms: ['wasm'],
    minimumRegistrySequence
  })
  const composition = await readComposition(verifier, 'pacman', {})
  return composition.ok ? 'accepted' : composition.reason
}

export { sdkVerdict }
export type { Consumer }
