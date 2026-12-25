import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { isMap, parseDocument } from 'yaml'

const PNPM_REFUSED_BUILDS = ['esbuild', 'protobufjs']
const WORKSPACE_FILE = 'pnpm-workspace.yaml'
const KEEP_LONG_LINES = { lineWidth: 0 }

function findPnpmWorkspaceFile (cwd) {
    let directory = cwd
    while (true) {
        const candidate = join(directory, WORKSPACE_FILE)
        if (existsSync(candidate)) return candidate
        const parent = dirname(directory)
        if (parent === directory) return null
        directory = parent
    }
}

async function readWorkspaceDocument (target) {
    const source = existsSync(target) ? await readFile(target, 'utf-8') : ''
    return parseDocument(source)
}

function ensureRootMap (document) {
    if (document.contents === null) document.contents = document.createNode({})
    return isMap(document.contents)
}

function ensureAllowBuilds (document) {
    const isEmpty = (document.get('allowBuilds') ?? null) === null
    if (isEmpty) document.set('allowBuilds', document.createNode({}))
    const allowBuilds = document.get('allowBuilds', true)
    return isMap(allowBuilds) ? allowBuilds : null
}

function refuseMissingBuilds (allowBuilds) {
    let changed = false
    for (const name of PNPM_REFUSED_BUILDS) {
        if (allowBuilds.has(name)) continue
        allowBuilds.set(name, false)
        changed = true
    }
    return changed
}

// CLI.COMMAND-22
async function ensurePnpmAllowBuilds (cwd) {
    const target = findPnpmWorkspaceFile(cwd) ?? join(cwd, WORKSPACE_FILE)
    const document = await readWorkspaceDocument(target)
    if (document.errors.length > 0 || !ensureRootMap(document)) return
    const allowBuilds = ensureAllowBuilds(document)
    if (allowBuilds === null) return
    if (refuseMissingBuilds(allowBuilds)) await writeFile(target, document.toString(KEEP_LONG_LINES), 'utf-8')
}

export { ensurePnpmAllowBuilds }
