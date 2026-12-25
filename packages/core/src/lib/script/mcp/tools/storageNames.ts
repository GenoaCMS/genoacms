import { ToolRefusal } from '../refusals'

class StorageToolError extends ToolRefusal {
  constructor (code: string, message: string) {
    super(code, message)
    this.name = 'StorageToolError'
  }
}

const FORBIDDEN_LEVELS = new Set(['', '.', '..'])

const isObjectName = (name: string): boolean =>
  !name.endsWith('/') && name.split('/').every(level => !FORBIDDEN_LEVELS.has(level))

const isDirectoryPath = (path: string): boolean =>
  path === '' || (path.endsWith('/') && isObjectName(path.slice(0, -1)))

const invalidName = (name: string): StorageToolError =>
  new StorageToolError('storage/invalid-name', `storage/invalid-name: ${name}`)

/** AGENT.TOOL-24: throws StorageToolError unless name is an object name. */
function requireObjectName (name: string): void {
  if (!isObjectName(name)) throw invalidName(name)
}

/** AGENT.TOOL-24: throws StorageToolError unless path is a directory path, the root included. */
function requireDirectoryPath (path: string): void {
  if (!isDirectoryPath(path)) throw invalidName(path)
}

/** AGENT.TOOL-28: throws StorageToolError unless path is a directory path other than the root. */
function requireSubdirectoryPath (path: string): void {
  if (path === '' || !isDirectoryPath(path)) throw invalidName(path)
}

export { StorageToolError, requireObjectName, requireDirectoryPath, requireSubdirectoryPath }
