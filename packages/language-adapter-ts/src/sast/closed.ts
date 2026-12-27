import { Project, SyntaxKind } from 'ts-morph'
import type { Diagnostic } from '@genoacms/internal/languageAdapter'
import { ENTRY_FUNCTION } from '../emit.js'
import type { Assembly } from '../emit.js'
import { locate } from './nodes.js'

const CLOSING = '\n}\n'

const closingBraceOfEntry = (source: string): number | undefined => {
  const file = new Project({ useInMemoryFileSystem: true }).createSourceFile('component.ts', source)
  const brace = file.getFunction(ENTRY_FUNCTION)?.getBody()?.getLastChildByKind(SyntaxKind.CloseBraceToken)
  return brace !== undefined && brace.getEnd() > brace.getStart() ? brace.getStart() : undefined
}

const refusalAt = (source: string, position: number, prologueLines: number): Diagnostic => {
  const file = new Project({ useInMemoryFileSystem: true }).createSourceFile('component.ts', source)
  const { line, column } = locate(file, position)
  return {
    type: 'language-rule',
    severity: 'fatal',
    rule: 'body-closed',
    message: 'A body cannot close the function it stands in. Remove this }.',
    line: (line as number) - prologueLines,
    column
  }
}

// COMPONENTS.CODE-9
const closedBody = ({ source, prologueLines }: Assembly): Diagnostic[] => {
  const brace = closingBraceOfEntry(source)
  const adapterBrace = source.length - CLOSING.length + 1
  if (brace === undefined || brace >= adapterBrace) return []
  return [refusalAt(source, brace, prologueLines)]
}

export { closedBody }
