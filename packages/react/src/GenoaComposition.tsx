import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { DraftComposition, NodeFailure, Composition, Viewed } from '@genoacms/sdk'
import {
  ViewContext, useProvidedGenoa, type GenoaCompositionProps, type ReactComponent
} from './context.js'
import { CompositionNode } from './Node.js'

let viewsMade = 0

const useLatest = <T,>(value: T): RefObject<T> => {
  const latest = useRef(value)
  useLayoutEffect(() => { latest.current = value })
  return latest
}

// SDK.FRAMEWORK-2
const useDrafted = (composition: Composition): Composition => {
  const genoa = useProvidedGenoa()
  const [draft, setDraft] = useState<DraftComposition>()
  useEffect(() => {
    const unfollow = genoa.ondraft(composition.name, setDraft)
    return () => {
      unfollow()
      setDraft(undefined)
    }
  }, [genoa, composition.name])
  return draft?.name === composition.name ? draft : composition
}

// SDK.FRAMEWORK-2
const useView = (
  composition: GenoaCompositionProps['composition'],
  passthrough: GenoaCompositionProps['passthrough'],
  onfailure: GenoaCompositionProps['onfailure']
): { key: number, viewed: Viewed<ReactComponent> } => {
  const genoa = useProvidedGenoa()
  const report = useLatest(onfailure)
  return useMemo(() => ({
    key: ++viewsMade,
    viewed: genoa.view<ReactComponent>(composition, {
      passthrough,
      onfailure: (failure: NodeFailure) => report.current?.(failure)
    })
  }), [genoa, composition])
}

const useRefusal = (viewed: Viewed<ReactComponent>, onrefused: GenoaCompositionProps['onrefused']): void => {
  useEffect(() => {
    if (!viewed.ok) (onrefused ?? console.error)(viewed.reason)
  }, [viewed])
}

/** Shows a composition in the application's own tree (SDK.FRAMEWORK-2). */
const GenoaComposition = ({ composition, passthrough, onrefused, onfailure }: GenoaCompositionProps): ReactNode => {
  const { key, viewed } = useView(useDrafted(composition), passthrough, onfailure)
  useRefusal(viewed, onrefused)
  if (!viewed.ok) return null
  return (
    <ViewContext.Provider key={key} value={viewed.view}>
      <CompositionNode node={viewed.root} />
    </ViewContext.Provider>
  )
}

export { GenoaComposition }
