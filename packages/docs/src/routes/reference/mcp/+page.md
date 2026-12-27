---
title: MCP tools
---

The tools of the agent endpoint `POST /mcp`. How to declare an agent and connect a client is under
[AI agents](/guide/agents); this page lists what a connected agent can call.

Arguments marked *optional* may be left out; every other argument is required, and no tool accepts
an argument not listed. `version` is the value a read tool returned for the object being changed
(see [versions and conflicts](/guide/agents#versions-and-conflicts)). Each tool needs the permissions
of the operation it performs, checked by the same services as the screens. What a failed call answers is
under [results and errors](/guide/agents#results-and-errors).

## Components

| Tool | Purpose | Arguments | Returns | Permissions |
| :--- | :--- | :--- | :--- | :--- |
| `list_components` | Lists the catalog with each component's publication | none | `[{ uid, name, type, publication }]` | `components:read` |
| `get_component` | Reads a component's attributes in order, its publication and its version | `uid` | `{ uid, name, type, attributes, publication, version }` | `components:read` |
| `create_component` | Registers a component | `name`, `type` (`prebuilt` or `dynamic`), `language` (*optional*), `targets` (*optional*) | `{ uid, version }` | `components:register` |
| `update_component` | Saves a component's name and attributes | `uid`, `version`, `name`, `attributes` | `{ version }` | `components:modify` |
| `get_component_source` | Reads the body and signature of each target of a dynamic component | `uid` | `{ language, targets: [{ platform, body, signature }], platforms, version }` | `components:code` |
| `save_component_source` | Saves the body of one target, and adds the target when the component lacks it | `uid`, `version`, `target`, `body` | `{ version, signature }` | `components:code` |
| `remove_component_target` | Removes a target with its body; the last one is refused | `uid`, `version`, `target` | `{ version }` | `components:code` |
| `publish_component` | Publishes a component, with the agent as publisher | `uid`, `note` | `{ publicationId, publishedAt, warnings }` | `components:code` |
| `delete_component` | Deletes a component no published composition pins | `uid` | `{ deleted }` | `components:register` |

`publication` is `{ publicationId, publishedAt }`, or `null` for a component never published.

A **target** is a platform a dynamic component is written for, such as `web-esmodule`. `platforms` are those that can
still be added. `language` and `targets` are for a dynamic component alone: `language` is needed when several are
configured, and without `targets` a component gets the first platform of its language.

### `attributes`

`update_component` takes the component's attributes as an **ordered list**; the list's order is the
attributes' order. Each item is:

| Field | |
| :--- | :--- |
| `uid` | *optional*. Keeps the attribute, and its values on compositions; omit it for a new attribute. A `uid` the component does not have, or one given twice, fails with `components/unknown-attribute:` |
| `name` | *required*. The prop name: an ASCII letter followed by ASCII letters, digits or `_`, unique in the component and not reserved. `''` saves a draft, which cannot be published |
| `type` | one of `boolean`, `number`, `string`, `text`, `markdown`, `link`, `storageResource`, `documentReference`, `components` |
| `schema` | the attribute's meta-schema, an object with `title`, `description` and `required`; `title` is its label in the composition editor |

`get_component` returns the attributes in this same shape, so a read can be edited and saved back.
The component's `type` cannot change.

## Compositions

| Tool | Purpose | Arguments | Returns | Permissions |
| :--- | :--- | :--- | :--- | :--- |
| `list_compositions` | Lists the compositions | none | `[{ name, lastModified, built }]` | `compositions:read` |
| `get_composition` | Reads a composition's nodes, their values and its version | `name` | `{ name, previewURL, webhookURLs, root, nodes, version }`, `webhookURLs` only with `compositions:publish` | `compositions:read` |
| `create_composition` | Creates a composition whose root is a new node of a published component | `name`, `component` | `{ version }` | `compositions:read`, `compositions:structure_edit` |
| `add_node` | Adds a node of a published component to a slot of a node | `composition`, `version`, `parent`, `slot`, `component`, `position` (*optional*) | `{ node, version }` | `compositions:read`, `compositions:structure_edit` |
| `set_values` | Sets values of a node by attribute uid | `composition`, `version`, `node`, `values` | `{ version }` | `compositions:read`, `compositions:content_edit`, and `db:collection:read` on the collection of each added document reference |
| `move_node` | Moves a node into a slot of a node | `composition`, `version`, `node`, `parent`, `slot`, `position` (*optional*) | `{ version }` | `compositions:read`, `compositions:structure_edit` |
| `remove_node` | Removes a node and every node below it | `composition`, `version`, `node` | `{ version }` | `compositions:read`, `compositions:structure_edit` |
| `set_preview_url` | Sets the composition's preview URL | `composition`, `version`, `url` | `{ version }` | `compositions:read`, `compositions:content_edit` |
| `set_webhook_urls` | Sets the composition's [webhook](/guide/webhooks) URLs | `composition`, `version`, `urls` | `{ version }` | `compositions:read`, `compositions:publish` |
| `build_composition` | Builds the stored composition into its signed tree and tells its webhooks | `composition` | `{ built, webhooks }` | `compositions:read`, `compositions:content_edit`, `compositions:publish` |
| `delete_composition` | Deletes a composition and its built tree | `composition` | `{ deleted }` | `compositions:delete` |

- `component` is a component `uid`. A component without a publication cannot be used:
  `compositions/unpublished-component:`.
- `parent`, `node` and `slot` are a node's `uid` and the `uid` of one of its attributes of type
  `components`. `position` is 0-based; without it the node goes at the end.
- `values` maps attribute `uid`s to values. Each must match its attribute's type and meta-schema, or
  the call fails with `compositions/invalid-value:` and writes nothing. Attributes of type `components`
  change through `add_node`, `move_node` and `remove_node`, not `set_values`
  (`compositions/slot-not-a-value:`).
- `url` is empty, or an absolute `http:` or `https:` URL without a user name or password. Any other
  fails with `compositions/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`
  and writes nothing.
- `urls` is the whole list, at most 16 `https:` or `http:` URLs of origins the security policy lists
  (`compositions/too-many-webhook-urls:`, `compositions/duplicate-webhook-url:`, `compositions/invalid-webhook-url:`,
  `compositions/webhook-origin-not-allowed:`).
- `webhooks` is `{ delivered: [url], failed: [{ url, reason }] }`. A failed webhook does not fail the
  build.
- A composition name has 1 to 200 characters, none of them `/`, `\` or a control character, and is not `.`
  or `..` (`compositions/invalid-name:`). A name already taken fails with `compositions/exists:`.

### What `get_composition` returns

```ts
{
  name: string
  previewURL: string
  webhookURLs?: string[]             // only with compositions:publish
  root: string                       // the root node's uid
  nodes: Array<{                     // only nodes reachable from the root
    uid: string
    component: { uid: string, name: string }
    values: Array<{                  // in the component's attribute order
      uid: string, name: string, type: string,
      value: unknown                 // for a slot: the child node uids, in order
    }>
  }>
  version: string
}
```

## Collections

| Tool | Purpose | Arguments | Returns | Permissions |
| :--- | :--- | :--- | :--- | :--- |
| `list_collections` | Lists the collections you hold a grant on | none | `[{ name }]` | none |
| `get_collection` | Reads a collection's schema and primary key | `collection` | `{ name, primaryKey, schema }` | `db:collection:read` |
| `list_documents` | Lists one page of a collection's documents | `collection`, `where` (*optional*), `limit` (*optional*), `pageToken` (*optional*) | `{ documents: [{ id, data }], next }` | `db:collection:read` |
| `get_document` | Reads a document | `collection`, `id` | `{ id, data }` | `db:collection:read` |
| `create_document` | Creates a document, validated against the schema | `collection`, `data` | `{ id }` | `db:collection:read`, `db:collection:write` |
| `update_document` | Sets the given top-level fields of a document | `collection`, `id`, `data` | `{ id }` | `db:collection:read`, `db:collection:write` |
| `delete_document` | Deletes a document | `collection`, `id` | `{}` | `db:collection:read`, `db:collection:delete` |

- `list_documents` returns `limit` documents (1 to 200, 50 by default) and a `next` token while more
  remain; pass it back as `pageToken`. `where` is a list of conditions
  `{ field, operator, value }`, all of which must hold: `operator` is one of `==`, `!=`, `<`, `<=`,
  `>`, `>=`, and `value` a string, number, boolean or `null`. A condition on a field you may not read
  fails with `documents/unreadable-field:`.
- Documents carry only the fields you may read. The key field is part of `data` and cannot be set.
- A document that does not match the schema is refused with `documents/invalid: <path> <keyword>`,
  one pair per error, and nothing is written. Errors under a field you may not read are replaced by one
  `hidden fields`. An update is checked as it will be stored, together with
  the fields it keeps.
- `update_document` leaves fields not in `data` as they are and cannot remove one. The later save wins:
  nothing is checked against a version. A missing document fails with `documents/not-found:`.
  `delete_document` of a missing document is not an error.

## Storage

`bucket` is a bucket name. An object `name` is levels separated by `/`, none of them empty, `.` or `..`,
and does not end with `/`. A directory `path` is `''` for the root, or such a name followed by `/`;
anything else fails with `storage/invalid-name:`. A change under `.genoacms/` of the default bucket
fails with `storage/internal-read-only:`. A bucket the config does not have fails with
`bucket/not-found: <bucket>`, once the permission check has passed.

| Tool | Purpose | Arguments | Returns | Permissions |
| :--- | :--- | :--- | :--- | :--- |
| `list_buckets` | Lists the buckets you hold a grant on | none | `[{ name }]` | none |
| `list_directory` | Lists one page of a directory | `bucket`, `path` (*optional*), `pageToken` (*optional*), `limit` (*optional*) | `{ files: [{ name, size, lastModified }], directories, next }` | `storage:bucket:read` |
| `get_object` | Returns a signed URL to fetch an object from | `bucket`, `name` | `{ url, expiresAt }` | `storage:bucket:read` |
| `upload_object` | Stores an object | `bucket`, `name`, `content`, `encoding` (*optional*), `overwrite` (*optional*) | `{ name }` | `storage:bucket:write` |
| `move_object` | Moves an object within its bucket | `bucket`, `name`, `destination`, `overwrite` (*optional*) | `{}` | `storage:bucket:write` |
| `delete_object` | Deletes an object | `bucket`, `name` | `{}` | `storage:bucket:delete` |
| `create_directory` | Creates a directory | `bucket`, `path` | `{}` | `storage:bucket:write` |
| `move_directory` | Moves everything under a directory | `bucket`, `path`, `destination`, `overwrite` (*optional*) | `{}` | `storage:bucket:write` |
| `delete_directory` | Deletes everything under a directory, directories within it included | `bucket`, `path` | `{}` | `storage:bucket:delete` |

- `lastModified` and `expiresAt` are ISO 8601 strings, and `next` is absent on the last page.
  `list_directory` signs no URLs; `get_object` returns one, valid for an hour. The agent fetches the
  contents from it, and the URL is signed even for an object that does not exist.
- `upload_object` stores `content` as its UTF-8 bytes, or, with `encoding: "base64"`, as the bytes it
  decodes to (`storage/invalid-content:` when it is not base64). At most 4,194,304 bytes
  (`storage/too-large:`). It refuses to replace an object (`storage/exists:`) unless `overwrite` is
  `true`, and the stored object has no content type.
- `move_object` refuses an existing `destination`, and `move_directory` one that holds anything
  (`storage/exists:`), unless `overwrite` is `true`. `move_directory` refuses a `destination` under
  `path` (`storage/invalid-name:`).
- `create_directory`, `move_directory` and `delete_directory` refuse the root. `move_object` and
  `delete_object` of a missing object fail with `storage/not-found:`.
- Moving without `overwrite` looks the destination up in a listing, so it needs `storage:bucket:read`
  as well.

## Composition edit errors

| Error | When |
| :--- | :--- |
| `compositions/no-such-composition: <name>` | the composition does not exist, in any tool that takes the name of an existing composition; `build_composition` also answers it for a missing composition that the composition links to |
| `compositions/no-such-node:` | the parent is not a node of the composition |
| `compositions/not-a-slot:` | the attribute is not of type `components` |
| `compositions/not-accepted:` | the slot lists accepted components and this one is not among them |
| `compositions/slot-full:` | the slot already holds its `maxItems` nodes |
| `compositions/invalid-move:` | moving or removing the root, or moving a node into itself or below itself |
| `conflict/modified-since:` | the object changed since `version`; read it again |
