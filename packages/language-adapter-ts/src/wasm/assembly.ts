import { Node, Project, SyntaxKind } from 'ts-morph'
import type { Node as TsNode, Statement } from 'ts-morph'
import { ENTRY_FUNCTION } from '../emit.js'

interface Range { start: number, end: number }

const isWrittenOut = (value: TsNode | undefined): boolean => {
  if (value === undefined) return false
  if (Node.isPrefixUnaryExpression(value)) return Node.isNumericLiteral(value.getOperand())
  return Node.isNumericLiteral(value) || Node.isStringLiteral(value) || Node.isNoSubstitutionTemplateLiteral(value) ||
    value.getKind() === SyntaxKind.TrueKeyword || value.getKind() === SyntaxKind.FalseKeyword
}

const isWrittenOutConst = (statement: Statement): boolean =>
  Node.isVariableStatement(statement) &&
  statement.getDeclarationKind() === 'const' &&
  statement.getDeclarations().every(declaration => isWrittenOut(declaration.getInitializer()))

// WASM.SOURCE-1
const isModuleDeclaration = (statement: Statement): boolean =>
  Node.isFunctionDeclaration(statement) || Node.isClassDeclaration(statement) || Node.isEnumDeclaration(statement) ||
  Node.isInterfaceDeclaration(statement) || Node.isTypeAliasDeclaration(statement) || isWrittenOutConst(statement)

const declarationsOf = (signature: string, body: string): Range[] => {
  const file = new Project({ useInMemoryFileSystem: true })
    .createSourceFile('component.ts', `${signature}\n${body}\n}\n`)
  const bodyStart = signature.length + 1
  const statements = file.getFunctionOrThrow(ENTRY_FUNCTION).getBodyOrThrow().asKindOrThrow(SyntaxKind.Block).getStatements()

  return statements
    .filter(isModuleDeclaration)
    .map(statement => ({ start: statement.getStart() - bodyStart, end: statement.getEnd() - bodyStart }))
}

const blanked = (text: string, keeps: (offset: number) => boolean): string =>
  text.replace(/[^\r\n\u2028\u2029]/g, (character, offset: number) => keeps(offset) ? character : ' ')

interface SourceAssembly {
  source: string
  bodyOffsetOf: (offset: number) => number | undefined
}

const assembleSource = (signature: string, body: string): SourceAssembly => {
  const declarations = declarationsOf(signature, body)
  const moved = (offset: number): boolean => declarations.some(({ start, end }) => offset >= start && offset < end)
  const entry = `${signature}\n${blanked(body, offset => !moved(offset))}\n}\n`
  const copies = [signature.length + 1, entry.length]

  return {
    source: `${entry}${blanked(body, moved)}\n`,
    bodyOffsetOf: offset => {
      const start = copies.find(start => offset >= start && offset <= start + body.length)
      return start === undefined ? undefined : offset - start
    }
  }
}

export { assembleSource }
export type { SourceAssembly }
