import { Node, Project, SyntaxKind } from 'ts-morph'
import type { Decorator, Identifier, Node as TsNode, PropertyAccessExpression, SourceFile } from 'ts-morph'
import type { Diagnostic } from '@genoacms/internal/languageAdapter'
import type { Assembly } from '../emit.js'
import { locate } from '../sast/nodes.js'

const OWN_PREFIX = '__'
const OPERATORS = ['operator', 'operator.binary', 'operator.prefix', 'operator.postfix']

const diagnostic = (file: SourceFile, node: TsNode, prologueLines: number, rule: string, message: string): Diagnostic => {
  const { line, column } = locate(file, node.getStart())
  return { type: 'language-rule', severity: 'fatal', rule, message, line: (line as number) - prologueLines, column }
}

const nameOf = (identifier: Identifier): string => identifier.compilerNode.text

const unwrapped = (node: TsNode): TsNode =>
  Node.isParenthesizedExpression(node) || Node.isNonNullExpression(node) ? unwrapped(node.getExpression()) : node

const reservesMemory = (access: PropertyAccessExpression): boolean => {
  const target = unwrapped(access.getExpression())
  return access.getName() === 'data' && Node.isIdentifier(target) && nameOf(target) === 'memory'
}

const isOperator = (decorator: Decorator): boolean => OPERATORS.includes(decorator.getFullName())

// WASM.SOURCE-3, WASM.SOURCE-2
const refusedNames = ({ source, prologueLines }: Assembly): Diagnostic[] => {
  const file = new Project({ useInMemoryFileSystem: true }).createSourceFile('component.ts', source)
  const own = file.getDescendantsOfKind(SyntaxKind.Identifier)
    .filter(identifier => nameOf(identifier).startsWith(OWN_PREFIX))
    .map(identifier => diagnostic(file, identifier, prologueLines, 'refused-name', `A body cannot use the name "${nameOf(identifier)}".`))
  const reserved = file.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)
    .filter(reservesMemory)
    .map(access => diagnostic(file, access, prologueLines, 'compilation-failed', 'Operation is unsafe.'))
  const decorators = file.getDescendantsOfKind(SyntaxKind.Decorator)
    .filter(decorator => !isOperator(decorator))
    .map(decorator => diagnostic(file, decorator, prologueLines, 'refused-decorator', `A body cannot use the decorator "@${decorator.getFullName()}".`))

  return [...own, ...reserved, ...decorators]
}

export { refusedNames }
