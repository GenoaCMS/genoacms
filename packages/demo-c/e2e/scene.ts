import type { JsonValue } from '../../sdk/src/verify/canonical'
import { keyDocuments, signed, toBase64, type Documents } from './signed'

type Json = Record<string, JsonValue>

interface Component {
  name: string
  type: 'prebuilt' | 'dynamic'
  attributes: ReadonlyArray<readonly [title: string, type: string]>
  module?: Uint8Array
  platform?: string
}

interface Publication { path: string, payload: JsonValue }

interface Scene { tree: Json, publications: Publication[] }

const CEILINGS = { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 }

const COLORS = {
  player: '#e8c21a',
  hatted: '#d6336c',
  crowned: '#12a57b',
  bare: '#8a4fd1',
  hat: '#2f6fde',
  crown: '#c97d10',
  changed: '#6bbf2a'
}

const uidOf = (name: string): string => `${name}-uid`
const publicationIdOf = (name: string): string => `${name}-1`
const publicationPathOf = (uid: string, publicationId: string): string =>
  `.genoacms/components/public/${uid}/${publicationId}.json`
const pathOf = (name: string): string => publicationPathOf(uidOf(name), publicationIdOf(name))

const attributeOf = (component: string, [title, type]: readonly [string, string]): [string, Json] => {
  const uid = `${component}-${title}`
  return [uid, { uid, name: title, type, schema: { type: type === 'components' ? 'array' : type, title, description: '', required: false } }]
}

const executableOf = (module: Uint8Array, platform = 'wasm'): Json => ({
  platform,
  executableCode: platform === 'wasm' ? toBase64(module) : 'export default () => null',
  encoding: platform === 'wasm' ? 'base64' : 'text',
  platformBound: platform !== 'wasm',
  compiledAt: 1_700_000_000_000,
  ceilings: { ...CEILINGS }
})

const payloadOf = ({ name, type, attributes, module, platform }: Component): Json => ({
  uid: uidOf(name),
  publicationId: publicationIdOf(name),
  publisherId: 'e2e',
  publishedAt: 1_700_000_000_000,
  note: 'the game',
  type,
  name,
  attributes: Object.fromEntries(attributes.map(attribute => attributeOf(name, attribute))),
  attributeOrder: attributes.map(([title]) => `${name}-${title}`),
  ...(type === 'dynamic' ? { executables: [executableOf(module ?? new Uint8Array(0), platform)] } : {})
})

const publicationOf = (component: Component): Publication => ({ path: pathOf(component.name), payload: payloadOf(component) })

const nodeOf = ({ name, type }: Component, data: Json = {}): Json =>
  ({ component: name, type, uid: uidOf(name), publicationId: publicationIdOf(name), data })

const documentsOf = ({ tree, publications }: Scene, composition = 'pacman'): Documents => ({
  ...keyDocuments(),
  [`.genoacms/compositions/readables/${composition}`]: signed('genoacms.compositionTree.v1', tree),
  ...Object.fromEntries(publications.map(({ path, payload }) => [path, signed('genoacms.componentPublication.v1', payload)]))
})

export { CEILINGS, COLORS, uidOf, publicationIdOf, publicationPathOf, pathOf, payloadOf, publicationOf, nodeOf, documentsOf, executableOf }
export type { Json, Component, Publication, Scene }
