import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mockClient } from 'aws-sdk-client-mock'
import {
  DynamoDBClient,
  PutItemCommand,
  ScanCommand,
  GetItemCommand,
  UpdateItemCommand,
  DeleteItemCommand,
  ResourceNotFoundException,
  ConditionalCheckFailedException
} from '@aws-sdk/client-dynamodb'
import runtime from './runtime.js'

const { constructed } = vi.hoisted(() => ({ constructed: [] as Array<{ client: unknown, config: unknown }> }))

vi.mock('@aws-sdk/client-dynamodb', async (importOriginal) => {
  const original = await importOriginal<typeof import('@aws-sdk/client-dynamodb')>()
  class RecordingDynamoDBClient extends original.DynamoDBClient {
    constructor (...args: ConstructorParameters<typeof original.DynamoDBClient>) {
      super(...args)
      constructed.push({ client: this, config: args[0] })
    }
  }
  return { ...original, DynamoDBClient: RecordingDynamoDBClient }
})

const dynamo = mockClient(DynamoDBClient)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const collection = { name: 'articles', primaryKey: { key: 'id', schema: { type: 'string' } }, schema: { type: 'object' } } as any
const document = { collection, id: 'x' }

const inputs = (command: new (...args: any[]) => unknown): any[] => dynamo.commandCalls(command as never).map(call => call.args[0].input)

async function provider () {
  return await runtime.create({ region: 'eu-central-1' }, { name: 'database', resources: [] })
}

beforeEach(() => {
  dynamo.reset()
  constructed.length = 0
})

describe('the DynamoDB runtime', () => {
  it('AWS.DATABASE-2: refuses a collection without a string key before any request, in every method', async () => {
    const numbered = { ...collection, primaryKey: { key: 'id', schema: { type: 'number' } } }
    const reference = { collection: numbered, id: 'x' }
    const database = await provider()
    const calls: Array<() => Promise<unknown>> = [
      async () => await database.createDocument(numbered, { t: 'a' }),
      async () => await database.getCollection(numbered),
      async () => await database.getDocument(reference),
      async () => await database.updateDocument(reference, { t: 'b' }),
      async () => await database.deleteDocument(reference)
    ]
    for (const call of calls) {
      await expect(call()).rejects.toThrow(/^database\/unsupported-key-type: articles$/)
    }
    expect(dynamo.calls()).toHaveLength(0)
  })

  it('CONTRACT.DATABASE-3, CONTRACT.DATABASE-4, AWS.DATABASE-4: puts the document under a new UUID that overrides a key field, only if absent', async () => {
    dynamo.on(PutItemCommand).resolves({})
    const database = await provider()
    const data = { id: 'x', t: 'a' }
    const created = await database.createDocument(collection, data)
    const puts = inputs(PutItemCommand)
    expect(puts).toHaveLength(1)
    const id = puts[0].Item.id.S
    expect(id).toMatch(UUID)
    expect(id).not.toBe('x')
    expect(puts[0]).toMatchObject({
      TableName: 'articles',
      Item: { id: { S: id }, t: { S: 'a' } },
      ConditionExpression: 'attribute_not_exists(#key)',
      ExpressionAttributeNames: { '#key': 'id' }
    })
    expect(created).toEqual({ reference: { collection, id }, data: { id, t: 'a' } })
    expect((created as any).reference.collection).toBe(collection)
  })

  it('AWS.DATABASE-5: scans every page consistently and keeps the key in data', async () => {
    dynamo.on(ScanCommand)
      .resolvesOnce({ Items: [{ id: { S: '1' }, t: { S: 'a' } }], LastEvaluatedKey: { id: { S: '1' } } })
      .resolvesOnce({ Items: [{ id: { S: '2' }, t: { S: 'b' } }] })
    const database = await provider()
    const { documents: snapshots } = await database.getCollection(collection) as any
    const scans = inputs(ScanCommand)
    expect(scans).toHaveLength(2)
    expect(scans[0]).toMatchObject({ TableName: 'articles', ConsistentRead: true })
    expect(scans[0].ExclusiveStartKey).toBeUndefined()
    expect(scans[1]).toMatchObject({ TableName: 'articles', ConsistentRead: true, ExclusiveStartKey: { id: { S: '1' } } })
    expect(snapshots).toEqual([
      { reference: { collection, id: '1' }, data: { id: '1', t: 'a' } },
      { reference: { collection, id: '2' }, data: { id: '2', t: 'b' } }
    ])
  })

  it('AWS.DATABASE-6: reads consistently and keeps the key in data', async () => {
    dynamo.on(GetItemCommand).resolves({ Item: { id: { S: 'x' }, t: { S: 'a' } } })
    const database = await provider()
    const snapshot = await database.getDocument(document)
    expect(inputs(GetItemCommand)).toEqual([expect.objectContaining({ TableName: 'articles', Key: { id: { S: 'x' } }, ConsistentRead: true })])
    expect(snapshot).toEqual({ reference: document, data: { id: 'x', t: 'a' } })
  })

  it('AWS.DATABASE-6: resolves undefined for a missing item', async () => {
    dynamo.on(GetItemCommand).resolves({})
    const database = await provider()
    expect(await database.getDocument(document)).toBeUndefined()
  })

  it('AWS.DATABASE-7: updates only the given fields, only if the document exists', async () => {
    dynamo.on(UpdateItemCommand).resolves({})
    const database = await provider()
    const data = { a: 1, b: undefined, c: 'x' }
    const updated = await database.updateDocument(document, data)
    const updates = inputs(UpdateItemCommand)
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({
      TableName: 'articles',
      Key: { id: { S: 'x' } },
      UpdateExpression: 'SET #f0 = :v0, #f1 = :v1',
      ConditionExpression: 'attribute_exists(#key)'
    })
    expect(updates[0].ExpressionAttributeNames).toEqual({ '#key': 'id', '#f0': 'a', '#f1': 'c' })
    expect(updates[0].ExpressionAttributeValues).toEqual({ ':v0': { N: '1' }, ':v1': { S: 'x' } })
    expect(updated).toEqual({ reference: document, data })
    expect((updated as any).data).toBe(data)
    expect((updated as any).reference).toBe(document)
  })

  it('CONTRACT.DATABASE-6, AWS.DATABASE-7: a missing document is DocumentNotFoundError even with no field to set', async () => {
    const missingDocument = new ConditionalCheckFailedException({ message: 'no document', $metadata: {} })
    dynamo.on(UpdateItemCommand).rejects(missingDocument)
    const database = await provider()
    await expect(database.updateDocument(document, { a: undefined })).rejects.toMatchObject({ name: 'DocumentNotFoundError', message: 'database/not-found: articles/x' })
    const updates = inputs(UpdateItemCommand)
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({ Key: { id: { S: 'x' } }, ConditionExpression: 'attribute_exists(#key)', ExpressionAttributeNames: { '#key': 'id' } })
    expect(updates[0].UpdateExpression).toBeUndefined()
  })

  it('AWS.DATABASE-4: overrides a key field whatever its value', async () => {
    dynamo.on(PutItemCommand).resolves({})
    const database = await provider()
    await database.createDocument(collection, { id: Number.NaN, t: 'a' })
    expect(inputs(PutItemCommand)[0].Item.id.S).toMatch(UUID)
  })

  it('AWS.DATABASE-7: refuses to change the key', async () => {
    const database = await provider()
    await expect(database.updateDocument(document, { id: 'y', a: 1 })).rejects.toThrow(/^database\/key-immutable: id$/)
    expect(dynamo.calls()).toHaveLength(0)
  })

  it('AWS.DATABASE-7: deletes by key', async () => {
    dynamo.on(DeleteItemCommand).resolves({})
    const database = await provider()
    await database.deleteDocument(document)
    expect(inputs(DeleteItemCommand)).toEqual([{ TableName: 'articles', Key: { id: { S: 'x' } } }])
  })

  it('AWS.DATABASE-3, AWS.DATABASE-7: propagates SDK errors unchanged, but a failed condition on update is DocumentNotFoundError', async () => {
    const missingTable = new ResourceNotFoundException({ message: 'no table', $metadata: {} })
    const missingDocument = new ConditionalCheckFailedException({ message: 'no document', $metadata: {} })
    dynamo.on(GetItemCommand).rejects(missingTable)
    dynamo.on(UpdateItemCommand).rejects(missingDocument)
    const database = await provider()
    await expect(database.getDocument(document)).rejects.toBe(missingTable)
    await expect(database.updateDocument(document, { a: 1 })).rejects.toMatchObject({ name: 'DocumentNotFoundError' })
  })

  it('AWS.SHARED-4: passes the region, credentials only when given, and keeps providers apart', async () => {
    const credentials = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' }
    await runtime.create({ region: 'eu-central-1', credentials }, { name: 'one', resources: [] })
    await runtime.create({ region: 'us-east-1' }, { name: 'two', resources: [] })
    expect(constructed).toHaveLength(2)
    expect(constructed[0].client).not.toBe(constructed[1].client)
    expect(constructed[0].config).toEqual({ region: 'eu-central-1', credentials })
    expect(constructed[1].config).toEqual({ region: 'us-east-1' })
  })

  it('AWS.DATABASE-2: refuses every key type other than string, and a missing one, before any request', async () => {
    const database = await provider()
    const schemas = [{ type: 'boolean' }, { type: 'array' }, { type: 'integer' }, { type: 'object' }, {}, undefined]
    for (const schema of schemas) {
      const keyed = { ...collection, primaryKey: { key: 'id', schema } }
      const reference = { collection: keyed, id: 'x' }
      const calls: Array<() => Promise<unknown>> = [
        async () => await database.createDocument(keyed, { t: 'a' }),
        async () => await database.getCollection(keyed),
        async () => await database.getDocument(reference),
        async () => await database.updateDocument(reference, { t: 'b' }),
        async () => await database.deleteDocument(reference)
      ]
      for (const call of calls) {
        await expect(call()).rejects.toThrow(/^database\/unsupported-key-type: articles$/)
      }
    }
    expect(dynamo.calls()).toHaveLength(0)
  })

  it('AWS.DATABASE-3, AWS.DATABASE-7: an unsupported value in an update reports its path before any request', async () => {
    const database = await provider()
    await expect(database.updateDocument(document, { a: 1, b: { c: Number.NaN } })).rejects.toThrow(/^database\/unsupported-value: b\.c$/)
    await expect(database.updateDocument(document, { d: new Date(0) })).rejects.toThrow(/^database\/unsupported-value: d$/)
    expect(dynamo.calls()).toHaveLength(0)
  })

  it('AWS.DATABASE-3, AWS.DATABASE-4: an unsupported value nested in a create reports its path before any request', async () => {
    const database = await provider()
    await expect(database.createDocument(collection, { a: [1, { b: new Date(0) }] })).rejects.toThrow(/^database\/unsupported-value: a\.1\.b$/)
    expect(dynamo.calls()).toHaveLength(0)
  })

  it('CONTRACT.DATABASE-3, AWS.DATABASE-7: an undefined key field is ignored', async () => {
    dynamo.on(UpdateItemCommand).resolves({})
    const database = await provider()
    await database.updateDocument(document, { id: undefined, a: 1 })
    const updates = inputs(UpdateItemCommand)
    expect(updates).toHaveLength(1)
    expect(updates[0].ExpressionAttributeNames).toEqual({ '#key': 'id', '#f0': 'a' })
    expect(updates[0].ExpressionAttributeValues).toEqual({ ':v0': { N: '1' } })
  })

  it('AWS.DATABASE-7: propagates delete errors unchanged', async () => {
    const missingTable = new ResourceNotFoundException({ message: 'no table', $metadata: {} })
    dynamo.on(DeleteItemCommand).rejects(missingTable)
    const database = await provider()
    await expect(database.deleteDocument(document)).rejects.toBe(missingTable)
  })

  it('CONTRACT.DATABASE-9, AWS.DATABASE-5: conditions become a typed FilterExpression', async () => {
    dynamo.on(ScanCommand).resolves({ Items: [] })
    const database = await provider()
    await database.getCollection(collection, { where: [{ field: 'a', operator: '==', value: 'x' }, { field: 'b', operator: '<', value: 2 }] })
    const scans = inputs(ScanCommand)
    expect(scans).toHaveLength(1)
    expect(scans[0].FilterExpression).toBe('attribute_type(#f0, :t0) AND #f0 = :v0 AND attribute_type(#f1, :t1) AND #f1 < :v1')
    expect(scans[0].ExpressionAttributeNames).toEqual({ '#f0': 'a', '#f1': 'b' })
    expect(scans[0].ExpressionAttributeValues).toEqual({ ':t0': { S: 'S' }, ':v0': { S: 'x' }, ':t1': { S: 'N' }, ':v1': { N: '2' } })
  })

  it('CONTRACT.DATABASE-10, AWS.DATABASE-5: scanning continues until the limit and resumes after the last returned item', async () => {
    const item = (id: string) => ({ id: { S: id }, t: { S: 'a' } })
    dynamo.on(ScanCommand)
      .resolvesOnce({ Items: [item('1'), item('2')], LastEvaluatedKey: { id: { S: '2' } } })
      .resolvesOnce({ Items: [item('3'), item('4')], LastEvaluatedKey: { id: { S: '4' } } })
      .resolvesOnce({ Items: [item('4')] })
    const database = await provider()
    const page = await database.getCollection(collection, { where: [{ field: 't', operator: '==', value: 'a' }], limit: 3 })
    expect(page.documents.map(snapshot => snapshot.reference.id)).toEqual(['1', '2', '3'])
    expect(page.next).toBeTypeOf('string')
    expect(inputs(ScanCommand)).toHaveLength(2)
    const rest = await database.getCollection(collection, { where: [{ field: 't', operator: '==', value: 'a' }], limit: 3, pageToken: page.next })
    expect(inputs(ScanCommand)[2].ExclusiveStartKey).toEqual({ id: { S: '3' } })
    expect(rest.documents.map(snapshot => snapshot.reference.id)).toEqual(['4'])
    expect(rest.next).toBeUndefined()
  })

  it('CONTRACT.DATABASE-3, AWS.DATABASE-6: the key attribute stays in data', async () => {
    dynamo.on(GetItemCommand).resolves({ Item: { id: { S: 'x' }, t: { S: 'a' } } })
    dynamo.on(ScanCommand).resolves({ Items: [{ id: { S: '1' }, t: { S: 'a' } }] })
    const database = await provider()
    expect((await database.getDocument(document))?.data).toEqual({ id: 'x', t: 'a' })
    expect((await database.getCollection(collection)).documents[0].data).toEqual({ id: '1', t: 'a' })
  })

  it('CONTRACT.DATABASE-9, CONTRACT.F-59: a query that cannot match sends no empty ExpressionAttributeValues', async () => {
    dynamo.on(ScanCommand).resolves({ Items: [] })
    const database = await provider()
    const cannotMatch = [
      { field: 'a', operator: '<', value: null },
      { field: 'a', operator: '!=', value: null },
      { field: 'a', operator: '<', value: false }
    ] as const
    for (const condition of cannotMatch) {
      dynamo.resetHistory()
      expect(await database.getCollection(collection, { where: [condition] }), JSON.stringify(condition)).toEqual({ documents: [] })
      expect(inputs(ScanCommand)[0], JSON.stringify(condition)).not.toHaveProperty('ExpressionAttributeValues')
    }
  })

  it('CONTRACT.DATABASE-5, CONTRACT.DATABASE-7, CONTRACT.F-60: the empty ID, which DynamoDB cannot hold as a key, reads as absent and deletes nothing', async () => {
    const database = await provider()
    expect(await database.getDocument({ collection, id: '' })).toBeUndefined()
    expect(await database.deleteDocument({ collection, id: '' })).toBeUndefined()
    expect(dynamo.calls()).toHaveLength(0)
  })

  it('CONTRACT.DATABASE-13, AWS.DATABASE-5: a search term filters by type and contains', async () => {
    dynamo.on(ScanCommand).resolves({ Items: [] })
    const database = await provider() as any
    await database.getCollection(collection, {
      where: [{ field: 't', operator: '==', value: 'a' }],
      search: [{ field: 'title', text: 'Hel' }]
    })
    const [{ FilterExpression, ExpressionAttributeNames, ExpressionAttributeValues }] = inputs(ScanCommand)
    const resolved = (FilterExpression as string)
      .replace(/#\w+/g, placeholder => ExpressionAttributeNames[placeholder])
      .replace(/:\w+/g, placeholder => JSON.stringify(ExpressionAttributeValues[placeholder]))
    expect(resolved.split(' AND ').sort()).toEqual([
      'attribute_type(t, {"S":"S"})',
      'attribute_type(title, {"S":"S"})',
      'contains(title, {"S":"Hel"})',
      't = {"S":"a"}'
    ])
  })

  it('CONTRACT.DATABASE-13, AWS.DATABASE-5: a search without a condition is filtered too', async () => {
    dynamo.on(ScanCommand).resolves({ Items: [] })
    const database = await provider() as any
    await database.getCollection(collection, { search: [{ field: 'title', text: 'Hel' }, { field: 'body', text: 'lo' }] })
    const [{ FilterExpression, ExpressionAttributeNames, ExpressionAttributeValues }] = inputs(ScanCommand)
    const resolved = (FilterExpression as string)
      .replace(/#\w+/g, placeholder => ExpressionAttributeNames[placeholder])
      .replace(/:\w+/g, placeholder => JSON.stringify(ExpressionAttributeValues[placeholder]))
    expect(resolved.split(' AND ').sort()).toEqual([
      'attribute_type(body, {"S":"S"})',
      'attribute_type(title, {"S":"S"})',
      'contains(body, {"S":"lo"})',
      'contains(title, {"S":"Hel"})'
    ])
  })

  it('CONTRACT.DATABASE-8, AWS.DATABASE-5: a term on the key field is refused', async () => {
    const database = await provider() as any
    await expect(database.getCollection(collection, { search: [{ field: 'id', text: 'a' }] }))
      .rejects.toThrow(new Error('database/invalid-query: search[0].field is the key'))
    expect(dynamo.calls()).toHaveLength(0)
  })

  it('CONTRACT.DATABASE-13, AWS.DATABASE-5: textSearch declares a case-sensitive contains', async () => {
    const database = await provider() as any
    for (const field of ['title', 'body']) expect(database.textSearch(collection, field)).toEqual({ match: 'contains', ignoresCase: false })
    expect(dynamo.calls()).toHaveLength(0)
  })
})
