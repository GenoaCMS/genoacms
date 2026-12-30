import type { AttributeType } from '@genoacms/internal/attributes'
import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import { ENTRY_FUNCTION, PASSTHROUGH, RESERVED, parametersOf } from '../emit.js'
import type { Parameter, ParameterLanguage, Signature } from '../emit.js'

// WASM.MODULE-2
const wasmType = (type: AttributeType): string => {
  switch (type) {
    case 'boolean': return 'bool'
    case 'number': return 'f64'
    case 'string':
    case 'text':
    case 'markdown':
      return 'string'
    case 'link':
    case 'storageResource':
      return 'string[]'
    case 'documentReference': return 'DocumentReference[]'
    case 'components': return 'Uint8Array[]'
  }
}

const noteOf = (type: AttributeType): string | undefined =>
  type === 'documentReference' ? '// { collection: string, id: string }' : undefined

const WASM: ParameterLanguage = { typeOf: wasmType, noteOf, reservedWords: new Set([...RESERVED, 'of']) }

const followed = ({ declaration, note }: Parameter): string =>
  note === undefined ? `${declaration},` : `${declaration},   ${note}`

// WASM.SOURCE-1
const signatureOf = (shape: ComponentShape): Signature => {
  const { declarations, diagnostics } = parametersOf(shape, WASM)
  const lines = [...declarations.map(followed), `  ${PASSTHROUGH}: Uint8Array`]

  return {
    text: `export default function ${ENTRY_FUNCTION} (\n${lines.join('\n')}\n): Uint8Array {`,
    diagnostics
  }
}

export { signatureOf }
