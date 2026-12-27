import type { Attribute, AttributeType, ComponentHeaderAttributes } from '@genoacms/internal/attributes'
import type { ComponentShape, Diagnostic } from '@genoacms/internal/languageAdapter'
import adapter from '../src/index.js'

interface Ceilings { fuel: number, depth: number, allocation: number }

interface Build {
  executableCode?: string | Uint8Array
  platformBound?: boolean
  diagnostics: Diagnostic[]
}

const CEILINGS: Ceilings = { fuel: 10_000_000, depth: 64, allocation: 16_000_000 }

const shapeOf = (attributes: Array<[string, AttributeType]>): ComponentShape => {
  const byUid: ComponentHeaderAttributes = {}
  for (const [name, type] of attributes) {
    byUid[`uid-${name}`] = { uid: `uid-${name}`, name, type, schema: { title: name, description: '', required: false } } as Attribute
  }
  return { attributes: byUid, attributeOrder: attributes.map(([name]) => `uid-${name}`) }
}

const buildForWasm = async (body: string, shape: ComponentShape = shapeOf([]), ceilings: Partial<Ceilings> = {}): Promise<Build> => {
  const request = { body, shape, platform: 'wasm', ceilings: { ...CEILINGS, ...ceilings }, fetchOrigins: [] }
  return await adapter.compileBundle(request) as Build
}

const moduleOf = async (body: string, shape?: ComponentShape, ceilings?: Partial<Ceilings>): Promise<Uint8Array> => {
  const { executableCode, diagnostics } = await buildForWasm(body, shape, ceilings)
  if (!(executableCode instanceof Uint8Array)) throw new Error(`no module: ${JSON.stringify(diagnostics)}`)
  return executableCode
}

export { CEILINGS, shapeOf, buildForWasm, moduleOf }
export type { Build, Ceilings }
