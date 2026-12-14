import { inject, provide, type Component, type InjectionKey } from 'vue'
import type { Genoa, NodeFailure, Page, PageView, ResolvedNode } from '@genoacms/sdk'

type VueView = PageView<Component>

interface GenoaPageProps {
  page: Page
  passthrough?: Record<string, unknown>
  onrefused?: (reason: string) => void
  onfailure?: (failure: NodeFailure) => void
}

interface ChildrenProps {
  nodes: readonly ResolvedNode[]
}

const GENOA: InjectionKey<Genoa> = Symbol('genoa')
const VIEW: InjectionKey<VueView> = Symbol('genoa.view')

/** Provides the hoisted SDK to every `GenoaPage` below the component whose `setup` calls it. */
const provideGenoa = (genoa: Genoa): void => {
  provide(GENOA, genoa)
}

const providedGenoa = (): Genoa => {
  const genoa = inject(GENOA, undefined)
  if (genoa === undefined) throw new Error('genoa-not-provided: GenoaPage is outside a provided hoist')
  return genoa
}

const provideView = (view: VueView): void => {
  provide(VIEW, view)
}

const providedView = (): VueView => {
  const view = inject(VIEW, undefined)
  if (view === undefined) {
    throw new Error('genoa-not-provided: Children is outside a GenoaPage or a mounted component')
  }
  return view
}

export { provideGenoa, providedGenoa, provideView, providedView }
export type { VueView, GenoaPageProps, ChildrenProps }
