import { readFile } from 'node:fs/promises'
import { compileBundle } from '@genoacms/language-adapter-ts/runtime'
import type { Skins } from './game'
import { CEILINGS } from './scene'

type CompilationRequest = Parameters<typeof compileBundle>[0]

const BUDGETS: CompilationRequest['ceilings'] = { fuel: CEILINGS.maxFuel, depth: CEILINGS.maxDepth, allocation: CEILINGS.maxAllocation }

type Attributes = ReadonlyArray<readonly [title: string, type: string]>

const shapeOf = (attributes: Attributes): CompilationRequest['shape'] => ({
  attributes: Object.fromEntries(attributes.map(([title, type]) =>
    [title, { uid: title, name: title, type, schema: { type: type === 'components' ? 'array' : type, title } }])),
  attributeOrder: attributes.map(([title]) => title)
}) as CompilationRequest['shape']

async function compileSkin (body: string, attributes: Attributes = []): Promise<Uint8Array> {
  const request = { platform: 'wasm', body, shape: shapeOf(attributes), ceilings: BUDGETS, fetchOrigins: [] }
  const { executableCode, diagnostics } = await compileBundle(request)
  const module: unknown = executableCode
  if (module instanceof Uint8Array) return module
  throw new Error(`demo-c/skin: ${diagnostics.map(diagnostic => diagnostic.message).join('; ') || 'no module for wasm'}`)
}

const bodyOf = async (component: string): Promise<string> =>
  await readFile(new URL(`../../core/demo/game/${component}.body`, import.meta.url), 'utf8')

async function compileDemoSkins (): Promise<Skins> {
  return {
    player: await compileSkin(await bodyOf('pacmanPlayer'), [['color', 'string'], ['mouth', 'number']]),
    ghost: await compileSkin(await bodyOf('pacmanGhost'), [['color', 'string'], ['wears', 'components']]),
    hat: await compileSkin(await bodyOf('pacmanHat'), [['color', 'string']])
  }
}

let compiled: Promise<Skins> | undefined

const demoSkins = async (): Promise<Skins> => await (compiled ??= compileDemoSkins())

export { compileSkin, demoSkins }
