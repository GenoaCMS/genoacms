import { isCancel, select } from '@clack/prompts'
import { loadConfig, importFromProject } from '@genoacms/config/load'
import { createHost } from '@genoacms/config/host'

const collectionsDirectoryOf = database => `.genoacms/databases/${database}/collections/`

/**
 * A host like the runtime's. Everything happens inside the command, so importing this module does no
 * I/O.
 */
async function createProjectHost ({ root, file, mode }) {
  const manifest = await loadConfig({ root, file, mode })
  return createHost({ manifest, load: s => importFromProject(s, root), projectRoot: root })
}

/** The default bucket's storage provider. */
async function openStorage (host) {
  const storage = await host.storageForBucket(host.defaultBucket)
  return { host, storage, bucket: host.defaultBucket }
}

async function listEveryPage (storage, reference) {
  const files = []
  let pageToken
  do {
    const page = pageToken === undefined ? await storage.listDirectory(reference) : await storage.listDirectory(reference, { pageToken })
    files.push(...page.files)
    pageToken = page.next
  } while (pageToken !== undefined)
  return { files }
}

async function listCollections (session) {
  const listings = await Promise.all(session.host.databases.map(async database => ({
    database,
    contents: await listEveryPage(session.storage, { name: collectionsDirectoryOf(database), bucket: session.bucket })
  })))
  return listings.flatMap(({ database, contents }) =>
    contents.files.map(({ name }) => ({ value: name, label: `${database}/${fullyQualifiedNameToFilename(name)}` })))
}

function fullyQualifiedNameToFilename (name) {
  if (name[name.length - 1] === '/') name = name.slice(0, -1)

  const lastIndexOfSlash = name.lastIndexOf('/')
  return lastIndexOfSlash === -1 ? name : name.slice(lastIndexOfSlash + 1)
}

async function selectMode() {
  return await select({
    message: 'Select a mode',
    options: [
      {
        value: 'add',
        label: 'Add a collection'
      },
      {
        value: 'delete',
        label: 'Delete a collection'
      },
      {
        value: 'continue',
        label: 'Continue'
      },
      {
        value: 'exit',
        label: 'Exit'
      }
    ]
  })
}

async function selectCollection (session) {
  const options = await listCollections(session)
  options.push({ value: '', label: 'Exit' })
  return await select({ message: 'Select a collection', options })
}

function addCollection() {
  console.clear()
  // TODO: CRUD attribute
}

async function deleteCollection(session) {
  const collection = await selectCollection(session)
  if (isCancel(collection) || !collection) return
  await session.storage.deleteObject({ name: collection, bucket: session.bucket })
}

async function runMode (mode, session) {
  if (mode === 'add') addCollection()
  if (mode === 'delete') await deleteCollection(session)
}

// CLI.COMMAND-10
async function menu (session) {
  for (;;) {
    const mode = await selectMode()
    if (isCancel(mode) || mode === 'exit') return
    await runMode(mode, session)
  }
}

export default async function database(ctx) {
  const host = await createProjectHost(ctx)
  try {
    await menu(await openStorage(host))
  } finally {
    await host.close()
  }
}
