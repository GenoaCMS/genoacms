import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { HostError } from '@genoacms/config/host'
import type { Permission } from '#lib/script/authorization/permissions.js'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import { callTool, useTool } from '#lib/script/testing/mcp.js'
import { principal, type Parsed } from '#lib/script/testing/requests.js'

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)

const bucket = memory.bucket
const agent = principal(['storage:bucket:read', 'storage:bucket:write', 'storage:bucket:delete'], 'agent:editor')

const MAX_BYTES = 4_194_304
const NOW = Date.UTC(2026, 9, 28, 12, 0, 0)
const ONE_HOUR_MS = 3_600_000

const uploadedPayloads = (spy: { mock: { calls: Parsed[][] } }): Buffer[] => spy.mock.calls.map(call => call[1] as Buffer)

const CALLS_ON_A_BUCKET: Array<[string, Record<string, unknown>]> = [
  ['list_directory', {}],
  ['get_object', { name: 'x.txt' }],
  ['upload_object', { name: 'x.txt', content: 'x' }],
  ['move_object', { name: 'x.txt', destination: 'y.txt' }],
  ['move_object', { name: 'x.txt', destination: 'y.txt', overwrite: true }],
  ['delete_object', { name: 'x.txt' }],
  ['create_directory', { path: 'd/' }],
  ['move_directory', { path: 'd/', destination: 'e/' }],
  ['move_directory', { path: 'd/', destination: 'e/', overwrite: true }],
  ['delete_directory', { path: 'd/' }]
]

const fromAnotherCopy = (name: string): Error => Object.assign(new Error(`${name} of another copy`), { name })

function lackBucket (lacked: string): void {
  for (const method of Object.keys(memoryProviders)) {
    const real = (memoryProviders as Parsed)[method]
    vi.spyOn(memoryProviders as Parsed, method).mockImplementation(async (...args: Parsed[]) => {
      if (args[0].bucket === lacked) throw new HostError('bucket/not-found', lacked)
      return await real(...args)
    })
  }
}

beforeEach(() => {
  memory.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('storage tools', () => {
  it('AGENT.TOOL-24: buckets are listed, and a directory is listed one page at a time without URLs', async () => {
    memory.set('a/1.txt', 'x')
    memory.set('a/2.txt', 'yy')
    memory.set('a/b/3.txt', 'zzz')

    expect(await useTool(agent, 'list_buckets', {})).toContainEqual({ name: bucket })
    const listing = await useTool(agent, 'list_directory', { bucket, path: 'a/' })

    expect(listing.files).toEqual([
      { name: 'a/1.txt', size: 1, lastModified: expect.any(String) },
      { name: 'a/2.txt', size: 2, lastModified: expect.any(String) }
    ])
    for (const file of listing.files) expect(new Date(file.lastModified).toISOString()).toBe(file.lastModified)
    expect(JSON.stringify(listing)).not.toContain('signedURL')
    expect(listing.directories).toEqual(['a/b/'])
  })

  it('AGENT.TOOL-25: an object is read through a signed URL that expires in an hour', async () => {
    memory.set('a/1.txt', 'x')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)

    const read = await useTool(agent, 'get_object', { bucket, name: 'a/1.txt' })

    expect(read).toEqual({
      url: await memoryProviders.getSignedURL({ bucket, name: 'a/1.txt' }),
      expiresAt: new Date(NOW + ONE_HOUR_MS).toISOString()
    })
  })

  it('AGENT.TOOL-26: text and base64 contents are stored as bytes', async () => {
    const uploads = vi.spyOn(memoryProviders, 'uploadObject')

    expect(await useTool(agent, 'upload_object', { bucket, name: 'u/text.txt', content: 'Návod 😀' })).toEqual({ name: 'u/text.txt' })
    expect(await useTool(agent, 'upload_object', { bucket, name: 'u/bytes', content: Buffer.from([0x00, 0xff]).toString('base64'), encoding: 'base64' })).toEqual({ name: 'u/bytes' })

    const [text, bytes] = uploadedPayloads(uploads)
    expect(text.equals(Buffer.from('Návod 😀', 'utf8'))).toBe(true)
    expect(bytes.equals(Buffer.from([0x00, 0xff]))).toBe(true)
    expect(memory.text('u/text.txt')).toBe('Návod 😀')
    expect(memory.has('u/bytes')).toBe(true)
  })

  it('AGENT.TOOL-26: an existing object is replaced only with overwrite', async () => {
    memory.set('a/1.txt', 'old')

    expect(await callTool(agent, 'upload_object', { bucket, name: 'a/1.txt', content: 'new' }))
      .toMatchObject({ isError: true, text: `storage/exists: ${bucket}/a/1.txt` })
    expect(memory.text('a/1.txt')).toBe('old')

    expect(await useTool(agent, 'upload_object', { bucket, name: 'a/1.txt', content: 'new', overwrite: true })).toEqual({ name: 'a/1.txt' })
    expect(memory.text('a/1.txt')).toBe('new')
  })

  it('AGENT.TOOL-26: oversized and malformed contents are refused and nothing is written', async () => {
    expect(await callTool(agent, 'upload_object', { bucket, name: 'u/big.txt', content: 'a'.repeat(MAX_BYTES + 1) }))
      .toMatchObject({ isError: true, text: 'storage/too-large: 4194305 bytes exceed 4194304' })
    expect(await callTool(agent, 'upload_object', { bucket, name: 'u/bad', content: 'no t', encoding: 'base64' }))
      .toMatchObject({ isError: true, text: 'storage/invalid-content: u/bad is not base64' })
    expect(memory.names()).toEqual([])
  })

  it('AGENT.TOOL-27: an object is moved and deleted, and a missing one fails as not found', async () => {
    memory.set('a/1.txt', 'x')

    expect(await useTool(agent, 'move_object', { bucket, name: 'a/1.txt', destination: 'c/1.txt' })).toEqual({})
    expect(memory.names()).toEqual(['c/1.txt'])
    expect(await useTool(agent, 'delete_object', { bucket, name: 'c/1.txt' })).toEqual({})
    expect(await callTool(agent, 'delete_object', { bucket, name: 'c/1.txt' }))
      .toMatchObject({ isError: true, text: `storage/not-found: ${bucket}/c/1.txt` })
  })

  it('AGENT.TOOL-28: directories are created, moved and deleted recursively', async () => {
    memory.set('a/1.txt', 'x')
    memory.set('a/b/3.txt', 'z')
    const remaining = (prefix: string): string[] => memory.names().filter(name => name.startsWith(prefix))

    expect(await useTool(agent, 'create_directory', { bucket, path: 'd/' })).toEqual({})
    expect(await useTool(agent, 'move_directory', { bucket, path: 'a/', destination: 'e/' })).toEqual({})
    expect(remaining('a/')).toEqual([])
    expect(remaining('e/')).toEqual(['e/1.txt', 'e/b/3.txt'])
    expect(await useTool(agent, 'delete_directory', { bucket, path: 'e/' })).toEqual({})
    expect(remaining('e/')).toEqual([])
  })

  it('AGENT.TOOL-28: the root cannot be moved or deleted', async () => {
    memory.set('a/1.txt', 'x')
    const before = memory.snapshot()

    expect(await callTool(agent, 'move_directory', { bucket, path: '', destination: 'e/' }))
      .toMatchObject({ isError: true, text: 'storage/invalid-name: ' })
    expect(await callTool(agent, 'delete_directory', { bucket, path: '' }))
      .toMatchObject({ isError: true, text: 'storage/invalid-name: ' })
    expect(memory.snapshot()).toEqual(before)
  })

  it('AGENT.TOOL-24 to AGENT.TOOL-28: changes under .genoacms are refused as STORAGE.BUCKET-5 says', async () => {
    memory.set('.genoacms/x', 'state')
    const before = memory.snapshot()

    expect(await callTool(agent, 'upload_object', { bucket, name: '.genoacms/x', content: 'y' }))
      .toMatchObject({ isError: true, text: 'storage/internal-read-only: .genoacms/x' })
    expect(await callTool(agent, 'delete_directory', { bucket, path: '.genoacms/' }))
      .toMatchObject({ isError: true, text: 'storage/internal-read-only: .genoacms/' })
    expect(memory.snapshot()).toEqual(before)
  })

  it('AGENT.TOOL-27, AGENT.F-2: a move onto an existing object needs overwrite', async () => {
    memory.set('a', 'from')
    memory.set('b', 'to')
    const before = memory.snapshot()

    expect(await callTool(agent, 'move_object', { bucket, name: 'a', destination: 'b' }))
      .toMatchObject({ isError: true, text: `storage/exists: ${bucket}/b` })
    expect(memory.snapshot()).toEqual(before)

    expect(await useTool(agent, 'move_object', { bucket, name: 'a', destination: 'b', overwrite: true })).toEqual({})
    expect(memory.names()).toEqual(['b'])
    expect(memory.text('b')).toBe('from')
  })

  it('AGENT.TOOL-28, AGENT.F-2, AGENT.F-3: a directory move needs overwrite, never goes into itself, and the root is not created', async () => {
    memory.set('d/y', 'from')
    memory.set('e/x', 'to')
    memory.set('p/q', 'inside')
    const before = memory.snapshot()

    expect(await callTool(agent, 'move_directory', { bucket, path: 'd/', destination: 'e/' }))
      .toMatchObject({ isError: true, text: `storage/exists: ${bucket}/e/` })
    expect(memory.snapshot()).toEqual(before)
    expect(await callTool(agent, 'move_directory', { bucket, path: 'p/', destination: 'p/r/' }))
      .toMatchObject({ isError: true, text: 'storage/invalid-name: p/r/' })
    expect(await callTool(agent, 'create_directory', { bucket, path: '' }))
      .toMatchObject({ isError: true, text: 'storage/invalid-name: ' })
    expect(memory.snapshot()).toEqual(before)

    expect(await useTool(agent, 'move_directory', { bucket, path: 'd/', destination: 'e/', overwrite: true })).toEqual({})
    expect(memory.names()).toContain('e/y')
    expect(memory.names()).not.toContain('d/y')
  })

  it('AGENT.TOOL-26, AGENT.F-4: wrapped and URL-safe base64 are refused', async () => {
    for (const content of ['QUJD\nREVG', '-_8=']) {
      expect(await callTool(agent, 'upload_object', { bucket, name: 'u/bad', content, encoding: 'base64' }), content)
        .toMatchObject({ isError: true, text: expect.stringMatching(/^storage\/invalid-content:/) })
    }
    expect(memory.names()).toEqual([])
  })

  it('AGENT.TOOL-29: each storage tool demands its permission', async () => {
    memory.set('a/1.txt', 'x')
    const before = memory.snapshot()
    const demands: Array<[string, Record<string, unknown>, Permission]> = [
      ['list_directory', { bucket, path: 'a/' }, 'storage:bucket:read'],
      ['get_object', { bucket, name: 'a/1.txt' }, 'storage:bucket:read'],
      ['upload_object', { bucket, name: 'u.txt', content: 'x' }, 'storage:bucket:write'],
      ['move_object', { bucket, name: 'a/1.txt', destination: 'b/1.txt' }, 'storage:bucket:write'],
      ['create_directory', { bucket, path: 'd/' }, 'storage:bucket:write'],
      ['move_directory', { bucket, path: 'a/', destination: 'e/' }, 'storage:bucket:write'],
      ['delete_object', { bucket, name: 'a/1.txt' }, 'storage:bucket:delete'],
      ['delete_directory', { bucket, path: 'a/' }, 'storage:bucket:delete']
    ]
    const everyPermission: Permission[] = ['storage:bucket:read', 'storage:bucket:write', 'storage:bucket:delete']

    for (const [tool, args, required] of demands) {
      const lacking = principal(everyPermission.filter(permission => permission !== required), 'agent:editor')
      expect(await callTool(lacking, tool, args), tool)
        .toMatchObject({ isError: true, text: expect.stringMatching(/^permission-denied:/) })
      expect(memory.snapshot(), tool).toEqual(before)
    }
    expect(await useTool(principal([], 'agent:nobody'), 'list_buckets', {})).toEqual([])
  })

  it('AGENT.TOOL-24: a bucket the config lacks is a refusal in every storage tool', async () => {
    lackBucket('nowhere')

    for (const [tool, args] of CALLS_ON_A_BUCKET) {
      expect(await callTool(agent, tool, { bucket: 'nowhere', ...args }), `${tool} ${JSON.stringify(args)}`)
        .toMatchObject({ isError: true, text: 'bucket/not-found: nowhere' })
    }
  })

  it('AGENT.TOOL-27: a missing object is a refusal when moved or deleted', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [
      ['move_object', { bucket, name: 'x.txt', destination: 'y.txt' }],
      ['move_object', { bucket, name: 'x.txt', destination: 'y.txt', overwrite: true }],
      ['delete_object', { bucket, name: 'x.txt' }]
    ]

    for (const [tool, args] of calls) {
      expect(await callTool(agent, tool, args), tool)
        .toMatchObject({ isError: true, text: `storage/not-found: ${bucket}/x.txt` })
    }
  })

  it('AGENT.TOOL-26, AGENT.TOOL-27: errors of an adapter\'s own copy of the contracts are refusals', async () => {
    const missing = Object.assign(fromAnotherCopy('ObjectNotFoundError'), { message: `storage/not-found: ${bucket}/x.txt` })
    vi.spyOn(memoryProviders, 'uploadObject').mockRejectedValue(fromAnotherCopy('PreconditionFailedError'))
    vi.spyOn(memoryProviders, 'moveObject').mockRejectedValue(missing)
    vi.spyOn(memoryProviders, 'deleteObject').mockRejectedValue(missing)

    expect(await callTool(agent, 'upload_object', { bucket, name: 'x.txt', content: 'x' }))
      .toMatchObject({ isError: true, text: `storage/exists: ${bucket}/x.txt` })
    expect(await callTool(agent, 'move_object', { bucket, name: 'x.txt', destination: 'y.txt' }))
      .toMatchObject({ isError: true, text: `storage/not-found: ${bucket}/x.txt` })
    expect(await callTool(agent, 'delete_object', { bucket, name: 'x.txt' }))
      .toMatchObject({ isError: true, text: `storage/not-found: ${bucket}/x.txt` })
  })
})
