import type { SastRuleId } from '@genoacms/internal/sast'
import { ALLOWED_NAMES } from './names.js'
import { EVALUATORS, DEFERRED, BANNED_GLOBALS } from './rules/dynamicExecution.js'
import { NETWORK } from './rules/moduleIsolation.js'
import { SIZED } from './rules/resourceUse.js'

/**
 * The TypeScript binding of the ruleset: what breaks each rule's intent in this language.
 *
 * The ruleset in `@genoacms/internal/sast` states each rule as a property of a component, in no
 * language's terms. This table is the other half, and belongs to this adapter alone: another
 * adapter binds the same identifiers to the constructs of its own language.
 *
 * Every list a rule bans by name is spelled from the constant that rule matches against, so the
 * binding cannot describe a ban the rule does not enforce, or miss one it does.
 */

const listed = (names: readonly string[]): string => names.join(', ')

const SAST_BINDING: Readonly<Record<SastRuleId, string>> = Object.freeze({
  'SAST-01': `Any reference to ${listed(EVALUATORS)}, and ${listed(DEFERRED)} called with a string.`,
  'SAST-02': `For web-esmodule, any name the component does not declare, other than ${listed([...ALLOWED_NAMES])}, ` +
    `HTML…Element and SVG…Element. For wasm, any reference to ${listed(BANNED_GLOBALS)}. And reading ` +
    'ownerDocument or defaultView.',
  'SAST-03': 'Reading __proto__, constructor or Object.setPrototypeOf, and changing a name a component may ' +
    'use or a member of it, or giving one to Object.assign, Object.defineProperty or Object.defineProperties.',
  'SAST-04': 'Any import or re-export declaration, import(), or require(). Type-only imports are ' +
    'erased before compilation and are allowed.',
  'SAST-05': `Any reference to ${listed(NETWORK)}, and a data bridge request whose literal target ` +
    'has an origin outside the allowlist.',
  'SAST-06': 'import() and require(), whose target is resolved at run time.',
  'SAST-07': 'A number attribute without a maximum in its schema that reaches a loop condition, the ' +
    'size of an allocation, or the argument of a self-recursive call.',
  'SAST-08': 'while and do … while with the condition true or 1, and for (;;), containing no break ' +
    'of their own and no return.',
  'SAST-09': 'A function declaration that calls itself and contains no if, switch or conditional ' +
    'expression. Mutual recursion and recursive arrow functions are left to the depth guard.',
  'SAST-10': `${listed(SIZED)} constructed with a size that is not a numeric literal.`,
  'SAST-11': 'A change to a member of a parameter of the signature, a mutating array method called on one, or ' +
    'one given to Object.assign, Object.defineProperty or Object.defineProperties.'
})

export { SAST_BINDING }
