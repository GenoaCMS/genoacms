import type { DraftBoard } from './board.js'

const NODE_ATTRIBUTE = 'data-genoa-node'
const OVERLAY_Z_INDEX = '2147483647'

interface Frame { left: number, top: number, right: number, bottom: number }

interface Point { x: number, y: number }

/** SDK.PREVIEW-5: what the inspector tells its owner, and is told. */
interface Inspector {
  /** Frames the node `nodeUid` of the shown `composition`, or clears the selection. */
  highlight: (composition: string, nodeUid: string | null) => void
  /** Measures the selection again, after a draft is shown or the layout changed. */
  refresh: () => void
  close: () => void
}

interface InspectorOptions {
  board: DraftBoard
  select: (composition: string, nodeUid: string) => void
}

const isElement = (node: Node): node is Element => node.nodeType === 1

const displaysContents = (element: Element): boolean => getComputedStyle(element).display === 'contents'

/** SDK.PREVIEW-5: the elements that have a box of their own in `wrapper`, descending through `display: contents` hosts. */
const collectLayoutBoxes = (wrapper: Element): Element[] =>
  displaysContents(wrapper)
    ? [...wrapper.childNodes].filter(isElement).flatMap(collectLayoutBoxes)
    : [wrapper]

const isVisible = (rect: Frame): boolean => rect.right > rect.left || rect.bottom > rect.top

const rectOf = (element: Element): Frame => element.getBoundingClientRect()

const union = (rects: Frame[]): Frame => ({
  left: Math.min(...rects.map(rect => rect.left)),
  top: Math.min(...rects.map(rect => rect.top)),
  right: Math.max(...rects.map(rect => rect.right)),
  bottom: Math.max(...rects.map(rect => rect.bottom))
})

const rangeRect = (wrapper: Element): Frame | undefined => {
  const range = document.createRange()
  range.selectNodeContents(wrapper)
  const rect = range.getBoundingClientRect()
  return isVisible(rect) ? rect : undefined
}

/** SDK.PREVIEW-5: the union of the boxes of `wrapper`, measured from a `Range` when it has no element box. */
const unionRect = (wrapper: Element): Frame | undefined => {
  const rects = collectLayoutBoxes(wrapper).map(rectOf)
  return rects.length === 0 ? rangeRect(wrapper) : union(rects)
}

const overlayOf = (): HTMLElement => {
  const overlay = document.createElement('div')
  overlay.style.cssText = `position: fixed; pointer-events: none; z-index: ${OVERLAY_Z_INDEX}; display: none; box-sizing: border-box;`
  document.documentElement.append(overlay)
  return overlay
}

const frame = (overlay: HTMLElement, rect: Frame | undefined, color: string): void => {
  if (rect === undefined) {
    overlay.style.display = 'none'
    for (const side of ['left', 'top', 'width', 'height']) overlay.style.removeProperty(side)
    return
  }
  overlay.style.display = 'block'
  overlay.style.left = `${rect.left}px`
  overlay.style.top = `${rect.top}px`
  overlay.style.width = `${rect.right - rect.left}px`
  overlay.style.height = `${rect.bottom - rect.top}px`
  overlay.style.outline = `2px solid ${color}`
}

const pointOf = (event: Event): Point | undefined => {
  const { clientX, clientY } = event as Partial<MouseEvent>
  return clientX === undefined || clientY === undefined ? undefined : { x: clientX, y: clientY }
}

const nodeOf = (target: EventTarget | null): Element | null =>
  target instanceof Object && 'closest' in target ? (target as Element).closest(`[${NODE_ATTRIBUTE}]`) : null

const hostFor = (uid: string): Element | null =>
  [...document.querySelectorAll(`[${NODE_ATTRIBUTE}]`)].find(element => element.getAttribute(NODE_ATTRIBUTE) === uid) ?? null

/**
 * SDK.PREVIEW-5: hover and selection overlays over the nodes of a shown draft, and the click that selects one.
 *
 * Measuring uses \`getBoundingClientRect\`, so the overlays are \`position: fixed\` and need no wrapper
 * element in the page. Observers recompute the selection when the DOM or the layout moves under it.
 */
const absentInspector: Inspector = { highlight: () => {}, refresh: () => {}, close: () => {} }

const attachPreviewInspector = ({ board, select }: InspectorOptions): Inspector => {
  if (typeof document === 'undefined') return absentInspector
  const hover = overlayOf()
  const selection = overlayOf()
  let selected: { composition: string, nodeUid: string } | undefined
  let scheduled = false
  let lastShown: string | undefined
  let lastPointer: Point | undefined
  let hovered: Element | null = null

  const selectedHost = (): Element | null => selected === undefined ? null : hostFor(selected.nodeUid)

  const measureSelection = (): void => {
    const host = selectedHost()
    frame(selection, host === null ? undefined : unionRect(host), '#2563eb')
    observeBoxes(host)
  }

  const frameHover = (): void => {
    frame(hover, hovered?.isConnected === true ? unionRect(hovered) : undefined, '#f59e0b')
  }

  const retargetHover = (): void => {
    if (lastPointer === undefined || typeof document.elementFromPoint !== 'function') return
    hovered = nodeOf(document.elementFromPoint(lastPointer.x, lastPointer.y))
  }

  const measureHover = (): void => {
    retargetHover()
    frameHover()
  }

  let observed: Element[] = []
  const resizes = new ResizeObserver(() => { schedule() })
  const observeBoxes = (host: Element | null): void => {
    const next = host === null ? [] : collectLayoutBoxes(host)
    if (next.length === observed.length && next.every((box, i) => box === observed[i])) return
    resizes.disconnect()
    observed = next
    for (const box of observed) resizes.observe(box)
  }

  const schedule = (): void => {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      measureSelection()
      measureHover()
    })
  }

  const isOverlay = (target: Node): boolean => target === hover || target === selection
  const mutations = new MutationObserver(records => { if (records.some(record => !isOverlay(record.target))) schedule() })
  mutations.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true })

  const onclick = (event: Event): void => {
    const host = nodeOf(event.target)
    const composition = lastShown ?? board.shown().at(-1)
    if (host === null || composition === undefined || !board.shown().includes(composition)) return
    event.preventDefault()
    event.stopPropagation()
    select(composition, host.getAttribute(NODE_ATTRIBUTE) as string)
  }

  const onpointermove = (event: Event): void => {
    lastPointer = pointOf(event)
    hovered = nodeOf(event.target)
    frameHover()
  }

  const onpointerleave = (): void => {
    lastPointer = undefined
    hovered = null
    frameHover()
  }

  document.addEventListener('click', onclick, true)
  document.addEventListener('pointermove', onpointermove, true)
  document.documentElement.addEventListener('pointerleave', onpointerleave)
  window.addEventListener('scroll', schedule, true)
  window.addEventListener('resize', schedule)
  const unshow = board.onshow(name => { lastShown = name; schedule() })

  return {
    highlight: (composition, nodeUid) => {
      selected = nodeUid !== null && board.shown().includes(composition) ? { composition, nodeUid } : undefined
      measureSelection()
      const host = selectedHost()
      if (host !== null) (collectLayoutBoxes(host)[0] ?? host).scrollIntoView({ block: 'nearest' })
    },
    refresh: schedule,
    close: () => {
      unshow()
      document.removeEventListener('click', onclick, true)
      document.removeEventListener('pointermove', onpointermove, true)
      document.documentElement.removeEventListener('pointerleave', onpointerleave)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      mutations.disconnect()
      resizes.disconnect()
      hover.remove()
      selection.remove()
    }
  }
}

export { attachPreviewInspector, collectLayoutBoxes, unionRect }
export type { Inspector }
