import { attribute, header, node, compositionEntry } from './components'
import type { ComponentHeader, ComponentType } from '#lib/script/components/componentHeader/component/types.js'
import type { CompositionContents } from '#lib/script/components/composition/entry/types.js'

interface Build { platform: string, platformBound: boolean }
type Publications = ReadonlyMap<string, { builds?: readonly Build[] }>
interface Tree { uid: string, of: ComponentHeader, children: Tree[], other: Tree[] }

const SLOT = 'slot-uid'
const OTHER_SLOT = 'other-uid'
const WEB_BUILD: Build = { platform: 'web-esmodule', platformBound: true }
const WASM_BUILD: Build = { platform: 'wasm', platformBound: false }

const componentOf = (digit: string, name: string, type: ComponentType = 'dynamic', slots: string[] = [SLOT]): ComponentHeader => {
  const uid = `${digit.repeat(8)}-0000-4000-8000-${digit.repeat(12)}`
  return header(uid, name, slots.map(slot => attribute.components(slot, slot)), type) as ComponentHeader
}

const web = componentOf('1', 'web')
const wasm = componentOf('2', 'wasm')
const both = componentOf('3', 'both')
const old = componentOf('4', 'old')
const never = componentOf('5', 'never')
const frame = componentOf('6', 'frame', 'prebuilt')
/** Built as `wasm` is, with a second slot. */
const split = componentOf('7', 'split', 'dynamic', [SLOT, OTHER_SLOT])

const FIT_COMPONENTS = [web, wasm, both, old, never, frame, split]

const BUILDS: ReadonlyMap<string, Build[]> = new Map([
  [web.uid, [WEB_BUILD]],
  [wasm.uid, [WASM_BUILD]],
  [both.uid, [WEB_BUILD, WASM_BUILD]],
  [split.uid, [WASM_BUILD]]
])

const fitHeaders = (): Map<string, ComponentHeader> => new Map(FIT_COMPONENTS.map(component => [component.uid, component]))

const fitPublications = (): Publications => new Map(
  FIT_COMPONENTS.filter(component => component !== never).map(component => {
    const builds = BUILDS.get(component.uid)
    return [component.uid, builds === undefined ? {} : { builds }]
  })
)

/** An entry of the list of composable components (COMPONENTS.PUBLICATION-7). */
const composableOf = (component: ComponentHeader): ComponentHeader & { publication?: { builds?: Build[] } } => {
  if (component.type !== 'dynamic' || component === never) return component
  const builds = BUILDS.get(component.uid)
  return { ...component, publication: builds === undefined ? {} : { builds } }
}

const tree = (uid: string, of: ComponentHeader, children: Tree[] = [], other: Tree[] = []): Tree => ({ uid, of, children, other })

const nodesOf = ({ uid, of, children, other }: Tree): Array<ReturnType<typeof node>> => [
  node(uid, of, { [SLOT]: children.map(child => child.uid), [OTHER_SLOT]: other.map(child => child.uid) }),
  ...[...children, ...other].flatMap(nodesOf)
]

const contentsOf = (root: Tree): CompositionContents =>
  compositionEntry('fit', root.uid, nodesOf(root)).contents as CompositionContents

const entryOf = (name: string, root: Tree): ReturnType<typeof compositionEntry> => compositionEntry(name, root.uid, nodesOf(root))

const doesNotFit = (component: string, above: string, platform = 'wasm'): string =>
  `compositions/does-not-fit: ${component} cannot stand under ${above}: it has no build for ${platform}.`

const publishAgain = (component: string): string =>
  `components/publish-again: ${component} was published before components had targets. Publish it again.`

export {
  SLOT, OTHER_SLOT, WEB_BUILD, WASM_BUILD, BUILDS, FIT_COMPONENTS,
  web, wasm, both, old, never, frame, split,
  fitHeaders, fitPublications, composableOf, tree, nodesOf, contentsOf, entryOf, doesNotFit, publishAgain
}
export type { Build, Publications, Tree }
