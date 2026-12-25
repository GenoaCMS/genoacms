import { getContext } from 'svelte'
import type { Action } from 'svelte/action'
import { NODE_UID } from './context.js'

/** SDK.PREVIEW-5: a Svelte action that reactively stamps `data-genoa-node` on the element it is used on, in a preview draft only. */
const useGenoaNode = (): Action<HTMLElement | SVGElement> => {
  const uid = getContext<(() => string | undefined) | undefined>(NODE_UID)
  return (element) => {
    const teardown = $effect.root(() => {
      $effect(() => {
        const current = uid?.()
        if (current === undefined) element.removeAttribute('data-genoa-node')
        else element.setAttribute('data-genoa-node', current)
      })
    })
    return {
      destroy: () => {
        teardown()
        element.removeAttribute('data-genoa-node')
      }
    }
  }
}

export { useGenoaNode }
