import knex from 'knex'
import { randomUUID } from 'node:crypto'
import { defineRuntime } from '@genoacms/contracts'
import { DocumentNotFoundError } from '@genoacms/contracts/database'
import { checkQuery, checkValues, decodeToken, encodeToken } from '@genoacms/contracts/database/query'
/**
 * @import {Adapter, CollectionReference, Condition, DocumentReference, SearchTerm} from '@genoacms/contracts/database'
 */

const JSON_TYPES = { string: 'string', number: 'number', boolean: 'boolean' }
const CASTS = { string: '', number: '::numeric', boolean: '::boolean' }
const TEXT_COLUMN_TYPES = ['text', 'character varying', 'character']

/**
 * Drops keys whose value is `undefined`, so the pg driver's own defaults apply.
 *
 * @param {Record<string, unknown>} options
 */
const withoutUndefined = (options) => Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined))

/**
 * CONTRACT.DATABASE-8: a field name taken literally, as SQL text for knex.raw.
 *
 * @param {string} name
 * @returns {string}
 */
const identifier = (name) => `"${name.replaceAll('"', '""')}"`.replaceAll('?', '\\?')

const JSON_COLUMN_TYPES = ['json', 'jsonb']
const INVALID_TEXT_REPRESENTATION = '22P02'

/**
 * CONTRACT.DATABASE-2: a string in a json column is written as the JSON text of the string.
 *
 * @param {unknown} value
 * @param {string | undefined} dataType
 * @returns {unknown}
 */
const asColumnValue = (value, dataType) => {
  if (Array.isArray(value) || (typeof value === 'object' && value !== null)) return JSON.stringify(value)
  return typeof value === 'string' && JSON_COLUMN_TYPES.includes(/** @type {string} */ (dataType)) ? JSON.stringify(value) : value
}

/**
 * CONTRACT.DATABASE-2, CONTRACT.DATABASE-3
 *
 * @param {CollectionReference} collection
 * @param {Record<string, unknown>} document
 * @param {Map<string, string>} columnTypes
 * @returns {Record<string, unknown>}
 */
const columnsOf = (collection, document, columnTypes) => Object.fromEntries(
  Object.entries(document)
    .filter(([field, value]) => field !== collection.primaryKey.key && value !== undefined)
    .map(([field, value]) => [field, asColumnValue(value, columnTypes.get(field))])
)

/**
 * CONTRACT.DATABASE-5, CONTRACT.DATABASE-7: an ID the column type refuses is an ID the store cannot hold.
 *
 * @template T
 * @param {() => Promise<T>} work
 * @param {T} absent
 * @returns {Promise<T>}
 */
const absentWhenUnstorable = async (work, absent) => {
  try {
    return await work()
  } catch (error) {
    if (/** @type {{ code?: string }} */ (error)?.code === INVALID_TEXT_REPRESENTATION) return absent
    throw error
  }
}

/**
 * CONTRACT.DATABASE-3
 *
 * @param {CollectionReference} collection
 * @param {Record<string, unknown>} document
 * @returns {Record<string, unknown>}
 */
const withoutKeyField = (collection, document) => {
  const { [collection.primaryKey.key]: _key, ...rest } = document
  return rest
}

/**
 * CONTRACT.DATABASE-3
 *
 * @param {CollectionReference} collection
 * @param {Record<string, unknown>} row
 */
const snapshotOf = (collection, row) => {
  const id = String(row[collection.primaryKey.key])
  return { reference: { collection, id }, data: { ...row, [collection.primaryKey.key]: id } }
}

/**
 * CONTRACT.DATABASE-9: the value of a column as the JSON type it holds, or NULL.
 *
 * @param {'string' | 'number' | 'boolean'} type
 * @param {string} column
 * @returns {string}
 */
const jsonValue = (type, column) =>
  `(CASE WHEN jsonb_typeof(to_jsonb(${column})) = '${JSON_TYPES[type]}' THEN (to_jsonb(${column}) #>> '{}')${CASTS[type]} END)`

/**
 * CONTRACT.DATABASE-9
 *
 * @param {'string' | 'number' | 'boolean'} type
 * @param {string} column
 * @returns {string}
 */
const typedValue = (type, column) => `${jsonValue(type, column)}${type === 'string' ? ' COLLATE "C"' : ''}`

/**
 * CONTRACT.DATABASE-9
 *
 * @param {import('knex').Knex.QueryBuilder} query
 * @param {CollectionReference} collection
 * @param {Condition} condition
 */
const whereCondition = (query, collection, { field, operator, value }) => {
  if (value === null) return operator === '==' ? query.whereRaw(`${identifier(field)} IS NULL`) : query.whereRaw('false')
  if (field === collection.primaryKey.key) {
    return typeof value === 'string' ? query.whereRaw(`${identifier(field)}::text COLLATE "C" ${operator === '==' ? '=' : operator} ?`, [value]) : query.whereRaw('false')
  }
  const sqlOperator = operator === '==' ? '=' : operator
  const type = /** @type {'string' | 'number' | 'boolean'} */ (typeof value)
  return query.whereRaw(`${typedValue(type, identifier(field))} ${sqlOperator} ?`, [value])
}

/**
 * CONTRACT.DATABASE-13
 *
 * @param {string} column
 * @param {string} dataType
 * @returns {string}
 */
const searchedValue = (column, dataType) => TEXT_COLUMN_TYPES.includes(dataType) ? column : jsonValue('string', column)

/**
 * CONTRACT.DATABASE-13
 *
 * @param {string} text
 * @returns {string}
 */
const containingPattern = (text) => `%${text.replaceAll(/[\\%_]/g, character => `\\${character}`)}%`

/**
 * CONTRACT.DATABASE-13
 *
 * @param {import('knex').Knex.QueryBuilder} query
 * @param {Map<string, string>} columns
 * @param {SearchTerm} term
 */
const whereSearch = (query, columns, { field, text }) => {
  const dataType = /** @type {string} */ (columns.get(field))
  return query.whereRaw(`${searchedValue(identifier(field), dataType)} ILIKE ?`, [containingPattern(text)])
}

/**
 * CONTRACT.DATABASE-10
 *
 * @param {import('knex').Knex.QueryBuilder} query
 * @param {CollectionReference} collection
 * @param {string | undefined} pageToken
 */
const startingAfter = (query, collection, pageToken) => {
  if (pageToken === undefined) return query
  const lastKey = decodeToken(pageToken)
  if (typeof lastKey !== 'string' && typeof lastKey !== 'number') throw new Error('database/invalid-query: unknown page token')
  return query.whereRaw(`${identifier(collection.primaryKey.key)} > ?`, [lastKey])
}

/**
 * CONTRACT.DATABASE-9, CONTRACT.DATABASE-13
 *
 * @param {Map<string, string>} columns
 * @param {Array<Condition | SearchTerm>} filters
 * @returns {boolean}
 */
const allHaveColumns = (columns, filters) => filters.every(({ field }) => columns.has(field))

/** One Postgres provider, with its own connection pool. */
export default defineRuntime({
  create ({ host, port, database, user, password }) {
    const sql = knex({ client: 'pg', connection: withoutUndefined({ host, port, database, user, password }) })

    /** @type {Map<string, Promise<Map<string, string>>>} */
    const columnsByTable = new Map()
    const readColumns = async (/** @type {string} */ tableName) => {
      const rows = await sql('information_schema.columns').select('column_name', 'data_type').where({ table_name: tableName }).whereRaw('table_schema = current_schema()')
      return new Map(rows.map(row => [row.column_name, row.data_type]))
    }
    /** CONTRACT.DATABASE-9 */
    const tableColumns = (/** @type {string} */ tableName) => {
      if (!columnsByTable.has(tableName)) columnsByTable.set(tableName, readColumns(tableName))
      return /** @type {Promise<Map<string, string>>} */ (columnsByTable.get(tableName))
    }

    /**
      * @type {Adapter['createDocument']}
      */
    const createDocument = async function (reference, document) {
      const tableName = reference?.name
      const primaryKeyProperty = reference?.primaryKey?.key
      if (!tableName) throw new Error('Missing table name when inserting a document')
      if (!document) throw new Error(`Inserting empty document to ${tableName}`)
      if (!primaryKeyProperty) throw new Error(`Missing primaryKey of ${tableName}`)
      checkValues(withoutKeyField(reference, document))

      const generatedKey = reference.primaryKey.schema?.type === 'string' ? { [primaryKeyProperty]: randomUUID() } : {}
      const [row] = await sql(tableName).insert({ ...columnsOf(reference, document, await tableColumns(tableName)), ...generatedKey }).returning('*')
      const id = String(row[primaryKeyProperty])

      return {
        reference: { collection: reference, id },
        data: { ...document, [primaryKeyProperty]: id }
      }
    }

    /**
      * @type {Adapter['getCollection']}
      */
    const getCollection = async function (reference, queryParams = {}) {
      const tableName = reference?.name
      const primaryKeyProperty = reference?.primaryKey?.key
      if (!tableName) throw new Error('Missing table name when listing collection')
      if (!primaryKeyProperty) throw new Error(`Missing primaryKey of ${tableName}`)
      checkQuery(queryParams, primaryKeyProperty)

      const { where = [], search = [], limit, pageToken } = queryParams
      if (pageToken !== undefined) startingAfter(sql(tableName), reference, pageToken)
      const columns = await tableColumns(tableName)
      if (!allHaveColumns(columns, [...where, ...search])) return { documents: [] }
      let query = sql(tableName).select('*').orderByRaw(identifier(primaryKeyProperty))
      for (const condition of where) query = whereCondition(query, reference, condition)
      for (const term of search) query = whereSearch(query, columns, term)
      query = startingAfter(query, reference, pageToken)
      if (limit !== undefined) query = query.limit(limit)

      const documents = (await query).map(row => snapshotOf(reference, row))
      const full = limit !== undefined && documents.length === limit
      return full ? { documents, next: encodeToken(documents[documents.length - 1].reference.id) } : { documents }
    }

    /**
      * @type {Adapter['getDocument']}
      */
    const getDocument = async function (reference) {
      const tableName = reference?.collection?.name
      const primaryKeyProperty = reference?.collection?.primaryKey?.key
      const primaryKeyValue = reference?.id
      if (!tableName) throw new Error(`Missing table name in reference ${reference?.id}`)
      if (!primaryKeyProperty) throw new Error(`Missing primaryKey of ${tableName}`)
      if (primaryKeyValue === '') return undefined
      if (!primaryKeyValue) throw new Error(`Missing id of queried document from ${tableName}`)

      const row = await absentWhenUnstorable(async () => await sql(tableName)
        .select('*')
        .where(primaryKeyProperty, primaryKeyValue)
        .first(), undefined)
      return row === undefined ? undefined : snapshotOf(reference.collection, row)
    }

    /**
      * @type {Adapter['updateDocument']}
      */
    const updateDocument = async function (reference, document) {
      const tableName = reference?.collection?.name
      const primaryKeyProperty = reference?.collection?.primaryKey?.key
      const primaryKeyValue = reference?.id
      if (!tableName) throw new Error(`Missing table name in reference ${reference?.id}`)
      if (!primaryKeyProperty) throw new Error(`Missing primaryKey of ${tableName}`)
      if (!primaryKeyValue) throw new Error(`Missing id of updated document from ${tableName}`)
      if (!document) throw new Error(`Updating empty document to ${tableName}`)
      if (document[primaryKeyProperty] !== undefined && document[primaryKeyProperty] !== primaryKeyValue) throw new Error(`database/key-immutable: ${primaryKeyProperty}`)
      checkValues(withoutKeyField(reference.collection, document))

      const columns = columnsOf(reference.collection, document, await tableColumns(tableName))
      const matching = sql(tableName).where(primaryKeyProperty, primaryKeyValue)
      const found = Object.keys(columns).length === 0
        ? await matching.select(primaryKeyProperty)
        : await matching.update(columns).returning(primaryKeyProperty)
      if (found.length === 0) throw new DocumentNotFoundError(reference)

      return {
        reference,
        data: document
      }
    }

    /**
      * @type {Adapter['deleteDocument']}
      */
    const deleteDocument = async function (reference) {
      const tableName = reference?.collection?.name
      const primaryKeyProperty = reference?.collection?.primaryKey?.key
      const primaryKeyValue = reference?.id
      if (!tableName) throw new Error(`Missing table name in reference ${reference?.id}`)
      if (!primaryKeyProperty) throw new Error(`Missing primaryKey of ${tableName}`)
      if (primaryKeyValue === '') return
      if (!primaryKeyValue) throw new Error(`Missing id of deleted document from ${tableName}`)

      await absentWhenUnstorable(async () => await sql(tableName).delete().where(primaryKeyProperty, primaryKeyValue), 0)
    }

    /**
      * CONTRACT.DATABASE-13
      *
      * @type {Adapter['textSearch']}
      */
    const textSearch = function () {
      return { match: 'contains', ignoresCase: true }
    }

    return {
      createDocument,
      getCollection,
      getDocument,
      updateDocument,
      deleteDocument,
      textSearch
    }
  }
})
