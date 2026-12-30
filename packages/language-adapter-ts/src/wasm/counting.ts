import { Project } from 'ts-morph'
import { ENTRY_FUNCTION } from '../emit.js'
import { applyEdits, loopBodyOf, loopsIn, wrapBody } from '../guards/instrument.js'
import type { Edit } from '../guards/instrument.js'

interface Counted {
  body: string
  originalOffsetOf: (offset: number) => number
}

const loopEdits = (signature: string, body: string): Edit[] => {
  const file = new Project({ useInMemoryFileSystem: true })
    .createSourceFile('component.ts', `${signature}\n${body}\n}\n`)
  const bodyStart = signature.length + 1

  return loopsIn(file.getFunctionOrThrow(ENTRY_FUNCTION))
    .flatMap(loop => wrapBody(loopBodyOf(loop), '__spend();', ''))
    .map(edit => ({ ...edit, at: edit.at - bodyStart, ownerStart: edit.ownerStart - bodyStart }))
}

const originalOffsets = (edits: Edit[]) => (offset: number): number => {
  let added = 0
  for (const { at, text } of [...edits].sort((one, other) => one.at - other.at)) {
    if (offset < at + added) break
    if (offset < at + added + text.length) return at
    added += text.length
  }
  return offset - added
}

// WASM.MODULE-5
const countLoops = (signature: string, body: string): Counted => {
  const edits = loopEdits(signature, body)
  return { body: applyEdits(body, edits), originalOffsetOf: originalOffsets(edits) }
}

export { countLoops }
export type { Counted }
