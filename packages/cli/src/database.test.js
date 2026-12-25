import { test, describe, vi, beforeEach } from 'vitest'
import assert from 'node:assert/strict'
import { select } from '@clack/prompts'
import { loadConfig } from '@genoacms/config/load'
import { createHost } from '@genoacms/config/host'
import database from './database.js'

const CANCEL = Symbol('clack:cancel')

vi.mock('@clack/prompts', async (importOriginal) => ({ ...await importOriginal(), select: vi.fn(), isCancel: (value) => value === CANCEL }))
vi.mock('@genoacms/config/load', async (importOriginal) => ({ ...await importOriginal(), loadConfig: vi.fn(), importFromProject: vi.fn() }))
vi.mock('@genoacms/config/host', () => ({ createHost: vi.fn() }))

describe('database', () => {
  beforeEach(() => { vi.clearAllMocks() })

  test('CLI.COMMAND-10: deletes the chosen collection object of any database from the default bucket, and closes the host', async () => {
    const manifest = { config: {} }
    const listings = {
      '.genoacms/databases/main/collections/': ['.genoacms/databases/main/collections/articles.json'],
      '.genoacms/databases/archive/collections/': ['.genoacms/databases/archive/collections/logs.json']
    }
    const storage = {
      listDirectory: vi.fn(async ({ name }) => ({ files: (listings[name] ?? []).map(file => ({ name: file })), directories: [] })),
      deleteObject: vi.fn(async () => {})
    }
    const host = { defaultBucket: 'media', databases: ['main', 'archive'], storageForBucket: vi.fn(async () => storage), close: vi.fn(async () => {}) }
    loadConfig.mockResolvedValue(manifest)
    createHost.mockReturnValue(host)
    const answers = ['continue', 'delete', '.genoacms/databases/archive/collections/logs.json', 'exit']
    select.mockImplementation(async () => answers.shift())

    await database({ root: '/project', file: undefined, coreDir: '/core', mode: 'development' })

    assert.deepEqual(loadConfig.mock.calls[0][0], { root: '/project', file: undefined, mode: 'development' })
    assert.equal(createHost.mock.calls[0][0].manifest, manifest)
    assert.deepEqual(host.storageForBucket.mock.calls, [['media']])
    assert.deepEqual(storage.listDirectory.mock.calls, [
      [{ name: '.genoacms/databases/main/collections/', bucket: 'media' }],
      [{ name: '.genoacms/databases/archive/collections/', bucket: 'media' }]
    ])
    const offered = select.mock.calls[2][0].options.map(option => option.label)
    assert.deepEqual(offered, ['main/articles.json', 'archive/logs.json', 'Exit'])
    assert.deepEqual(storage.deleteObject.mock.calls, [[{ name: '.genoacms/databases/archive/collections/logs.json', bucket: 'media' }]])
    assert.equal(host.close.mock.calls.length, 1)
  })

  test('CLI.COMMAND-10: lists every page of each collections directory', async () => {
    const pagesByDirectory = {
      '.genoacms/databases/main/collections/': [['articles.json'], ['news.json']],
      '.genoacms/databases/archive/collections/': [['logs.json']]
    }
    const storage = {
      listDirectory: vi.fn(async ({ name }, params) => {
        const pages = pagesByDirectory[name]
        const index = params?.pageToken === undefined ? 0 : Number(params.pageToken)
        const page = { files: pages[index].map(file => ({ name: `${name}${file}` })), directories: [] }
        return index + 1 < pages.length ? { ...page, next: String(index + 1) } : page
      }),
      deleteObject: vi.fn(async () => {})
    }
    const host = { defaultBucket: 'media', databases: ['main', 'archive'], storageForBucket: vi.fn(async () => storage), close: vi.fn(async () => {}) }
    loadConfig.mockResolvedValue({ config: {} })
    createHost.mockReturnValue(host)
    const answers = ['delete', '.genoacms/databases/main/collections/news.json', 'exit']
    select.mockImplementation(async () => answers.shift())

    await database({ root: '/project', file: undefined, coreDir: '/core', mode: 'development' })

    const offered = select.mock.calls[1][0].options.map(option => option.label)
    assert.deepEqual(offered, ['main/articles.json', 'main/news.json', 'archive/logs.json', 'Exit'])
    assert.deepEqual(storage.deleteObject.mock.calls, [[{ name: '.genoacms/databases/main/collections/news.json', bucket: 'media' }]])
    assert.equal(host.close.mock.calls.length, 1)
  })

  describe('CLI.COMMAND-10: closes the host when storageForBucket rejects, handles cancellation on mode and collection menus, and returns to menu after deletion', () => {
    const file = '.genoacms/databases/main/collections/articles.json'
    const context = { root: '/project', file: undefined, coreDir: '/core', mode: 'development' }

    function projectWithOneCollection () {
      const storage = {
        listDirectory: vi.fn(async () => ({ files: [{ name: file }], directories: [] })),
        deleteObject: vi.fn(async () => {})
      }
      const host = { defaultBucket: 'media', databases: ['main'], storageForBucket: vi.fn(async () => storage), close: vi.fn(async () => {}) }
      loadConfig.mockResolvedValue({ config: {} })
      createHost.mockReturnValue(host)
      return { host, storage }
    }

    function answering (...answers) {
      select.mockImplementation(async () => {
        assert.ok(answers.length > 0, 'a menu was shown after the last answer')
        return answers.shift()
      })
    }

    test('CLI.COMMAND-10: closes the host when opening storage fails', async () => {
      const { host } = projectWithOneCollection()
      const failure = new Error('provider/secret-unavailable')
      host.storageForBucket.mockRejectedValue(failure)

      await assert.rejects(database(context), failure)

      assert.equal(host.close.mock.calls.length, 1)
      assert.equal(select.mock.calls.length, 0)
    })

    test('CLI.COMMAND-10: a cancelled mode menu closes the host and deletes nothing', async () => {
      const { host, storage } = projectWithOneCollection()
      answering(CANCEL)

      await database(context)

      assert.equal(storage.deleteObject.mock.calls.length, 0)
      assert.equal(host.close.mock.calls.length, 1)
    })

    test('CLI.COMMAND-10: a cancelled collection menu deletes nothing and returns to the mode menu', async () => {
      const { host, storage } = projectWithOneCollection()
      answering('delete', CANCEL, 'exit')

      await database(context)

      assert.equal(storage.deleteObject.mock.calls.length, 0)
      assert.equal(select.mock.calls.length, 3)
      assert.equal(host.close.mock.calls.length, 1)
    })

    test('CLI.COMMAND-10: returns to the mode menu after deleting a collection and after adding one', async () => {
      const { host, storage } = projectWithOneCollection()
      vi.spyOn(console, 'clear').mockImplementation(() => {})
      answering('delete', file, 'add', 'delete', '', 'exit')

      await database(context)

      assert.deepEqual(storage.deleteObject.mock.calls, [[{ name: file, bucket: 'media' }]])
      assert.equal(select.mock.calls.length, 6)
      assert.equal(host.close.mock.calls.length, 1)
      vi.mocked(console.clear).mockRestore()
    })
  })
})
