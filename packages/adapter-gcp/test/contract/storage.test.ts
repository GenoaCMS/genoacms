import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { Readable } from 'node:stream'
import { Storage } from '@google-cloud/storage'
import type { Adapter, ObjectReference } from '@genoacms/contracts/storage'
import * as contracts from '@genoacms/contracts/storage'
import { PreconditionFailedError } from '@genoacms/contracts/storage'
import runtime from '../../src/storage/runtime.js'
import { enabled, projectId, bucket, objectPrefix } from './gcp.js'

const sdkBucket = () => new Storage({ projectId }).bucket(bucket)
const objectName = (name: string): string => `${objectPrefix}${name}`
const ref = (name: string): ObjectReference => ({ bucket, name: objectName(name) })

const PAGE_OF_1000 = 1000
const WRITE_BATCH = 50

let storage: Adapter

async function readAll (stream: Readable): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf-8')
}

async function upload (name: string, content: string, options?: Parameters<Adapter['uploadObject']>[2]): Promise<void> {
  await storage.uploadObject(ref(name), content, options)
}

async function exists (name: string): Promise<boolean> {
  const [found] = await sdkBucket().file(objectName(name)).exists()
  return found
}

async function content (name: string): Promise<string> {
  const [bytes] = await sdkBucket().file(objectName(name)).download()
  return bytes.toString('utf-8')
}

async function versionOf (name: string): Promise<string | undefined> {
  const { data, version } = await storage.getObject(ref(name))
  await readAll(data as Readable)
  return version
}

describe.runIf(enabled)('Cloud Storage, against the real service', { timeout: 60_000 }, () => {
  beforeAll(async () => {
    storage = await runtime.create({ projectId }, { name: 'contract', resources: [bucket] })
  }, 60_000)

  afterAll(async () => {
    await sdkBucket().deleteFiles({ prefix: objectPrefix })
  }, 120_000)

  it('GCP.STORAGE-4: reads an object with its current generation as the version', async () => {
    await upload('read.txt', 'first')
    const { data, version } = await storage.getObject(ref('read.txt'))
    expect(await readAll(data as Readable)).toBe('first')
    const [metadata] = await sdkBucket().file(objectName('read.txt')).getMetadata()
    expect(version).toMatch(/^\d+$/)
    expect(version).toBe(String(metadata.generation))
  })

  it('GCP.STORAGE-4, CONTRACT.STORAGE-16: rejects a missing object with ObjectNotFoundError', async () => {
    const error = await storage.getObject(ref('missing.txt')).then(() => undefined, (caught: unknown) => caught)
    expect(contracts.isNotFound(error)).toBe(true)
    expect((error as Error).message).toBe(`storage/not-found: ${bucket}/${objectName('missing.txt')}`)
  })

  it('GCP.STORAGE-6: creates with ifAbsent, and refuses a second create', async () => {
    await upload('create.txt', 'first', { ifAbsent: true })
    const second = upload('create.txt', 'second', { ifAbsent: true })
    await expect(second).rejects.toThrow(PreconditionFailedError)
    await expect(second).rejects.toThrow(`storage/precondition-failed: ${bucket}/${objectName('create.txt')}: object already exists`)
    expect(await content('create.txt')).toBe('first')
  })

  it('GCP.STORAGE-6: writes on the current version, and refuses a stale one', async () => {
    await upload('version.txt', 'one')
    const read = await versionOf('version.txt')
    await upload('version.txt', 'two', { ifVersion: read })
    const stale = upload('version.txt', 'three', { ifVersion: read })
    await expect(stale).rejects.toThrow(PreconditionFailedError)
    await expect(stale).rejects.toThrow('object changed since it was read')
    expect(await content('version.txt')).toBe('two')
  })

  it('GCP.STORAGE-6: overwrites without a condition', async () => {
    await upload('overwrite.txt', 'a')
    await upload('overwrite.txt', 'b')
    expect(await content('overwrite.txt')).toBe('b')
  })

  it('GCP.STORAGE-7: moves an object within its bucket, and deletes it', async () => {
    await upload('move.txt', 'moving')
    await storage.moveObject(ref('move.txt'), objectName('moved.txt'))
    expect(await exists('move.txt')).toBe(false)
    expect(await content('moved.txt')).toBe('moving')
    await storage.deleteObject(ref('moved.txt'))
    expect(await exists('moved.txt')).toBe(false)
  })

  it('GCP.STORAGE-7, CONTRACT.STORAGE-16: rejects the delete of a missing object', async () => {
    const error = await storage.deleteObject(ref('missing-delete.txt')).then(() => undefined, (caught: unknown) => caught)
    expect(contracts.isNotFound(error)).toBe(true)
    expect((error as Error).message).toBe(`storage/not-found: ${bucket}/${objectName('missing-delete.txt')}`)
  })

  it('GCP.STORAGE-8, CONTRACT.STORAGE-9: serves the object through a URL signed as the test identity', async () => {
    await upload('signed.txt', 'signed')
    const expires = Date.now() + 10 * 60 * 1000
    const url = new URL(await storage.getSignedURL(ref('signed.txt'), expires))
    expect(url.origin).toBe('https://storage.googleapis.com')
    expect(url.pathname).toBe(`/${bucket}/${objectName('signed.txt')}`)
    expect(url.searchParams.get('GoogleAccessId')).toMatch(/@/)
    expect(url.searchParams.get('Expires')).toBe(String(Math.floor(expires / 1000)))
    expect(url.searchParams.get('Signature')).not.toBeNull()
    const response = await fetch(url)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('signed')
  })

  it('GCP.STORAGE-9: lists one level without placeholders or the directory itself', async () => {
    await upload('d/a.txt', 'aa')
    await upload('d/.folderPlaceholder', '')
    await upload('d/sub/b.txt', 'b')
    await upload('d/', '')
    const listing = await storage.listDirectory(ref('d/'))
    expect(listing.files).toEqual([{ name: objectName('d/a.txt'), size: 2, lastModified: expect.any(Date) }])
    expect(listing.directories).toEqual([{ bucket, name: objectName('d/sub/') }])
  })

  it('GCP.STORAGE-9: pages a listing with limit and pageToken', async () => {
    for (const name of ['p/1', 'p/2', 'p/3']) await upload(name, name)
    const firstPage = await storage.listDirectory(ref('p/'), { limit: 2 })
    expect(firstPage.files.map(file => file.name)).toEqual([objectName('p/1'), objectName('p/2')])
    expect(firstPage.next).toEqual(expect.any(String))
    const lastPage = await storage.listDirectory(ref('p/'), { limit: 2, pageToken: firstPage.next })
    expect(lastPage.files.map(file => file.name)).toEqual([objectName('p/3')])
    expect(lastPage.next).toBeUndefined()
  })

  it('GCP.STORAGE-9: startAfter leaves out its own entry', async () => {
    for (const name of ['q/1', 'q/2', 'q/3']) await upload(name, name)
    const listing = await storage.listDirectory(ref('q/'), { startAfter: objectName('q/1') })
    expect(listing.files.map(file => file.name)).toEqual([objectName('q/2'), objectName('q/3')])
  })

  it("GCP.STORAGE-10: creates a directory that its parent's listing shows", async () => {
    await storage.createDirectory(ref('e/'))
    expect(await exists('e/.folderPlaceholder')).toBe(true)
    const listing = await storage.listDirectory(ref(''))
    expect(listing.directories).toContainEqual({ bucket, name: objectName('e/') })
  })

  it('GCP.STORAGE-11: deletes every object under a directory, at every depth, and nothing beside it', async () => {
    for (const name of ['f/1', 'f/g/2', 'f/g/h/3', 'fx/4']) await upload(name, name)
    await storage.deleteDirectory(ref('f/'))
    for (const name of ['f/1', 'f/g/2', 'f/g/h/3']) expect(await exists(name)).toBe(false)
    expect(await exists('fx/4')).toBe(true)
  })

  it('GCP.STORAGE-12: moves every object under a directory, at every depth', async () => {
    await upload('m/1', 'one')
    await upload('m/n/2', 'two')
    await storage.moveDirectory(ref('m/'), objectName('moved/'))
    expect(await content('moved/1')).toBe('one')
    expect(await content('moved/n/2')).toBe('two')
    const [remaining] = await sdkBucket().getFiles({ prefix: objectName('m/') })
    expect(remaining).toEqual([])
  })

  it('GCP.STORAGE-11, GCP.STORAGE-12: deletes and moves a directory of 25 objects', async () => {
    const names = Array.from({ length: 25 }, (_, index) => `many/${String(index).padStart(2, '0')}`)
    await Promise.all(names.map(async name => { await upload(name, name) }))
    await storage.moveDirectory(ref('many/'), objectName('many-moved/'))
    const [moved] = await sdkBucket().getFiles({ prefix: objectName('many-moved/') })
    expect(moved.map(file => file.name).sort()).toEqual(names.map(name => objectName(`many-moved/${name.slice('many/'.length)}`)).sort())
    const [left] = await sdkBucket().getFiles({ prefix: objectName('many/') })
    expect(left).toEqual([])
    await storage.deleteDirectory(ref('many-moved/'))
    const [remaining] = await sdkBucket().getFiles({ prefix: objectName('many-moved/') })
    expect(remaining).toEqual([])
  })

  it('GCP.STORAGE-11, GCP.F-38: deletes a directory of more than one page, and ends', async () => {
    const names = Array.from({ length: PAGE_OF_1000 + 1 }, (_, index) => `pages/${String(index).padStart(4, '0')}`)
    for (let start = 0; start < names.length; start += WRITE_BATCH) {
      await Promise.all(names.slice(start, start + WRITE_BATCH).map(async name => { await upload(name, name) }))
    }
    await storage.deleteDirectory(ref('pages/'))
    const [remaining] = await sdkBucket().getFiles({ prefix: objectName('pages/') })
    expect(remaining).toEqual([])
  }, 180_000)

  it('GCP.STORAGE-12: moves into a name with $ patterns literally', async () => {
    await upload('dollar/x', 'x')
    await storage.moveDirectory(ref('dollar/'), objectName('n$&/'))
    expect(await content('n$&/x')).toBe('x')
    expect(await exists('dollar/x')).toBe(false)
  })
})
