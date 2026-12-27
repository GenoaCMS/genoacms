import type { Schema } from '@exodus/schemasafe'

const booleanValueSchema: Schema = {
  type: 'boolean'
}

const numberValueSchema: Schema = {
  type: 'number'
}

const stringValueSchema: Schema = {
  type: 'string'
}

const textValueSchema: Schema = stringValueSchema
const markdownValueSchema: Schema = stringValueSchema

const linkValueSchema: Schema = {
  type: 'object',
  properties: {
    isExternal: { type: 'boolean' },
    url: { type: ['string', 'null'] },
    compositionName: { type: ['string', 'null'] }
  },
  required: ['isExternal']
}

const storageResourceValueSchema: Schema = {
  type: 'object',
  properties: {
    bucket: { type: 'string' },
    name: { type: 'string' }
  },
  required: ['bucket', 'name']
}

const documentReferenceValueSchema = {
  type: 'object',
  properties: {
    collection: { type: 'string', minLength: 1 },
    id: { type: 'string', minLength: 1 }
  },
  required: ['collection', 'id'],
  additionalProperties: false
} satisfies Schema

const componentsValueSchema: Schema = {
  type: 'array',
  items: {
    type: 'string',
    enum: []
  }
}

export {
  booleanValueSchema,
  numberValueSchema,
  stringValueSchema,
  textValueSchema,
  markdownValueSchema,
  linkValueSchema,
  storageResourceValueSchema,
  documentReferenceValueSchema,
  componentsValueSchema
}
