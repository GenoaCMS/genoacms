import { computed, inject, provide, type Component, type ComputedRef, type InjectionKey } from 'vue'
import type { Genoa, NodeFailure, Composition, CompositionView, ResolvedNode } from '@genoacms/sdk'

type VueView = CompositionView<Component>

interface GenoaCompositionProps {
  composition: Composition
  passthrough?: Record<string, unknown>
  onrefused?: (reason: string) => void
  onfailure?: (failure: NodeFailure) => void
}

interface ChildrenProps {
  nodes: readonly ResolvedNode[]
}

const GENOA: InjectionKey<Genoa> = Symbol('genoa')
const VIEW: InjectionKey<VueView> = Symbol('genoa.view')

/** Provides the hoisted SDK to every `GenoaComposition` below the component whose `setup` calls it. */
const provideGenoa = (genoa: Genoa): void => {
  provide(GENOA, genoa)
}

const providedGenoa = (): Genoa => {
  const genoa = inject(GENOA, undefined)
  if (genoa === undefined) throw new Error('genoa-not-provided: GenoaComposition is outside a provided hoist')
  return genoa
}

const provideView = (view: VueView): void => {
  provide(VIEW, view)
}

const providedView = (): VueView => {
  const view = inject(VIEW, undefined)
  if (view === undefined) {
    throw new Error('genoa-not-provided: Children is outside a GenoaComposition or a mounted component')
  }
  return view
}

const NODE_UID: InjectionKey<() => string | undefined> = Symbol('genoa.nodeUid')

const provideNodeUid = (uid: () => string | undefined): void => {
  provide(NODE_UID, uid)
}

const injectedNodeUid = (): (() => string | undefined) => inject(NODE_UID, () => undefined)

/** SDK.PREVIEW-5: the uid of the node this component renders, in a preview draft only. */
const useGenoaNodeUid = (): ComputedRef<string | undefined> => computed(injectedNodeUid())

/** SDK.PREVIEW-5: the attributes that make an element selectable in the preview; empty outside a draft. */
const useGenoaNode = (): ComputedRef<Record<string, string>> => {
  const uid = injectedNodeUid()
  return computed((): Record<string, string> => uid() === undefined ? {} : { 'data-genoa-node': uid() as string })
}

export { provideGenoa, providedGenoa, provideView, providedView, provideNodeUid, useGenoaNode, useGenoaNodeUid }
export type { VueView, GenoaCompositionProps, ChildrenProps }
