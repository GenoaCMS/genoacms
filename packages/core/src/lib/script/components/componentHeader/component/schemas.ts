import type { Schema } from '@exodus/schemasafe'
import { linkValueSchema, storageResourceValueSchema, documentReferenceValueSchema } from '../attribute/schemas'
import type { ComponentHeader } from './types'

const booleanMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'boolean' },
    title: { type: 'string' },
    description: { type: 'string' },
    required: { type: 'boolean' },
    default: { type: 'boolean' }
  },
  required: ['type', 'title', 'description', 'required']
}

const numberMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'number' },
    title: { type: 'string' },
    description: { type: 'string' },
    minimum: { type: 'number' },
    maximum: { type: 'number' },
    multipleOf: { type: 'number', exclusiveMinimum: 0 },
    decimalPlaces: { type: 'number' },
    required: { type: 'boolean' },
    default: { type: 'number' }
  },
  required: ['type', 'title', 'description', 'required']
}

const stringMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'string' },
    title: { type: 'string' },
    description: { type: 'string', default: '' },
    minLength: { type: 'number' },
    maxLength: { type: 'number' },
    pattern: { type: 'string', default: '' },
    format: { type: 'string', default: '' },
    required: { type: 'boolean' },
    default: { type: 'string', default: '' }
  },
  required: ['type', 'title']
}

const linkMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'object' },
    properties: {
      type: 'object',
      properties: {
        isExternal: {
          type: 'object',
          properties: { type: { type: 'string', const: 'boolean' } },
          required: ['type']
        },
        url: {
          type: 'object',
          properties: {
            type: {
              type: 'array',
              items: {
                type: 'string',
                enum: ['string', 'null']
              }
            }
          },
          required: ['type']
        },
        compositionName: {
          type: 'object',
          properties: {
            type: {
              type: 'array',
              items: {
                type: 'string',
                enum: ['string', 'null']
              }
            }
          },
          required: ['type']
        }
      }
    },
    required: {
      type: 'array',
      items: { type: 'string' }
    }
  },
  required: ['type', 'properties', 'required']
}

const linksMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'array' },
    title: { type: 'string' },
    description: { type: 'string' },
    items: linkMetaSchema,
    default: { type: 'array', items: linkValueSchema },
    minItems: { type: 'number' },
    maxItems: { type: 'number' },
    required: { type: 'boolean' }
  },
  required: ['type', 'title']
}

const storageResourceMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'object' },
    properties: {
      type: 'object',
      properties: {
        bucket: {
          type: 'object',
          properties: { type: { type: 'string', const: 'string' } },
          required: ['type']
        },
        name: {
          type: 'object',
          properties: { type: { type: 'string', const: 'string' } },
          required: ['type']
        }
      }
    },
    required: {
      type: 'array',
      items: { type: 'string', enum: ['bucket', 'name'] }
    }
  },
  required: ['type', 'properties', 'required']
}

const storageResourcesMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'array' },
    title: { type: 'string' },
    description: { type: 'string' },
    items: storageResourceMetaSchema,
    default: { type: 'array', items: storageResourceValueSchema },
    minItems: { type: 'number' },
    maxItems: { type: 'number' },
    required: { type: 'boolean' }
  },
  required: ['type', 'title']
}

const acceptedCollectionsSchema: Schema = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
  minItems: 1,
  uniqueItems: true
}

const documentReferenceItemsMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'object' },
    properties: {
      type: 'object',
      additionalProperties: false,
      properties: {
        collection: {
          type: 'object',
          additionalProperties: false,
          properties: {
            type: { type: 'string', const: documentReferenceValueSchema.properties.collection.type },
            minLength: { type: 'number', const: documentReferenceValueSchema.properties.collection.minLength },
            enum: acceptedCollectionsSchema
          },
          required: ['type', 'minLength']
        },
        id: {
          type: 'object',
          additionalProperties: false,
          properties: {
            type: { type: 'string', const: documentReferenceValueSchema.properties.id.type },
            minLength: { type: 'number', const: documentReferenceValueSchema.properties.id.minLength }
          },
          required: ['type', 'minLength']
        }
      },
      required: ['collection', 'id']
    },
    required: { type: 'array', const: documentReferenceValueSchema.required },
    additionalProperties: { type: 'boolean', const: documentReferenceValueSchema.additionalProperties }
  },
  required: ['type', 'properties', 'required', 'additionalProperties']
}

// COMPONENTS.CATALOG-13
const documentReferenceMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'array' },
    title: { type: 'string' },
    description: { type: 'string' },
    required: { type: 'boolean' },
    items: documentReferenceItemsMetaSchema,
    uniqueItems: { type: 'boolean', const: true },
    minItems: { type: 'number' },
    maxItems: { type: 'number' }
  },
  required: ['type', 'title', 'description', 'required', 'items', 'uniqueItems']
}

const componentsAttributeMetaSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', const: 'array' },
    title: { type: 'string' },
    description: { type: 'string' },
    items: {
      type: 'object',
      properties: {
        type: { type: 'string', const: 'string' },
        enum: { type: 'array', items: { type: 'string' } }
      },
      required: ['type']
    },
    default: { type: 'array' },
    minItems: { type: 'number' },
    maxItems: { type: 'number' },
    required: { type: 'boolean' }
  },
  required: ['type', 'title', 'items', 'required']
}

const booleanAttributeSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    type: { type: 'string', const: 'boolean' },
    schema: booleanMetaSchema
  },
  required: ['uid', 'name', 'type', 'schema']
}

const numberAttributeSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    type: { type: 'string', const: 'number' },
    schema: numberMetaSchema
  },
  required: ['uid', 'name', 'type', 'schema']
}

const stringAttributeSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    type: { type: 'string', const: 'string' },
    schema: stringMetaSchema
  },
  required: ['uid', 'name', 'type', 'schema']
}

const textAttributeSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    type: { type: 'string', const: 'text' },
    schema: stringMetaSchema
  },
  required: ['uid', 'name', 'type', 'schema']
}

const markdownAttributeSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    type: { type: 'string', const: 'markdown' },
    schema: stringMetaSchema
  },
  required: ['uid', 'name', 'type', 'schema']
}

const linkAttributeSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    type: { type: 'string', const: 'link' },
    schema: linksMetaSchema
  },
  required: ['uid', 'name', 'type', 'schema']
}

const storageResourceAttributeSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    type: {
      type: 'string',
      const: 'storageResource'
    },
    schema: storageResourcesMetaSchema
  },
  required: ['uid', 'name', 'type', 'schema']
}

const documentReferenceAttributeSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    type: {
      type: 'string',
      const: 'documentReference'
    },
    schema: documentReferenceMetaSchema
  },
  required: ['uid', 'name', 'type', 'schema']
}

const componentsAttributeSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    type: {
      type: 'string',
      const: 'components'
    },
    schema: componentsAttributeMetaSchema
  },
  required: ['uid', 'name', 'type', 'schema']
}

const componentHeaderAttributesSchema: Schema = {
  type: 'object',
  // Keyed by attribute uid, so `additionalProperties` is the value schema here rather than a guard;
  // `false` would reject every attribute. The guard sits on each attribute object instead.
  additionalProperties: {
    oneOf: [
      booleanAttributeSchema,
      numberAttributeSchema,
      stringAttributeSchema,
      textAttributeSchema,
      markdownAttributeSchema,
      linkAttributeSchema,
      storageResourceAttributeSchema,
      documentReferenceAttributeSchema,
      componentsAttributeSchema
    ]
  },
  required: []
}

const componentHeaderSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uid: { type: 'string' },
    name: { type: 'string' },
    // Declared because ComponentHeader declares them. Both were always written and neither was ever
    // described here; additionalProperties: false is what turned that from invisible into a failure.
    type: { type: 'string', enum: ['prebuilt', 'dynamic'] },
    attributeOrder: { type: 'array', items: { type: 'string' } },
    attributes: componentHeaderAttributesSchema
  },
  required: ['uid', 'name', 'type', 'attributes', 'attributeOrder']
}

const hasKeyedUid = (header: ComponentHeader): boolean =>
  Object.entries(header.attributes).every(([key, attribute]) => attribute.uid === key)

const listsEveryAttributeOnce = (header: ComponentHeader): boolean => {
  const order = header.attributeOrder
  return order.length === Object.keys(header.attributes).length &&
    new Set(order).size === order.length &&
    order.every(uid => Object.hasOwn(header.attributes, uid))
}

// COMPONENTS.CATALOG-4
const isHeaderConsistent = (header: ComponentHeader): boolean =>
  hasKeyedUid(header) && listsEveryAttributeOnce(header)

const creationName: Schema = {
  type: 'string',
  minLength: 1
}

// COMPONENTS.CATALOG-6
const componentHeaderCreationSchema: Schema = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: creationName,
        type: { type: 'string', const: 'prebuilt' }
      },
      required: ['name', 'type']
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: creationName,
        type: { type: 'string', const: 'dynamic' },
        language: { type: 'string', minLength: 1 },
        // COMPONENTS.CATALOG-6
        targets: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true }
      },
      required: ['name', 'type']
    }
  ]
}

export {
  linksMetaSchema,
  storageResourcesMetaSchema,
  booleanAttributeSchema,
  numberAttributeSchema,
  stringAttributeSchema,
  textAttributeSchema,
  markdownAttributeSchema,
  isHeaderConsistent,
  linkAttributeSchema,
  storageResourceAttributeSchema,
  documentReferenceAttributeSchema,
  componentsAttributeSchema,
  componentHeaderAttributesSchema,
  componentHeaderSchema,
  componentHeaderCreationSchema
}
