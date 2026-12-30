import { getContext, setContext, type Component } from 'svelte'
import type { Genoa, NodeFailure, Composition, CompositionView, ResolvedNode } from '@genoacms/sdk'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SvelteComponent = Component<any>
type SvelteView = CompositionView<SvelteComponent>

interface GenoaCompositionProps {
  composition: Composition
  passthrough?: Record<string, unknown>
  onrefused?: (reason: string) => void
  onfailure?: (failure: NodeFailure) => void
}

interface ChildrenProps {
  nodes: readonly ResolvedNode[]
}

const GENOA = Symbol('genoa')
const VIEW = Symbol('genoa.view')

/** Provides the hoisted SDK to every `GenoaComposition` below the component that calls it. */
const provideGenoa = (genoa: Genoa): void => {
  setContext(GENOA, genoa)
}

const providedGenoa = (): Genoa => {
  const genoa = getContext<Genoa | undefined>(GENOA)
  if (genoa === undefined) throw new Error('genoa-not-provided: GenoaComposition is outside a provided hoist')
  return genoa
}

const provideView = (view: () => SvelteView): void => {
  setContext(VIEW, view)
}

const providedView = (): (() => SvelteView) => {
  const view = getContext<(() => SvelteView) | undefined>(VIEW)
  if (view === undefined) {
    throw new Error('genoa-not-provided: Children is outside a GenoaComposition or a mounted component')
  }
  return view
}

const NODE_UID = Symbol('genoa.nodeUid')

const provideNodeUid = (uid: () => string | undefined): void => {
  setContext(NODE_UID, uid)
}

/** SDK.PREVIEW-5: the uid of the node this component renders, in a preview draft only. */
const useGenoaNodeUid = (): string | undefined => getContext<(() => string | undefined) | undefined>(NODE_UID)?.()

export { NODE_UID, provideGenoa, providedGenoa, provideView, providedView, provideNodeUid, useGenoaNodeUid }
export type { SvelteComponent, SvelteView, GenoaCompositionProps, ChildrenProps }
