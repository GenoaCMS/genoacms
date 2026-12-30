import { createContext, createElement, useContext, type ComponentType, type ReactNode } from 'react'
import type { Genoa, NodeFailure, Composition, CompositionView, ResolvedNode } from '@genoacms/sdk'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ReactComponent = ComponentType<any>
type ReactView = CompositionView<ReactComponent>

interface GenoaCompositionProps {
  composition: Composition
  passthrough?: Record<string, unknown>
  onrefused?: (reason: string) => void
  onfailure?: (failure: NodeFailure) => void
}

interface ChildrenProps {
  nodes: readonly ResolvedNode[]
}

const GenoaContext = createContext<Genoa | undefined>(undefined)
const ViewContext = createContext<ReactView | undefined>(undefined)

/** Provides the hoisted SDK to every `GenoaComposition` inside it. */
const GenoaProvider = ({ genoa, children }: { genoa: Genoa, children: ReactNode }): ReactNode =>
  createElement(GenoaContext.Provider, { value: genoa }, children)

const useProvidedGenoa = (): Genoa => {
  const genoa = useContext(GenoaContext)
  if (genoa === undefined) throw new Error('genoa-not-provided: GenoaComposition is outside a provided hoist')
  return genoa
}

const useProvidedView = (): ReactView => {
  const view = useContext(ViewContext)
  if (view === undefined) {
    throw new Error('genoa-not-provided: Children is outside a GenoaComposition or a mounted component')
  }
  return view
}

const NodeUidContext = createContext<string | undefined>(undefined)

/** SDK.PREVIEW-5: the uid of the node this component renders, in a preview draft only. */
const useGenoaNodeUid = (): string | undefined => useContext(NodeUidContext)

/** SDK.PREVIEW-5: the attributes that make an element selectable in the preview; empty outside a draft. */
const useGenoaNode = (): Record<string, string> => {
  const uid = useGenoaNodeUid()
  return uid === undefined ? {} : { 'data-genoa-node': uid }
}

export { GenoaProvider, ViewContext, NodeUidContext, useProvidedGenoa, useProvidedView, useGenoaNode, useGenoaNodeUid }
export type { ReactComponent, ReactView, GenoaCompositionProps, ChildrenProps }
