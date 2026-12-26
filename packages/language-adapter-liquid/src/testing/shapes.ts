import type { Attribute, AttributeType, ComponentHeaderAttributes } from '@genoacms/internal/attributes'
import type { ComponentShape } from '@genoacms/internal/languageAdapter'

export interface Limits { minimum?: number, maximum?: number }

export interface Variable {
  name: string
  type: AttributeType
  value?: unknown
  limits?: Limits
  children?: string[]
}

export const variable = (name: string, type: AttributeType, value?: unknown): Variable => ({ name, type, value })

export const string = (name: string, value: string = ''): Variable => variable(name, 'string', value)

export const boolean = (name: string, value: boolean = false): Variable => variable(name, 'boolean', value)

export const number = (name: string, value: number = 0, limits: Limits = {}): Variable =>
  ({ ...variable(name, 'number', value), limits })

export const markdown = (name: string, value: string = ''): Variable => variable(name, 'markdown', value)

export const slot = (name: string, ...children: string[]): Variable => ({ name, type: 'components', children })

const attributeOf = (declared: Variable, uid: string): Attribute => ({
  uid,
  name: declared.name,
  type: declared.type,
  schema: { title: `The ${declared.name}`, description: '', required: false, ...declared.limits }
} as unknown as Attribute)

// LIQUID.ADAPTER-2
export const shapeOf = (variables: Variable[]): ComponentShape => {
  const ordered = variables.map((declared, index) => attributeOf(declared, `attribute-${index}`))
  const attributes: ComponentHeaderAttributes = {}
  for (const attribute of [...ordered].reverse()) attributes[attribute.uid] = attribute
  return { attributes, attributeOrder: ordered.map(attribute => attribute.uid) }
}
