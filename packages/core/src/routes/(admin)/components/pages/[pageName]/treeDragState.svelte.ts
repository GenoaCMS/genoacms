import { acceptingSlots, rowTarget, zoneOf, type AcceptingSlot, type DragScene, type DropTarget, type Zone } from './treeDrag.js'

const DRAG_TYPE = 'application/x-genoacms-node'

interface Hover { key: string, zone: Zone, target: DropTarget }
type Scene = Omit<DragScene, 'dragged'>
type Move = (uid: string, target: DropTarget) => void

/** COMPONENTS.COMPOSITION-23: the one drag of the outline, shared by all of its rows. */
class TreeDrag {
  dragged = $state<string | undefined>()
  hover = $state<Hover | undefined>()
  openSlotsFor = $state<string | undefined>()
  readonly #scene: () => Scene
  readonly #move: Move

  constructor (scene: () => Scene, move: Move) {
    this.#scene = scene
    this.#move = move
  }

  start (event: DragEvent, uid: string): void {
    event.dataTransfer?.setData(DRAG_TYPE, uid)
    // Chrome cancels a drag whose dragstart changes the layout.
    setTimeout(() => { this.dragged = uid })
  }

  end (): void {
    this.dragged = undefined
    this.hover = undefined
    this.openSlotsFor = undefined
  }

  zoneOver (key: string): Zone | undefined {
    return this.hover?.key === key ? this.hover.zone : undefined
  }

  slotsUnder (uid: string): AcceptingSlot[] {
    const scene = this.#dragging()
    if (scene === undefined || this.openSlotsFor !== uid) return []
    return acceptingSlots(scene, uid)
  }

  overRow (event: DragEvent, uid: string, isRoot: boolean): void {
    const scene = this.#dragging()
    if (scene === undefined) return
    const row = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const zone = zoneOf(event.clientY - row.top, row.height, isRoot)
    const keepingOpen = this.openSlotsFor === uid && zone !== 'before'
    const openingMulti = zone === 'into' && this.#hasMultiSlots(scene, uid)
    if (keepingOpen || openingMulti) {
      this.openSlotsFor = uid
      event.preventDefault()
      this.hover = undefined
      return
    }
    this.openSlotsFor = undefined
    this.#offer(event, uid, zone, rowTarget(scene, uid, zone))
  }

  overSlot (event: DragEvent, nodeUid: string, key: string, target: DropTarget): void {
    this.openSlotsFor = nodeUid
    this.#offer(event, key, 'into', target)
  }

  leave (event: DragEvent): void {
    const entered = event.relatedTarget as Node | null
    if (!(event.currentTarget as HTMLElement).contains(entered)) this.hover = undefined
  }

  drop (event: DragEvent): void {
    event.preventDefault()
    this.finishPointer()
  }

  startPointer (uid: string): void {
    this.dragged = uid
    this.hover = undefined
    this.openSlotsFor = undefined
  }

  movePointer (clientX: number, clientY: number): void {
    const scene = this.#dragging()
    if (scene === undefined || typeof document.elementFromPoint !== 'function') return
    const under = document.elementFromPoint(clientX, clientY)
    this.hover = this.#hoverUnder(scene, under, clientY)
  }

  finishPointer (): void {
    const { dragged, hover } = this
    this.end()
    if (dragged !== undefined && hover !== undefined) this.#move(dragged, hover.target)
  }

  #hoverUnder (scene: DragScene, under: Element | null, clientY: number): Hover | undefined {
    const slot = under?.closest<HTMLElement>('[data-tree-slot-key]')
    if (slot !== null && slot !== undefined) {
      this.openSlotsFor = slot.dataset.treeSlotParent
      return this.#slotHover(slot)
    }
    const row = under?.closest<HTMLElement>('[data-tree-row]')
    if (row === null || row === undefined) return undefined
    const uid = row.dataset.treeRow
    if (uid === undefined) return undefined
    const bounds = row.getBoundingClientRect()
    const zone = zoneOf(clientY - bounds.top, bounds.height, row.dataset.treeRoot === 'true')
    const keepingOpen = this.openSlotsFor === uid && zone !== 'before'
    const openingMulti = zone === 'into' && this.#hasMultiSlots(scene, uid)
    if (keepingOpen || openingMulti) {
      this.openSlotsFor = uid
      return undefined
    }
    this.openSlotsFor = undefined
    const target = rowTarget(scene, uid, zone)
    return target === undefined ? undefined : { key: uid, zone, target }
  }

  #hasMultiSlots (scene: DragScene, uid: string): boolean {
    return acceptingSlots(scene, uid).length > 1
  }

  #slotHover (slot: HTMLElement): Hover | undefined {
    const { treeSlotKey: key, treeSlotParent: parentUid, treeSlotUid: slotUid, treeSlotPos: pos } = slot.dataset
    if (key === undefined || parentUid === undefined || slotUid === undefined || pos === undefined) return undefined
    return { key, zone: 'into', target: { parentUid, slotUid, position: Number(pos) } }
  }

  #dragging (): DragScene | undefined {
    return this.dragged === undefined ? undefined : { ...this.#scene(), dragged: this.dragged }
  }

  #offer (event: DragEvent, key: string, zone: Zone, target: DropTarget | undefined): void {
    if (target === undefined) {
      this.hover = undefined
      return
    }
    event.preventDefault()
    this.hover = { key, zone, target }
  }
}

export { TreeDrag }
