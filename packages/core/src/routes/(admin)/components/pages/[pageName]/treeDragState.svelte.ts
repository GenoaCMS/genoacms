import { acceptingSlots, rowTarget, zoneOf, type AcceptingSlot, type DragScene, type DropTarget, type Zone } from './treeDrag.js'

const DRAG_TYPE = 'application/x-genoacms-node'

interface Hover { key: string, zone: Zone, target: DropTarget }
type Scene = Omit<DragScene, 'dragged'>
type Move = (uid: string, target: DropTarget) => void

/** PGE-23: the one drag of the outline, shared by all of its rows. */
class TreeDrag {
  dragged = $state<string | undefined>()
  hover = $state<Hover | undefined>()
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
  }

  zoneOver (key: string): Zone | undefined {
    return this.hover?.key === key ? this.hover.zone : undefined
  }

  slotsUnder (uid: string): AcceptingSlot[] {
    const scene = this.#dragging()
    return scene === undefined ? [] : acceptingSlots(scene, uid)
  }

  overRow (event: DragEvent, uid: string, isRoot: boolean): void {
    const scene = this.#dragging()
    if (scene === undefined) return
    const row = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const zone = zoneOf(event.clientY - row.top, row.height, isRoot)
    this.#offer(event, uid, zone, rowTarget(scene, uid, zone))
  }

  overSlot (event: DragEvent, key: string, target: DropTarget): void {
    this.#offer(event, key, 'into', target)
  }

  leave (event: DragEvent): void {
    const entered = event.relatedTarget as Node | null
    if (!(event.currentTarget as HTMLElement).contains(entered)) this.hover = undefined
  }

  drop (event: DragEvent): void {
    event.preventDefault()
    const { dragged, hover } = this
    this.end()
    if (dragged !== undefined && hover !== undefined) this.#move(dragged, hover.target)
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
