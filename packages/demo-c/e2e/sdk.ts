import { readComposition } from '../../sdk/src/composition'
import { Verifier } from '../../sdk/src/verify/client'
import { ROOT_KEY, type Documents } from './signed'

const PLATFORMS = ['wasm']

interface Consumer { rootKey?: string, minimumRegistrySequence?: number }

async function sdkVerdict (documents: Documents, { rootKey = ROOT_KEY, minimumRegistrySequence }: Consumer = {}): Promise<string> {
  const verifier = new Verifier({
    rootPublicKey: new Uint8Array(Buffer.from(rootKey, 'base64')),
    source: { read: async path => documents[path] },
    platforms: PLATFORMS,
    minimumRegistrySequence
  })
  const composition = await readComposition(verifier, 'pacman', {}, PLATFORMS)
  return composition.ok ? 'accepted' : composition.reason
}

export { sdkVerdict }
export type { Consumer }
