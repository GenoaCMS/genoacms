import type { AuthContext } from '#lib/script/authorization/context.js'
import * as collections from './collections.server'
import * as components from './components.server'
import * as compositions from './compositions.server'
import * as storage from './storage.server'

type JsonSchema = Record<string, unknown>

interface Tool {
  name: string
  description: string
  inputSchema: JsonSchema
  handler: (context: AuthContext, args: Record<string, unknown>) => Promise<unknown>
}

const text = { type: 'string' }
const identifier = { type: 'string', minLength: 1 }
const version = { type: 'string', description: 'The version returned by the read that this change is based on.' }
const language = { ...identifier, description: 'The language of a dynamic component; needed when several are configured.' }
const targets = { type: 'array', items: identifier, uniqueItems: true, description: 'The platforms of a dynamic component; the first one of its language when absent.' }
const position = { type: 'integer', minimum: 0, description: '0-based; the end when absent.' }

const object = (properties: JsonSchema, required: string[]): JsonSchema =>
  ({ type: 'object', properties, required, additionalProperties: false })

const condition = object({
  field: identifier,
  operator: { enum: ['==', '!=', '<', '<=', '>', '>='] },
  value: { type: ['string', 'number', 'boolean', 'null'] }
}, ['field', 'operator', 'value'])

const ATTRIBUTE_TYPES = ['boolean', 'number', 'string', 'text', 'markdown', 'link', 'storageResource', 'documentReference', 'components']

const attributeInput = object({
  uid: { ...identifier, description: 'Keeps the attribute and its values on compositions; omit for a new attribute.' },
  name: { type: 'string', description: 'Prop name (COMPONENTS.CATALOG-15); empty string allowed on save.' },
  type: { enum: ATTRIBUTE_TYPES },
  schema: { type: 'object', description: 'The meta-schema of the attribute, with title, description and required.' }
}, ['name', 'type', 'schema'])

const tool = (name: string, description: string, inputSchema: JsonSchema, handler: Tool['handler']): Tool =>
  ({ name, description, inputSchema, handler })

/** The 36 tools of AGENT.TOOL-2 to AGENT.TOOL-15, AGENT.TOOL-30, AGENT.TOOL-31 and AGENT.TOOL-18 to AGENT.TOOL-28. */
const toolRegistry: Tool[] = [
  tool('list_components', 'Lists the components with their publication.', object({}, []), components.listComponents),
  tool('get_component', 'Reads a component with its attributes in order, its publication and its version.', object({ uid: identifier }, ['uid']), components.getComponent),
  tool('create_component', 'Registers a component.', object({ name: identifier, type: { enum: ['prebuilt', 'dynamic'] }, language, targets }, ['name', 'type']), components.createComponent),
  tool('update_component', 'Saves a component\'s name and its attributes, an ordered list.',
    object({ uid: identifier, version, name: identifier, attributes: { type: 'array', items: attributeInput } }, ['uid', 'version', 'name', 'attributes']), components.updateComponent),
  tool('get_component_source', 'Reads the source of a dynamic component with its signature and version.', object({ uid: identifier }, ['uid']), components.getComponentSource),
  tool('save_component_source', 'Saves the body of one target of a dynamic component, adding the target when the component lacks it.',
    object({ uid: identifier, version, target: identifier, body: text }, ['uid', 'version', 'target', 'body']), components.saveComponentSource),
  tool('remove_component_target', 'Removes a target of a dynamic component, with its body.',
    object({ uid: identifier, version, target: identifier }, ['uid', 'version', 'target']), components.removeComponentTarget),
  tool('publish_component', 'Publishes a component.', object({ uid: identifier, note: text }, ['uid', 'note']), components.publishComponent),
  tool('delete_component', 'Deletes a component that no published composition pins.', object({ uid: identifier }, ['uid']), components.deleteComponent),
  tool('list_compositions', 'Lists the compositions.', object({}, []), compositions.listCompositions),
  tool('get_composition', 'Reads a composition: its reachable nodes, their values in attribute order, and its version.', object({ name: identifier }, ['name']), compositions.getComposition),
  tool('create_composition', 'Creates a composition whose root is a new node of a published component.', object({ name: identifier, component: identifier }, ['name', 'component']), compositions.createComposition),
  tool('add_node', 'Adds a node of a published component to a slot of a node.',
    object({ composition: identifier, version, parent: identifier, slot: identifier, component: identifier, position }, ['composition', 'version', 'parent', 'slot', 'component']), compositions.addNode),
  tool('set_values', 'Sets values of a node, by attribute uid.', object({ composition: identifier, version, node: identifier, values: { type: 'object' } }, ['composition', 'version', 'node', 'values']), compositions.setValues),
  tool('move_node', 'Moves a node into a slot of a node.',
    object({ composition: identifier, version, node: identifier, parent: identifier, slot: identifier, position }, ['composition', 'version', 'node', 'parent', 'slot']), compositions.moveNode),
  tool('remove_node', 'Removes a node and every node below it.', object({ composition: identifier, version, node: identifier }, ['composition', 'version', 'node']), compositions.removeNode),
  tool('set_preview_url', 'Sets the preview URL of a composition.', object({ composition: identifier, version, url: text }, ['composition', 'version', 'url']), compositions.setPreviewUrl),
  tool('set_webhook_urls', 'Sets the webhook URLs of a composition.', object({ composition: identifier, version, urls: { type: 'array', items: text } }, ['composition', 'version', 'urls']), compositions.setWebhookUrls),
  tool('build_composition', 'Builds the stored composition into its signed tree.', object({ composition: identifier }, ['composition']), compositions.buildComposition),
  tool('delete_composition', 'Deletes a composition and its built tree.', object({ composition: identifier }, ['composition']), compositions.deleteComposition),
  tool('list_collections', 'Lists the collections you hold a grant on.', object({}, []), collections.listCollections),
  tool('get_collection', 'Reads a collection\'s schema and primary key.', object({ collection: identifier }, ['collection']), collections.getCollection),
  tool('list_documents', 'Lists one page of a collection\'s documents, filtered by conditions on top-level fields; pass next back as pageToken.',
    object({ collection: identifier, where: { type: 'array', items: condition }, limit: { type: 'integer', minimum: 1, maximum: 200 }, pageToken: identifier }, ['collection']), collections.listDocuments),
  tool('get_document', 'Reads a document.', object({ collection: identifier, id: identifier }, ['collection', 'id']), collections.getDocument),
  tool('create_document', 'Creates a document, validated against the schema.', object({ collection: identifier, data: { type: 'object' } }, ['collection', 'data']), collections.createDocument),
  tool('update_document', 'Sets the given top-level fields of a document; the later save wins.',
    object({ collection: identifier, id: identifier, data: { type: 'object' } }, ['collection', 'id', 'data']), collections.updateDocument),
  tool('delete_document', 'Deletes a document.', object({ collection: identifier, id: identifier }, ['collection', 'id']), collections.deleteDocument),
  tool('list_buckets', 'Lists the buckets you hold a grant on.', object({}, []), storage.listBuckets),
  tool('list_directory', 'Lists one page of a directory.',
    object({ bucket: identifier, path: text, pageToken: identifier, limit: { type: 'integer', minimum: 1 } }, ['bucket']), storage.listDirectory),
  tool('get_object', 'Returns a signed URL to fetch an object\'s contents from, valid for an hour.', object({ bucket: identifier, name: identifier }, ['bucket', 'name']), storage.getObject),
  tool('upload_object', 'Stores an object of at most 4 MiB, as UTF-8 text or base64; refuses to replace one unless overwrite is true.',
    object({ bucket: identifier, name: identifier, content: text, encoding: { enum: ['utf8', 'base64'] }, overwrite: { type: 'boolean' } }, ['bucket', 'name', 'content']), storage.uploadObject),
  tool('move_object', 'Moves an object within its bucket; refuses to replace one unless overwrite is true.', object({ bucket: identifier, name: identifier, destination: identifier, overwrite: { type: 'boolean' } }, ['bucket', 'name', 'destination']), storage.moveObject),
  tool('delete_object', 'Deletes an object.', object({ bucket: identifier, name: identifier }, ['bucket', 'name']), storage.deleteObject),
  tool('create_directory', 'Creates a directory.', object({ bucket: identifier, path: text }, ['bucket', 'path']), storage.createDirectory),
  tool('move_directory', 'Moves everything under a directory; refuses a destination that holds anything unless overwrite is true.', object({ bucket: identifier, path: text, destination: text, overwrite: { type: 'boolean' } }, ['bucket', 'path', 'destination']), storage.moveDirectory),
  tool('delete_directory', 'Deletes everything under a directory.', object({ bucket: identifier, path: text }, ['bucket', 'path']), storage.deleteDirectory)
]

export { toolRegistry }
export type { Tool, JsonSchema }
