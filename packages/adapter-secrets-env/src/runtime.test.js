import { describe, it, expect, afterEach, vi } from 'vitest'
import {
    chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync
} from 'node:fs'
import { chmod, link, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import runtime from './runtime.js'

vi.mock('node:fs/promises', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, chmod: vi.fn(actual.chmod), link: vi.fn(actual.link), rename: vi.fn(actual.rename), writeFile: vi.fn(actual.writeFile) }
})

const actualFs = await vi.importActual('node:fs/promises')

const roots = []
afterEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    while (roots.length > 0) rmSync(roots.pop(), { recursive: true, force: true })
})

function projectRoot () {
    const root = mkdtempSync(join(tmpdir(), 'genoa-secrets-env-'))
    roots.push(root)
    return root
}

const store = (root, options = {}) => runtime.create(options, { name: 'local', resources: [], projectRoot: root })

/** A key no real environment defines, so tests control whether process.env has it. */
const KEY = 'GENOACMS_TEST_SECRETS_ENV_KEY'

const lockOf = (root) => join(root, '.genoacms', 'secrets.env.lock')

function leaveLock (path, token, ageMs) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, token)
    const writtenAt = new Date(Date.now() - ageMs)
    utimesSync(path, writtenAt, writtenAt)
}

const lockAttempts = () => vi.mocked(writeFile).mock.calls.filter(([, , options]) => options.flag === 'wx').length

describe('the secrets-env runtime', () => {
    it('SECRETS.DEVSTORE-2: refuses to run without a project root', () => {
        expect(() => runtime.create({}, { name: 'local', resources: [] })).toThrow(/^secrets-env\/no-project-root/)
    })

    it('SECRETS.DEVSTORE-3: creates .genoacms/secrets.env on first write, readable by its owner only', async () => {
        const root = projectRoot()
        const path = join(root, '.genoacms', 'secrets.env')
        expect(existsSync(path)).toBe(false)
        await store(root).setSecret(KEY, 'v')
        expect(statSync(path).mode & 0o777).toBe(0o600)
    })

    it('SECRETS.DEVSTORE-3: writing tightens permissions of an existing file to 0600 before writing', async () => {
        const root = projectRoot()
        const path = join(root, 'secrets.env')
        writeFileSync(path, 'OTHER=1\n')
        chmodSync(path, 0o644)
        const modesAtWrite = []
        vi.mocked(writeFile).mockImplementationOnce(async (...args) => {
            modesAtWrite.push(statSync(path).mode & 0o777)
            await actualFs.writeFile(...args)
        })
        await store(root, { path: 'secrets.env' }).setSecret(KEY, 'v')
        expect(modesAtWrite).toEqual([0o600])
        expect(statSync(path).mode & 0o777).toBe(0o600)
    })

    it('SECRETS.DEVSTORE-4, SECRETS.DEVSTORE-5: reads back its own writes without touching process.env', async () => {
        const secrets = store(projectRoot())
        await secrets.setSecret(KEY, 'written')
        expect(await secrets.getSecret(KEY)).toBe('written')
        expect(process.env[KEY]).toBeUndefined()
    })

    it("SECRETS.DEVSTORE-4: lets this instance's writes beat a variable set in the shell", async () => {
        vi.stubEnv(KEY, 'shell')
        const secrets = store(projectRoot())
        await secrets.setSecret(KEY, 'new')
        expect(await secrets.getSecret(KEY)).toBe('new')
    })

    it('SECRETS.DEVSTORE-4: lets the environment beat the file for a key this instance has not written', async () => {
        const root = projectRoot()
        await store(root).setSecret(KEY, 'from-file')
        vi.stubEnv(KEY, 'from-environment')
        expect(await store(root).getSecret(KEY)).toBe('from-environment')
    })

    it('SECRETS.DEVSTORE-5: deletes an environment-only key: reports it present, then reads it as absent', async () => {
        vi.stubEnv(KEY, 'shell')
        const secrets = store(projectRoot())
        expect(await secrets.deleteSecret(KEY)).toBe(true)
        expect(await secrets.getSecret(KEY)).toBeUndefined()
    })

    it("SECRETS.DEVSTORE-4: makes one instance's write visible to another through the file", async () => {
        const root = projectRoot()
        await store(root).setSecret(KEY, 'shared')
        expect(await store(root).getSecret(KEY)).toBe('shared')
    })

    it('SECRETS.DEVSTORE-6: lets exactly one of many racing claims across two instances win', async () => {
        const root = projectRoot()
        const [a, b] = [store(root), store(root)]
        const results = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? a : b).setSecretIfAbsent(KEY, `claim-${i}`)))
        expect(results.filter(Boolean)).toHaveLength(1)
    })

    describe('SECRETS.DEVSTORE-6: expires a stale lock, refuses to steal a concurrently replaced fresh lock, and only releases its own token', () => {
        it('SECRETS.DEVSTORE-6: breaks a lock left for 30 s and claims the key', async () => {
            const root = projectRoot()
            leaveLock(lockOf(root), 'abandoned', 30_000)
            expect(await store(root).setSecretIfAbsent(KEY, 'v')).toBe(true)
            expect(readdirSync(join(root, '.genoacms'))).toEqual(['secrets.env'])
        })

        it('SECRETS.DEVSTORE-6: puts back a fresh lock that replaced the stale one between the check and the rename, and waits for its holder', async () => {
            const root = projectRoot()
            const lock = lockOf(root)
            leaveLock(lock, 'abandoned', 60_000)
            vi.mocked(rename).mockImplementationOnce(async (from, to) => {
                unlinkSync(lock)
                writeFileSync(lock, 'other-holder')
                await actualFs.rename(from, to)
            })
            const claim = store(root).setSecretIfAbsent(KEY, 'v')
            await vi.waitFor(() => { expect(lockAttempts()).toBeGreaterThan(2) })
            expect(readFileSync(lock, 'utf-8')).toBe('other-holder')
            expect(readdirSync(join(root, '.genoacms'))).toEqual(['secrets.env.lock'])
            unlinkSync(lock)
            expect(await claim).toBe(true)
        })

        it('SECRETS.DEVSTORE-6: restores a lock whose mtimeMs changed on the same inode or whose inode changed with the same mtimeMs', async () => {
            const rootA = projectRoot()
            const lockA = lockOf(rootA)
            leaveLock(lockA, 'abandoned', 60_000)
            vi.mocked(rename).mockImplementationOnce(async (from, to) => {
                const now = new Date()
                writeFileSync(lockA, 'same-ino-newer')
                utimesSync(lockA, now, now)
                await actualFs.rename(from, to)
            })
            const claimA = store(rootA).setSecretIfAbsent(KEY, 'v')
            await vi.waitFor(() => { expect(lockAttempts()).toBeGreaterThan(2) })
            expect(readFileSync(lockA, 'utf-8')).toBe('same-ino-newer')
            unlinkSync(lockA)
            expect(await claimA).toBe(true)

            vi.mocked(link).mockClear()
            const rootB = projectRoot()
            const lockB = lockOf(rootB)
            leaveLock(lockB, 'abandoned', 60_000)
            const preservedMtime = new Date(statSync(lockB).mtimeMs)
            vi.mocked(rename).mockImplementationOnce(async (from, to) => {
                linkSync(lockB, join(rootB, 'held-inode'))
                unlinkSync(lockB)
                writeFileSync(lockB, 'new-ino-same-mtime')
                utimesSync(lockB, preservedMtime, preservedMtime)
                await actualFs.rename(from, to)
            })
            expect(await store(rootB).setSecretIfAbsent(KEY, 'v')).toBe(true)
            expect(link).toHaveBeenCalledWith(expect.stringContaining('.stale.'), lockB)
        })

        it('SECRETS.DEVSTORE-6: does not break a non-stale lock under 30 s and fails with lock-timeout after 5 s', async () => {
            const root = projectRoot()
            const lock = lockOf(root)
            leaveLock(lock, 'active-holder', 22_000)
            vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] })
            try {
                let outcome
                const claim = store(root).setSecretIfAbsent(KEY, 'v').then(() => { outcome = 'ok' }, error => { outcome = error })
                for (let step = 0; step < 300 && outcome === undefined; step++) {
                    await vi.advanceTimersByTimeAsync(25)
                }
                await claim
                expect(outcome).toBeInstanceOf(Error)
                expect(outcome.message).toBe(`secrets-env/lock-timeout: ${lock} is held; remove it if no process owns it`)
                expect(readFileSync(lock, 'utf-8')).toBe('active-holder')
            } finally {
                vi.useRealTimers()
            }
        })

        it('SECRETS.DEVSTORE-6: releases only a lock holding its own per-claim token', async () => {
            const root = projectRoot()
            const lock = lockOf(root)
            let token
            vi.mocked(chmod).mockImplementationOnce(async (...args) => {
                token = readFileSync(lock, 'utf-8')
                writeFileSync(lock, 'other-holder')
                await actualFs.chmod(...args)
            })
            expect(await store(root).setSecretIfAbsent(KEY, 'v')).toBe(true)
            expect(token).toMatch(new RegExp(`^${process.pid}:[0-9a-f-]{36}$`))
            expect(readFileSync(lock, 'utf-8')).toBe('other-holder')
        })
    })

    it('SECRETS.DEVSTORE-8: refuses keys outside the portable pattern in every method', async () => {
        const secrets = store(projectRoot())
        for (const call of [() => secrets.getSecret('a-b'), () => secrets.setSecret('a-b', 'v'), () => secrets.deleteSecret('a-b'), () => secrets.setSecretIfAbsent('a-b', 'v')]) {
            await expect(call()).rejects.toThrow(/^invalid-secret-key/)
        }
    })
})
