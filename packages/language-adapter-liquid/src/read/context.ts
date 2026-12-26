import { syntaxFault, type Located } from '../diagnostics.js'
import { MAX_NESTING } from '../rules.js'

export interface Reading { source: string, faults: Located[], depth: number }

export type Place = 'content' | 'capture' | 'value'

export interface At { reading: Reading, place: Place, inLoop: boolean, tag?: { isMalformed: boolean } }

export class TooDeep extends RangeError {}

export const refuse = (at: At, offset: number, found: string): void => {
  at.reading.faults.push(syntaxFault(offset, found))
}

// LIQUID.TEMPLATE-2
export const deeper = <Result>(at: At, read: () => Result, levels = 1): Result => {
  if (at.reading.depth + levels > MAX_NESTING) throw new TooDeep()
  at.reading.depth += levels
  const result = read()
  at.reading.depth -= levels
  return result
}

// LIQUID.TEMPLATE-2
export const refuseInTag = (at: At, offset: number, found: string): void => {
  if (at.tag?.isMalformed === true) return
  if (at.tag !== undefined) at.tag.isMalformed = true
  refuse(at, offset, found)
}
