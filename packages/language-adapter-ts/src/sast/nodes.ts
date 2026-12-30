import { Node, SyntaxKind, ts } from 'ts-morph'
import type {
  BinaryExpression,
  CallExpression,
  ElementAccessExpression,
  Identifier,
  ObjectBindingPattern,
  ObjectLiteralElementLike,
  PropertyAccessExpression,
  SourceFile
} from 'ts-morph'
import type { ComponentShape, SecurityRuleDiagnostic } from '@genoacms/internal/languageAdapter'
import { sastRule, type SastRuleId } from '@genoacms/internal/sast'
import { ENTRY_FUNCTION } from '../emit.js'
import { isAllowedName } from './names.js'

/**
 * What the rules share: finding a reference, and reporting one.
 *
 * ## A free identifier is the unit the rules are written against
 *
 * Banning the **name** is what makes aliasing fall out for nothing. `const e = eval; e('...')`
 * cannot be written without mentioning `eval`, so flagging the mention catches the alias at the
 * point it is created — no dataflow analysis, and no way to launder the reference through a
 * variable.
 *
 * What that leaves is *computed* access, `globalThis['ev' + 'al']`, which no static rule can resolve
 * in general. It is covered here by a different route: `globalThis` is itself banned, so the object
 * you would compute a property on cannot be named in the first place.
 *
 * ## Local declarations resolve, and that is deliberate
 *
 * A name is only a reference to a global if nothing in the component declares it. Resolving through
 * the symbol rather than collecting declared names in a set matters for a security rule: a set is
 * scope-insensitive, so `function unused (window) {}` anywhere in the file would exempt every other
 * use of `window` in it. That is an evasion, and it is the reason this asks the type checker where
 * each individual use resolves to.
 */

type Platform = 'web-esmodule' | 'wasm'

interface RuleContext {
  shape: ComponentShape
  fetchOrigins: readonly string[]
  platform: Platform
}

interface Use {
  name: string
  node: Identifier
}

interface FreeCall extends Use {
  call: CallExpression
}

interface Read {
  member: string
  node: Node
  from: Node[]
}

interface Change {
  node: Node
  of: Node
}

interface Receiver {
  node: Node
  from: Node[]
}

type MemberAccess = PropertyAccessExpression | ElementAccessExpression

const ARRAY_METHODS = ['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin']

const OBJECT_FUNCTIONS = ['assign', 'defineProperty', 'defineProperties']

const LOGICAL = [SyntaxKind.BarBarToken, SyntaxKind.AmpersandAmpersandToken, SyntaxKind.QuestionQuestionToken]

const STEPS = [SyntaxKind.PlusPlusToken, SyntaxKind.MinusMinusToken]

/** Turns a node position into the 1-based line and column an editor shows. */
const locate = (
  sourceFile: SourceFile,
  position: number
): Pick<SecurityRuleDiagnostic, 'line' | 'column'> => {
  const { line, column } = sourceFile.getLineAndColumnAtPos(position)
  return { line, column }
}

const violation = (
  id: SastRuleId,
  sourceFile: SourceFile,
  position: number,
  message: string
): SecurityRuleDiagnostic => ({
  type: 'security-rule',
  rule: id,
  severity: sastRule(id).enforcement,
  message,
  ...locate(sourceFile, position)
})

// COMPONENTS.CODE-11
const nameOf = (identifier: Identifier): string => identifier.compilerNode.text

const isImplemented = (node: ts.ExpressionWithTypeArguments): boolean =>
  ts.isHeritageClause(node.parent) && node.parent.token === ts.SyntaxKind.ImplementsKeyword

const isType = (node: ts.Node): boolean =>
  ts.isExpressionWithTypeArguments(node) ? isImplemented(node) : ts.isTypeNode(node)

const isAmbient = (node: ts.Node): boolean =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some(modifier => modifier.kind === ts.SyntaxKind.DeclareKeyword)

const isBodiless = (node: ts.Node): boolean =>
  ts.isFunctionLike(node) && (node as ts.FunctionLikeDeclaration).body === undefined

// COMPONENTS.CODE-11
const isErased = (node: ts.Node): boolean =>
  isType(node) || isAmbient(node) || isBodiless(node) || ts.isJSDoc(node) || ts.isInterfaceDeclaration(node) ||
  ts.isTypeAliasDeclaration(node) || ts.isTypeParameterDeclaration(node) || ts.isTypeOnlyImportOrExportDeclaration(node)

const isEmitted = (node: ts.Node): boolean =>
  ts.isSourceFile(node) || (!isErased(node) && isEmitted(node.parent))

const isEntryFunction = (node: ts.Node): boolean =>
  ts.isFunctionDeclaration(node) && ts.isSourceFile(node.parent) && node.name?.text === ENTRY_FUNCTION

const isOwnDeclaration = (declaration: ts.Declaration, use: ts.Node): boolean =>
  declaration.getSourceFile() === use.getSourceFile() && !isEntryFunction(declaration) && isEmitted(declaration)

const isInBodyOf = (node: ts.Node, fn: ts.SignatureDeclaration): boolean => {
  const { body } = fn as ts.FunctionLikeDeclaration
  return body !== undefined && node.pos >= body.pos && node.end <= body.end
}

const functionHiding = (declaration: ts.Declaration, from: ts.Node): ts.SignatureDeclaration | undefined => {
  if (ts.isSourceFile(from)) return undefined
  if (ts.isParameter(from) && isInBodyOf(declaration, from.parent)) return from.parent
  return functionHiding(declaration, from.parent)
}

// COMPONENTS.CODE-11
const declarationsSeen = (
  checker: ts.TypeChecker, name: string, symbol: ts.Symbol | undefined, from: ts.Node
): ts.Declaration[] => {
  const own = (symbol?.declarations ?? []).filter(declaration => isOwnDeclaration(declaration, from))
  const visible = own.filter(declaration => functionHiding(declaration, from) === undefined)
  if (visible.length > 0 || own.length === 0) return visible

  const hiding = functionHiding(own[0], from) as ts.SignatureDeclaration
  const outer = checker.resolveName(name, hiding.parent, ts.SymbolFlags.Value, false)
  return declarationsSeen(checker, name, outer, hiding)
}

const symbolOf = (checker: ts.TypeChecker, identifier: ts.Identifier): ts.Symbol | undefined => {
  const { parent } = identifier
  return ts.isShorthandPropertyAssignment(parent) && parent.name === identifier
    ? checker.getShorthandAssignmentValueSymbol(parent)
    : checker.getSymbolAtLocation(identifier)
}

const declarationsOf = (identifier: Identifier): ts.Declaration[] => {
  const checker = identifier.getProject().getTypeChecker().compilerObject
  const node = identifier.compilerNode
  return declarationsSeen(checker, node.text, symbolOf(checker, node), node)
}

/** Whether anything in the component itself declares this name. */
const resolvesLocally = (identifier: Identifier): boolean => declarationsOf(identifier).length > 0

const namesSomething = (identifier: ts.Identifier): boolean => {
  const { parent } = identifier
  if (ts.isShorthandPropertyAssignment(parent)) return false
  const { name, propertyName, label } = parent as { name?: ts.Node, propertyName?: ts.Node, label?: ts.Node }
  return [name, propertyName, label].includes(identifier)
}

// COMPONENTS.CODE-11
const isFree = (identifier: Identifier): boolean =>
  nameOf(identifier) !== '' && !namesSomething(identifier.compilerNode) && isEmitted(identifier.compilerNode) &&
  !resolvesLocally(identifier)

const freeNames = (sourceFile: SourceFile): Use[] =>
  sourceFile
    .getDescendantsOfKind(SyntaxKind.Identifier)
    .filter(isFree)
    .map(node => ({ name: nameOf(node), node }))

// COMPONENTS.CODE-12
const isSequence = (node: Node): node is BinaryExpression =>
  Node.isBinaryExpression(node) && node.getOperatorToken().getKind() === SyntaxKind.CommaToken

const unwrapped = (node: Node): Node => {
  if (isSequence(node)) return unwrapped(node.getRight())
  return Node.isParenthesizedExpression(node) || Node.isAsExpression(node) || Node.isTypeAssertion(node) ||
    Node.isSatisfiesExpression(node) || Node.isNonNullExpression(node) || Node.isExpressionWithTypeArguments(node)
    ? unwrapped(node.getExpression())
    : node
}

const isLogical = (node: Node): node is BinaryExpression =>
  Node.isBinaryExpression(node) && LOGICAL.includes(node.getOperatorToken().getKind())

// COMPONENTS.CODE-12
const choicesOf = (node: Node): Node[] => {
  const inner = unwrapped(node)
  if (Node.isConditionalExpression(inner)) return [inner.getWhenTrue(), inner.getWhenFalse()].flatMap(choicesOf)
  if (isLogical(inner)) return [inner.getLeft(), inner.getRight()].flatMap(choicesOf)
  return [inner]
}

const freeCallsTo = (sourceFile: SourceFile, names: readonly string[]): FreeCall[] =>
  sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap(call => {
    const callee = unwrapped(call.getExpression())
    return Node.isIdentifier(callee) && names.includes(nameOf(callee)) && isFree(callee)
      ? [{ name: nameOf(callee), node: callee, call }]
      : []
  })

const isMemberAccess = (node: Node): node is MemberAccess =>
  Node.isPropertyAccessExpression(node) || Node.isElementAccessExpression(node)

const writtenText = (node: Node): string | undefined => {
  const inner = unwrapped(node)
  return Node.isStringLiteral(inner) || Node.isNoSubstitutionTemplateLiteral(inner)
    ? inner.getLiteralText()
    : undefined
}

const accessedName = (access: MemberAccess): string | undefined => {
  if (Node.isPropertyAccessExpression(access)) return access.compilerNode.name.text
  const key = access.getArgumentExpression()
  return key === undefined ? undefined : writtenText(key)
}

const isAssignment = (node: BinaryExpression): boolean => {
  const operator = node.getOperatorToken().getKind()
  return operator >= SyntaxKind.FirstAssignment && operator <= SyntaxKind.LastAssignment
}

const isDefaulted = (node: Node): node is BinaryExpression =>
  Node.isBinaryExpression(node) && node.getOperatorToken().getKind() === SyntaxKind.EqualsToken

const takenBy = (property: ObjectLiteralElementLike): Node[] => {
  if (Node.isPropertyAssignment(property)) return [property.getInitializerOrThrow()]
  if (Node.isShorthandPropertyAssignment(property)) return [property.getNameNode()]
  if (Node.isSpreadAssignment(property)) return [property.getExpression()]
  return []
}

const partsOf = (pattern: Node): Node[] => {
  if (Node.isObjectLiteralExpression(pattern)) return pattern.getProperties().flatMap(takenBy)
  if (!Node.isArrayLiteralExpression(pattern)) return []
  return pattern.getElements()
    .filter(element => !Node.isOmittedExpression(element))
    .map(element => Node.isSpreadElement(element) ? element.getExpression() : element)
}

const receiversIn = (node: Node, from: Node[]): Receiver[] => {
  const inner = unwrapped(node)
  if (isDefaulted(inner)) return receiversIn(inner.getLeft(), [...from, inner.getRight()])
  return [{ node: inner, from }, ...partsOf(inner).flatMap(part => receiversIn(part, []))]
}

const receivingSide = (node: Node): Receiver[] => {
  if (Node.isBinaryExpression(node) && isAssignment(node)) return receiversIn(node.getLeft(), [node.getRight()])
  if (!Node.isForOfStatement(node) && !Node.isForInStatement(node)) return []
  const head = node.getInitializer()
  return Node.isVariableDeclarationList(head) ? [] : receiversIn(head, [])
}

const receiversOf = (sourceFile: SourceFile): Receiver[] => {
  const receivers = sourceFile.getDescendants().flatMap(receivingSide)
  return [...new Map(receivers.map(receiver => [receiver.node, receiver])).values()]
}

const readOf = (member: string | undefined, node: Node, from: Node[]): Read[] =>
  member === undefined ? [] : [{ member, node, from }]

const keyName = (key: Node): string | undefined => {
  if (Node.isIdentifier(key)) return nameOf(key)
  if (Node.isStringLiteral(key)) return key.getLiteralText()
  if (Node.isComputedPropertyName(key)) return writtenText(key.getExpression())
  return undefined
}

const initializersOf = (node: Node): Node[] => {
  const initializer = Node.isInitializerExpressionGetable(node) ? node.getInitializer() : undefined
  return initializer === undefined ? [] : [initializer]
}

const boundReads = (pattern: ObjectBindingPattern): Read[] => {
  const from = initializersOf(pattern.getParent())
  return pattern.getElements()
    .filter(element => element.getDotDotDotToken() === undefined)
    .flatMap(element => readOf(keyName(element.getPropertyNameNode() ?? element.getNameNode()), element, from))
}

const assignedReads = ({ node, from }: Receiver): Read[] => {
  if (!Node.isObjectLiteralExpression(node)) return []
  return node.getProperties().flatMap(property =>
    Node.isPropertyAssignment(property) || Node.isShorthandPropertyAssignment(property)
      ? readOf(keyName(property.getNameNode()), property, from)
      : [])
}

const accessReads = (sourceFile: SourceFile): Read[] =>
  sourceFile
    .getDescendants()
    .filter(isMemberAccess)
    .flatMap(access => readOf(accessedName(access), access, [access.getExpression()]))

// COMPONENTS.CODE-12
const readsOf = (sourceFile: SourceFile, members: readonly string[]): Read[] =>
  [
    ...accessReads(sourceFile),
    ...sourceFile.getDescendantsOfKind(SyntaxKind.ObjectBindingPattern).flatMap(boundReads),
    ...receiversOf(sourceFile).flatMap(assignedReads)
  ].filter(read => members.includes(read.member) && isEmitted(read.node.compilerNode))

const isBuiltInObject = (node: Node): boolean =>
  choicesOf(node).some(choice => Node.isIdentifier(choice) && nameOf(choice) === 'Object' && isFree(choice))

const operandsChangedBy = (node: Node): Node[] => {
  if (Node.isDeleteExpression(node)) return [node.getExpression()]
  if (!Node.isPrefixUnaryExpression(node) && !Node.isPostfixUnaryExpression(node)) return []
  return STEPS.includes(node.getOperatorToken()) ? [node.getOperand()] : []
}

const writes = (sourceFile: SourceFile): Change[] =>
  [
    ...receiversOf(sourceFile).map(receiver => receiver.node),
    ...sourceFile.getDescendants().flatMap(operandsChangedBy).map(unwrapped)
  ].map(target => ({ node: target, of: target }))

const changesByCall = (call: CallExpression): Change[] => {
  const callee = unwrapped(call.getExpression())
  if (!isMemberAccess(callee)) return []
  const name = accessedName(callee) ?? ''
  if (ARRAY_METHODS.includes(name)) return [{ node: call, of: callee.getExpression() }]
  if (!OBJECT_FUNCTIONS.includes(name) || !isBuiltInObject(callee.getExpression())) return []
  return call.getArguments().slice(0, 1).map(target => ({ node: call, of: target }))
}

// COMPONENTS.CODE-12
const changesIn = (sourceFile: SourceFile): Change[] => [
  ...writes(sourceFile),
  ...sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap(changesByCall)
]

const rootsOf = (node: Node): Identifier[] =>
  choicesOf(node).flatMap(choice => {
    if (isMemberAccess(choice)) return rootsOf(choice.getExpression())
    return Node.isIdentifier(choice) ? [choice] : []
  })

const isEntryParameter = (declaration: ts.Declaration): boolean =>
  ts.isParameter(declaration) && isEntryFunction(declaration.parent)

const isRebinding = ({ node }: Change): boolean => Node.isIdentifier(node)

const changesWhatWasGiven = (change: Change): boolean =>
  !isRebinding(change) && rootsOf(change.of).some(root => declarationsOf(root).some(isEntryParameter))

const changesWhatIsShared = ({ of }: Change): boolean =>
  rootsOf(of).some(root => isAllowedName(nameOf(root)) && isFree(root))

/** `foo.bar` — `bar` names a property of `foo`, not whatever `bar` means on its own. */
const isPropertyName = (id: Identifier): boolean => {
  const parent = id.getParent()
  return Node.isPropertyAccessExpression(parent) && parent.getNameNode() === id
}

/** `{ window: 1 }` — the key is a property name. `{ window }` is *not*, it is a reference. */
const isPropertyKey = (id: Identifier): boolean => {
  const parent = id.getParent()
  return Node.isPropertyAssignment(parent) && parent.getNameNode() === id
}

/** The name being introduced by a declaration, rather than a use of one. */
const isDeclarationName = (id: Identifier): boolean => {
  const parent = id.getParent()
  if (parent === undefined) return false
  if (Node.isVariableDeclaration(parent) || Node.isParameterDeclaration(parent)) {
    return parent.getNameNode() === id
  }
  if (Node.isFunctionDeclaration(parent) || Node.isClassDeclaration(parent)) {
    return parent.getNameNode() === id
  }
  if (Node.isBindingElement(parent)) return parent.getNameNode() === id
  if (Node.isImportSpecifier(parent) || Node.isImportClause(parent)) return true
  return false
}

/** Uses of a name that resolve to a **parameter**. */
const parameterReferences = (sourceFile: SourceFile, name: string): Identifier[] =>
  sourceFile
    .getDescendantsOfKind(SyntaxKind.Identifier)
    .filter(id => id.getText() === name)
    .filter(id => !isPropertyName(id) && !isPropertyKey(id) && !isDeclarationName(id))
    .filter(id => (id.getSymbol()?.getDeclarations() ?? []).some(Node.isParameterDeclaration))

export {
  locate,
  violation,
  freeNames,
  freeCallsTo,
  readsOf,
  changesIn,
  changesWhatWasGiven,
  changesWhatIsShared,
  isBuiltInObject,
  choicesOf,
  parameterReferences
}
export type { Platform, RuleContext, Use, Read, Change }
