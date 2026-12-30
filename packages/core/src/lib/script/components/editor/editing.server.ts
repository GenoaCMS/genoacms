import type { ComponentDefinition, ComponentReference } from './types'
import type { UndoRedoAdjunct } from '#lib/script/undoRedo/types.js'

import {
  getComponentDefiniton,
  getComponentDefinitionVersioned,
  getComponentDefinitionHistory,
  uploadComponentDefinition,
  uploadComponentDefinitionHistory
} from './io'
import { recordChange, undo, redo } from '#lib/script/undoRedo/index.js'
import { writeConditionally, requireCurrent } from '../conflict'
import { withBody, withTarget, withMissingTarget, withoutTarget } from './targets'
import { host } from '#lib/script/host.server.js'

/**
 * Editing a component's source, with the history that makes it reversible.
 *
 * The definition and its history are two stored objects, and there is no transaction across them.
 * The **definition** is always written first, so the worst outcome is lost undo depth.
 */

/** What the editor needs to know about a history without loading the whole of it. */
interface HistoryDepth {
  historyLength: number
  futureLength: number
}

const depthOf = (adjunct: UndoRedoAdjunct<ComponentDefinition>): HistoryDepth => ({
  historyLength: adjunct.history.length,
  futureLength: adjunct.future.length
})

const getComponentDefinitionDepth = async (
  reference: ComponentReference
): Promise<HistoryDepth> => depthOf(await getComponentDefinitionHistory(reference))

const objectOf = (reference: ComponentReference): string => `component source ${reference}`

/** COMPONENTS.HISTORY-2: the version the stored definition has now, which is what a successful write has just made. */
const currentVersion = async (reference: ComponentReference): Promise<string | undefined> =>
  (await getComponentDefinitionVersioned(reference)).version

interface SourceSaved extends HistoryDepth {
  version: string | undefined
}

type DefinitionChange = (definition: ComponentDefinition) => ComponentDefinition

/**
 * Reads the definition, changes it, writes it on the given version and records the step. The previous
 * state is read from storage, never taken from the client: it is what an undo replays.
 */
const changeDefinition = async (
  reference: ComponentReference,
  version: string,
  change: DefinitionChange
): Promise<SourceSaved> => {
  const [previous, adjunct] = await Promise.all([getComponentDefiniton(reference), getComponentDefinitionHistory(reference)])
  const changed = change(previous)
  await writeConditionally(async options => { await uploadComponentDefinition(changed, options) }, objectOf(reference), version)

  const recorded = recordChange(changed, adjunct, previous)
  const [, current] = await Promise.all([uploadComponentDefinitionHistory(reference, recorded), currentVersion(reference)])
  return { ...depthOf(recorded), version: current }
}

// COMPONENTS.CODE-4
const saveComponentBody = async (
  reference: ComponentReference,
  target: string,
  body: string,
  version: string
): Promise<SourceSaved> => await changeDefinition(reference, version, definition => withBody(definition, target, body))

// AGENT.TOOL-31
const saveComponentBodyAddingTarget = async (
  reference: ComponentReference,
  target: string,
  body: string,
  version: string
): Promise<SourceSaved> => await changeDefinition(reference, version, definition =>
  withBody(withMissingTarget(definition, target, host.platformsOf(definition.language)), target, body))

// COMPONENTS.CODE-7
const addTarget = async (reference: ComponentReference, target: string, version: string): Promise<SourceSaved> =>
  await changeDefinition(reference, version, definition => withTarget(definition, target, host.platformsOf(definition.language)))

// COMPONENTS.CODE-7
const removeTarget = async (reference: ComponentReference, target: string, version: string): Promise<SourceSaved> =>
  await changeDefinition(reference, version, definition => withoutTarget(definition, target))

/**
 * Steps one move through the history, in whichever direction.
 *
 * Both directions are the same three actions against the same two objects, differing only in which
 * operation runs — so they are written once. The operation edits the definition in place and returns
 * the history that results.
 */
const step = (move: typeof undo) =>
  async (reference: ComponentReference, version: string): Promise<ComponentDefinition> => {
    const [definition, adjunct] = await Promise.all([getComponentDefiniton(reference), getComponentDefinitionHistory(reference)])
    const stepped = move(definition, adjunct)
    // Nothing to move through. Returned unchanged rather than written back, so that pressing undo at
    // the beginning of a history does not rewrite storage with what is already there.
    if (stepped === adjunct) {
      requireCurrent(objectOf(reference), version, await currentVersion(reference))
      return definition
    }

    await writeConditionally(async options => { await uploadComponentDefinition(definition, options) }, objectOf(reference), version)
    await uploadComponentDefinitionHistory(reference, stepped)
    return definition
  }

const undoComponentBody = step(undo)
const redoComponentBody = step(redo)

export {
  saveComponentBody,
  saveComponentBodyAddingTarget,
  addTarget,
  removeTarget,
  undoComponentBody,
  redoComponentBody,
  getComponentDefinitionDepth,
  getComponentDefinitionVersioned
}
export type { HistoryDepth, SourceSaved }
