import { PASSTHROUGH_PARAMETER } from '@genoacms/internal/languageAdapter'
import { propNameIssue } from '@genoacms/internal/attributes'
import { BRIDGE_FACTORY } from './guards/runtime.js'
import type { Attribute, AttributeType } from '@genoacms/internal/attributes'
import type { ComponentShape, Diagnostic } from '@genoacms/internal/languageAdapter'

/**
 * Emitting the entry function a component's body is wrapped in.
 *
 * The author writes a body. Everything around it comes from here, and that is what makes a component
 * impossible to get wrong in the one way that used to be possible and undetectable: the header is
 * the only statement of what the component accepts, so the signature cannot disagree with it.
 * Previously the shape was read out of a hand-written signature, and once the shape became authored
 * the two would have been maintained separately — a mismatch compiling, signing, verifying, and then
 * calling the component with the right values in the wrong parameters.
 *
 * ## A fixed name, and a default export
 *
 * The function is always `component` and always the default export, whatever the component is
 * called. A component's name is a label a person reads; it was also, until now, the identifier its
 * source had to declare, which is why a component named `my-hero` could be created and never
 * published. Emitting a fixed name separates the two: the name is free text and the identifier is
 * ours.
 */

// COMPONENTS.CODE-3
const RESERVED = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
  'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in',
  'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof',
  'var', 'void', 'while', 'with', 'yield', 'let', 'static', 'await', 'implements', 'package',
  'protected', 'interface', 'private', 'public', 'arguments', 'eval'
])

/**
 * The runtime type an attribute arrives as, which is what the author's body actually receives.
 *
 * **Not the constraint encoding.** A `StringAttribute<".*", 120, "hi">` in the old hand-written
 * signature carried a pattern, a maximum length and a default, because that was how the CMS learned
 * them. It learns them from the header now, and none of them is a fact about the value at runtime —
 * a constrained string is still a string. Emitting them would put the CMS's validation vocabulary
 * into every author's signature for no benefit to the code being written.
 */
const runtimeType = (type: AttributeType): string => {
  switch (type) {
    case 'boolean': return 'boolean'
    case 'number': return 'number'
    case 'string':
    case 'text':
    case 'markdown':
      return 'string'
    // Both resolve to a list of URLs before a component is called.
    case 'link':
    case 'storageResource':
      return 'readonly string[]'
    // COMPONENTS.CODE-3, SDK.RESOLVE-3
    case 'documentReference': return 'readonly unknown[]'
    /*
     * A slot arrives as its children, already rendered.
     *
     * **A rendered child is a DOM `Node`** — settled by the SDK when it learned to render trees, and
     * deliberately left as `unknown[]` until then rather than guessed at, because a guess would have
     * landed in the signature of every component anyone writes.
     *
     * `readonly` because the array is the renderer's, handed to a component to place. A component
     * that sorted or spliced it would be editing the composition's structure from inside one of its nodes,
     * and the next render would not remember it.
     */
    case 'components': return 'readonly Node[]'
  }
}

/** The attributes a shape names, in the order a consumer calls them. */
const orderedAttributes = (shape: ComponentShape): Attribute[] =>
  shape.attributeOrder
    .map(reference => shape.attributes[reference])
    .filter((attribute): attribute is Attribute => attribute !== undefined)

interface ParameterLanguage {
  typeOf: (type: AttributeType) => string
  noteOf?: (type: AttributeType) => string | undefined
  reservedWords: ReadonlySet<string>
}

interface Parameter {
  declaration: string
  note?: string
}

interface Parameters {
  declarations: Parameter[]
  diagnostics: Diagnostic[]
}

interface ParameterRefusal {
  applies: (name: string, declared: ReadonlySet<string>, reservedWords: ReadonlySet<string>) => boolean
  rule: 'unnameable-attribute' | 'reserved-parameter-name' | 'colliding-attribute-names'
  message: (name: string) => string
}

// COMPONENTS.CODE-3, COMPONENTS.D-30
const PARAMETER_REFUSALS: ParameterRefusal[] = [
  {
    applies: name => propNameIssue(name) === 'missing',
    rule: 'unnameable-attribute',
    message: () => 'One attribute has no prop name yet. Set one in the registrar, and it becomes a parameter.'
  },
  {
    applies: name => propNameIssue(name) === 'invalid',
    rule: 'unnameable-attribute',
    message: name =>
      `The prop name "${name}" cannot be a parameter name. A prop name must start with an ASCII letter and ` +
      'contain only ASCII letters, digits, or underscores.'
  },
  {
    applies: name => propNameIssue(name) === 'reserved' || name === BRIDGE || name === DOM,
    rule: 'reserved-parameter-name',
    message: name => `The prop name "${name}" is reserved and cannot name a parameter. Choose another prop name.`
  },
  {
    applies: (name, _declared, reservedWords) => reservedWords.has(name),
    rule: 'reserved-parameter-name',
    message: name =>
      `The prop name "${name}" is a reserved word in TypeScript and cannot name a parameter. Choose another prop name.`
  },
  {
    applies: (name, declared) => declared.has(name),
    rule: 'colliding-attribute-names',
    message: name => `More than one attribute has the prop name "${name}". Each attribute must have a unique prop name.`
  }
]

const refusalOf = (
  name: string, declared: ReadonlySet<string>, reservedWords: ReadonlySet<string>
): Diagnostic | undefined => {
  const refusal = PARAMETER_REFUSALS.find(candidate => candidate.applies(name, declared, reservedWords))
  if (refusal === undefined) return undefined
  return { type: 'language-rule', severity: 'fatal', rule: refusal.rule, message: refusal.message(name) }
}

const parameterOf = (attribute: Attribute, language: ParameterLanguage): Parameter => ({
  declaration: `  ${attribute.name}: ${language.typeOf(attribute.type)}`,
  note: language.noteOf?.(attribute.type)
})

const parametersOf = (shape: ComponentShape, language: ParameterLanguage): Parameters => {
  const diagnostics: Diagnostic[] = []
  const declared = new Set<string>()
  const declarations: Parameter[] = []

  for (const attribute of orderedAttributes(shape)) {
    const refusal = refusalOf(attribute.name, declared, language.reservedWords)
    if (refusal !== undefined) {
      diagnostics.push(refusal)
      continue
    }
    declared.add(attribute.name)
    declarations.push(parameterOf(attribute, language))
  }

  return { declarations, diagnostics }
}

interface Assembly {
  source: string
  /**
   * How many lines the emitted prologue occupies.
   *
   * The author's body starts on the next line, so a fault the compiler reports on line *n* of this
   * source is on line *n* minus this in the editor. Returned rather than kept private because
   * mapping a diagnostic back is the difference between an error an author can act on and one that
   * points at a line they never wrote.
   */
  prologueLines: number
}

interface Signature {
  text: string
  diagnostics: Diagnostic[]
}

type Assembled = Assembly & { diagnostics: Diagnostic[] }

/** The entry function's name, fixed so that a component's own name never has to be an identifier. */
const ENTRY_FUNCTION = 'component'

/**
 * Where the capability parameter sits in the emitted signature.
 *
 *     attributes (positional, from attributeOrder)          passthrough
 *     ├─────────────────────────────────────────┤           ├─────────┤
 *     component(heading, body, cards,            ...        , passthrough)
 *
 * **Last, and always present.** Last because the attributes ahead of it are addressed by position,
 * so putting it first would shift every one of them. Always present because the alternative is every
 * author writing a presence check for something the SDK always supplies.
 *
 * The name itself is shared with the registrar, which refuses an attribute that would collide.
 */
const PASSTHROUGH = PASSTHROUGH_PARAMETER

/**
 * The parameter a component builds its nodes with.
 *
 * **This adapter's, not the contract's.** A component built for `web-esmodule` builds a DOM, and one
 * built for `wasm` has none, so putting this name in the shared vocabulary would have claimed a DOM on
 * every platform.
 */
const DOM = 'dom'

/**
 * The raw network call the consumer supplies, and what the author actually uses.
 *
 * Two names because the check has to be inside the artifact. `NET` is whatever the SDK passes;
 * `bridge` is built from it in the signature itself, by a function the compiler appends, holding an
 * allowlist the CMS signed. An author reaches only the second.
 *
 * A **parameter with a default** rather than a `const` at the top of the body: a body declaring its
 * own `bridge` would collide with an injected binding, and a collision inside emitted code is a
 * syntax error rather than something anyone can be told about.
 */
const NET = '__genoaNet'
const BRIDGE = 'bridge'

/** The names an attribute may not take, in the order they are emitted after the attributes. */
const RESERVED_PARAMETER_NAMES = [NET, BRIDGE, DOM, PASSTHROUGH]

/** What a consumer may put in it is the consumer's decision, so the type says only that it is an object. */
const PASSTHROUGH_DECLARATION = `  ${PASSTHROUGH}: Record<string, unknown> = {}`

/**
 * The constructors a component builds its nodes with.
 *
 * Named rather than typed as the DOM's own factories, because what a component receives is bound to a
 * document with no browsing context — the same calls, reaching nothing.
 */
const DOM_DECLARATION =
  `  ${DOM}: { element: (tag: string) => Element, text: (value: string) => Text, ` +
  'fragment: () => DocumentFragment }'

/** What the consumer hands over for the bridge to be built from. */
const NET_DECLARATION = `  ${NET}: (url: string, init?: unknown) => Promise<unknown>`

/**
 * The bridge, built where the artifact can hold the rule.
 *
 * The default is evaluated by the component itself, from a function the compiler appends and a list
 * it compiles in — so a consumer passing nothing here gets the checked bridge, which is the point.
 */
const BRIDGE_DECLARATION =
  `  ${BRIDGE}: { fetch: (url: string, init?: unknown) => Promise<unknown> } = ` +
  `${BRIDGE_FACTORY}(${NET})`

/** Everything after the attributes, in the order a consumer passes them. */
const RESERVED_DECLARATIONS =
  `${NET_DECLARATION},\n${BRIDGE_DECLARATION},\n${DOM_DECLARATION},\n${PASSTHROUGH_DECLARATION}`

/**
 * The declaration a body is wrapped in.
 *
 * The single source of both the assembled module and the preview the editor shows, so the two
 * cannot disagree about what an author is writing against.
 */
const WEB: ParameterLanguage = { typeOf: runtimeType, reservedWords: RESERVED }

const signatureOf = (shape: ComponentShape): Signature => {
  const parameters = parametersOf(shape, WEB)
  const declarations = [...parameters.declarations.map(one => one.declaration), RESERVED_DECLARATIONS].join(',\n')

  return {
    text: `export default function ${ENTRY_FUNCTION} (\n${declarations}\n) {`,
    diagnostics: parameters.diagnostics
  }
}

const assembled = (body: string, { text, diagnostics }: Signature): Assembled => ({
  source: `${text}\n${body}\n}\n`,
  prologueLines: text.split('\n').length,
  diagnostics
})

const assemble = (body: string, shape: ComponentShape): Assembled => assembled(body, signatureOf(shape))

export {
  ENTRY_FUNCTION,
  PASSTHROUGH,
  DOM,
  BRIDGE,
  NET,
  RESERVED_PARAMETER_NAMES,
  RESERVED,
  assemble,
  assembled,
  orderedAttributes,
  parametersOf,
  signatureOf,
  runtimeType
}
export type { Assembly, Assembled, Parameter, ParameterLanguage, Signature }
