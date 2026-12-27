import type { Parsed } from './requests'

type Json = Record<string, Parsed>

const LINK_ITEMS = {
  type: 'object',
  properties: { isExternal: { type: 'boolean' }, url: { type: ['string', 'null'] }, compositionName: { type: ['string', 'null'] } },
  required: ['isExternal']
}

const STORAGE_RESOURCE_ITEMS = {
  type: 'object',
  properties: { bucket: { type: 'string' }, name: { type: 'string' } },
  required: ['bucket', 'name']
}

const documentReferenceItems = (accepted?: string[]) => ({
  type: 'object',
  properties: {
    collection: accepted === undefined ? { type: 'string', minLength: 1 } : { type: 'string', minLength: 1, enum: accepted },
    id: { type: 'string', minLength: 1 }
  },
  required: ['collection', 'id'],
  additionalProperties: false
})

const schemaBase = (title: string) => ({ title, description: '', required: false })

/** A COMPONENTS.CATALOG-3 attribute of each type, valid under COMPONENTS.CATALOG-4. */
const attribute = {
  boolean: (uid: string, title: string, constraints: Json = {}) =>
    ({ uid, name: title, type: 'boolean', schema: { type: 'boolean', ...schemaBase(title), ...constraints } }),
  number: (uid: string, title: string, constraints: Json = {}) =>
    ({ uid, name: title, type: 'number', schema: { type: 'number', ...schemaBase(title), ...constraints } }),
  string: (uid: string, title: string, constraints: Json = {}, type = 'string') =>
    ({ uid, name: title, type, schema: { type: 'string', ...schemaBase(title), ...constraints } }),
  link: (uid: string, title: string, constraints: Json = {}) =>
    ({ uid, name: title, type: 'link', schema: { type: 'array', ...schemaBase(title), items: LINK_ITEMS, ...constraints } }),
  storageResource: (uid: string, title: string, constraints: Json = {}) =>
    ({ uid, name: title, type: 'storageResource', schema: { type: 'array', ...schemaBase(title), items: STORAGE_RESOURCE_ITEMS, ...constraints } }),
  documentReference: (uid: string, title: string, { enum: accepted, ...constraints }: Json = {}) =>
    ({ uid, name: title, type: 'documentReference', schema: { type: 'array', ...schemaBase(title), items: documentReferenceItems(accepted), uniqueItems: true, ...constraints } }),
  components: (uid: string, title: string, accepted?: string[], constraints: Json = {}) =>
    ({
      uid,
      name: title,
      type: 'components',
      schema: { type: 'array', ...schemaBase(title), items: accepted === undefined ? { type: 'string' } : { type: 'string', enum: accepted }, ...constraints }
    })
}

function header (uid: string, name: string, attributes: Json[] = [], type: 'prebuilt' | 'dynamic' = 'prebuilt'): Json {
  return {
    uid,
    type,
    name,
    attributes: Object.fromEntries(attributes.map(item => [item.uid, item])),
    attributeOrder: attributes.map(item => item.uid)
  }
}

function emptyValue (item: Json): unknown {
  if (item.schema.default) return item.schema.default
  if (item.type === 'boolean') return false
  if (item.type === 'number') return 0
  if (['link', 'storageResource', 'documentReference', 'components'].includes(item.type)) return []
  return ''
}

/** A COMPONENTS.COMPOSITION-1 node of a stored header, its values as COMPONENTS.COMPOSITION-2 creates them unless given. */
function node (uid: string, of: Json, values: Json = {}): Json {
  return {
    uid,
    entryReference: of.uid,
    data: Object.fromEntries(of.attributeOrder.map((key: string) => {
      const item = of.attributes[key]
      return [key, { uid: key, name: item.schema.title, type: item.type, value: key in values ? values[key] : emptyValue(item) }]
    }))
  }
}

function compositionEntry (name: string, root: string, nodes: Json[]): Json {
  return {
    name,
    previewURL: '',
    contents: { nodes: Object.fromEntries(nodes.map(item => [item.uid, item])), rootNodeUid: root },
    history: [],
    future: [],
    lastModified: new Date(0).toISOString()
  }
}

export { attribute, header, node, compositionEntry }
