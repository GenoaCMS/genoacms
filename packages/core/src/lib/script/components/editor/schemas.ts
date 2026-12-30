import type { Schema } from '@exodus/schemasafe'

/**
 * Creating a component.
 *
 * The name is **not** constrained to an identifier. It used to be, because it was the function the
 * component's source had to declare, so a name a source file could not name was a component nobody
 * could ever publish. The CMS emits that function under a fixed name of its own now, and a
 * component's name is a label a person reads.
 */
const componentCreationSchema: Schema = {
  type: 'object',
  properties: {
    name: { type: 'string', minLength: 1 }
  },
  required: ['name']
}

const componentDeletionSchema: Schema = {
  type: 'object',
  properties: {
    uid: { type: 'string', format: 'uuid' },
    name: { type: 'string' }
  },
  required: ['uid', 'name']
}

const componentSchema: Schema = {
  type: 'object',
  properties: {
    uid: { type: 'string', format: 'uuid' },
    name: { type: 'string' }
  },
  required: ['uid', 'name']
}

const sourceMembers: Record<string, Schema> = {
  body: { type: 'string' },
  publishedBody: { type: 'string' },
  publishedSignature: { type: 'string' }
}

const sourceMemberNames = ['body', 'publishedBody', 'publishedSignature']

const definitionMembers: Record<string, Schema> = {
  uid: { type: 'string', format: 'uuid' },
  language: { type: 'string' }
}

// COMPONENTS.CODE-1
const componentDefinitionSchema: Schema = {
  type: 'object',
  properties: {
    ...definitionMembers,
    targets: {
      type: 'object',
      minProperties: 1,
      additionalProperties: { type: 'object', properties: sourceMembers, required: sourceMemberNames }
    }
  },
  required: ['uid', 'language', 'targets']
}

// COMPONENTS.CODE-8
const definitionFromBeforeSchema: Schema = {
  type: 'object',
  properties: { ...definitionMembers, ...sourceMembers },
  required: ['uid', 'language', ...sourceMemberNames]
}

const componentCodeChangeSchema: Schema = {
  type: 'object',
  properties: {
    uid: { type: 'string', format: 'uuid' },
    body: { type: 'string' }
  },
  required: ['uid', 'body']
}

export {
  componentCreationSchema,
  componentDeletionSchema,
  componentSchema,
  componentDefinitionSchema,
  definitionFromBeforeSchema,
  componentCodeChangeSchema
}
