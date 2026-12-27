import type { Verifier } from '../src/verify/client.js'
import type { ReadableCompositionNode } from '../src/verify/compositionTree.js'
import { resolveTree } from '../src/execute/resolve.js'
import { renderResolved, type RenderOptions } from '../src/execute/render.js'

/** Resolves a tree without documents and renders it, for the tests of resolution and containment. */
const renderTree = async (verifier: Verifier, tree: ReadableCompositionNode, options: RenderOptions = {}) => {
  const resolved = await resolveTree(verifier, tree, {})
  if (!resolved.ok) return { ok: false as const, reason: resolved.reason }
  return await renderResolved(resolved.value, options)
}

/** Hand-written resolved nodes and compositions (SDK.RESOLVE-1, SDK.RESOLVE-4), as a server would send them. */
const identityOf = (name: string) => ({
  component: name,
  name,
  uid: `${name}-uid`,
  publicationId: `${name}-publication`
})

const prebuiltNode = (name: string, values: Record<string, unknown> = {}, slots: string[] = []) =>
  ({ ...identityOf(name), type: 'prebuilt' as const, values, slots })

const dynamicNode = (
  name: string,
  values: unknown[] = [],
  slots: number[] = [],
  executableCode: string = name
) => ({
  ...identityOf(name),
  type: 'dynamic' as const,
  values,
  slots,
  executable: {
    platform: 'web-esmodule',
    executableCode,
    encoding: 'text', platformBound: true, compiledAt: 0,
    ceilings: { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 }
  }
})

/** The same node with a build for another platform (SDK.RESOLVE-5). */
const builtFor = <N extends { executable: object }>(node: N, platform: string): N =>
  ({ ...node, executable: { ...node.executable, platform } })

const compositionOf = (root: unknown, name = 'home') => ({ ok: true as const, name, root }) as never

export { renderTree, prebuiltNode, dynamicNode, builtFor, compositionOf }
