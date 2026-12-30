import { Node } from 'ts-morph'
import type { SourceFile } from 'ts-morph'
import type { SecurityRuleDiagnostic } from '@genoacms/internal/languageAdapter'
import {
  violation,
  freeNames,
  freeCallsTo,
  readsOf,
  changesIn,
  changesWhatIsShared,
  isBuiltInObject,
  choicesOf
} from '../nodes.js'
import type { Platform, Read, RuleContext, Use } from '../nodes.js'
import { isAllowedName } from '../names.js'
import { NETWORK } from './moduleIsolation.js'

/**
 * The rules that stop a component reaching outside itself: `SAST-01`, `SAST-02`, `SAST-03`.
 *
 * All three are about the same thing from different directions — turning source text into behavior
 * the author did not write, reaching the environment the component runs in, or reaching another
 * object's prototype. Each is decidable at commit time, so each rejects rather than warning.
 */

/** Turning a string into code. The single most direct way to make a signature attest to nothing. */
const EVALUATORS = ['eval', 'Function']

/** These take code as a string in one overload, and a function in the other. Only the first is a fault. */
const DEFERRED = ['setTimeout', 'setInterval']

/** A literal string of code, in any of the spellings that produce one. */
const isCodeString = (node: Node): boolean =>
  Node.isStringLiteral(node) ||
  Node.isTemplateExpression(node) ||
  Node.isNoSubstitutionTemplateLiteral(node)

/**
 * `SAST-01` — no dynamic evaluation.
 *
 * What makes this rule matter more than the others: the artifact is signed, and a signature over
 * source that builds its real behavior from a string attests to nothing an author or reviewer read.
 */
const noDynamicEvaluation = (sourceFile: SourceFile): SecurityRuleDiagnostic[] => {
  const named = freeNames(sourceFile)
    .filter(use => EVALUATORS.includes(use.name))
    .map(({ name, node }) => violation(
      'SAST-01',
      sourceFile,
      node.getStart(),
      `\`${name}\` turns text into code, so what runs is not what was signed. It is not available ` +
      'to a component.'
    ))

  // `setTimeout(() => {...})` is ordinary; `setTimeout('...')` is `eval` with a delay. Only the
  // string form is refused, so the rule does not cost authors the legitimate one.
  const deferred = freeCallsTo(sourceFile, DEFERRED)
    .filter(({ call }) => {
      const first = call.getArguments()[0]
      return first !== undefined && choicesOf(first).some(isCodeString)
    })
    .map(({ name, call }) => violation(
      'SAST-01',
      sourceFile,
      call.getStart(),
      `\`${name}\` with a string argument evaluates that string as code. Pass a function instead.`
    ))

  return [...named, ...deferred]
}

// WASM.SOURCE-2
const BANNED_GLOBALS = [
  'globalThis', 'window', 'global', 'process', 'localStorage', 'document',
  // `navigator` carries `sendBeacon`, which is a network call, and a good deal else besides.
  'navigator',
  /*
   * `arguments` is not a global, and is here because it defeats every rule that is expressed as a
   * name. A component's signature carries parameters the CMS supplies for its own use — the raw
   * network call the data bridge is built from among them — and `arguments[1]` reaches one without
   * naming it. In a module, which is strict, `arguments` holds what was passed rather than tracking
   * the parameters, so clearing a parameter afterwards does not clear this route to it.
   */
  'arguments'
]

interface NameRule {
  refused: (sourceFile: SourceFile) => Use[]
  message: (name: string) => string
}

// COMPONENTS.CODE-11
const unlistedNames = (sourceFile: SourceFile): Use[] => {
  const answeredElsewhere = [...EVALUATORS, ...NETWORK]
  const loading = new Set(freeCallsTo(sourceFile, ['require']).map(call => call.node))
  return freeNames(sourceFile).filter(({ name, node }) =>
    !isAllowedName(name) && !answeredElsewhere.includes(name) && !loading.has(node))
}

// WASM.SOURCE-2
const bannedGlobals = (sourceFile: SourceFile): Use[] =>
  freeNames(sourceFile).filter(use => BANNED_GLOBALS.includes(use.name))

const NAME_RULES: Record<Platform, NameRule> = {
  'web-esmodule': {
    refused: unlistedNames,
    message: name =>
      `\`${name}\` is not declared here, and is not a name a component may use. A component gets ` +
      'everything else as a parameter.'
  },
  wasm: {
    refused: bannedGlobals,
    message: name =>
      `\`${name}\` reaches the environment the component runs in. A component receives everything ` +
      'it may use as a parameter.'
  }
}

const refusedUses = (sourceFile: SourceFile, { refused, message }: NameRule): SecurityRuleDiagnostic[] =>
  refused(sourceFile).map(({ name, node }) => violation('SAST-02', sourceFile, node.getStart(), message(name)))

// COMPONENTS.CODE-12
const readsOfThePage = (sourceFile: SourceFile): SecurityRuleDiagnostic[] =>
  readsOf(sourceFile, ['ownerDocument', 'defaultView']).map(({ member, node }) => violation(
    'SAST-02',
    sourceFile,
    node.getStart(),
    `\`${member}\` leads from a node to the page, which a component may not reach.`
  ))

/**
 * `SAST-02` — no global scope access.
 *
 * Banning the name is also what closes computed access: `globalThis['ev' + 'al']` cannot be resolved
 * statically, and does not need to be, because `globalThis` cannot be named to begin with.
 */
const noGlobalScopeAccess = (sourceFile: SourceFile, { platform }: RuleContext): SecurityRuleDiagnostic[] => [
  ...refusedUses(sourceFile, NAME_RULES[platform]),
  ...readsOfThePage(sourceFile)
]

const PROTOTYPE_CHANGE =
  "Changing a prototype changes objects the component never created, including the host application's."

const SHARED_CHANGE = 'This changes something every script of the page uses, not only this component.'

// COMPONENTS.CODE-12
const PROTOTYPE_READS: Readonly<Record<string, string>> = {
  ['__proto__']: '`__proto__` reaches the prototype of an object the component did not create.',
  constructor: '`.constructor` is how `Function` is reached without naming it, so it is refused with the ' +
    'evaluators.',
  setPrototypeOf: PROTOTYPE_CHANGE
}

const isPrototypeRead = ({ member, from }: Read): boolean =>
  member !== 'setPrototypeOf' || from.some(isBuiltInObject)

/**
 * `SAST-03` — no prototype manipulation.
 *
 * `constructor` is here rather than under `SAST-01` because reaching it is not evaluation by itself.
 * It is how evaluation is *reconstructed* once the direct names are gone —
 * `({}).constructor.constructor('...')` reaches `Function` without ever writing it — which is
 * exactly the evasion a rule banning only the obvious spellings would miss.
 */
const noPrototypeManipulation = (sourceFile: SourceFile): SecurityRuleDiagnostic[] => {
  const reads = readsOf(sourceFile, Object.keys(PROTOTYPE_READS)).filter(isPrototypeRead)
  const alreadyReported = new Set(reads.map(read => read.node))
  const changes = changesIn(sourceFile)
    .filter(change => !alreadyReported.has(change.node) && changesWhatIsShared(change))

  return [
    ...reads.map(({ member, node }) =>
      violation('SAST-03', sourceFile, node.getStart(), PROTOTYPE_READS[member])),
    ...changes.map(({ node }) => violation('SAST-03', sourceFile, node.getStart(), SHARED_CHANGE))
  ]
}

export { noDynamicEvaluation, noGlobalScopeAccess, noPrototypeManipulation }
export { EVALUATORS, DEFERRED, BANNED_GLOBALS }
