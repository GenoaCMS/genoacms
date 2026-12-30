import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { CompositionContents } from '#lib/script/components/composition/entry/types.js'
import { moveNode } from '#lib/script/components/composition/edits.js'
import { fitting, type Publications } from '#lib/script/components/composition/fit.js'
import { holderOf, slotsOf } from './treeOutline.js'

type Zone = 'before' | 'into' | 'after'
interface DropTarget { parentUid: string, slotUid: string, position: number }
interface DragScene { contents: CompositionContents, headers: Map<string, ComponentHeader>, dragged: string, publications?: Publications }

const EDGE_SHARE = 0.25

/** COMPONENTS.COMPOSITION-23: the part of a row the pointer is over; the root has no siblings, so all of it is `into`. */
function zoneOf (offsetY: number, height: number, isRoot: boolean): Zone {
  if (isRoot) return 'into'
  if (offsetY < height * EDGE_SHARE) return 'before'
  if (offsetY > height * (1 - EDGE_SHARE)) return 'after'
  return 'into'
}

const childrenOf = (contents: CompositionContents, parentUid: string, slotUid: string): string[] =>
  (contents.nodes[parentUid]?.data[slotUid]?.value ?? []) as string[]

const remainingIn = ({ contents, dragged }: DragScene, parentUid: string, slotUid: string): string[] =>
  childrenOf(contents, parentUid, slotUid).filter(uid => uid !== dragged)

// COMPONENTS.COMPOSITION-21
function changes ({ contents, headers, dragged, publications }: DragScene, { parentUid, slotUid, position }: DropTarget): boolean {
  const moved = fitting(contents, moveNode(contents, dragged, parentUid, slotUid, headers, position), headers, publications)
  return moved.ok && childrenOf(moved.contents, parentUid, slotUid).join() !== childrenOf(contents, parentUid, slotUid).join()
}

/** COMPONENTS.COMPOSITION-23: the place before or after a sibling, counted as it is once the dragged node has left its slot. */
function siblingTarget (scene: DragScene, overUid: string, zone: 'before' | 'after'): DropTarget | undefined {
  const holder = holderOf(scene.contents, overUid)
  if (holder === undefined || overUid === scene.dragged) return undefined
  const index = remainingIn(scene, holder.parent, holder.slot).indexOf(overUid)
  const target = { parentUid: holder.parent, slotUid: holder.slot, position: zone === 'after' ? index + 1 : index }
  return changes(scene, target) ? target : undefined
}

/** COMPONENTS.COMPOSITION-23: the end of one slot, if it takes the dragged node. */
function slotTarget (scene: DragScene, parentUid: string, slotUid: string): DropTarget | undefined {
  const target = { parentUid, slotUid, position: remainingIn(scene, parentUid, slotUid).length }
  return changes(scene, target) ? target : undefined
}

interface AcceptingSlot { uid: string, title: string, target: DropTarget }

/** COMPONENTS.COMPOSITION-23: every slot of a node the dragged node can be dropped into. */
function acceptingSlots (scene: DragScene, parentUid: string): AcceptingSlot[] {
  return slotsOf(scene.contents.nodes[parentUid]).flatMap(slot => {
    const target = slotTarget(scene, parentUid, slot.uid)
    return target === undefined ? [] : [{ uid: slot.uid, title: slot.name, target }]
  })
}

/** COMPONENTS.COMPOSITION-23: where a drop on a row lands; a row with several accepting slots leaves `into` to the slot targets. */
function rowTarget (scene: DragScene, overUid: string, zone: Zone): DropTarget | undefined {
  if (zone !== 'into') return siblingTarget(scene, overUid, zone)
  const slots = acceptingSlots(scene, overUid)
  return slots.length === 1 ? slots[0].target : undefined
}

export { zoneOf, siblingTarget, slotTarget, acceptingSlots, rowTarget }
export type { Zone, DropTarget, DragScene, AcceptingSlot }
