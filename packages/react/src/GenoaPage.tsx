import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import type { NodeFailure, Viewed } from '@genoacms/sdk'
import {
  ViewContext, useProvidedGenoa, type GenoaPageProps, type ReactComponent
} from './context.js'
import { PageNode } from './Node.js'

let viewsMade = 0

const useLatest = <T,>(value: T): RefObject<T> => {
  const latest = useRef(value)
  useLayoutEffect(() => { latest.current = value })
  return latest
}

/** The view of one page, derived again when the page changes, with a key that replaces the old one. */
const useView = (
  page: GenoaPageProps['page'],
  passthrough: GenoaPageProps['passthrough'],
  onfailure: GenoaPageProps['onfailure']
): { key: number, viewed: Viewed<ReactComponent> } => {
  const genoa = useProvidedGenoa()
  const report = useLatest(onfailure)
  return useMemo(() => ({
    key: ++viewsMade,
    viewed: genoa.view<ReactComponent>(page, {
      passthrough,
      onfailure: (failure: NodeFailure) => report.current?.(failure)
    })
  }), [genoa, page])
}

const useRefusal = (viewed: Viewed<ReactComponent>, onrefused: GenoaPageProps['onrefused']): void => {
  useEffect(() => {
    if (!viewed.ok) (onrefused ?? console.error)(viewed.reason)
  }, [viewed])
}

/** Shows a page in the application's own tree (FWK-2). */
const GenoaPage = ({ page, passthrough, onrefused, onfailure }: GenoaPageProps): ReactNode => {
  const { key, viewed } = useView(page, passthrough, onfailure)
  useRefusal(viewed, onrefused)
  if (!viewed.ok) return null
  return (
    <ViewContext.Provider key={key} value={viewed.view}>
      <PageNode node={viewed.root} />
    </ViewContext.Provider>
  )
}

export { GenoaPage }
